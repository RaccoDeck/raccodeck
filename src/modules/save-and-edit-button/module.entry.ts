import { t } from '../../ui/i18n';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { saveAndEditButtonManifest } from './module.manifest';
import { getFeatureToggles, isFeatureEnabled } from '../../core/storage/feature-toggles';
import { executeRecordBackendResave } from '../../core/netsuite/record-edit-and-save';
import { installRecordEditSaveContinuation } from '../../core/netsuite/record-edit-save-action';
import { registerRecordEditSaveRuntime } from '../../core/write/record-edit-save-lifetime';
import { watchLocationChanges } from '../../core/navigation/location-change-watcher';
import { resolveNativeControlPage, watchNativeControlPage } from '../../core/netsuite/native-control-page';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { resolveNetSuitePageContext } from '../../platform/netsuite/page-context';
import { getNetSuiteRecordActionContext } from '../../core/netsuite/record-context';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { sha256Hex } from '../../core/security/hash';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import {
  authorizeHighRiskDelegation, beginHighRiskAction, completeHighRiskAction,
  createHighRiskAuditEntryV2, getHighRiskAuditLog, isHighRiskAuditEntryV2,
  type HighRiskAuditEntryV2, type HighRiskAuditFinalStatusV2, type HighRiskAuditHash,
} from '../../core/storage/write-power-mode';

const BTN_CLASS = 'pt-save-and-edit-btn';
let activationSequence = 0;
let backendActionPending = false;
let deactivate: (() => void) | undefined;
let stopContinuation: (() => void) | undefined;
let stopActionRuntime: (() => void) | undefined, stopPageRuntime: (() => void) | undefined;
const nativeAttributes = ['id', 'name', 'src', 'action', 'method', 'target', 'type', 'value', 'form',
  'formaction', 'formmethod', 'formtarget', 'formenctype', 'formnovalidate', 'onclick', 'onsubmit',
  'data-action', 'data-command', 'data-page-theme', 'data-role-name', 'data-ns-role', 'aria-label', 'title',
  'disabled', 'hidden', 'aria-hidden', 'aria-disabled', 'style', 'class'];

function continueCleanup(steps: Iterable<() => void>): void {
  for (const step of steps) try { step(); } catch (error) { console.warn('[save-and-edit] cleanup failed', error); }
}
function isVisibleNativeControl(control: HTMLElement): boolean {
  const owner = control.ownerDocument.defaultView;
  if (!owner) return false;
  for (let node: HTMLElement | null = control; node; node = node.parentElement) {
    if (node.hidden || node.getAttribute('aria-hidden') === 'true') return false;
    const style = owner.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
  }
  return true;
}
function nativeSaveFingerprint(control: HTMLInputElement): string {
  const form = control.form;
  return [control.tagName, control.id, control.name, control.type, control.value,
    ...['form', 'formaction', 'formmethod', 'formtarget', 'formenctype', 'onclick', 'data-action', 'data-command'].map(key => control.getAttribute(key) ?? ''),
    control.hasAttribute('formnovalidate') ? 'formnovalidate' : '', form?.id ?? '',
    ...['name', 'action', 'method', 'target', 'onsubmit'].map(key => form?.getAttribute(key) ?? ''), form?.action ?? '',
  ].join('\u0000');
}
interface Owner {
  host: Document; hostWindow: Window; hostRoot: HTMLElement; hostBody: HTMLElement; hostUrl: string;
  doc: Document; ownerWindow: Window; root: HTMLElement; body: HTMLElement; url: string;
  frame: HTMLIFrameElement | null; identity: string; role?: string;
  row: Element; native: HTMLInputElement; form: HTMLFormElement | null;
  onclick: HTMLInputElement['onclick']; onsubmit: HTMLFormElement['onsubmit']; fingerprint: string;
}
type DocumentOwner = Pick<Owner, 'host' | 'hostWindow' | 'hostRoot' | 'hostBody' | 'hostUrl'
  | 'doc' | 'ownerWindow' | 'root' | 'body' | 'url' | 'frame'>;
interface MountedOwner { owner: Owner; button: HTMLInputElement; click: () => void; revoked: boolean; pending: boolean; }
function sameOwner(a: Owner, b: Owner, configuration = true): boolean {
  return a.host === b.host && a.hostWindow === b.hostWindow && a.hostRoot === b.hostRoot && a.hostBody === b.hostBody
    && a.hostUrl === b.hostUrl && a.doc === b.doc && a.ownerWindow === b.ownerWindow && a.root === b.root
    && a.body === b.body && a.url === b.url && a.frame === b.frame && a.identity === b.identity
    && a.row === b.row && a.native === b.native && a.form === b.form
    && (!configuration || (a.onclick === b.onclick && a.onsubmit === b.onsubmit && a.fingerprint === b.fingerprint));
}
const auditIdentity = ['account', 'actionId', 'environment', 'featureId', 'id', 'operation', 'pageUrl',
  'profile', 'riskLevel', 'role', 'schemaVersion', 'targetLabel', 'targetUrl', 'timestamp', 'legacyWriteAuditKey'] as const;
function sameAudit(seed: HighRiskAuditEntryV2, value: unknown): value is HighRiskAuditEntryV2 {
  return isHighRiskAuditEntryV2(value) && auditIdentity.every(key => seed[key] === value[key])
    && seed.safeguards.backup.hash === value.safeguards.backup.hash
    && seed.safeguards.backup.state === value.safeguards.backup.state
    && seed.safeguards.dryRun === value.safeguards.dryRun
    && seed.safeguards.payload.hash === value.safeguards.payload.hash
    && seed.safeguards.payload.marker === value.safeguards.payload.marker;
}
function nonterminal(entry: HighRiskAuditEntryV2): boolean {
  return entry.status === 'intent-recorded' || entry.status === 'delegation-authorized';
}
function bounded<T>(promise: Promise<T>, milliseconds: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Audit reconciliation read timed out.')), milliseconds);
    promise.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });
}
/** Positive exact reads repair the same audit only. Absence is never a receipt. */
async function finalize(seed: HighRiskAuditEntryV2, known: HighRiskAuditEntryV2 | undefined,
  status: HighRiskAuditFinalStatusV2, result: string): Promise<boolean> {
  const write = async (current: HighRiskAuditEntryV2): Promise<boolean> => {
    const completed = await completeHighRiskAction(current, { status, result });
    return sameAudit(seed, completed) && completed.status === status;
  };
  if (known && sameAudit(seed, known) && nonterminal(known)) {
    try { if (await write(known)) return true; } catch { /* Commit/response may have raced. */ }
  }
  for (let cycle = 0; cycle < 2; cycle++) {
    let records: Awaited<ReturnType<typeof getHighRiskAuditLog>>;
    try { records = await bounded(getHighRiskAuditLog(), 1000); } catch { return false; }
    const matching = records.filter(record => record.id === seed.id);
    if (matching.length !== 1 || !sameAudit(seed, matching[0])) return false;
    const current = matching[0];
    if (!nonterminal(current)) return current.status === status;
    try { if (await write(current)) return true; } catch { /* At most one further positive read/CAS cycle. */ }
  }
  return false;
}

const entry: FeatureEntry = {
  async onEnable(context) {
    deactivate?.();
    stopActionRuntime?.(); stopPageRuntime?.();
    stopActionRuntime = registerRecordEditSaveRuntime(context);
    stopContinuation?.();
    stopContinuation = installRecordEditSaveContinuation(context);
    if (context.scope?.signal.aborted) return;
    const toggles = await getFeatureToggles().catch(() => ({}));
    if (context.scope?.signal.aborted) return;
    if (!isFeatureEnabled(saveAndEditButtonManifest, toggles)) {
      const dispose = () => {
        stopActionRuntime?.(); stopPageRuntime?.(); stopContinuation?.();
        stopActionRuntime = undefined; stopPageRuntime = undefined; stopContinuation = undefined;
      };
      context.scope?.add(dispose);
      deactivate = dispose;
      return;
    }
    const host = context.uiAdapter?.hostDocument ?? context.pageContext?.hostDocument ?? document;
    const hostWindow = host.defaultView;
    if (!hostWindow) return;
    const id = ++activationSequence;
    let stopped = false, current: MountedOwner | undefined, refreshing = false, dirty = false;
    const removers: Array<() => void> = [];
    const observations = new Map<Document, () => void>();
    const ownedNodes = new WeakSet<Node>();
    const readHostUrl = (): string => { try { return hostWindow.location.href; } catch { return ''; } };
    const liveContext: FeatureContext = {
      ...context,
      get url() { return readHostUrl(); },
      get pageContext() { return resolveNetSuitePageContext(host, { hostUrl: readHostUrl() }); },
      get uiAdapter() { return resolveNetSuiteUiAdapter(host, resolveNetSuitePageContext(host, { hostUrl: readHostUrl() })); },
    };
    const readDocuments = (): DocumentOwner | undefined => {
      try {
        if (stopped || context.scope?.signal.aborted || hostWindow.document !== host
          || !host.documentElement.isConnected || !host.body?.isConnected) return;
        const hostUrl = hostWindow.location.href;
        if (host.location?.href !== hostUrl || !resolveSameOriginNetSuiteHttpsUrl(hostUrl, hostUrl)) return;
        const pageContext = resolveNetSuitePageContext(host, { hostUrl });
        const adapter = resolveNetSuiteUiAdapter(host, pageContext);
        const page = resolveNativeControlPage({ ...context, url: hostUrl, pageContext, uiAdapter: adapter });
        if (!page || pageContext.contentAvailability !== 'ready' || pageContext.targetDocument !== page.document
          || !['classic-dom', 'redwood-dom', 'embedded-classic'].includes(pageContext.contentKind)) return;
        const doc = page.document, ownerWindow = doc.defaultView;
        if (!ownerWindow || ownerWindow.document !== doc || !doc.documentElement.isConnected || !doc.body?.isConnected) return;
        const url = doc.location?.href;
        if (!url || url === 'about:blank' || ownerWindow.location.href !== url || page.url !== url
          || !resolveSameOriginNetSuiteHttpsUrl(url, hostUrl)) return;
        const frames = host.querySelectorAll<HTMLIFrameElement>('iframe#classicIframe');
        let frame: HTMLIFrameElement | null = null;
        if (doc !== host) {
          if (frames.length !== 1) return;
          frame = frames[0];
          if (!frame.isConnected || frame.contentDocument !== doc || frame.contentWindow !== ownerWindow
            || !isVisibleNativeControl(frame)) return;
        } else if (frames.length) return;
        return { host, hostWindow, hostRoot: host.documentElement, hostBody: host.body, hostUrl,
          doc, ownerWindow, root: doc.documentElement, body: doc.body, url, frame };
      } catch { return undefined; }
    };
    const readOwner = (documents = readDocuments()): Owner | undefined => {
      try {
        if (!documents) return;
        const { doc, url, hostUrl } = documents;
        const edit = [new URL(hostUrl).search, new URL(url).search].some(search => search.includes('e=T') || search.includes('edit=T'));
        const row = doc.querySelector('.uir-page-title-buttons') ?? doc.querySelector('.uir-page-title-secondary-actions');
        const native = doc.querySelector<HTMLInputElement>('#btn_multibutton_submitter');
        if (!edit || !row?.isConnected || !native || native.tagName !== 'INPUT' || !native.isConnected
          || native.ownerDocument !== doc || native.disabled || native.getAttribute('aria-disabled') === 'true' || !isVisibleNativeControl(native)) return;
        const observed = buildFeatureExclusionContext(url, doc);
        const hostObserved = buildFeatureExclusionContext(hostUrl, host);
        const record = getNetSuiteRecordActionContext(url, doc);
        // Host and content are separate observations; neither must be known or
        // equal for a new explicit gesture to be admitted.
        const identity = JSON.stringify([
          [hostObserved.accountId ?? null, hostObserved.environment, hostObserved.role ?? null],
          [observed.accountId ?? null, observed.environment, observed.role ?? null],
          record.recordId ?? null, record.recordType ?? null, record.rectype ?? null, record.customtype ?? null]);
        return { ...documents, identity, role: observed.role,
          row, native, form: native.form, onclick: native.onclick, onsubmit: native.form?.onsubmit ?? null,
          fingerprint: nativeSaveFingerprint(native) };
      } catch { return undefined; }
    };
    const retire = () => {
      const previous = current; current = undefined;
      if (!previous) return;
      previous.revoked = true;
      continueCleanup([() => previous.button.removeEventListener('click', previous.click), () => previous.button.remove()]);
    };
    const isCurrent = (mounted: MountedOwner, captured: Owner): boolean => {
      if (mounted.revoked || current !== mounted) return false;
      const observed = readOwner();
      if (mounted.button.isConnected && observed && sameOwner(captured, observed)) return true;
      // Property-only/getter failures have no guaranteed observer notification.
      // Revoke the exact old gesture before discovering a fresh owner. Its
      // continuation must never enable or invoke that replacement.
      retire(); refresh(); return false;
    };
    const perform = async (mounted: MountedOwner, captured: Owner) => {
      let seed: HighRiskAuditEntryV2 | undefined, known: HighRiskAuditEntryV2 | undefined;
      let status: HighRiskAuditFinalStatusV2 = 'blocked';
      let result = 'Native Save & Edit blocked because the page or control changed.';
      try {
        if (!isCurrent(mounted, captured)) return;
        const input = {
          actionId: 'delegate-save-and-edit', featureId: 'save-and-edit-button', operation: 'recordSaveAndEdit' as const,
          pageUrl: captured.hostUrl, targetUrl: captured.hostUrl, role: captured.role,
          result: 'Native Save & Edit intent recorded; delegation pending.', riskLevel: 'write' as const, target: 'current-record',
          safeguards: { backup: { hash: 'not-applicable' as const, state: 'not-created' as const }, dryRun: false,
            payload: { hash: ('sha256:' + sha256Hex(captured.fingerprint)) as HighRiskAuditHash, marker: 'native-save-and-edit' } },
        };
        seed = createHighRiskAuditEntryV2({ ...input, status: 'intent-recorded' });
        const intent = await beginHighRiskAction({ ...input, id: seed.id, timestamp: seed.timestamp });
        if (!sameAudit(seed, intent) || intent.status !== 'intent-recorded') throw Error('Native intent response does not match its seed.');
        known = intent;
        if (!isCurrent(mounted, captured)) return;
        const authorized = await authorizeHighRiskDelegation(intent, { result: 'Native Save & Edit delegation authorized; execution outcome pending.' });
        if (!sameAudit(seed, authorized) || authorized.status !== 'delegation-authorized') throw Error('Native authorization response does not match its seed.');
        known = authorized;
        if (!isCurrent(mounted, captured)) return;
        try { captured.native.click(); }
        catch (error) { status = 'error'; result = 'Native Save & Edit click failed.'; throw error; }
        status = 'delegated-unobservable'; result = 'Native Save & Edit delegated; outcome is not observable after navigation.';
      } catch (error) { console.error('[save-and-edit] delegation stopped', error); }
      finally {
        if (seed) {
          let durable = false;
          try { durable = await finalize(seed, known, status, result); } catch { /* Unknown retains existing audit truth. */ }
          if (!durable) console.error('[save-and-edit] Audit outcome unresolved; native save remains unconfirmed.');
        }
        mounted.pending = false;
        if (isCurrent(mounted, captured)) mounted.button.disabled = false;
      }
    };
    const observe = (doc: Document) => subscribeDomMutations('save-and-edit:' + id + ':' + (doc === host ? 'host' : 'content'), records => {
      if (current && !current.button.isConnected) { refresh(); return; }
      if (records.some(record => {
        if (ownedNodes.has(record.target)) return false;
        const nodes = [...record.addedNodes, ...record.removedNodes];
        return !nodes.length || !nodes.every(node => ownedNodes.has(node));
      })) refresh();
    }, doc, { attributes: true, attributeFilter: nativeAttributes, characterData: true });
    const refresh = (): void => {
      if (stopped) return;
      if (refreshing) { dirty = true; return; }
      refreshing = true;
      try {
        let passes = 0;
        do {
          dirty = false;
          const documents = readDocuments(), owner = readOwner(documents);
          // Keep observing the accepted current document even while its native
          // control is unavailable; a real mutation can restore eligibility.
          const docs = new Set([host, ...(documents && documents.doc !== host ? [documents.doc] : [])]);
          for (const [doc, remove] of observations) if (!docs.has(doc)) { observations.delete(doc); continueCleanup([remove]); }
          for (const doc of docs) if (!observations.has(doc)) observations.set(doc, observe(doc));
          if (current && (!current.button.isConnected || !owner || !sameOwner(current.owner, owner))) retire();
          if (!current && owner) {
            const button = owner.doc.createElement('input'); button.type = 'button'; button.value = 'Save & Edit';
            button.className = 'btn pgBntG ' + BTN_CLASS; button.style.marginLeft = '4px'; button.setAttribute('data-nsp-injected', 'save-and-edit-button');
            ownedNodes.add(button);
            const mounted: MountedOwner = { owner, button, revoked: false, pending: false, click: () => undefined };
            mounted.click = () => {
              if (mounted.pending || mounted.revoked || current !== mounted || !button.isConnected) return;
              const fresh = readOwner();
              if (!fresh || !sameOwner(mounted.owner, fresh, false)) { refresh(); return; }
              // A property-only change before this explicit gesture is observed
              // freshly; a pending gesture always keeps its immutable snapshot.
              mounted.owner = fresh;
              mounted.pending = true; button.disabled = true; void perform(mounted, fresh);
            };
            current = mounted; button.addEventListener('click', mounted.click); owner.row.append(button);
          }
        } while (dirty && ++passes < 2);
      } catch (error) { retire(); console.warn('[save-and-edit] refresh failed', error); }
      finally { refreshing = false; }
    };
    const dispose = () => {
      if (stopped) return; stopped = true; retire();
      const remove = [...observations.values()]; observations.clear();
      continueCleanup([...remove, ...removers.splice(0)]);
      if (deactivate === dispose) deactivate = undefined;
    };
    deactivate = dispose; context.scope?.add(dispose);
    try {
      removers.push(watchLocationChanges(refresh, { target: hostWindow, readUrl: readHostUrl }));
      removers.push(watchNativeControlPage(liveContext, 'save-and-edit-button', refresh));
      const pagehide = () => dispose(); hostWindow.addEventListener('pagehide', pagehide, { once: true });
      removers.push(() => hostWindow.removeEventListener('pagehide', pagehide));
      refresh();
    } catch (error) { dispose(); console.warn('[save-and-edit] setup failed', error); }
  },
  async onAction(context) {
    if (context.panelInput?.nativeRecordAction !== 'edit-and-save') return;
    if (backendActionPending) throw new Error(t('recordEditSaveBackendPending', 'A record save is already in progress.'));
    backendActionPending = true;
    try {
      stopActionRuntime?.(); stopActionRuntime = registerRecordEditSaveRuntime(context);
      stopContinuation?.(); stopContinuation = undefined;
      const result = await executeRecordBackendResave(context);
      if (!result.ok) throw new Error(result.message);
    } finally { backendActionPending = false; }
  },
  onPageLoad(context) {
    stopPageRuntime?.(); stopPageRuntime = registerRecordEditSaveRuntime(context);
    stopContinuation?.(); stopContinuation = installRecordEditSaveContinuation(context);
  },
  onDisable() {
    stopActionRuntime?.(); stopPageRuntime?.(); stopActionRuntime = undefined; stopPageRuntime = undefined;
    stopContinuation?.(); stopContinuation = undefined; deactivate?.();
  },
};
export default entry;
