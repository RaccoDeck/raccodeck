import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { subscribeDomMutations } from '../../core/observer/observer-bus';

const ORIGINAL_TITLE_ATTR = 'data-nsp-bundle-lock-original-title';
let unsubscribeMutations: (() => void) | undefined;
let activeDocument: Document | undefined;

export function silenceBundleLockNotices(doc: Document = document): boolean {
  const lockedElements = doc.querySelectorAll<HTMLElement>(
    '[title*="bundle author has locked"], [title*="Bundle author has locked"], ' +
    '[title*="bundle author"][title*="locked"], [title*="Bundle author"][title*="locked"]',
  );
  let changed = false;
  for (const el of lockedElements) {
    if (el.hasAttribute(ORIGINAL_TITLE_ATTR)) continue;
    el.setAttribute(ORIGINAL_TITLE_ATTR, el.getAttribute('title') || '');
    el.removeAttribute('title');
    changed = true;
  }

  return changed;
}

export function restoreBundleLockNotices(doc: Document = document): boolean {
  const restored = doc.querySelectorAll<HTMLElement>(`[${ORIGINAL_TITLE_ATTR}]`);
  for (const el of restored) {
    el.setAttribute('title', el.getAttribute(ORIGINAL_TITLE_ATTR) || '');
    el.removeAttribute(ORIGINAL_TITLE_ATTR);
  }

  return true;
}

function stop(): void {
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;
  if (activeDocument) restoreBundleLockNotices(activeDocument);
  activeDocument = undefined;
}

function startBundleLockNoticeSilencer(context: FeatureContext): void {
  stop();
  const targetDocument = context.uiAdapter?.contentDocument ?? document;
  activeDocument = targetDocument;
  const refresh = () => silenceBundleLockNotices(targetDocument);
  refresh();
  unsubscribeMutations = subscribeDomMutations(
    'bundle-lock-notice-silencer',
    refresh,
    targetDocument.documentElement,
  );
}

export const entry: FeatureEntry = {
  onEnable: startBundleLockNoticeSilencer,
  onDisable: stop,
  onPageLoad: startBundleLockNoticeSilencer,
};

export default entry;
