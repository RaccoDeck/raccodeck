export interface NativeStyleBridgeOptions {
  /** Stable feature id, used to derive the private target marker. */
  moduleId: string;
  document: Document;
  /** Native CSS. Every selector must be anchored to this module's marker. */
  css: string;
  /** Only color-theme may opt into document-wide selectors. */
  documentTheme?: boolean;
}

export interface NativeStyleBridge {
  readonly marker: string;
  mark: (target: HTMLElement) => void;
  setInlineStyle: (target: HTMLElement, property: string, value: string) => void;
  tryMark: (target: HTMLElement) => boolean;
  trySetInlineStyle: (target: HTMLElement, property: string, value: string) => boolean;
  release: (target: HTMLElement) => void;
  acquireInlineProperty: (target: HTMLElement, property: string, options: NativePropertyOptions) => NativePropertyLease | undefined;
  acquireMarker: (target: HTMLElement) => NativeMarkerLease | undefined;
  destroy: () => void;
}

export interface NativeMarkerLease { readonly released: boolean; release: () => void }
export interface NativePropertyLease extends NativeMarkerLease { update: (value: string, priority?: '' | 'important') => boolean }
export interface NativePropertyOptions {
  value: string;
  priority?: '' | 'important';
  owner: symbol;
  merge?: 'latest' | 'max-z';
}
interface PropertyClaim { value: string; priority: string; sequence: number; owner: symbol }
interface PropertyState {
  before: string; priority: string; absentStyle: boolean; applied?: string; appliedPriority?: string;
  ceded: boolean; merge: 'latest' | 'max-z'; claims: Map<object, PropertyClaim>;
}
interface MarkerState { before: string | null; ceded: boolean; references: Set<object> }
// A native declaration has one baseline across every participating bridge.
const propertyStates = new WeakMap<HTMLElement, Map<string, PropertyState>>();
const markerStates = new WeakMap<HTMLElement, Map<string, MarkerState>>();
let claimSequence = 0;
function attemptAll(actions: Array<() => void>): void {
  const failures: unknown[] = [];
  for (const action of actions) try { action(); } catch (error) { failures.push(error); }
  if (failures.length) throw new AggregateError(failures, 'Native style cleanup was incomplete.');
}

interface TargetBaseline {
  marker: string | null;
  appliedMarker?: string;
  markerRelinquished?: boolean;
  originalStyle: string | null;
  styleWasAbsent: boolean;
  properties: Map<string, InlinePropertyBaseline>;
}

interface InlinePropertyBaseline {
  relinquished?: boolean;
  appliedPriority: string;
  appliedValue: string;
  priority: string;
  value: string;
}

function markerFor(moduleId: string): string {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(moduleId)) {
    throw new Error(`Native style bridge module id is invalid: ${moduleId}`);
  }
  return `data-nsp-${moduleId}`;
}

function selectorsIn(css: string): string[] {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const withoutConditionalAtRules = withoutComments.replace(/@(media|supports|container|layer)[^{]*\{/g, '');
  return [...withoutConditionalAtRules.matchAll(/(^|})([^@{}][^{]*)\{/g)]
    .flatMap((match) => match[2].split(','))
    .map((selector) => selector.trim())
    .filter(Boolean);
}

function assertScopedCss(css: string, marker: string, documentTheme: boolean): void {
  if (!css.trim()) throw new Error('Native style bridge CSS must not be empty.');
  if (documentTheme) return;
  for (const selector of selectorsIn(css)) {
    if (!selector.includes(`[${marker}]`)) {
      throw new Error(
        `Native style bridge selector must be anchored to [${marker}]: ${selector}`,
      );
    }
  }
}

function hasNonBridgeInlineChanges(target: HTMLElement, baseline: TargetBaseline): boolean {
  const original = target.ownerDocument.createElement('div');
  if (baseline.originalStyle !== null) original.setAttribute('style', baseline.originalStyle);
  const properties = new Set<string>();
  for (let index = 0; index < original.style.length; index += 1) properties.add(original.style.item(index));
  for (let index = 0; index < target.style.length; index += 1) properties.add(target.style.item(index));
  for (const property of properties) {
    if (baseline.properties.has(property.toLowerCase())) continue;
    if (
      target.style.getPropertyValue(property) !== original.style.getPropertyValue(property)
      || target.style.getPropertyPriority(property) !== original.style.getPropertyPriority(property)
    ) return true;
  }
  return false;
}

/**
 * A document-owned CSS exception with reversible native DOM mutations.
 * Consumers never append raw style elements: the bridge retains its own
 * stylesheet and restores each touched marker/inline style on teardown.
 */
export function createNativeStyleBridge(options: NativeStyleBridgeOptions): NativeStyleBridge {
  const marker = markerFor(options.moduleId);
  assertScopedCss(options.css, marker, options.documentTheme === true);
  const style = options.document.createElement('style');
  style.setAttribute('data-nsp-native-bridge', options.moduleId);
  style.textContent = options.css;
  (options.document.head ?? options.document.documentElement).append(style);
  const baselines = new Map<HTMLElement, TargetBaseline>();
  const leases = new Set<NativeMarkerLease>();
  const cededProperties = new WeakMap<HTMLElement, Set<string>>();
  const cededMarkers = new WeakSet<HTMLElement>();
  let destroyed = false;
  const acquireInlineProperty = (target: HTMLElement, property: string, input: NativePropertyOptions): NativePropertyLease | undefined => {
    const normalized = property.trim().toLowerCase(), merge = input.merge ?? 'latest';
    if (!normalized || (merge === 'max-z' && (normalized !== 'z-index' || !Number.isFinite(Number(input.value))))) throw new Error('Invalid native property lease.');
    if (destroyed || cededProperties.get(target)?.has(normalized)) return undefined;
    let registry = propertyStates.get(target);
    if (!registry) { registry = new Map(); propertyStates.set(target, registry); }
    let state = registry.get(normalized);
    if (state && (state.merge !== merge || state.ceded)) return undefined;
    if (!state) {
      state = { before: target.style.getPropertyValue(normalized), priority: target.style.getPropertyPriority(normalized),
        absentStyle: !target.hasAttribute('style'), ceded: false, merge, claims: new Map() };
      registry.set(normalized, state);
    }
    const retained = state, key = {}, claim: PropertyClaim = { value: input.value, priority: input.priority ?? '', owner: input.owner, sequence: ++claimSequence };
    const owns = () => {
      if (retained.ceded) return false;
      if (retained.applied !== undefined && (target.style.getPropertyValue(normalized) !== retained.applied
        || target.style.getPropertyPriority(normalized) !== retained.appliedPriority)) {
        retained.ceded = true;
        let ceded = cededProperties.get(target); if (!ceded) { ceded = new Set(); cededProperties.set(target, ceded); } ceded.add(normalized);
        return false;
      }
      return true;
    };
    const render = () => {
      if (!owns()) return false;
      let winner = [...retained.claims.values()].sort((a, b) => b.sequence - a.sequence)[0];
      if (retained.merge === 'max-z') {
        winner = [...retained.claims.values()].sort((a, b) => Number(b.value) - Number(a.value)
          || Number(b.priority === 'important') - Number(a.priority === 'important') || b.sequence - a.sequence)[0];
        if (retained.before && Number.isFinite(Number(retained.before)) && Number(retained.before) >= Number(winner.value)) {
          winner = { ...winner, value: retained.before, priority: retained.priority };
        }
      }
      if (target.style.getPropertyValue(normalized) !== winner.value || target.style.getPropertyPriority(normalized) !== winner.priority) target.style.setProperty(normalized, winner.value, winner.priority);
      retained.applied = target.style.getPropertyValue(normalized); retained.appliedPriority = target.style.getPropertyPriority(normalized);
      return true;
    };
    retained.claims.set(key, claim);
    let released = false;
    const lease: NativePropertyLease = {
      get released() { return released || retained.ceded; },
      update(value, priority = '') {
        if (released || destroyed || !owns()) return false;
        if (merge === 'max-z' && !Number.isFinite(Number(value))) throw new Error('Invalid max-z lease value.');
        claim.value = value; claim.priority = priority; claim.sequence = ++claimSequence; return render();
      },
      release() {
        if (released) return; released = true; leases.delete(lease); retained.claims.delete(key);
        try {
          if (!owns()) return;
          if (retained.claims.size) { render(); return; }
          if (retained.before) target.style.setProperty(normalized, retained.before, retained.priority); else target.style.removeProperty(normalized);
          if (retained.absentStyle && target.style.length === 0) target.removeAttribute('style');
        } finally { if (!retained.claims.size) registry!.delete(normalized); }
      },
    };
    leases.add(lease);
    try { if (!render()) { lease.release(); return undefined; } } catch (error) { try { lease.release(); } catch { /* original fault wins */ } throw error; }
    return lease;
  };
  const acquireMarker = (target: HTMLElement): NativeMarkerLease | undefined => {
    if (destroyed || cededMarkers.has(target)) return undefined;
    let registry = markerStates.get(target); if (!registry) { registry = new Map(); markerStates.set(target, registry); }
    let state = registry.get(marker);
    if (state && (state.ceded || target.getAttribute(marker) !== '')) { state.ceded = true; cededMarkers.add(target); return undefined; }
    if (!state) {
      if (target.hasAttribute(marker)) { cededMarkers.add(target); return undefined; }
      state = { before: null, ceded: false, references: new Set() }; registry.set(marker, state);
    }
    const retained = state, key = {}; retained.references.add(key); let released = false;
    const lease: NativeMarkerLease = {
      get released() { return released || retained.ceded; },
      release() {
        if (released) return; released = true; leases.delete(lease); retained.references.delete(key);
        try {
          if (target.getAttribute(marker) !== '') { retained.ceded = true; cededMarkers.add(target); }
          if (!retained.references.size && !retained.ceded) target.removeAttribute(marker);
        } finally { if (!retained.references.size) registry!.delete(marker); }
      },
    };
    leases.add(lease);
    try { if (target.getAttribute(marker) !== '') target.setAttribute(marker, ''); } catch (error) { try { lease.release(); } catch { /* original fault wins */ } throw error; }
    return lease;
  };
  const capture = (target: HTMLElement): TargetBaseline => {
    let baseline = baselines.get(target);
    if (!baseline) {
      baseline = { marker: target.getAttribute(marker), originalStyle: target.getAttribute('style'),
        styleWasAbsent: target.getAttribute('style') === null, properties: new Map() };
      baselines.set(target, baseline);
    }
    return baseline;
  };
  const mark = (target: HTMLElement): void => {
    if (destroyed) return;
    const baseline = capture(target);
    baseline.markerRelinquished = false;
    baseline.appliedMarker = '';
    if (target.getAttribute(marker) !== '') target.setAttribute(marker, '');
  };
  const setInlineStyle = (target: HTMLElement, property: string, value: string): void => {
    if (destroyed) return;
    const baseline = capture(target), normalized = property.trim().toLowerCase();
    if (!normalized) throw new Error('Native style bridge property must not be empty.');
    let owned = baseline.properties.get(normalized);
    if (!owned) {
      owned = { appliedPriority: '', appliedValue: '', priority: target.style.getPropertyPriority(normalized), value: target.style.getPropertyValue(normalized) };
      baseline.properties.set(normalized, owned);
    }
    owned.relinquished = false;
    if (target.style.getPropertyValue(normalized) !== value || target.style.getPropertyPriority(normalized) !== '') target.style.setProperty(normalized, value);
    owned.appliedValue = target.style.getPropertyValue(normalized); owned.appliedPriority = target.style.getPropertyPriority(normalized);
  };
  const release = (target: HTMLElement): void => {
    const baseline = baselines.get(target);
    if (!baseline) return;
    baselines.delete(target);
    const actions: Array<() => void> = [];
    actions.push(() => {
    if (baseline.appliedMarker !== undefined && !baseline.markerRelinquished && target.getAttribute(marker) === baseline.appliedMarker) {
      if (baseline.marker === null) target.removeAttribute(marker); else target.setAttribute(marker, baseline.marker);
    }
    });
    let preservedExternalOverride = false;
    for (const [property, owned] of baseline.properties) {
      actions.push(() => {
      if (owned.relinquished || target.style.getPropertyValue(property) !== owned.appliedValue || target.style.getPropertyPriority(property) !== owned.appliedPriority) {
        preservedExternalOverride = true; return;
      }
      if (!owned.value) target.style.removeProperty(property); else target.style.setProperty(property, owned.value, owned.priority);
      });
    }
    actions.push(() => {
    if (baseline.styleWasAbsent && target.style.length === 0) target.removeAttribute('style');
    else if (!preservedExternalOverride && !hasNonBridgeInlineChanges(target, baseline)) target.setAttribute('style', baseline.originalStyle!);
    });
    attemptAll(actions);
  };
  return {
    marker, mark, setInlineStyle, release, acquireInlineProperty, acquireMarker,
    tryMark(target) {
      if (destroyed) return false;
      const baseline = capture(target);
      if (baseline.markerRelinquished) return false;
      if (baseline.appliedMarker === undefined && baseline.marker !== null) { baseline.markerRelinquished = true; return false; }
      if (baseline.appliedMarker !== undefined && target.getAttribute(marker) !== baseline.appliedMarker) {
        baseline.markerRelinquished = true; return false;
      }
      mark(target); return true;
    },
    trySetInlineStyle(target, property, value) {
      if (destroyed) return false;
      const normalized = property.trim().toLowerCase();
      const owned = capture(target).properties.get(normalized);
      if (owned?.relinquished) return false;
      if (owned && (target.style.getPropertyValue(normalized) !== owned.appliedValue || target.style.getPropertyPriority(normalized) !== owned.appliedPriority)) {
        owned.relinquished = true; return false;
      }
      setInlineStyle(target, property, value); return true;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      attemptAll([() => style.remove(), ...[...leases].map(lease => () => lease.release()), ...[...baselines.keys()].map(target => () => release(target))]);
    },
  };
}
