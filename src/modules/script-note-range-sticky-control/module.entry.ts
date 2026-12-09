import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';

const HOST_ID = 'nsp-script-note-range-sticky-control';
let unsubscribeMutations: (() => void) | undefined;
let removeScrollListener: (() => void) | undefined;
let originalSelect: HTMLSelectElement | undefined;
let proxySelect: HTMLSelectElement | undefined;
let mountedWrapper: HTMLElement | undefined;
let stickyLease: OverlayLease | undefined;
let activeUrl: string | undefined;
let activeDocument: Document | undefined;

function isScriptRecordPage(urlLike: string): boolean {
  try {
    return new URL(urlLike).pathname.toLowerCase().endsWith('/app/common/scripting/scriptrecord.nl');
  } catch {
    return false;
  }
}

function findOriginalWrapper(root: ParentNode = document): HTMLElement | null {
  return (
    root.querySelector<HTMLElement>('#scriptnote_scriptnoterange_fs') ??
    root.querySelector<HTMLElement>('[data-field-name="scriptnoterange"]')
  );
}

function findOriginalSelect(wrapper: HTMLElement | null): HTMLSelectElement | undefined {
  return (
    wrapper?.querySelector<HTMLSelectElement>('select') ??
    wrapper?.ownerDocument.querySelector<HTMLSelectElement>('select[name="ScriptNote_RANGE"], select[name*="scriptnoterange"]') ??
    undefined
  );
}

function syncProxyFromOriginal(): void {
  if (!originalSelect || !proxySelect) return;
  proxySelect.value = originalSelect.value;
}

function syncOriginalFromProxy(): void {
  if (!originalSelect || !proxySelect) return;
  originalSelect.value = proxySelect.value;
  const EventConstructor = originalSelect.ownerDocument.defaultView?.Event ?? Event;
  originalSelect.dispatchEvent(new EventConstructor('input', { bubbles: true }));
  originalSelect.dispatchEvent(new EventConstructor('change', { bubbles: true }));
}

function updateVisibility(wrapper: HTMLElement, host: HTMLElement): void {
  host.style.display = wrapper.getBoundingClientRect().top < 0 ? 'flex' : 'none';
}

function buildHost(wrapper: HTMLElement): HTMLElement {
  const ownerDocument = wrapper.ownerDocument;
  const targetWindow = ownerDocument.defaultView ?? window;
  const host = ownerDocument.createElement('div');
  host.id = HOST_ID;
  host.style.alignItems = 'center';
  host.style.gap = '8px';
  host.style.padding = '8px 10px';
  host.style.border = '1px solid #cbd5e1';
  host.style.borderRadius = '6px';
  host.style.background = '#ffffff';
  host.style.boxShadow = '0 8px 24px rgba(15, 23, 42, 0.2)';
  host.style.font = '12px Segoe UI, Arial, sans-serif';
  host.style.display = 'none';

  const label = ownerDocument.createElement('span');
  label.textContent = 'Script note range';
  host.appendChild(label);

  originalSelect = findOriginalSelect(wrapper);
  if (originalSelect) {
    proxySelect = ownerDocument.createElement('select');
    for (const option of Array.from(originalSelect.options)) {
      proxySelect.appendChild(option.cloneNode(true));
    }
    proxySelect.value = originalSelect.value;
    proxySelect.addEventListener('change', syncOriginalFromProxy);
    originalSelect.addEventListener('change', syncProxyFromOriginal);
    host.appendChild(proxySelect);
  } else {
    const button = ownerDocument.createElement('button');
    button.type = 'button';
    button.textContent = 'Go to filter';
    button.addEventListener('click', () => wrapper.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    host.appendChild(button);
  }

  const onScroll = () => updateVisibility(wrapper, host);
  targetWindow.addEventListener('scroll', onScroll, { passive: true });
  removeScrollListener = () => targetWindow.removeEventListener('scroll', onScroll);
  updateVisibility(wrapper, host);
  return host;
}

function disposeStickyControl(): void {
  removeScrollListener?.();
  removeScrollListener = undefined;
  originalSelect?.removeEventListener('change', syncProxyFromOriginal);
  originalSelect = undefined;
  proxySelect = undefined;
  mountedWrapper = undefined;
  stickyLease?.release();
  stickyLease = undefined;
  activeDocument?.getElementById(HOST_ID)?.remove();
  activeDocument = undefined;
}

export function ensureScriptNoteRangeStickyControl(root: ParentNode = document, urlLike = location.href): boolean {
  if (!isScriptRecordPage(urlLike)) {
    disposeStickyControl();
    return false;
  }
  const wrapper = findOriginalWrapper(root);
  if (!wrapper) {
    disposeStickyControl();
    return false;
  }

  const existing = root.querySelector<HTMLElement>(`#${HOST_ID}`);
  if (
    existing &&
    mountedWrapper === wrapper &&
    stickyLease &&
    !stickyLease.released &&
    stickyLease.host.contains(existing)
  ) return true;

  const ownerDocument = wrapper.ownerDocument;
  disposeStickyControl();
  activeDocument = ownerDocument;
  const lease = claimOverlay({
    document: ownerDocument,
    owner: 'script-note-range-sticky-control',
    slot: 'control',
    layer: OVERLAY_LAYER.panel,
    lane: OVERLAY_LANE.bottomEnd,
  });
  stickyLease = lease;
  mountedWrapper = wrapper;

  lease.host.append(buildHost(wrapper));
  return true;
}

function refresh(): void {
  if (activeDocument) ensureScriptNoteRangeStickyControl(activeDocument, activeUrl ?? '');
}

function cleanup(): void {
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;
  disposeStickyControl();
  activeUrl = undefined;
}

function startScriptNoteRangeStickyControl(context: FeatureContext): void {
  cleanup();
  activeDocument = context.uiAdapter?.contentDocument ?? document;
  activeUrl = context.url;
  refresh();
  if (activeDocument) {
    unsubscribeMutations = subscribeDomMutations(
      'script-note-range-sticky-control',
      refresh,
      activeDocument.documentElement,
    );
  }
}

const entry: FeatureEntry = {
  onEnable: startScriptNoteRangeStickyControl,
  onDisable: cleanup,
  onPageLoad: startScriptNoteRangeStickyControl,
};

export default entry;
