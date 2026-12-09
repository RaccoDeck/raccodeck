import {
  savedSearchSummaryPublicRowRequestHash, validateSavedSearchSummaryPublicRowOperation, validateSavedSearchSummaryPublicRowResult,
  type SavedSearchSummaryPublicRowApply, type SavedSearchSummaryPublicRowReceipt,
} from '../page-bridge/saved-search-summary-native-contract';
import { sha256Hex } from '../security/hash';
import { captureSummaryPublicCohort, expectedSummaryPublicMatrix, sameSummaryPublicReferences, type SummaryPublicCohort } from './saved-search-summary-public-cohort';

export const SUMMARY_PUBLIC_ROW_EVENT = 'nsp-saved-search-summary-public-row';
// Retained from this extension realm at module initialization, not node methods.
// If this realm was already compromised these cannot establish authorship.
const admissionDom = typeof Element === 'undefined' || typeof MutationObserver === 'undefined' ? undefined : {
  get: Element.prototype.getAttribute, set: Element.prototype.setAttribute, remove: Element.prototype.removeAttribute,
  Observer: MutationObserver, take: MutationObserver.prototype.takeRecords,
  observe: MutationObserver.prototype.observe, disconnect: MutationObserver.prototype.disconnect, apply: Reflect.apply,
};
export interface SummaryDocumentMarker {
  readonly token: string;
  set(): boolean;
  remove(): boolean;
}
export interface SummaryPublicAdmissionHistory {
  bind(original: SummaryPublicCohort): boolean;
  isCurrent(): boolean;
  createDocumentMarker(): SummaryDocumentMarker | undefined;
  dispose(): void;
}
const admissionHistories = new WeakMap<SummaryPublicAdmissionHistory, { stage(marker: HTMLElement, form: HTMLFormElement): boolean }>();
/** Observation only: no operation marker, bind/notice capability or native authority.
 * Its private ledger overlaps construction of the real operation witness. */
export function createSummaryPublicAdmissionHistory(doc: Document, options: { signal: AbortSignal; isCurrent(): boolean; onRevocation?(): void }): SummaryPublicAdmissionHistory | undefined {
  const dom = admissionDom;
  if (!dom || options.signal.aborted) return undefined;
  let revoked = false, disposed = false, checking = false, certifying = false, markerCreated = false, count = 0;
  let original: SummaryPublicCohort | undefined;
  let stagedMarker: HTMLElement | undefined, markerSeen = false, notified = false;
  const notify = () => { if (revoked && !notified) { notified = true; try { options.onRevocation?.(); } catch { /* Refusal already owns the result. */ } } };
  const delivered: MutationRecord[] = [];
  const observer = new dom.Observer(records => {
    if (disposed) return;
    if (certifying || records.length + delivered.length > 2000) revoked = true;
    delivered.push(...records.slice(0, Math.max(0, 2000 - delivered.length)));
  });
  const take = () => {
    const records = delivered.splice(0), pending = dom.apply(dom.take, observer, []) as MutationRecord[];
    count += records.length + pending.length;
    if (records.length + pending.length > 2000 || count > 10000) { revoked = true; return []; }
    records.push(...pending);
    return records;
  };
  // Install before reading root/body or invoking any supplied lifecycle callback.
  try { dom.apply(dom.observe, observer, [doc, { attributes: true, childList: true, characterData: true, subtree: true }]); }
  catch { dom.apply(dom.disconnect, observer, []); return undefined; }
  const root = doc.documentElement, body = doc.body;
  const abort = () => { revoked = true; };
  options.signal.addEventListener('abort', abort, { once: true });
  const onInput = () => { revoked = true; notify(); };
  doc.addEventListener('input', onInput, true); doc.addEventListener('change', onInput, true);
  const drainStrict = () => {
    for (const record of take()) {
      if (stagedMarker && !markerSeen && record.type === 'childList' && record.target === original?.form
        && record.addedNodes.length === 1 && record.addedNodes[0] === stagedMarker && record.removedNodes.length === 0) { markerSeen = true; continue; }
      const element = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement;
      const owner = element?.closest(OWNED);
      if (owner && !structural(owner) && !owner.id.startsWith('nsp-summary-public-row-')) continue;
      if (record.type === 'childList' && [...record.addedNodes, ...record.removedNodes].length > 0
        && [...record.addedNodes, ...record.removedNodes].every(node => node.nodeType === 1 && (node as Element).matches(OWNED)
          && !structural(node as Element) && !(node as Element).id.startsWith('nsp-summary-public-row-'))) continue;
      revoked = true;
    }
    notify();
  };
  const current = () => {
    if (checking || certifying) { revoked = true; return false; }
    checking = true;
    try {
      drainStrict();
      if (disposed || revoked || options.signal.aborted || doc.documentElement !== root || doc.body !== body || !root?.isConnected || !options.isCurrent()) revoked = true;
      if (!revoked && original && !sameSummaryPublicReferences(original, captureSummaryPublicCohort(doc))) revoked = true;
      drainStrict(); notify(); return !disposed && !revoked;
    } catch { revoked = true; notify(); return false; }
    finally { checking = false; }
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true; revoked = true; dom.apply(dom.disconnect, observer, []);
    options.signal.removeEventListener('abort', abort); delivered.length = 0;
    doc.removeEventListener('input', onInput, true); doc.removeEventListener('change', onInput, true); admissionHistories.delete(history);
  };
  const history: SummaryPublicAdmissionHistory = {
    bind(cohort) {
      if (original || !current() || cohort.document !== doc || cohort.root !== root || !cohort.form.isConnected || !cohort.table.isConnected) { revoked = true; return false; }
      original = cohort; return current();
    },
    isCurrent: current,
    createDocumentMarker() {
      if (!original || markerCreated || !current()) return undefined;
      markerCreated = true;
      const bytes = new Uint8Array(16); crypto.getRandomValues(bytes);
      const token = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
      const attribute = 'data-nsp-native-popup-document';
      const read = () => dom.apply(dom.get, root, [attribute]) as string | null;
      const cleanupOwned = () => {
        try {
          const value = read(); if (value === null) return true; if (value !== token) return false;
          dom.apply(dom.remove, root, [attribute]); return read() === null;
        } catch { return false; }
      };
      const operation = (kind: 'set' | 'remove') => {
        // Retired readers may still remove only their exact value from the exact
        // original root. Successful cleanup cannot revive a revoked history.
        if (kind === 'remove' && (revoked || disposed || options.signal.aborted)) {
          return cleanupOwned();
        }
        if (!current()) return kind === 'remove' && cleanupOwned();
        try {
          const before = read(); drainStrict();
          if (revoked || (kind === 'set' ? before !== null : before !== token)) { revoked = true; return false; }
          certifying = true;
          if (kind === 'set') dom.apply(dom.set, root, [attribute, token]); else dom.apply(dom.remove, root, [attribute]);
          const records = take();
          if (records.length !== 1 || records[0].type !== 'attributes' || records[0].target !== root || records[0].attributeName !== attribute) revoked = true;
          if (read() !== (kind === 'set' ? token : null)) revoked = true;
          drainStrict(); return !revoked;
        } catch { revoked = true; return false; }
        finally { certifying = false; }
      };
      return Object.freeze({ token, set: () => operation('set'), remove: () => operation('remove') });
    },
    dispose,
  };
  admissionHistories.set(history, { stage(marker, form) {
    if (stagedMarker || form !== original?.form || !current()) return false;
    stagedMarker = marker; return true;
  } });
  if (!current()) { dispose(); return undefined; }
  return history;
}
type WitnessPhase = 'initial' | 'armed' | 'native' | 'final' | 'confirmed';
export interface SummaryPublicWitnessRevocation {
  readonly reason: 'history' | 'bounds' | 'scope-owner' | 'expiry' | 'aborted' | 'references' | 'notice' | 'request' | 'receipt' | 'setup';
  readonly phase: WitnessPhase;
  readonly type: 'none' | 'attributes' | 'childList' | 'characterData' | 'input' | 'change';
  readonly zone: 'none' | 'marker' | 'owned' | 'table' | 'anonymous-row' | 'committed-row' | 'ancestor' | 'cohort';
  readonly attribute: 'none' | 'class' | 'style' | 'hidden' | 'disabled' | 'readonly' | 'aria-hidden' | 'aria-disabled' | 'id' | 'name' | 'form' | 'data-line-id' | 'data-line-number' | 'other';
  readonly attributeCategory: 'none' | 'presentation' | 'availability' | 'identity' | 'aria' | 'control-decoration' | 'event-handler' | 'extension-annotation' | 'data-other' | 'other';
  readonly targetKind: 'row' | 'cell' | 'input' | 'select' | 'textarea' | 'button' | 'other';
  readonly technicalAttribute?: 'none' | 'other' | 'focusedrowcell' | 'contenteditable' | 'value' | 'autocomplete' | 'role' | 'aria-labelledby'
    | 'onkeypress' | 'data-field-type' | 'data-fieldtype' | 'data-helperbutton-count' | 'data-input-id' | 'data-ui-role';
}
export interface SummaryPublicCohortWitness {
  readonly marker: HTMLElement;
  bind(operation: SavedSearchSummaryPublicRowApply): boolean;
  isCurrent(): boolean;
  confirm(result: unknown): SummaryPublicCohort | undefined;
  dispose(): void;
}
interface WitnessOptions {
  markerId: string;
  signal: AbortSignal;
  /** Lifecycle/role/frame scope only. This witness owns changing row refs. */
  isCurrent(): boolean;
  admissionHistory?: SummaryPublicAdmissionHistory;
  /** Technical tokens only; never part of authority or continuity acceptance. */
  onRevocation?(reason: SummaryPublicWitnessRevocation): void;
}
const active = new WeakMap<Document, SummaryPublicCohortWitness>();
const OWNED = '[id^="nsp-"],[data-nsp-injected],[data-nsp-shadow-surface],[data-nsp-placement-slot],[data-nsp-field-id-badge="1"]';
const structural = (node: Element) => node.matches('form,table,tr,td,th');
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));

/** Finite technical categories only. A data-nsp prefix is not proof of author
 * or ownership. Neither attribute values nor arbitrary names cross this boundary. */
function attributeCategory(attribute?: string | null): SummaryPublicWitnessRevocation['attributeCategory'] {
  if (!attribute) return 'none';
  if (['class', 'style', 'data-nsp-field-highlight'].includes(attribute)) return 'presentation';
  if (['hidden', 'disabled', 'readonly', 'aria-hidden', 'aria-disabled', 'inert'].includes(attribute)) return 'availability';
  if (['id', 'name', 'form', 'type', 'data-line-id', 'data-line-number', 'data-field-name'].includes(attribute)) return 'identity';
  if (attribute.startsWith('aria-')) return 'aria';
  if (['autocomplete', 'tabindex', 'title', 'placeholder', 'spellcheck', 'autocorrect', 'autocapitalize'].includes(attribute)) return 'control-decoration';
  if (['onclick', 'ondblclick', 'onchange', 'oninput', 'onfocus', 'onblur', 'onkeydown', 'onkeyup',
    'onpointerdown', 'onpointerup', 'onmousedown', 'onmouseup', 'onmouseover', 'onmouseout', 'onsubmit'].includes(attribute)) return 'event-handler';
  if (attribute.startsWith('data-nsp-')) return 'extension-annotation';
  if (attribute.startsWith('data-')) return 'data-other';
  return 'other';
}
function targetKind(target?: Node): SummaryPublicWitnessRevocation['targetKind'] {
  switch (target?.nodeType === 1 ? (target as Element).tagName : undefined) {
    case 'TR': return 'row';
    case 'TD': case 'TH': return 'cell';
    case 'INPUT': return 'input';
    case 'SELECT': return 'select';
    case 'TEXTAREA': return 'textarea';
    case 'BUTTON': return 'button';
    default: return 'other';
  }
}
/** Names observed publicly on visible editor elements; their values and author
 * remain unknown. This optional diagnostic never changes the legacy category. */
function technicalAttribute(attribute?: string | null): NonNullable<SummaryPublicWitnessRevocation['technicalAttribute']> {
  switch (attribute) {
    case 'focusedrowcell': case 'contenteditable': case 'value': case 'autocomplete': case 'role': case 'aria-labelledby':
    case 'onkeypress': case 'data-field-type': case 'data-fieldtype': case 'data-helperbutton-count': case 'data-input-id': case 'data-ui-role':
      return attribute;
    default: return attribute ? 'other' : 'none';
  }
}

/** Bounded content-side observation, never a MAIN session or an authorizer.
 * Initial refs precede audit awaits. A final notice remains provisional until
 * the actual typed result matches it and the complete final refs are current. */
export function createSummaryPublicCohortWitness(cohort: SummaryPublicCohort, options: WitnessOptions): SummaryPublicCohortWitness | undefined {
  const doc = cohort.document, ownerWindow = doc.defaultView;
  const scopeCurrent = () => { try { return !options.signal.aborted && options.isCurrent(); } catch { return false; } };
  if (!ownerWindow || active.has(doc) || !/^nsp-summary-public-row-[A-Za-z0-9-]{1,100}$/.test(options.markerId)
    || doc.querySelectorAll(`[id="${options.markerId}"]`).length || !scopeCurrent()
    || !sameSummaryPublicReferences(cohort, captureSummaryPublicCohort(doc))) return undefined;
  const chain: [Node, Node | null][] = [];
  for (let node: Node | null = cohort.table; node; node = node.parentNode) {
    if (chain.length >= 32) return undefined;
    chain.push([node, node.parentNode]);
  }
  const marker = doc.createElement('span'); marker.id = options.markerId; marker.hidden = true; marker.dataset.nspInjected = '1';
  if (options.admissionHistory && !admissionHistories.get(options.admissionHistory)?.stage(marker, cohort.form)) return undefined;
  cohort.form.append(marker);
  const protectedNodes = new Set<Node>([...chain.map(([node]) => node), marker]);
  const startedAt = Date.now();
  let disposed = false, phase: WitnessPhase = 'initial';
  let operation: Readonly<SavedSearchSummaryPublicRowApply> | undefined, requestHash = '', expectedFingerprint = '';
  let finalCohort: SummaryPublicCohort | undefined, finalReceipt: SavedSearchSummaryPublicRowReceipt | undefined;
  let timer: number | undefined, recordCount = 0, continuationCount = 0;
  const observer = new ownerWindow.MutationObserver(records => process(records));
  const dispose = () => {
    if (disposed) return;
    disposed = true; observer.disconnect(); marker.removeEventListener(SUMMARY_PUBLIC_ROW_EVENT, onNotice);
    cohort.table.removeEventListener('input', onInput, true); cohort.table.removeEventListener('change', onInput, true);
    options.signal.removeEventListener('abort', onAbort); if (timer !== undefined) ownerWindow.clearTimeout(timer);
    marker.remove(); if (active.get(doc) === witness) active.delete(doc);
  };
  function revoke(reason: SummaryPublicWitnessRevocation['reason'], type: SummaryPublicWitnessRevocation['type'] = 'none', target?: Node, attribute?: string | null): void {
    if (disposed) return;
    // Refusal and cleanup precede optional classification; a faulty diagnostic
    // reader must never leave a witness alive or escape into the native event.
    dispose();
    let zone: SummaryPublicWitnessRevocation['zone'] = 'none';
    try {
      const element = target?.nodeType === 1 ? target as Element : target?.parentElement;
      const row = element?.closest('tr'), owner = element?.closest(OWNED);
      zone = !target ? reason === 'references' ? 'cohort' : 'none'
        : target === marker ? 'marker' : owner && !structural(owner) ? 'owned'
        : target === cohort.table ? 'table' : row?.closest('table') === cohort.table
        ? (finalCohort ?? cohort).rows.some(entry => entry.node === row) ? 'committed-row' : 'anonymous-row' : 'ancestor';
    } catch { /* Keep the bounded none zone; refusal has already completed. */ }
    let category: SummaryPublicWitnessRevocation['attributeCategory'] = attribute ? 'other' : 'none';
    let kind: SummaryPublicWitnessRevocation['targetKind'] = 'other';
    let technical: SummaryPublicWitnessRevocation['technicalAttribute'] = attribute ? 'other' : 'none';
    try { category = attributeCategory(attribute); } catch { /* Diagnostic failure cannot affect refusal. */ }
    try { kind = targetKind(target); } catch { /* The exact target stays unknown; never read its values. */ }
    try { technical = technicalAttribute(attribute); } catch { /* No arbitrary name or value fallback. */ }
    const allowed = ['class', 'style', 'hidden', 'disabled', 'readonly', 'aria-hidden', 'aria-disabled', 'id', 'name', 'form', 'data-line-id', 'data-line-number'];
    const detail: SummaryPublicWitnessRevocation = Object.freeze({ reason, phase, type, zone, attributeCategory: category, targetKind: kind, technicalAttribute: technical,
      attribute: !attribute ? 'none' : allowed.includes(attribute) ? attribute as SummaryPublicWitnessRevocation['attribute'] : 'other' });
    try { options.onRevocation?.(detail); } catch { /* Diagnostics never alter the refusal or create authority. */ }
  }
  function onAbort(): void { revoke('aborted'); }
  const guard = () => {
    const now = Date.now();
    const good = !disposed && scopeCurrent() && now >= startedAt && now < (operation?.expiresAt ?? startedAt + 30_000)
      && doc.documentElement === cohort.root && cohort.root.isConnected && doc.location.href === cohort.url
      && chain.every(([node, parent]) => node.parentNode === parent)
      && (!cohort.frame || (cohort.frame.isConnected && 'contentDocument' in cohort.frame && cohort.frame.contentDocument === doc))
      && marker.isConnected && marker.parentElement === cohort.form && marker.hidden && marker.id === options.markerId
      && doc.querySelectorAll(`[id="${options.markerId}"]`).length === 1
      && doc.querySelectorAll('form[id="returnfields_form"]').length === 1 && doc.getElementById('returnfields_form') === cohort.form
      && doc.querySelectorAll('table[id="returnfields_splits"]').length === 1 && doc.getElementById('returnfields_splits') === cohort.table;
    if (!good) revoke(options.signal.aborted ? 'aborted' : now < startedAt || now >= (operation?.expiresAt ?? startedAt + 30_000) ? 'expiry' : 'scope-owner'); return good;
  };
  function ownedMutation(record: MutationRecord): boolean {
    const element = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement;
    const owner = element?.closest(OWNED);
    if (owner && owner !== marker && !structural(owner)) return true;
    return record.type === 'childList' && [...record.addedNodes, ...record.removedNodes].length > 0
      && [...record.addedNodes, ...record.removedNodes].every(node => node.nodeType === 1 && node !== marker
        && (node as Element).matches(OWNED) && !structural(node as Element));
  }
  function process(records: MutationRecord[]): void {
    if (disposed) return;
    if (records.length > 2000 || (recordCount += records.length) > 10000) { revoke('bounds'); return; }
    for (const record of records) {
      if (record.type === 'childList' && [...record.removedNodes].some(node => protectedNodes.has(node)
        || (node.nodeType === 1 && [...protectedNodes].some(expected => (node as Element).contains(expected))))) { revoke('history', record.type, record.target, record.attributeName); return; }
      if (record.target === marker || ownedMutation(record)) { if (record.target === marker) revoke('history', record.type, record.target, record.attributeName); continue; }
      if (record.type === 'attributes' && protectedNodes.has(record.target)) { revoke('history', record.type, record.target, record.attributeName); return; }
      if (phase !== 'native') { revoke('history', record.type, record.target, record.attributeName); return; }
    }
  }
  const drain = () => process(observer.takeRecords());
  function current(): boolean {
    drain(); if (!guard()) return false;
    if (phase === 'native') return true;
    if (!sameSummaryPublicReferences(finalCohort ?? cohort, captureSummaryPublicCohort(doc))) { revoke('references'); return false; }
    return guard();
  }
  function onInput(event: Event): void { if (phase !== 'native') revoke('history', event.type === 'input' ? 'input' : 'change', event.target as Node); }
  function onNotice(event: Event): void {
    try {
      drain();
      if (!operation || !guard() || event.target !== marker || !event.cancelable || event.defaultPrevented) throw Error();
      const raw: unknown = (event as CustomEvent<unknown>).detail;
      if (typeof raw !== 'string' || raw.length > 2048) throw Error();
      const detail: unknown = JSON.parse(raw);
      if (!object(detail) || Object.keys(detail).length !== 2) throw Error();
      if (detail.phase === 'before-activate' && phase === 'armed' && Object.hasOwn(detail, 'requestHash') && detail.requestHash === requestHash) {
        if (!current()) throw Error();
        phase = 'native'; event.preventDefault(); return;
      }
      if (detail.phase === 'continue' && phase === 'native' && Object.hasOwn(detail, 'requestHash') && detail.requestHash === requestHash
        && ++continuationCount <= 2) { event.preventDefault(); return; }
      if (detail.phase !== 'final' || phase !== 'native' || !Object.hasOwn(detail, 'receipt')) throw Error();
      const candidateResult = { kind: operation.kind, selection: operation.selection, outcome: 'committed-visible', affectedCount: 1,
        displayLabel: operation.selection === 'group' ? 'Group' : '', receipt: detail.receipt };
      if (!validateSavedSearchSummaryPublicRowResult(operation, candidateResult) || candidateResult.outcome !== 'committed-visible') throw Error();
      const next = captureSummaryPublicCohort(doc);
      if (!next || next.form !== cohort.form || next.table !== cohort.table || next.fingerprint !== expectedFingerprint
        || next.fingerprint !== candidateResult.receipt.finalFingerprint || next.cohortFingerprint !== operation.cohortFingerprint) throw Error();
      finalCohort = next; finalReceipt = Object.freeze({ ...candidateResult.receipt }); phase = 'final';
      drain(); if (!current()) throw Error(); event.preventDefault();
    } catch { revoke('notice'); }
  }
  const witness: SummaryPublicCohortWitness = {
    marker, dispose, isCurrent: current,
    bind(value) {
      if (phase !== 'initial' || !current() || !validateSavedSearchSummaryPublicRowOperation(value) || value.markerId !== marker.id
        || value.url !== cohort.url || value.baselineFingerprint !== cohort.fingerprint || value.cohortFingerprint !== cohort.cohortFingerprint) { revoke('request'); return false; }
      const row = cohort.rows.find(row => row.key === value.rowKey && row.id === value.rowId && row.line === value.rowLine && row.eligible);
      const expected = row && expectedSummaryPublicMatrix(cohort, row.key, value.selection === 'group' ? 'Group' : '');
      if (!expected) { revoke('request'); return false; }
      operation = Object.freeze({ ...value }); requestHash = savedSearchSummaryPublicRowRequestHash(operation);
      expectedFingerprint = sha256Hex(JSON.stringify(expected)); phase = 'armed';
      if (timer !== undefined) ownerWindow.clearTimeout(timer);
      timer = ownerWindow.setTimeout(() => revoke('expiry'), Math.max(0, operation.expiresAt - Date.now()));
      return current();
    },
    confirm(value) {
      if (phase !== 'final' || !operation || !finalCohort || !finalReceipt || !current()) return undefined;
      if (!validateSavedSearchSummaryPublicRowResult(operation, value) || value.outcome !== 'committed-visible'
        || !(Object.keys(finalReceipt) as (keyof SavedSearchSummaryPublicRowReceipt)[]).every(key => value.receipt[key] === finalReceipt![key])) { revoke('receipt'); return undefined; }
      phase = 'confirmed'; return finalCohort;
    },
  };
  try {
    observer.observe(cohort.table, { childList: true, subtree: true, attributes: true, characterData: true });
    for (const [node] of chain.slice(1)) observer.observe(node, { childList: true, attributes: node.nodeType === 1 });
    marker.addEventListener(SUMMARY_PUBLIC_ROW_EVENT, onNotice);
    cohort.table.addEventListener('input', onInput, true); cohort.table.addEventListener('change', onInput, true);
    options.signal.addEventListener('abort', onAbort, { once: true });
    timer = ownerWindow.setTimeout(() => revoke('expiry'), 30_000); active.set(doc, witness);
    if (!current()) return undefined;
    return witness;
  } catch { revoke('setup'); return undefined; }
}
