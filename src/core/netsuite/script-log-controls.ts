import { isComputedVisible } from '../dom/visible';
import { resolveSameOriginNetSuiteHttpsUrl } from './hosts';

export interface ScriptLogVisibleContext { isCurrent(): boolean }

/**
 * Pins the observed English Change Role header and exact Script document URL.
 * This is a passive public UI drift guard, not authenticated role-ID authority.
 * No display text, hidden state or user identifier leaves the captured closure.
 * Unsupported/ambiguous headers return no lease instead of assuming a role.
 */
export function captureScriptLogVisibleContext(doc: Document, url: string): ScriptLogVisibleContext | undefined {
  const requested = resolveSameOriginNetSuiteHttpsUrl(url, url);
  if (!requested || requested.pathname !== '/app/common/scripting/script.nl') return;
  const ownerWindow = doc.defaultView;
  const root = doc.documentElement;
  const selector = 'button[aria-label="Change Role"]';
  const roleTriggers = doc.querySelectorAll<HTMLButtonElement>(selector);
  if (roleTriggers.length !== 1) return;
  const trigger = roleTriggers[0];
  const text = trigger.innerText.trim();
  if (!text || text.length > 256) return;
  const current = (): boolean => {
    try {
      const candidates = doc.querySelectorAll(selector);
      return Boolean(ownerWindow && ownerWindow.document === doc && doc.defaultView === ownerWindow
        && doc.documentElement === root && ownerWindow.location.href === requested.href
        && candidates.length === 1 && candidates[0] === trigger && trigger.isConnected
        && !trigger.disabled && !trigger.closest('[data-nsp-injected], [id^="nsp-"]')
        && isComputedVisible(trigger) && trigger.innerText.trim() === text);
    } catch { return false; }
  };
  return current() ? { isCurrent: current } : undefined;
}

export type ScriptLogControlsOwner = 'status' | 'shortcut' | 'live';

export interface ScriptLogControlsLease {
  readonly container: HTMLDivElement;
  isCurrent(): boolean;
  /** Only the live owner can publish its passive extension-local state reader. */
  setLiveActivityReader(reader: () => boolean): void;
  dispose(): void;
}

export interface ScriptLogLiveActivity {
  /** No dispatch, timer or DOM write; unknown is never evidence of stopped. */
  read(): 'active' | 'stopped' | 'unknown';
}

interface NativeAnchor {
  form: HTMLFormElement;
  bar: HTMLElement;
  refresh: HTMLInputElement;
}

interface ControlsState extends NativeAnchor {
  host: HTMLDivElement;
  slots: Map<ScriptLogControlsOwner, { token: symbol; container: HTMLDivElement; liveActivityReader?: () => boolean }>;
  layout?: ScriptLogControlsLayout;
}

interface ScriptLogControlsLayout {
  frame: number | undefined;
  schedule(): void;
  dispose(): void;
}

const states = new WeakMap<Document, ControlsState>();
const ownerOrder: readonly ScriptLogControlsOwner[] = ['status', 'shortcut', 'live'];

// This is the observed Script execution-log form, not the outer record form or
// a generic button table. Reject duplicate IDs even if one copy is hidden.
function getNativeAnchor(doc: Document): NativeAnchor | null {
  const forms = doc.querySelectorAll<HTMLFormElement>('[id="scriptnote_main_form"]');
  const refreshes = doc.querySelectorAll<HTMLInputElement>('[id="refreshscriptnote"]');
  if (forms.length !== 1 || refreshes.length !== 1) return null;
  const form = forms[0];
  const refresh = refreshes[0];
  if (!form.matches('form.uir-machine-form') || !form.isConnected) return null;
  const bars = form.querySelectorAll<HTMLElement>('.uir-list-control-bar');
  if (bars.length !== 1) return null;
  const bar = bars[0];
  if (!bar.matches('form#scriptnote_main_form > .uir-list-control-bar') || !refresh.matches('input[type="button"]')
    || !refresh.closest('form')?.matches('form#scriptnote_main_form') || !bar.contains(refresh)
    || !isComputedVisible(refresh)) return null;
  return { form, bar, refresh };
}

/** Pure native target lookup; never falls back to a generic page Refresh. */
export function findScriptLogRefreshButton(doc: Document): HTMLInputElement | null {
  return getNativeAnchor(doc)?.refresh ?? null;
}

function isStateCurrent(doc: Document, state: ControlsState): boolean {
  const anchor = getNativeAnchor(doc);
  return states.get(doc) === state && anchor !== null
    && anchor.form === state.form && anchor.bar === state.bar && anchor.refresh === state.refresh
    && state.host.parentElement === state.form && state.bar.nextElementSibling === state.host;
}

function hasUnsupportedHorizontalTransform(ownerWindow: Window, host: HTMLElement): boolean {
  for (let element: HTMLElement | null = host; element; element = element.parentElement) {
    const transform = ownerWindow.getComputedStyle(element).transform;
    if (!transform || transform === 'none') continue;
    const matrix = /^matrix\(([^)]+)\)$/.exec(transform)?.[1].split(',').map(Number);
    if (!matrix || matrix.length !== 6 || matrix.some((component) => !Number.isFinite(component))
      || matrix[0] <= 0 || matrix[3] <= 0 || Math.abs(matrix[1]) > 0.0001 || Math.abs(matrix[2]) > 0.0001) return true;
  }
  return false;
}

function setOwnedHostMaxWidth(host: HTMLElement, width: string): void {
  if (host.style.maxWidth !== width) host.style.maxWidth = width;
}

function getClippingInlineRight(ownerWindow: Window, host: HTMLElement, viewportRight: number): number {
  let right = viewportRight;
  for (let element = host.parentElement; element; element = element.parentElement) {
    const style = ownerWindow.getComputedStyle(element);
    if (!style.overflowX || style.overflowX === 'visible' || element.clientWidth <= 0 || element.offsetWidth <= 0) continue;
    const rect = element.getBoundingClientRect();
    const scale = rect.width / element.offsetWidth;
    if (!Number.isFinite(scale) || scale <= 0) continue;
    const clientRight = rect.left + (element.clientLeft + element.clientWidth) * scale;
    if (Number.isFinite(clientRight)) right = Math.min(right, clientRight);
  }
  return right;
}

function installScriptLogControlsLayout(doc: Document, state: ControlsState): void {
  const ownerWindow = doc.defaultView;
  if (!ownerWindow) return;
  const visualViewport = ownerWindow.visualViewport;
  let frame: number | undefined;
  let observer: ResizeObserver | undefined;
  const update = () => {
    frame = undefined;
    if (!isStateCurrent(doc, state)) return;
    const rect = state.host.getBoundingClientRect();
    const viewportWidth = visualViewport?.width || doc.documentElement.clientWidth || ownerWindow.innerWidth;
    const viewportOffset = visualViewport?.offsetLeft ?? 0;
    const inlineStart = rect.left - viewportOffset;
    if (!Number.isFinite(viewportWidth) || !Number.isFinite(inlineStart)) return;
    const localWidth = state.host.offsetWidth;
    // DOMRect and viewport use rendered CSS pixels. Convert to the host's local
    // CSS length only from a measurable positive horizontal scale; browser zoom
    // and device pixels are already normalized in both values.
    if (!Number.isFinite(localWidth) || localWidth <= 0 || hasUnsupportedHorizontalTransform(ownerWindow, state.host)) {
      setOwnedHostMaxWidth(state.host, '100%');
      return;
    }
    const scale = rect.width / localWidth;
    if (!Number.isFinite(scale) || scale <= 0) {
      setOwnedHostMaxWidth(state.host, '100%');
      return;
    }
    const viewportRight = viewportWidth + viewportOffset;
    const clippingRight = getClippingInlineRight(ownerWindow, state.host, viewportRight);
    const available = Math.max(0, (clippingRight - rect.left) / scale);
    setOwnedHostMaxWidth(state.host, `${Math.round(available * 1000) / 1000}px`);
  };
  const schedule = () => {
    if (frame !== undefined) return;
    frame = ownerWindow.requestAnimationFrame(update);
  };
  ownerWindow.addEventListener('resize', schedule, { passive: true });
  ownerWindow.addEventListener('scroll', schedule, { passive: true });
  doc.addEventListener('scroll', schedule, { capture: true, passive: true });
  visualViewport?.addEventListener('resize', schedule, { passive: true });
  visualViewport?.addEventListener('scroll', schedule, { passive: true });
  const ResizeObserverCtor = ownerWindow.ResizeObserver;
  if (ResizeObserverCtor) {
    observer = new ResizeObserverCtor(schedule);
    observer.observe(state.form);
  }
  state.layout = {
    get frame() { return frame; },
    schedule,
    dispose() {
      if (frame !== undefined) ownerWindow.cancelAnimationFrame(frame);
      frame = undefined;
      ownerWindow.removeEventListener('resize', schedule);
      ownerWindow.removeEventListener('scroll', schedule);
      doc.removeEventListener('scroll', schedule, true);
      visualViewport?.removeEventListener('resize', schedule);
      visualViewport?.removeEventListener('scroll', schedule);
      observer?.disconnect();
    },
  };
  schedule();
}

function disposeScriptLogControlsState(doc: Document, state: ControlsState): void {
  state.layout?.dispose();
  state.host.remove();
  state.slots.clear();
  if (states.get(doc) === state) states.delete(doc);
}

/** Captures one real live-owner generation; replacement never retargets it. */
export function captureScriptLogLiveActivity(doc: Document): ScriptLogLiveActivity | undefined {
  const state = states.get(doc), slot = state?.slots.get('live');
  const reader = slot?.liveActivityReader;
  if (!state || !slot || !reader || !isStateCurrent(doc, state) || slot.container.parentElement !== state.host) return undefined;
  const root = doc.documentElement, url = doc.location.href;
  return { read() {
    if (doc.documentElement !== root || doc.location.href !== url || !isStateCurrent(doc, state)
      || state.slots.get('live') !== slot || slot.liveActivityReader !== reader || slot.container.parentElement !== state.host) return 'unknown';
    try { const active = reader(); return active === false ? 'stopped' : active === true ? 'active' : 'unknown'; }
    catch { return 'unknown'; }
  } };
}

/**
 * Owns extension-only siblings after the native control bar. No native node or
 * style is moved/changed. Callers rediscover using the existing observer bus.
 * Reacquiring an owner supersedes only its slot; stale cleanup is harmless.
 */
export function acquireScriptLogControls(doc: Document, owner: ScriptLogControlsOwner): ScriptLogControlsLease | null {
  const anchor = getNativeAnchor(doc);
  let state = states.get(doc);
  if (state && !isStateCurrent(doc, state)) {
    disposeScriptLogControlsState(doc, state);
    state = undefined;
  }
  if (!anchor) return null;
  if (!state) {
    const host = doc.createElement('div');
    host.setAttribute('data-nsp-script-log-controls', 'true');
    host.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0;max-width:100%;box-sizing:border-box;padding:6px 0;';
    anchor.bar.after(host);
    state = { ...anchor, host, slots: new Map() };
    states.set(doc, state);
    installScriptLogControlsLayout(doc, state);
  }
  const ownedState = state;
  const token = Symbol(owner);
  const container = doc.createElement('div');
  container.setAttribute('data-nsp-script-log-owner', owner);
  container.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;min-width:0;max-width:100%;box-sizing:border-box;';
  const oldSlot = state.slots.get(owner);
  oldSlot?.container.remove();
  state.slots.set(owner, { token, container });
  const next = ownerOrder.slice(ownerOrder.indexOf(owner) + 1)
    .map((peer) => state!.slots.get(peer)?.container).find((peer) => peer !== undefined);
  state.host.insertBefore(container, next ?? null);
  return {
    container,
    isCurrent: () => isStateCurrent(doc, ownedState)
      && ownedState.slots.get(owner)?.token === token
      && container.parentElement === ownedState.host,
    setLiveActivityReader(reader) {
      const slot = ownedState.slots.get(owner);
      if (owner === 'live' && slot?.token === token && typeof reader === 'function'
        && isStateCurrent(doc, ownedState) && container.parentElement === ownedState.host) slot.liveActivityReader = reader;
    },
    dispose() {
      if (ownedState.slots.get(owner)?.token !== token) return;
      ownedState.slots.delete(owner);
      container.remove();
      if (ownedState.slots.size === 0) {
        disposeScriptLogControlsState(doc, ownedState);
      }
    },
  };
}
