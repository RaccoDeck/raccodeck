import {
  NETSUITE_MENU_SAFE_Z_INDEX_MAX,
  Z_INDEX,
  type ZLayer,
} from './z-index';
import { containNativeLabelsDuringOverlay } from './overlay-native-labels';

/**
 * Semantic layer tokens for injected RaccoDeck surfaces.
 *
 * The tokens deliberately mirror the central z-index scale rather than
 * exposing arbitrary numbers to consumers. Regular surfaces always resolve
 * below the NetSuite menu band.
 */
export const OVERLAY_LAYER = {
  inline: 'inline',
  sticky: 'sticky',
  panel: 'panel',
  menu: 'panel',
  overlay: 'overlay',
  modal: 'modal',
  critical: 'critical',
} as const;

export type OverlayLayer = (typeof OVERLAY_LAYER)[keyof typeof OVERLAY_LAYER];

export interface OverlayLayerBand {
  readonly baseZIndex: number;
  readonly maxZIndex: number;
}

/**
 * Each semantic layer owns a bounded depth range. This supports small local
 * stacking adjustments without letting one feature cross into another layer
 * or above NetSuite menus.
 */
export const OVERLAY_LAYER_BANDS: Readonly<Record<OverlayLayer, OverlayLayerBand>> =
  Object.freeze({
    inline: Object.freeze({
      baseZIndex: Z_INDEX.inline,
      maxZIndex: Z_INDEX.inline,
    }),
    sticky: Object.freeze({
      baseZIndex: Z_INDEX.sticky,
      maxZIndex: Z_INDEX.panel - 1,
    }),
    panel: Object.freeze({
      baseZIndex: Z_INDEX.panel,
      maxZIndex: Z_INDEX.overlay - 1,
    }),
    overlay: Object.freeze({
      baseZIndex: Z_INDEX.overlay,
      maxZIndex: Z_INDEX.modal - 1,
    }),
    modal: Object.freeze({
      baseZIndex: Z_INDEX.modal,
      maxZIndex: Z_INDEX.critical - 1,
    }),
    critical: Object.freeze({
      baseZIndex: Z_INDEX.critical,
      maxZIndex: NETSUITE_MENU_SAFE_Z_INDEX_MAX,
    }),
  });

export interface OverlayLayerOptions {
  /**
   * Zero-based position within the semantic layer's bounded range.
   * It cannot cross into the next layer.
   */
  readonly depth?: number;
}

export interface OverlayLayerResolution {
  readonly layer: OverlayLayer;
  readonly depth: number;
  readonly zIndex: number;
  /** React-compatible style without importing React. */
  readonly style: Readonly<{ zIndex: number }>;
  /** Safe declaration for CSS templates or element.style.cssText. */
  readonly cssText: string;
}

function layerBand(layer: OverlayLayer): OverlayLayerBand {
  if (!Object.prototype.hasOwnProperty.call(OVERLAY_LAYER_BANDS, layer)) {
    throw new Error(`Unknown overlay layer: ${String(layer)}`);
  }
  return OVERLAY_LAYER_BANDS[layer];
}

function normalDepth(
  band: OverlayLayerBand,
  requestedDepth: number | undefined,
): number {
  const depth = requestedDepth ?? 0;
  const maxDepth = band.maxZIndex - band.baseZIndex;
  if (!Number.isInteger(depth) || depth < 0 || depth > maxDepth) {
    throw new Error(`Overlay depth must be an integer between 0 and ${maxDepth}.`);
  }
  return depth;
}

/** Resolve a semantic layer to a menu-safe numeric value and portable styles. */
export function resolveOverlayLayer(
  layer: OverlayLayer,
  options: OverlayLayerOptions = {},
): OverlayLayerResolution {
  const band = layerBand(layer);
  const depth = normalDepth(band, options.depth);
  const zIndex = band.baseZIndex + depth;
  const style = Object.freeze({ zIndex });
  const resolution: OverlayLayerResolution = {
    layer,
    depth,
    zIndex,
    style,
    cssText: `z-index: ${zIndex};`,
  };
  return Object.freeze(resolution);
}

/** React-compatible helper: `<aside style={overlayLayerStyle('panel')}>`. */
export function overlayLayerStyle(
  layer: OverlayLayer,
  options: OverlayLayerOptions = {},
): Readonly<{ zIndex: number }> {
  return resolveOverlayLayer(layer, options).style;
}

/** CSS-template helper: `.panel { ${overlayLayerCss('panel')} }`. */
export function overlayLayerCss(
  layer: OverlayLayer,
  options: OverlayLayerOptions = {},
): string {
  return resolveOverlayLayer(layer, options).cssText;
}

interface ManagedElementBaseline {
  readonly zIndex: string;
  readonly layerAttribute: string | null;
  readonly depthAttribute: string | null;
}

interface ManagedElementAssignment {
  readonly id: number;
  readonly resolution: OverlayLayerResolution;
}

interface ManagedElementState {
  readonly baseline: ManagedElementBaseline;
  readonly assignments: ManagedElementAssignment[];
}

const managedElements = new WeakMap<HTMLElement, ManagedElementState>();
let nextAssignmentId = 1;

const LAYER_ATTRIBUTE = 'data-nsp-overlay-layer';
const DEPTH_ATTRIBUTE = 'data-nsp-overlay-depth';

function restoreAttribute(
  element: HTMLElement,
  name: string,
  value: string | null,
): void {
  if (value === null) {
    element.removeAttribute(name);
  } else {
    element.setAttribute(name, value);
  }
}

function renderManagedElement(
  element: HTMLElement,
  state: ManagedElementState,
): void {
  const assignment = state.assignments.at(-1);
  if (!assignment) {
    element.style.zIndex = state.baseline.zIndex;
    restoreAttribute(element, LAYER_ATTRIBUTE, state.baseline.layerAttribute);
    restoreAttribute(element, DEPTH_ATTRIBUTE, state.baseline.depthAttribute);
    return;
  }

  const { resolution } = assignment;
  element.style.zIndex = String(resolution.zIndex);
  element.setAttribute(LAYER_ATTRIBUTE, resolution.layer);
  element.setAttribute(DEPTH_ATTRIBUTE, String(resolution.depth));
}

/**
 * Applies a managed layer to a DOM element and returns an idempotent disposer.
 *
 * Multiple owners may safely bind the same element. Disposing them in any
 * order reveals the most recent remaining assignment, then restores the exact
 * pre-manager inline style and diagnostic attributes.
 */
export function applyOverlayLayer(
  element: HTMLElement,
  layer: OverlayLayer,
  options: OverlayLayerOptions = {},
): () => void {
  const resolution = resolveOverlayLayer(layer, options);
  let state = managedElements.get(element);
  if (!state) {
    state = {
      baseline: {
        zIndex: element.style.zIndex,
        layerAttribute: element.getAttribute(LAYER_ATTRIBUTE),
        depthAttribute: element.getAttribute(DEPTH_ATTRIBUTE),
      },
      assignments: [],
    };
    managedElements.set(element, state);
  }

  const assignment: ManagedElementAssignment = {
    id: nextAssignmentId,
    resolution,
  };
  nextAssignmentId += 1;
  state.assignments.push(assignment);
  renderManagedElement(element, state);

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;

    const currentState = managedElements.get(element);
    if (!currentState) return;
    const index = currentState.assignments.findIndex(
      (candidate) => candidate.id === assignment.id,
    );
    if (index >= 0) currentState.assignments.splice(index, 1);
    renderManagedElement(element, currentState);
    if (currentState.assignments.length === 0) {
      managedElements.delete(element);
    }
  };
}

export const OVERLAY_LANE = {
  topStart: 'top-start',
  topEnd: 'top-end',
  bottomStart: 'bottom-start',
  bottomCenter: 'bottom-center',
  bottomEnd: 'bottom-end',
  free: 'free',
} as const;

export type OverlayLane =
  (typeof OVERLAY_LANE)[keyof typeof OVERLAY_LANE];

export const OVERLAY_TOP_LAYER = {
  manualPopover: 'manual-popover',
} as const;

export type OverlayTopLayer =
  (typeof OVERLAY_TOP_LAYER)[keyof typeof OVERLAY_TOP_LAYER];

type FixedOverlayLane = Exclude<OverlayLane, 'free'>;

export interface OverlayClaimOptions {
  readonly document: Document;
  readonly owner: string;
  readonly slot: string;
  readonly layer: OverlayLayer;
  readonly depth?: number;
  readonly lane?: OverlayLane;
  readonly topLayer?: OverlayTopLayer;
  /** Opt in a floating surface with a verified native flex-label collision.
   * Modals participate automatically; this does not make another surface modal. */
  readonly containNativeLabels?: boolean;
  readonly onRequestClose?: (event: KeyboardEvent) => void;
}

export interface OverlayLease {
  readonly owner: string;
  readonly slot: string;
  readonly layer: OverlayLayer;
  readonly lane: OverlayLane;
  readonly topLayer: OverlayTopLayer | null;
  readonly zIndex: number;
  /** Manager-owned mount point. Append the feature UI here. */
  readonly host: HTMLDivElement;
  readonly released: boolean;
  /** Consume captured UI-dismissal ownership once in a Window-backed document. Never business-action authorization. */
  consumeEscape(event: KeyboardEvent): boolean;
  release(): void;
}

interface ModalAccessibilityBaseline {
  readonly inertAttribute: string | null;
  readonly ariaHiddenAttribute: string | null;
}

interface HostPositionBaseline {
  readonly position: string;
  readonly pointerEvents: string;
  readonly top: string;
  readonly right: string;
  readonly bottom: string;
  readonly left: string;
  readonly transform: string;
}

interface FocusTreeSnapshot {
  readonly element: Element;
  readonly document: Document;
  readonly root: Node;
}

interface FocusDocumentSnapshot {
  readonly document: Document;
  readonly root: HTMLElement;
  readonly window: Window | null;
  readonly url: string;
  readonly frame: Element | null;
  readonly frameTrees: readonly FocusTreeSnapshot[];
}

interface FocusTargetSnapshot {
  readonly element: Element;
  readonly trees: readonly FocusTreeSnapshot[];
  readonly documents: readonly FocusDocumentSnapshot[];
}

interface PortalClaimEntry {
  readonly owner: string;
  readonly slot: string;
  readonly layer: OverlayLayer;
  readonly lane: OverlayLane;
  readonly depth: number;
  readonly resolution: OverlayLayerResolution;
  readonly host: HTMLDivElement;
  readonly disposeLayer: () => void;
  readonly disposePosition: () => void;
  readonly sequence: number;
  readonly onRequestClose?: (event: KeyboardEvent) => void;
  readonly topLayer: OverlayTopLayer | null;
  readonly containNativeLabels: boolean;
  disposeTopLayer: () => void;
  references: number;
  modalAccessibilityBaseline?: ModalAccessibilityBaseline;
  modalFocusSnapshot?: FocusTargetSnapshot | null;
  lastFocusSnapshot?: FocusTargetSnapshot | null;
}

interface LaneContainerEntry {
  readonly element: HTMLDivElement;
  readonly disposeLayer: () => void;
}

interface OverlayPortalState {
  readonly document: Document;
  readonly root: HTMLDivElement;
  readonly claimsByOwner: Map<string, Map<string, PortalClaimEntry>>;
  readonly laneContainers: Map<string, LaneContainerEntry>;
  readonly keydownListener: (event: KeyboardEvent) => void;
  readonly escapeCaptureTarget: EventTarget;
  readonly escapeCaptureListener: EventListener;
  claimCount: number;
  nextSequence: number;
  modalSessionActive: boolean;
  modalFocusReturnSnapshot: FocusTargetSnapshot | null;
  releaseNativeLabelLayers?: () => void;
  disposed: boolean;
}

const PORTAL_ATTRIBUTE = 'data-nsp-overlay-portal';
const PORTAL_CEILING_ATTRIBUTE = 'data-nsp-overlay-ceiling';
const OWNER_ATTRIBUTE = 'data-nsp-overlay-owner';
const SLOT_ATTRIBUTE = 'data-nsp-overlay-slot';
const LANE_ATTRIBUTE = 'data-nsp-overlay-lane';
const portalStates = new WeakMap<Document, OverlayPortalState>();
const disposedOverlayDocuments = new WeakSet<Document>();

interface EscapeOwnerSnapshot {
  readonly state: OverlayPortalState;
  readonly owner: PortalClaimEntry | null;
  consumed: boolean;
}

// Event identity survives release/recreation of the document's portal state.
// A null or released owner cannot hand this same event to a later claim.
const escapeOwners = new WeakMap<KeyboardEvent, EscapeOwnerSnapshot>();

function liveEscapeClaim(state: OverlayPortalState, entry: PortalClaimEntry): boolean {
  return !state.disposed && entry.references > 0 && entry.host.isConnected
    && entry.host.ownerDocument === state.document
    && findClaim(state, entry.owner, entry.slot) === entry;
}

function selectEscapeOwner(state: OverlayPortalState): PortalClaimEntry | null {
  const connected = allClaims(state).filter(entry => liveEscapeClaim(state, entry));
  const modals = connected.filter(entry => entry.layer === OVERLAY_LAYER.modal);
  // Preserve the existing semantic modal barrier, even with focus outside or no close callback.
  // Manual native top-layer precedence applies among nonmodal dismissible claims only.
  const candidates = modals.length > 0 ? modals : connected.filter(entry => typeof entry.onRequestClose === 'function');
  let top: PortalClaimEntry | null = null;
  for (const entry of candidates) {
    const nativeTop = modals.length === 0 && entry.topLayer === OVERLAY_TOP_LAYER.manualPopover;
    const previousNativeTop = modals.length === 0 && top?.topLayer === OVERLAY_TOP_LAYER.manualPopover;
    if (!top || (nativeTop && !previousNativeTop)
      || (nativeTop && previousNativeTop && entry.sequence > top.sequence)
      || (!nativeTop && !previousNativeTop && (entry.resolution.zIndex > top.resolution.zIndex
        || (entry.resolution.zIndex === top.resolution.zIndex && entry.sequence > top.sequence)))) top = entry;
  }
  return top;
}

function captureEscapeOwner(state: OverlayPortalState, event: KeyboardEvent): void {
  if (event.type !== 'keydown' || event.key !== 'Escape' || event.eventPhase === 0
    || escapeOwners.has(event) || !event.composedPath().includes(state.document)) return;
  escapeOwners.set(event, { state, owner: selectEscapeOwner(state), consumed: false });
}

function consumeClaimEscape(state: OverlayPortalState, entry: PortalClaimEntry, event: KeyboardEvent): boolean {
  if (!state.document.defaultView || event.defaultPrevented || event.type !== 'keydown' || event.key !== 'Escape'
    || event.eventPhase === 0 || !event.composedPath().includes(state.document)) return false;
  const snapshot = escapeOwners.get(event);
  if (!snapshot || snapshot.state !== state || snapshot.owner !== entry
    || snapshot.consumed || !liveEscapeClaim(state, entry)) return false;
  if (entry.layer === OVERLAY_LAYER.modal && !eventBelongsToModal(state, entry, event)) return false;
  snapshot.consumed = true;
  return true;
}

function claimIdentity(value: string, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${label} must be a string.`);
  }
  const normalized = value.trim();
  if (normalized.length === 0 || normalized.length > 256) {
    throw new Error(`${label} must contain between 1 and 256 characters.`);
  }
  return normalized;
}

function normalizeLane(value: OverlayLane | undefined): OverlayLane {
  const lane = value ?? OVERLAY_LANE.free;
  if (!Object.values(OVERLAY_LANE).includes(lane)) {
    throw new Error(`Unknown overlay lane: ${String(lane)}`);
  }
  return lane;
}

function normalizeTopLayer(value: OverlayTopLayer | undefined): OverlayTopLayer | null {
  if (value === undefined) return null;
  if (!Object.values(OVERLAY_TOP_LAYER).includes(value)) {
    throw new Error(`Unknown overlay top-layer mode: ${String(value)}`);
  }
  return value;
}

function activateManualPopoverTopLayer(host: HTMLDivElement): () => void {
  if (typeof host.showPopover !== 'function' || typeof host.hidePopover !== 'function') {
    throw new Error('Manual popover top layer is unavailable.');
  }
  const baseline = {
    popover: host.getAttribute('popover'),
    margin: host.style.margin,
    padding: host.style.padding,
    border: host.style.border,
    background: host.style.background,
    inset: host.style.inset,
    overflow: host.style.overflow,
  };
  host.setAttribute('popover', 'manual');
  host.setAttribute('data-nsp-overlay-top-layer', OVERLAY_TOP_LAYER.manualPopover);
  host.style.margin = '0';
  host.style.padding = '0';
  host.style.border = '0';
  host.style.background = 'transparent';
  host.style.inset = 'auto';
  host.style.overflow = 'visible';
  try {
    host.showPopover();
  } catch (error) {
    restoreAttribute(host, 'popover', baseline.popover);
    host.removeAttribute('data-nsp-overlay-top-layer');
    host.style.margin = baseline.margin;
    host.style.padding = baseline.padding;
    host.style.border = baseline.border;
    host.style.background = baseline.background;
    host.style.inset = baseline.inset;
    host.style.overflow = baseline.overflow;
    throw error;
  }

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    try { host.hidePopover(); } catch { /* Already closed or detached. */ }
    restoreAttribute(host, 'popover', baseline.popover);
    host.removeAttribute('data-nsp-overlay-top-layer');
    host.style.margin = baseline.margin;
    host.style.padding = baseline.padding;
    host.style.border = baseline.border;
    host.style.background = baseline.background;
    host.style.inset = baseline.inset;
    host.style.overflow = baseline.overflow;
  };
}

function deepActiveElement(root: Document | ShadowRoot): Element | null {
  const activeElement = root.activeElement;
  if (!activeElement) return null;
  const shadowRoot = activeElement.shadowRoot;
  if (!shadowRoot) return activeElement;
  return deepActiveElement(shadowRoot) ?? activeElement;
}

function captureFocusTrees(element: Element): FocusTreeSnapshot[] | null {
  const trees: FocusTreeSnapshot[] = [];
  const visited = new Set<Element>();
  let current = element;
  while (!visited.has(current)) {
    visited.add(current);
    if (!current.isConnected) return null;
    const root = current.getRootNode();
    trees.push({ element: current, document: current.ownerDocument, root });
    if (root === current.ownerDocument) return trees;
    const host = (root as ShadowRoot).host;
    if (!host) return null;
    current = host;
  }
  return null;
}

function focusDocumentUrl(document: Document): string {
  return document.location?.href ?? document.URL;
}

function captureFocusTarget(element: Element | null): FocusTargetSnapshot | null {
  if (!element) return null;
  try {
    const trees = captureFocusTrees(element);
    if (!trees) return null;
    const documents: FocusDocumentSnapshot[] = [];
    const visited = new Set<Document>();
    let document = element.ownerDocument;
    while (!visited.has(document)) {
      visited.add(document);
      const root = document.documentElement;
      const window = document.defaultView;
      if (!root || (window && window.document !== document)) return null;
      const frame = window?.frameElement ?? null;
      const frameTrees = frame ? captureFocusTrees(frame) : [];
      if (!frameTrees || (frame && (!('contentDocument' in frame)
        || frame.contentDocument !== document))) return null;
      documents.push({ document, root, window, url: focusDocumentUrl(document), frame, frameTrees });
      if (!frame) return { element, trees, documents };
      document = frame.ownerDocument;
    }
  } catch { /* Inaccessible ownership cannot restore an old focus target. */ }
  return null;
}

function focusTargetIsCurrent(snapshot: FocusTargetSnapshot | null | undefined): snapshot is FocusTargetSnapshot {
  if (!snapshot) return false;
  try {
    const treesAreCurrent = (trees: readonly FocusTreeSnapshot[]): boolean => trees.every(
      ({ element, document, root }) => element.isConnected
        && element.ownerDocument === document && element.getRootNode() === root,
    );
    return treesAreCurrent(snapshot.trees) && snapshot.documents.every(
      ({ document, root, window, url, frame, frameTrees }) =>
        document.documentElement === root && document.defaultView === window
        && (!window || window.document === document)
        && focusDocumentUrl(document) === url && (window?.frameElement ?? null) === frame
        && (!frame || (treesAreCurrent(frameTrees) && 'contentDocument' in frame
          && frame.contentDocument === document)),
    );
  } catch { return false; }
}

function isComposedWithin(host: Element, candidate: Element): boolean {
  let current: Node | null = candidate;
  while (current) {
    if (current === host) return true;
    if (current.parentNode) {
      current = current.parentNode;
      continue;
    }
    const root = current.getRootNode();
    current = (root as ShadowRoot).host ?? null;
  }
  return false;
}

function eventBelongsToModal(
  state: OverlayPortalState,
  modal: PortalClaimEntry,
  event: KeyboardEvent,
): boolean {
  if (event.composedPath().includes(modal.host)) return true;
  const activeElement = deepActiveElement(state.document);
  return !!activeElement && isComposedWithin(modal.host, activeElement);
}

function handlePortalKeydown(
  state: OverlayPortalState,
  event: KeyboardEvent,
): void {
  if (event.key !== 'Escape') return;
  if (!state.document.defaultView) captureEscapeOwner(state, event);
  const modal = topModal(state);
  if (!modal?.onRequestClose) return;
  const snapshot = escapeOwners.get(event);
  if (!snapshot || snapshot.state !== state || snapshot.owner !== modal
    || snapshot.consumed || !liveEscapeClaim(state, modal)) return;
  if (!eventBelongsToModal(state, modal, event)) return;
  snapshot.consumed = true;
  event.preventDefault();
  event.stopPropagation();
  modal.onRequestClose(event);
}

function removeStaleDirectPortals(documentElement: HTMLElement): number {
  let removed = 0;
  for (const child of Array.from(documentElement.children)) {
    if (child.getAttribute(PORTAL_ATTRIBUTE) !== '1') continue;
    child.remove();
    removed += 1;
  }
  return removed;
}

/**
 * Removes portals left by an older content-script runtime without creating a
 * replacement. A live portal owned by this runtime is deliberately preserved.
 *
 * Call this once, synchronously, when a content script starts. It is not a
 * navigation/reconciliation primitive: active leases rely on their live
 * portal state remaining intact.
 */
export function prepareOverlayRuntime(document: Document): number {
  if (disposedOverlayDocuments.has(document)) return 0;
  if (portalStates.has(document)) return 0;
  const documentElement = document.documentElement;
  if (!documentElement) return 0;
  return removeStaleDirectPortals(documentElement);
}

function createPortalState(document: Document): OverlayPortalState {
  if (disposedOverlayDocuments.has(document)) {
    throw new Error('Overlay runtime has been disposed.');
  }
  const documentElement = document.documentElement;
  if (!documentElement) {
    throw new Error('Overlay claims require a Document with a documentElement.');
  }

  prepareOverlayRuntime(document);
  const root = document.createElement('div');
  root.setAttribute(PORTAL_ATTRIBUTE, '1');
  root.setAttribute(
    PORTAL_CEILING_ATTRIBUTE,
    String(NETSUITE_MENU_SAFE_Z_INDEX_MAX),
  );
  root.style.display = 'contents';
  documentElement.append(root);

  let state: OverlayPortalState;
  const keydownListener = (event: KeyboardEvent) => {
    handlePortalKeydown(state, event);
  };
  // Window capture precedes Document feature handlers regardless of their registration order.
  // Windowless documents retain a Document fallback; Stock's owning-window guard is stricter.
  const escapeCaptureTarget: EventTarget = document.defaultView ?? document;
  const escapeCaptureListener: EventListener = event => captureEscapeOwner(state, event as KeyboardEvent);
  state = {
    document,
    root,
    claimsByOwner: new Map(),
    laneContainers: new Map(),
    keydownListener,
    escapeCaptureTarget,
    escapeCaptureListener,
    claimCount: 0,
    nextSequence: 1,
    modalSessionActive: false,
    modalFocusReturnSnapshot: null,
    disposed: false,
  };
  escapeCaptureTarget.addEventListener('keydown', escapeCaptureListener, true);
  document.addEventListener('keydown', keydownListener, true);
  portalStates.set(document, state);
  return state;
}

function portalState(document: Document): OverlayPortalState {
  const existing = portalStates.get(document);
  if (!existing || existing.disposed) return createPortalState(document);

  if (existing.root.parentElement !== document.documentElement) {
    document.documentElement.append(existing.root);
  }
  return existing;
}

function findClaim(
  state: OverlayPortalState,
  owner: string,
  slot: string,
): PortalClaimEntry | undefined {
  return state.claimsByOwner.get(owner)?.get(slot);
}

function addClaim(
  state: OverlayPortalState,
  entry: PortalClaimEntry,
): void {
  let ownerClaims = state.claimsByOwner.get(entry.owner);
  if (!ownerClaims) {
    ownerClaims = new Map();
    state.claimsByOwner.set(entry.owner, ownerClaims);
  }
  ownerClaims.set(entry.slot, entry);
  state.claimCount += 1;
}

function removeClaim(
  state: OverlayPortalState,
  entry: PortalClaimEntry,
): void {
  const ownerClaims = state.claimsByOwner.get(entry.owner);
  if (!ownerClaims?.delete(entry.slot)) return;
  if (ownerClaims.size === 0) state.claimsByOwner.delete(entry.owner);
  state.claimCount -= 1;
}

function allClaims(state: OverlayPortalState): PortalClaimEntry[] {
  const claims: PortalClaimEntry[] = [];
  for (const ownerClaims of state.claimsByOwner.values()) {
    claims.push(...ownerClaims.values());
  }
  return claims;
}

function topModal(state: OverlayPortalState): PortalClaimEntry | undefined {
  let top: PortalClaimEntry | undefined;
  for (const entry of allClaims(state)) {
    if (entry.layer !== OVERLAY_LAYER.modal) continue;
    if (
      !top ||
      entry.resolution.zIndex > top.resolution.zIndex ||
      (entry.resolution.zIndex === top.resolution.zIndex &&
        entry.sequence > top.sequence)
    ) {
      top = entry;
    }
  }
  return top;
}

function suppressModal(entry: PortalClaimEntry): void {
  const activeElement = deepActiveElement(entry.host.ownerDocument);
  if (activeElement && isComposedWithin(entry.host, activeElement)) {
    entry.lastFocusSnapshot = captureFocusTarget(activeElement);
  }
  if (!entry.modalAccessibilityBaseline) {
    entry.modalAccessibilityBaseline = {
      inertAttribute: entry.host.getAttribute('inert'),
      ariaHiddenAttribute: entry.host.getAttribute('aria-hidden'),
    };
  }
  entry.host.setAttribute('inert', '');
  entry.host.setAttribute('aria-hidden', 'true');
}

function restoreModal(entry: PortalClaimEntry): void {
  const baseline = entry.modalAccessibilityBaseline;
  if (!baseline) return;
  restoreAttribute(entry.host, 'inert', baseline.inertAttribute);
  restoreAttribute(
    entry.host,
    'aria-hidden',
    baseline.ariaHiddenAttribute,
  );
  delete entry.modalAccessibilityBaseline;
}

function arbitrateModals(state: OverlayPortalState): void {
  const highest = topModal(state);
  for (const modal of allClaims(state)) {
    if (modal.layer !== OVERLAY_LAYER.modal) continue;
    if (modal === highest) {
      restoreModal(modal);
    } else {
      suppressModal(modal);
    }
  }
}

function focusElement(snapshot: FocusTargetSnapshot | null | undefined): boolean {
  if (!focusTargetIsCurrent(snapshot)) return false;
  const { element } = snapshot;
  const focus = (element as HTMLElement).focus;
  if (typeof focus !== 'function') return false;
  try {
    focus.call(element, { preventScroll: true });
  } catch {
    if (!focusTargetIsCurrent(snapshot)) return false;
    try { focus.call(element); } catch { return false; }
  }
  return focusTargetIsCurrent(snapshot) && deepActiveElement(element.ownerDocument) === element;
}

function focusModal(entry: PortalClaimEntry): void {
  if (!focusTargetIsCurrent(entry.modalFocusSnapshot)) return;
  const remembered = entry.lastFocusSnapshot;
  if (
    remembered &&
    isComposedWithin(entry.host, remembered.element) &&
    focusElement(remembered)
  ) {
    return;
  }
  focusElement(entry.modalFocusSnapshot);
}

function beginModalSession(state: OverlayPortalState): void {
  if (state.modalSessionActive) return;
  const returnTarget = captureFocusTarget(deepActiveElement(state.document));
  state.modalSessionActive = true;
  state.modalFocusReturnSnapshot = returnTarget;
}

function finishModalSession(state: OverlayPortalState): void {
  if (!state.modalSessionActive) return;
  const returnTarget = state.modalFocusReturnSnapshot;
  state.modalSessionActive = false;
  state.modalFocusReturnSnapshot = null;
  focusElement(returnTarget);
}

function finishNativeLabelSession(state: OverlayPortalState): void {
  const release = state.releaseNativeLabelLayers;
  state.releaseNativeLabelLayers = undefined;
  release?.();
}

function laneContainerKey(
  lane: FixedOverlayLane,
  resolution: OverlayLayerResolution,
): string {
  return `${lane}:${resolution.layer}:${resolution.depth}`;
}

function laneContainer(
  state: OverlayPortalState,
  lane: FixedOverlayLane,
  resolution: OverlayLayerResolution,
): HTMLDivElement {
  const key = laneContainerKey(lane, resolution);
  const existing = state.laneContainers.get(key);
  if (existing) return existing.element;

  const container = state.document.createElement('div');
  container.setAttribute(LANE_ATTRIBUTE, lane);
  container.style.position = 'fixed';
  container.style.display = 'flex';
  container.style.flexDirection = lane.startsWith('bottom-')
    ? 'column-reverse'
    : 'column';
  container.style.gap = '8px';
  container.style.pointerEvents = 'none';
  container.style.maxWidth = 'calc(100% - 32px)';
  container.style.maxHeight = 'calc(100% - 32px)';

  if (lane.startsWith('top-')) container.style.top = '16px';
  if (lane.startsWith('bottom-')) container.style.bottom = '16px';
  if (lane.endsWith('-start')) {
    container.style.left = '16px';
    container.style.alignItems = 'flex-start';
  } else if (lane.endsWith('-end')) {
    container.style.right = '16px';
    container.style.alignItems = 'flex-end';
  } else {
    container.style.left = '50%';
    container.style.transform = 'translateX(-50%)';
    container.style.alignItems = 'center';
  }

  const disposeLayer = applyOverlayLayer(
    container,
    resolution.layer,
    { depth: resolution.depth },
  );
  state.laneContainers.set(key, { element: container, disposeLayer });
  state.root.append(container);
  return container;
}

function applyHostPosition(
  host: HTMLDivElement,
  lane: OverlayLane,
): () => void {
  const baseline: HostPositionBaseline = {
    position: host.style.position,
    pointerEvents: host.style.pointerEvents,
    top: host.style.top,
    right: host.style.right,
    bottom: host.style.bottom,
    left: host.style.left,
    transform: host.style.transform,
  };
  host.style.position = lane === OVERLAY_LANE.free ? 'fixed' : 'relative';
  host.style.pointerEvents = 'auto';
  host.style.top = '';
  host.style.right = '';
  host.style.bottom = '';
  host.style.left = '';
  host.style.transform = '';

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    host.style.position = baseline.position;
    host.style.pointerEvents = baseline.pointerEvents;
    host.style.top = baseline.top;
    host.style.right = baseline.right;
    host.style.bottom = baseline.bottom;
    host.style.left = baseline.left;
    host.style.transform = baseline.transform;
  };
}

function appendClaimHost(
  state: OverlayPortalState,
  entry: PortalClaimEntry,
): void {
  if (entry.lane === OVERLAY_LANE.free) {
    state.root.append(entry.host);
  } else {
    laneContainer(state, entry.lane, entry.resolution).append(entry.host);
  }
}

function removeEmptyLaneContainer(
  state: OverlayPortalState,
  entry: PortalClaimEntry,
): void {
  if (entry.lane === OVERLAY_LANE.free) return;
  const key = laneContainerKey(entry.lane, entry.resolution);
  const container = state.laneContainers.get(key);
  if (!container || container.element.childElementCount > 0) return;
  container.disposeLayer();
  container.element.remove();
  state.laneContainers.delete(key);
}

function releaseClaimReference(
  state: OverlayPortalState,
  entry: PortalClaimEntry,
): void {
  if (state.disposed || entry.references <= 0) return;
  entry.references -= 1;
  if (entry.references > 0) return;

  const wasTopModal = topModal(state) === entry;
  restoreModal(entry);
  removeClaim(state, entry);
  entry.disposeTopLayer();
  entry.disposeLayer();
  entry.disposePosition();
  entry.host.remove();
  removeEmptyLaneContainer(state, entry);
  arbitrateModals(state);

  try {
    if (entry.containNativeLabels && !allClaims(state).some(claim => claim.containNativeLabels)) {
      finishNativeLabelSession(state);
    }
  } finally {
    if (entry.layer === OVERLAY_LAYER.modal && wasTopModal) {
      const nextModal = topModal(state);
      if (nextModal) {
        focusModal(nextModal);
      } else {
        finishModalSession(state);
      }
    }

    if (state.claimCount === 0) {
      state.escapeCaptureTarget.removeEventListener('keydown', state.escapeCaptureListener, true);
      state.document.removeEventListener(
        'keydown',
        state.keydownListener,
        true,
      );
      state.root.remove();
      portalStates.delete(state.document);
    }
  }
}

/**
 * Synchronously tears down every overlay owned by the current content-script
 * runtime. Existing leases become inert so late asynchronous cleanup cannot
 * mutate the next runtime or move focus a second time.
 *
 * This is terminal cleanup for content-script invalidation only. Normal
 * feature reconciliation must release its own leases instead.
 */
export function disposeOverlayRuntime(document: Document): boolean {
  const state = portalStates.get(document);
  if (!state) {
    const documentElement = document.documentElement;
    const removed = documentElement
      ? removeStaleDirectPortals(documentElement)
      : 0;
    disposedOverlayDocuments.add(document);
    return removed > 0;
  }
  if (state.disposed) return false;

  state.disposed = true;
  disposedOverlayDocuments.add(document);
  state.escapeCaptureTarget.removeEventListener('keydown', state.escapeCaptureListener, true);
  state.document.removeEventListener(
    'keydown',
    state.keydownListener,
    true,
  );

  for (const entry of allClaims(state)) {
    restoreModal(entry);
    entry.references = 0;
    entry.disposeTopLayer();
    entry.disposeLayer();
    entry.disposePosition();
    entry.host.remove();
  }
  state.claimsByOwner.clear();
  state.claimCount = 0;

  for (const container of state.laneContainers.values()) {
    container.disposeLayer();
    container.element.remove();
  }
  state.laneContainers.clear();
  state.root.remove();
  portalStates.delete(document);
  try { finishNativeLabelSession(state); } finally { finishModalSession(state); }
  return true;
}

function createLease(
  state: OverlayPortalState,
  entry: PortalClaimEntry,
): OverlayLease {
  let released = false;
  const lease: OverlayLease = {
    owner: entry.owner,
    slot: entry.slot,
    layer: entry.layer,
    lane: entry.lane,
    topLayer: entry.topLayer,
    zIndex: entry.resolution.zIndex,
    host: entry.host,
    get released() {
      return released;
    },
    consumeEscape(event) {
      return !released && consumeClaimEscape(state, entry, event);
    },
    release() {
      if (released) return;
      released = true;
      releaseClaimReference(state, entry);
    },
  };
  return Object.freeze(lease);
}

function createDisposedLease(
  document: Document,
  owner: string,
  slot: string,
  layer: OverlayLayer,
  lane: OverlayLane,
  topLayer: OverlayTopLayer | null,
  zIndex: number,
): OverlayLease {
  const host = document.createElement('div');
  host.setAttribute(OWNER_ATTRIBUTE, owner);
  host.setAttribute(SLOT_ATTRIBUTE, slot);
  host.setAttribute(LANE_ATTRIBUTE, lane);
  const lease: OverlayLease = {
    owner,
    slot,
    layer,
    lane,
    topLayer,
    zIndex,
    host,
    get released() {
      return true;
    },
    consumeEscape() {
      return false;
    },
    release() {
      // An invalidated content-script realm must remain unable to remount.
    },
  };
  return Object.freeze(lease);
}

/**
 * Claims a deduplicated owner/slot mount point in the document-wide portal.
 *
 * The singleton portal is a neutral display-only anchor. Free hosts and fixed
 * lane containers carry the resolved external stacking level, always within the
 * NetSuite-menu-safe ceiling. Claims with the same owner/slot share one host
 * through reference-counted leases. Modal claims are centrally arbitrated:
 * only the visually highest modal stays interactive and exposed to assistive
 * technology. Fixed lanes share flex/gap containers and never exceed the safe
 * ceiling.
 */
export function claimOverlay(options: OverlayClaimOptions): OverlayLease {
  if (!options.document?.documentElement) {
    throw new Error('Overlay claims require a Document with a documentElement.');
  }
  const owner = claimIdentity(options.owner, 'Overlay owner');
  const slot = claimIdentity(options.slot, 'Overlay slot');
  const lane = normalizeLane(options.lane);
  const topLayer = normalizeTopLayer(options.topLayer);
  const containNativeLabels = options.layer === OVERLAY_LAYER.modal || options.containNativeLabels === true;
  if (topLayer && lane !== OVERLAY_LANE.free) {
    throw new Error('Top-layer overlays require the free lane.');
  }
  const resolution = resolveOverlayLayer(options.layer, {
    depth: options.depth,
  });
  if (disposedOverlayDocuments.has(options.document)) {
    return createDisposedLease(
      options.document,
      owner,
      slot,
      options.layer,
      lane,
      topLayer,
      resolution.zIndex,
    );
  }
  const state = portalState(options.document);
  const existing = findClaim(state, owner, slot);

  if (existing) {
    if (
      existing.layer !== options.layer ||
      existing.depth !== resolution.depth ||
      existing.lane !== lane ||
      existing.topLayer !== topLayer ||
      existing.containNativeLabels !== containNativeLabels ||
      existing.onRequestClose !== options.onRequestClose
    ) {
      throw new Error(
        `Overlay claim ${owner}/${slot} already exists with a different contract.`,
      );
    }
    // SPA navigation and NetSuite partial page refreshes can replace the
    // document subtree without giving a content script a final teardown.  A
    // retained claim must never hand back a detached host on the next mount.
    if (!existing.host.isConnected) appendClaimHost(state, existing);
    existing.references += 1;
    return createLease(state, existing);
  }

  if (options.layer === OVERLAY_LAYER.modal) beginModalSession(state);
  const host = options.document.createElement('div');
  host.setAttribute(OWNER_ATTRIBUTE, owner);
  host.setAttribute(SLOT_ATTRIBUTE, slot);
  host.setAttribute(LANE_ATTRIBUTE, lane);
  if (options.layer === OVERLAY_LAYER.modal) host.tabIndex = -1;
  const disposePosition = applyHostPosition(host, lane);
  const disposeLayer = applyOverlayLayer(
    host,
    options.layer,
    { depth: resolution.depth },
  );
  const entry: PortalClaimEntry = {
    owner,
    slot,
    layer: options.layer,
    lane,
    depth: resolution.depth,
    resolution,
    host,
    disposeLayer,
    disposePosition,
    sequence: state.nextSequence,
    onRequestClose: options.onRequestClose,
    topLayer,
    containNativeLabels,
    disposeTopLayer: () => undefined,
    references: 1,
  };
  state.nextSequence += 1;
  addClaim(state, entry);
  appendClaimHost(state, entry);
  if (entry.layer === OVERLAY_LAYER.modal) {
    entry.modalFocusSnapshot = captureFocusTarget(host);
  }
  try {
    if (containNativeLabels && !state.releaseNativeLabelLayers) {
      state.releaseNativeLabelLayers = containNativeLabelsDuringOverlay(state.document);
    }
    if (topLayer === OVERLAY_TOP_LAYER.manualPopover) {
      entry.disposeTopLayer = activateManualPopoverTopLayer(host);
    }
  } catch (error) {
    releaseClaimReference(state, entry);
    throw error;
  }
  arbitrateModals(state);
  if (
    entry.layer === OVERLAY_LAYER.modal &&
    topModal(state) === entry
  ) {
    focusModal(entry);
  }
  return createLease(state, entry);
}
