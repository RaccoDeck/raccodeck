import { subscribeDomMutations } from '../observer/observer-bus';
import { createNativeStyleBridge, type NativeMarkerLease, type NativePropertyLease } from './native-style-bridge';
import { Z_INDEX } from './z-index';

const LABEL = '#main_form .uir-field-wrapper .uir-label-span > .uir-label-text';
const NATIVE_POPUP = 'dialog, [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="tooltip"], [popover], .uir-popup, .uir-tooltip, .uir-menu, .uir-dropdown';
const OWNED_ATTRIBUTES = ['data-nsp-overlay-owner', 'data-nsp-overlay-portal', 'data-nsp-injected', 'data-nsp-shadow-surface', 'data-nsp-placement-slot'];
const OWNED = OWNED_ATTRIBUTES.map(attribute => `[${attribute}]`).join(', ');
const MAX_LABELS = 2_000;
let sequence = 0;

/** Some native Redwood labels are static flex items with a page-wide high layer.
 * While an admitted floating surface is open, let those text items paint in normal flow.
 * Never raise our layer, hide text, contain a native popup, or restyle a control.
 * One document session owns the leases; native inline takeover wins. */
export function containNativeLabelsDuringOverlay(doc: Document): () => void {
  const root = doc.documentElement, body = doc.body, ownerWindow = doc.defaultView;
  if (!root || !body || !ownerWindow) return () => {};
  const bridge = createNativeStyleBridge({ document: doc, moduleId: 'overlay-native-label',
    // The marker exposes ownership; reversible inline property leases do the work.
    css: '[data-nsp-overlay-native-label] { }' });
  const layers = new Map<HTMLElement, { marker: NativeMarkerLease; property: NativePropertyLease }>();
  const ceded = new WeakSet<HTMLElement>();
  const owner = Symbol('overlay-native-label-layer');
  let stopped = false;
  let unsubscribe = () => {};

  const release = (label: HTMLElement) => {
    const lease = layers.get(label);
    layers.delete(label);
    if (lease) try { lease.property.release(); } finally { lease.marker.release(); }
  };
  const dispose = () => {
    if (stopped) return;
    stopped = true;
    try { unsubscribe(); } finally {
      try { bridge.destroy(); } finally { layers.clear(); }
    }
  };
  const eligible = (label: HTMLElement): boolean => {
    const parent = label.parentElement;
    if (!label.isConnected || label.ownerDocument !== doc || !label.matches(LABEL) || !parent
      || label.closest(`${OWNED}, ${NATIVE_POPUP}`) || label.querySelector(NATIVE_POPUP)) return false;
    const style = ownerWindow.getComputedStyle(label), parentStyle = ownerWindow.getComputedStyle(parent);
    return style.position === 'static' && style.display !== 'none'
      && (parentStyle.display === 'flex' || parentStyle.display === 'inline-flex');
  };
  const refresh = () => {
    if (stopped) return;
    if (doc.documentElement !== root || doc.body !== body || !root.isConnected) { dispose(); return; }
    const candidates = doc.querySelectorAll<HTMLElement>(LABEL);
    if (candidates.length > MAX_LABELS) { dispose(); return; }
    for (const [label, lease] of layers) {
      if (!eligible(label)) { release(label); continue; }
      if (lease.marker.released || label.getAttribute(bridge.marker) !== '' || !lease.property.update('auto', 'important')) {
        ceded.add(label); release(label);
      }
    }
    for (const label of candidates) {
      if (layers.has(label) || ceded.has(label) || !eligible(label)) continue;
      const layer = Number(ownerWindow.getComputedStyle(label).zIndex);
      if (!Number.isFinite(layer) || layer < Z_INDEX.overlay) continue;
      const marker = bridge.acquireMarker(label);
      if (!marker) { ceded.add(label); continue; }
      const property = bridge.acquireInlineProperty(label, 'z-index', { owner, value: 'auto', priority: 'important' });
      if (property) layers.set(label, { marker, property });
      else { marker.release(); ceded.add(label); }
    }
  };
  const guardedRefresh = () => {
    try { refresh(); } catch (error) {
      try { dispose(); } finally { throw error; }
    }
  };
  try {
    unsubscribe = subscribeDomMutations(`overlay-native-label:${++sequence}`, records => {
      // Ignore owned panel rendering unless an acquired label became owned too.
      if (records.every(record => {
        const target = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement;
        return Boolean(target?.closest(OWNED));
      }) && ![...layers.keys()].some(label => label.closest(OWNED))) return;
      guardedRefresh();
    }, doc, { attributeFilter: ['class', 'style', 'id', 'role', 'popover', bridge.marker, ...OWNED_ATTRIBUTES] });
    guardedRefresh();
  } catch (error) {
    try { dispose(); } finally { throw error; }
  }
  return dispose;
}
