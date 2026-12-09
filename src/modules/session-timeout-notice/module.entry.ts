import type { FeatureEntry } from '../../core/feature-contract';
import { createShadowSurface, type ShadowSurface } from '../../core/ui-kit/shadow-surface';
import { OVERLAY_LANE, OVERLAY_LAYER } from '../../core/ui-kit/overlay-layer-manager';
import { subscribeDomMutations } from '../../core/observer/observer-bus';

const HOST_ID = 'nsp-session-timeout-notice';
const TIMEOUT_SELECTOR = '#timeoutpopup, #timeoutblocker, .n-session-popup, .n-session-popup__inactive-html-body';
let noticeSurface: ShadowSurface | undefined;
let activeCleanup: (() => void) | undefined;

const NOTICE_CSS = `
:host([hidden]) { display: none; }
:host { display: block; max-width: 440px; }
#notice { background: #fff7d6; border: 1px solid #9b6b00; color: #3f2b00; font: 13px/1.4 sans-serif; margin: 0; padding: 8px; }
`;

export function hasSessionTimeoutNoticeTarget(root: ParentNode = document): boolean {
  const elements = root.querySelectorAll(TIMEOUT_SELECTOR);
  for (const el of elements) {
    if (el.nodeType === Node.ELEMENT_NODE) {
      const element = el as HTMLElement;
      if (isVisibleNotice(element)) {
        return true;
      }
    }
  }
  return false;
}

function isVisibleNotice(element: HTMLElement): boolean {
  if (!element.isConnected) return false;
  const view = element.ownerDocument.defaultView;
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
    const style = view?.getComputedStyle(current) ?? current.style;
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
  }
  return true;
}

function ensureNoticeSurface(root: Document): ShadowSurface {
  if (noticeSurface?.host.ownerDocument === root) return noticeSurface;
  noticeSurface?.destroy();
  noticeSurface = createShadowSurface({
    document: root,
    owner: 'session-timeout-notice',
    slot: 'notice',
    css: NOTICE_CSS,
    layer: OVERLAY_LAYER.critical,
    lane: OVERLAY_LANE.topEnd,
  });
  noticeSurface.host.id = HOST_ID;
  const notice = root.createElement('p');
  notice.id = 'notice';
  notice.setAttribute('role', 'status');
  notice.setAttribute('aria-live', 'polite');
  notice.textContent = 'NetSuite session timeout is visible. Sign in again through NetSuite when required.';
  noticeSurface.root.append(notice);
  return noticeSurface;
}

function renderTimeoutNotice(root: Document = document): void {
  const surface = ensureNoticeSurface(root);
  const isHidden = !hasSessionTimeoutNoticeTarget(root);
  if (surface.host.hidden !== isHidden) surface.host.hidden = isHidden;
  const display = isHidden ? 'none' : '';
  if (surface.host.style.display !== display) surface.host.style.display = display;
}

function nodeContainsTimeoutTarget(node: Node): boolean {
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const element = node as Element;
  return element.matches(TIMEOUT_SELECTOR) || element.querySelector(TIMEOUT_SELECTOR) !== null;
}

function mutationCanAffectTimeoutNotice(record: MutationRecord): boolean {
  const target = record.target instanceof Element ? record.target : record.target.parentElement;
  if (target?.matches(TIMEOUT_SELECTOR) || target?.closest(TIMEOUT_SELECTOR)
    || (record.type === 'attributes' && target?.querySelector(TIMEOUT_SELECTOR))) return true;
  return Array.from(record.addedNodes).some(nodeContainsTimeoutTarget)
    || Array.from(record.removedNodes).some(nodeContainsTimeoutTarget);
}

// Presentation only: no native dialog, control, or server session is changed.
export function installSessionTimeoutNotice(root: Document = document): void {
  renderTimeoutNotice(root);
}

function activate(context: Parameters<NonNullable<FeatureEntry['onEnable']>>[0]): void {
  if (context.scope?.signal.aborted) return;
  const root = context.uiAdapter?.hostDocument ?? document;
  deactivate(context);
  installSessionTimeoutNotice(root);
  const surface = noticeSurface!;
  let disposed = false;
  const unsubscribe = subscribeDomMutations('session-timeout-notice', (records) => {
    if (!disposed && !context.scope?.signal.aborted && records.some(mutationCanAffectTimeoutNotice)) renderTimeoutNotice(root);
  }, root.documentElement, { attributeFilter: ['hidden', 'style', 'class', 'aria-hidden'] });
  const dispose = () => {
    if (disposed) return;
    disposed = true; unsubscribe(); surface.destroy();
    if (noticeSurface === surface) noticeSurface = undefined;
    if (activeCleanup === dispose) activeCleanup = undefined;
  };
  activeCleanup = dispose;
  context.scope?.add(dispose);
}

function deactivate(context: Parameters<NonNullable<FeatureEntry['onDisable']>>[0]): void {
  activeCleanup?.();
  noticeSurface?.destroy(); noticeSurface = undefined;
}

const entry: FeatureEntry = { onEnable: activate, onPageLoad: activate, onDisable: deactivate };
export default entry;
