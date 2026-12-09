import { defineLifecycle } from '../../platform/contracts';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { getNetSuiteApplicationDocumentUrl } from '../../core/netsuite/document-url';
import { getNetSuiteRecordActionContext } from '../../core/netsuite/record-context';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import { formatDate, subscribeToLocale, t } from '../../ui/i18n';
import { redwoodTokenCss } from '../../core/ui-kit/redwood-tokens';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { computeScopedDraftKey, discardDraftIfCurrent, getDraftFromStorage, saveDraftToStorage, type DraftDiscardResult, type DraftIdentity, type DraftRecord } from './draft-storage';
const BANNER_CLASS = 'nsp-draft-guardian-banner';
const FIELD_SELECTOR = 'textarea, input[name*="memo"], input[name*="title"]';
let guardianSequence = 0;
const documentInstances = new WeakMap<Document, string>();
const fieldInstances = new WeakMap<Element, string>();
function instanceFor<T extends object>(map: WeakMap<T, string>, target: T): string {
  let value = map.get(target);
  if (!value) { value = crypto.randomUUID(); map.set(target, value); }
  return value;
}
export function isEligibleFormPage(urlLike = location.href): boolean {
  try {
    const path = new URL(urlLike).pathname.toLowerCase();
    return path.includes('.nl') && !/\/(?:login|logout|passwd)\.nl/.test(path);
  } catch { return false; }
}
/** Missing observed identity is isolated to this form instance, never shared as an unknown role. */
export function getDraftIdentity(doc: Document, field: HTMLTextAreaElement | HTMLInputElement): DraftIdentity {
  const url = getNetSuiteApplicationDocumentUrl(doc);
  const exclusion = buildFeatureExclusionContext(url ?? doc.location.href, doc);
  const record = getNetSuiteRecordActionContext(url ?? doc.location.href, doc);
  const fieldId = field.id || field.name;
  const peers = Array.from(doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input'))
    .filter((candidate) => (candidate.id || candidate.name) === fieldId);
  const attributed = Boolean(url && exclusion.accountId && exclusion.role && record.recordType
    && /^[1-9]\d*$/.test(record.recordId ?? '') && fieldId && peers.length === 1);
  return {
    origin: url ? new URL(url).origin : doc.location.origin,
    account: exclusion.accountId ?? '', role: exclusion.role ?? '',
    recordType: record.recordType ?? '', recordId: record.recordId ?? '',
    fieldId: fieldId || 'anonymous',
    ...(!attributed ? { instance: instanceFor(documentInstances, doc) + ':' + instanceFor(fieldInstances, field) } : {}),
  };
}

/** Capture the actual owning document and every ancestor frame, including same-URL replacements. */
function captureOwner(doc: Document): () => boolean {
  const ownerWindow = doc.defaultView;
  const url = doc.location.href;
  const frames: Array<{ frame: Element; document: Document }> = [];
  const windows: Array<{ window: Window; document: Document; url: string }> = [];
  try {
    let current = ownerWindow;
    while (current) {
      windows.push({ window: current, document: current.document, url: current.document.location.href });
      if (!current.frameElement) break;
      frames.push({ frame: current.frameElement, document: current.document });
      current = current.frameElement.ownerDocument.defaultView;
    }
  } catch { return () => false; }
  return () => {
    try {
      return Boolean(ownerWindow && doc.defaultView === ownerWindow && ownerWindow.document === doc
        && doc.location.href === url && windows.every(entry => entry.window.document === entry.document && entry.document.location.href === entry.url)
        && frames.every(({ frame, document }) => frame.isConnected
          && (frame as HTMLIFrameElement).contentDocument === document));
    } catch { return false; }
  };
}

function captureNativeForm(doc: Document, field: HTMLTextAreaElement | HTMLInputElement): () => boolean {
  const form = field.form;
  const formAttribute = field.getAttribute('form');
  return () => field.ownerDocument === doc && field.form === form && field.getAttribute('form') === formAttribute;
}

const bannerCleanups = new WeakMap<HTMLElement, () => void>();
let bannerSequence = 0;
function disposeBanner(banner: HTMLElement): void { bannerCleanups.get(banner)?.(); bannerCleanups.delete(banner); banner.remove(); }
function styleBanner(doc: Document, banner: HTMLElement): void {
  const style = doc.createElement('style');
  style.textContent = redwoodTokenCss.replaceAll('.nsp-rds-scope', '.' + BANNER_CLASS) + `
    .nsp-draft-guardian-banner { box-sizing: border-box; display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
      padding: 8px 12px; margin-bottom: 6px; border: 1px solid var(--nsp-rds-border-divider); border-radius: 6px;
      font: var(--nsp-rds-type-body); color: var(--nsp-rds-text-primary); background: var(--nsp-rds-surface-base); overflow-wrap: anywhere; }
    .nsp-draft-guardian-banner > * { min-width: 0; max-width: 100%; }
    .nsp-draft-guardian-banner details { flex-basis: 100%; }
    .nsp-draft-guardian-banner pre { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 240px; overflow: auto;
      padding: 8px; background: var(--nsp-rds-surface-subtle); color: var(--nsp-rds-text-primary); }
    .nsp-draft-guardian-banner button { font: var(--nsp-rds-type-control); padding: 6px 8px; white-space: normal;
      border: 1px solid var(--nsp-rds-border-enabled); border-radius: 4px; background: var(--nsp-rds-button-secondary-surface);
      color: var(--nsp-rds-button-secondary-text); cursor: pointer; }
    .nsp-draft-guardian-banner button:focus-visible, .nsp-draft-guardian-banner summary:focus-visible { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 2px; }
    .nsp-draft-guardian-banner [data-draft-capture], .nsp-draft-guardian-banner [data-native-save] { font: var(--nsp-rds-type-caption); color: var(--nsp-rds-text-secondary); }
  `;
  banner.append(style);
}
export function createDraftRecoveryBanner(
  doc: Document, field: HTMLTextAreaElement | HTMLInputElement, draft: DraftRecord,
  onDismiss: () => void | DraftDiscardResult, validate: () => boolean = () => field.isConnected,
): HTMLElement {
  const baseline = field.value;
  const identity = computeScopedDraftKey(getDraftIdentity(doc, field));
  const ownerCurrent = captureOwner(doc);
  const formCurrent = captureNativeForm(doc, field);
  const banner = doc.createElement('div'); banner.className = BANNER_CLASS;
  banner.setAttribute('role', 'status'); banner.setAttribute('aria-live', 'polite'); banner.setAttribute('aria-atomic', 'true');
  styleBanner(doc, banner);
  const label = doc.createElement('span'); let changed = false; let interrupted = false;
  let discardResult: DraftDiscardResult | undefined;
  const restore = doc.createElement('button'); restore.type = 'button';
  const dismiss = doc.createElement('button'); dismiss.type = 'button';
  const capture = doc.createElement('span'); capture.setAttribute('data-draft-capture', '');
  const nativeSave = doc.createElement('span'); nativeSave.setAttribute('data-native-save', '');
  const preview = doc.createElement('details'); const previewLabel = doc.createElement('summary');
  const previewText = doc.createElement('pre'); previewText.textContent = draft.value;
  const empty = doc.createElement('span'); empty.hidden = draft.value !== '';
  preview.append(previewLabel, empty, previewText);
  const update = () => {
    label.textContent = discardResult === 'failed' ? t('draftGuardianDiscardFailed', 'This draft could not be discarded. It is still retained.')
      : discardResult === 'revision-changed' ? t('draftGuardianRevisionChanged', 'A newer draft is retained. Reopen recovery before discarding it.')
      : interrupted ? t('draftGuardianRestoreInterrupted', 'Restoration stopped because the field or page changed. Review the current text before continuing.')
      : changed ? t('draftGuardianChanged', 'The field or page changed. This draft was not applied.')
      : draft.stale ? t('draftGuardianStaleReview', 'An older draft is retained. Review it before restoring.')
      : t('draftGuardianRecoveryAvailable', 'A different draft is available for this field.');
    restore.textContent = t('draftGuardianRestore', 'Restore text'); dismiss.textContent = t('draftGuardianDismiss', 'Discard this draft');
    previewLabel.textContent = t('draftGuardianPreview', 'Review retained text');
    empty.textContent = t('draftGuardianEmpty', 'The retained text is empty.');
    nativeSave.textContent = t('draftGuardianNativeSaveUnknown', 'Native save has not been confirmed.');
    capture.textContent = t('draftGuardianLocalCapture', 'Local text captured') + ': ';
    if (typeof draft.timestamp === 'number' && Number.isFinite(draft.timestamp) && draft.timestamp > 0 && Number.isFinite(new Date(draft.timestamp).getTime())) {
      const time = doc.createElement('time'); time.dateTime = new Date(draft.timestamp).toISOString();
      time.textContent = formatDate(draft.timestamp, { dateStyle: 'medium', timeStyle: 'short' }); capture.append(time);
    } else capture.append(doc.createTextNode(t('observedValueUnknown', 'Unknown')));
  };
  const owner = () => banner.isConnected && ownerCurrent() && formCurrent() && validate() && field.isConnected && field.ownerDocument === doc
    && computeScopedDraftKey(getDraftIdentity(doc, field)) === identity;
  const current = () => owner() && field.value === baseline;
  const restoredCurrent = () => owner() && field.value === draft.value;
  const reportChanged = (afterWrite = false) => { if (!banner.isConnected) return; changed = true; interrupted = afterWrite; discardResult = undefined; update(); };
  restore.addEventListener('click', () => {
    if (!current()) { reportChanged(); return; }
    field.value = draft.value;
    const EventConstructor = doc.defaultView?.Event ?? Event;
    field.dispatchEvent(new EventConstructor('input', { bubbles: true }));
    if (!restoredCurrent()) { reportChanged(true); return; }
    field.dispatchEvent(new EventConstructor('change', { bubbles: true }));
    if (!restoredCurrent()) { reportChanged(true); return; }
    field.focus({ preventScroll: true });
    if (!restoredCurrent()) { reportChanged(true); return; }
    disposeBanner(banner);
  });
  dismiss.addEventListener('click', () => {
    if (!current()) { reportChanged(); return; }
    const result = onDismiss();
    if (!banner.isConnected) return;
    if (!current()) { reportChanged(); return; }
    if (result === 'failed' || result === 'revision-changed') { discardResult = result; update(); return; }
    // Existing direct banner callbacks return void; production supplies a checked result.
    disposeBanner(banner);
  });
  banner.append(createSvgIcon(doc, 'history', { size: 14 }), label, capture, nativeSave, preview, restore, dismiss);
  update();
  const unsubscribe = subscribeToLocale(() => { if (banner.isConnected) update(); });
  let mounted = false;
  const unsubscribeMutations = subscribeDomMutations(`desktop-draft-guardian:banner:${++bannerSequence}`, records => {
    if (banner.isConnected || records.some(record => Array.from(record.addedNodes).includes(banner))) mounted = true;
    if (mounted && !banner.isConnected) disposeBanner(banner);
  }, doc);
  bannerCleanups.set(banner, () => { unsubscribe(); unsubscribeMutations(); });
  return banner;
}

export function setupDraftGuardian(
  doc: Document = document, storage: Storage = sessionStorage,
  validateDocument: () => boolean = () => true,
): () => void {
  const url = doc.location.href;
  const ownerCurrent = captureOwner(doc);
  let disposed = false;
  const seen = new WeakSet<Element>();
  const attached = new Map<HTMLTextAreaElement | HTMLInputElement, { retire: () => void; form: HTMLFormElement | null }>();
  const documentCurrent = () => !disposed && validateDocument() && ownerCurrent() && doc.location.href === url;
  const status = doc.createElement('div');
  status.className = BANNER_CLASS;
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const report = (message: string) => {
    if (!documentCurrent()) return;
    status.textContent = message;
    styleBanner(doc, status);
    if (!status.isConnected) (doc.body ?? doc.documentElement).append(status);
  };
  const fields = Array.from(doc.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>(FIELD_SELECTOR));
  const currentKeys = new Set(fields.map((field) => computeScopedDraftKey(getDraftIdentity(doc, field))));
  try {
    if (Array.from({ length: storage.length }, (_, i) => storage.key(i)).some((key) => key?.startsWith('nsp_draft_')
      && (!key.startsWith('nsp_draft_v2_') || (getDraftFromStorage(storage, key)?.identity?.instance && !currentKeys.has(key))))) {
      report(t('draftGuardianUnattributed', 'Older unattributed drafts are retained. They cannot be restored into this field automatically.'));
    }
  } catch { report(t('draftGuardianStorageError', 'Draft storage is unavailable. Your text has not been backed up.')); }
  const attach = (field: HTMLTextAreaElement | HTMLInputElement) => {
    if (!documentCurrent() || seen.has(field) || !field.isConnected || field.ownerDocument !== doc
      || field.closest('.' + BANNER_CLASS)) return;
    seen.add(field);
    let retired = false;
    const formCurrent = captureNativeForm(doc, field);
    const identity = getDraftIdentity(doc, field);
    const key = computeScopedDraftKey(identity);
    const current = () => {
      if (!formCurrent()) retired = true;
      return !retired && documentCurrent() && field.isConnected
        && computeScopedDraftKey(getDraftIdentity(doc, field)) === key;
    };
    const draft = getDraftFromStorage(storage, key);
    let banner: HTMLElement | undefined;
    if (draft && draft.value !== field.value) {
      banner = createDraftRecoveryBanner(doc, field, draft, () => discardDraftIfCurrent(storage, draft, current), current);
      field.parentElement?.insertBefore(banner, field);
    }
    const onInput = () => {
      if (!current()) return;
      // Synchronous capture leaves no pending timer to lose text or write after disable.
      const saved = saveDraftToStorage(storage, {
        key, fieldId: identity.fieldId, value: field.value, timestamp: Date.now(), url,
        recordType: identity.recordType, recordId: identity.recordId, identity,
      });
      if (!saved) report(t('draftGuardianStorageError', 'Draft storage is unavailable. Your text has not been backed up.'));
    };
    field.addEventListener('input', onInput);
    const retire = () => {
      retired = true;
      field.removeEventListener('input', onInput);
      if (banner) { disposeBanner(banner); banner = undefined; }
      attached.delete(field);
    };
    attached.set(field, { retire, form: field.form });
  };
  fields.forEach(attach);
  const discover = (root: Node) => {
    if (root.nodeType !== 1) return;
    const element = root as Element;
    if (element.closest('.' + BANNER_CLASS)) return;
    if (element.matches(FIELD_SELECTOR)) attach(element as HTMLTextAreaElement | HTMLInputElement);
    element.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>(FIELD_SELECTOR).forEach(attach);
  };
  const unsubscribeDiscovery = subscribeDomMutations(`desktop-draft-guardian:editors:${++guardianSequence}`, records => {
    if (!documentCurrent()) return;
    const added = new Set<Node>();
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement;
      if (target?.closest('.' + BANNER_CLASS)) continue;
      if (record.type === 'attributes') {
        for (const [field, state] of attached) {
          if (record.target === field || (record.target === state.form && field.hasAttribute('form'))) state.retire();
        }
        continue;
      }
      for (const removed of Array.from(record.removedNodes)) {
        for (const [field, state] of attached) if (removed === field || removed.contains(field)) state.retire();
      }
      for (const node of Array.from(record.addedNodes)) added.add(node);
    }
    added.forEach(discover);
  }, doc, { attributeFilter: ['form', 'id'] });
  // Click, submit and navigation do not confirm successful native saves.
  return () => {
    disposed = true;
    unsubscribeDiscovery();
    for (const state of [...attached.values()]) state.retire();
    attached.clear();
    status.remove();
  };
}
function showDraftStorageUnavailable(doc: Document): () => void {
  const notice = doc.createElement('div');
  notice.className = BANNER_CLASS;
  notice.setAttribute('role', 'status');
  notice.setAttribute('aria-live', 'polite');
  notice.setAttribute('aria-atomic', 'true');
  const message = doc.createElement('span');
  message.textContent = t('draftGuardianStorageError', 'Draft storage is unavailable. Your text has not been backed up.');
  notice.append(createSvgIcon(doc, 'warning', { size: 14 }), message);
  styleBanner(doc, notice);
  (doc.body ?? doc.documentElement).append(notice);
  return () => notice.remove();
}

export default defineLifecycle({
  page(context) {
    if (context.scope?.signal.aborted || !context.uiAdapter?.supports('content-document')) return;
    const adapter = context.uiAdapter;
    const doc = adapter.contentDocument;
    const url = getNetSuiteApplicationDocumentUrl(doc);
    if (!url || !isEligibleFormPage(url)) return;
    let storage: Storage | undefined;
    try { storage = doc.defaultView?.sessionStorage; }
    catch { return showDraftStorageUnavailable(doc); }
    if (!storage) return showDraftStorageUnavailable(doc);
    return setupDraftGuardian(doc, storage, () => !context.scope?.signal.aborted && adapter.contentDocument === doc);
  },
});
