import { runRecordWriteOperation } from '../page-bridge/page-write-runner';
import type { SavedSearchDraftRequest, SavedSearchDraftResult, SavedSearchOccurrenceReceipt } from '../page-bridge/saved-search-draft-contract';
import { isSavedSearchOccurrenceReceipt, isSavedSearchReceiverDiagnostic, validateSavedSearchDraftResult, type SavedSearchReceiverDiagnostic } from '../page-bridge/saved-search-draft-contract';
import { sha256Hex } from '../security/hash';
import { beginHighRiskAction, completeHighRiskAction, type HighRiskAuditEntryV2 } from '../storage/write-power-mode';
import { buildFeatureExclusionContext } from '../storage/feature-exclusions';
import { t } from '../../ui/i18n';
import { getSavedSearchDraftRuntimeSignal } from './saved-search-draft-authorization';
import { createSavedSearchRemovalTransition, type SavedSearchRemovalTransition, type SavedSearchTransitionReason } from './saved-search-removal-transition';

export interface SavedSearchDraftExecution {
  outcome: 'applied' | 'delegated' | 'partial' | 'blocked' | 'unknown';
  affectedCount: number;
  line?: number;
  auditPending: boolean;
  occurrence?: SavedSearchResultOccurrence;
  /** Ephemeral, allowlisted stage evidence for the latest add operation only. */
  diagnostics?: SavedSearchDraftDiagnostics;
  diagnostic?: SavedSearchReceiverDiagnostic | 'content-target' | 'content-runtime' | 'content-evidence' | 'content-stale-before-snapshot' | 'content-snapshot-transport' | 'content-snapshot-invalid' | 'content-stale-after-snapshot' | 'content-audit-intent' | 'content-stale-after-intent' | 'content-apply-response' | 'content-finalization';
}
export interface SavedSearchDraftDiagnostics {
  observer: 'observing' | 'missing-form' | 'missing-machine' | 'owner-mismatch' | 'baseline-bound';
  rawReceipt: 'missing' | 'present';
  nativeRow: 'missing' | 'present';
  confirmation: 'not-attempted' | 'native-row-missing' | 'scope-stale' | 'candidate-count' | 'row-signature' | 'row-count' | 'confirmed';
  /** Present only for a locally observed candidate-count rejection. */
  candidateNodes?: 'zero' | 'one' | 'two-plus';
  /** Sorted, privacy-bounded local history categories; never native values. */
  candidateInvalidations?: readonly SavedSearchCandidateInvalidation[];
}
export type SavedSearchCandidateInvalidation = 'candidate-attribute' | 'candidate-childlist' | 'candidate-text' | 'native-slot-history' | 'rediscovery' | 'removal';
type OccurrenceRefusal = 'history-before-target' | 'history-owner' | 'history-bounds' | 'occurrence-stale' | 'finish-rejected' | 'input-event' | 'change-event' | 'runtime-retired';
/** Local observation only: never sent to MAIN, storage or an authority check. */
export interface SavedSearchRemovalDiagnostic {
  readonly stage: 'unknown' | 'pre-click' | 'start' | 'snapshot' | 'audit-intent' | 'apply-call' | 'probe' | 'before-remove' | 'after-remove' | 'receiver-return' | 'audit-completion' | 'final' | 'terminal-return';
  readonly phase: 'unknown' | 'live' | 'armed' | 'spent' | 'invalid';
  readonly finish: 'unknown' | 'not-observed' | 'attempted' | 'accepted' | 'refused' | 'threw';
  readonly refusal: 'unknown' | 'none' | OccurrenceRefusal | NonNullable<SavedSearchDraftExecution['diagnostic']> | 'probe-rejected' | 'receiver-result' | 'terminal-continuity';
  readonly receiver: 'unknown' | 'validated-applied' | 'validated-delegated' | 'validated-partial' | 'validated-blocked' | 'validated-unknown';
  readonly audit: 'unknown' | 'intent-observed' | 'completion-pending' | 'finalized' | 'unresolved';
  /** First failed CONTENT check after intent; observation only, never authority. */
  readonly intentCheck?: 'not-observed' | 'passed' | 'runtime-lifetime' | 'caller-current' | 'document-continuity' | 'target-form-continuity' | 'native-continuity' | 'frame-continuity' | 'occurrence-current' | 'native-evidence' | 'removal-begin' | 'transition-start';
  readonly transitionReason?: SavedSearchTransitionReason;
}
/** Local revocable DOM continuity, never transported or persisted. */
export interface SavedSearchResultOccurrence {
  readonly receipt: Readonly<SavedSearchOccurrenceReceipt>;
  readonly table: HTMLTableElement;
  isCurrent(): boolean;
  getRevocationReason(): 'input-event' | 'change-event' | 'runtime-retired' | 'scope-stale' | 'candidate-history' | 'removal-consumed' | undefined;
  getRemovalRefusal(): OccurrenceRefusal | undefined;
  createRemovalTransition?(): SavedSearchRemovalTransition | undefined;
  beginRemoval(transition?: SavedSearchRemovalTransition): boolean;
  finishRemoval(transition?: SavedSearchRemovalTransition): boolean;
  /** Passive terminal DOM check only; never revives this spent occurrence. */
  isRemovalCurrent(): boolean;
  dispose(): void;
}
export interface SavedSearchDraftExecutionRequest {
  request: SavedSearchDraftRequest;
  target: HTMLInputElement | HTMLSelectElement;
  isCurrent: () => boolean;
  signal?: AbortSignal;
  occurrence?: SavedSearchResultOccurrence;
  onDiagnostic?(value: Readonly<SavedSearchRemovalDiagnostic>): void;
}

const activeDocuments = new WeakSet<Document>();
const owned = '[id^="nsp-"], [data-nsp-overlay-portal], [data-nsp-field-finder-palette], [data-nsp-workbench]';
const insertionWitnesses = new WeakMap<Document, { dispose(): void }>();
// Positive created-root markers mirror dom-fields/removeInjectedText. A class
// annotation never means that a native field/cell is extension-owned.
const occurrenceOwned = '[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot], [data-nsp-field-id-badge="1"]';
function nativeOccurrenceMarkup(row: HTMLTableRowElement): string {
  const clone = row.cloneNode(true) as HTMLTableRowElement;
  clone.querySelectorAll(occurrenceOwned).forEach(node => { if (!node.matches('td,th,tr,table')) node.remove(); });
  for (const node of [clone, ...clone.querySelectorAll('*')]) {
    node.removeAttribute('class'); node.removeAttribute('style'); node.removeAttribute('data-nsp-field-highlight');
  }
  return clone.outerHTML;
}

/** One bounded service-owned observer per document. Unlike discovery's observer
 * bus this certificate requires synchronous takeRecords before every use. It
 * starts before transport/auth/audit awaits, survives Finder hiding, and is
 * revoked on ambiguous candidate history unless the one-shot receiver correlates
 * its final redraw row. That notice grants nothing without the exact returned
 * receipt; all subsequent row history remains revocable. No persistent MAIN
 * handler/state is added. */
function observeResultInsertion(target: HTMLInputElement | HTMLSelectElement, request: SavedSearchDraftRequest, runtime: AbortSignal) {
  type Witness = { dispose(): void; bindMarker(marker: HTMLElement): void; confirm(value: SavedSearchOccurrenceReceipt): SavedSearchResultOccurrence | undefined; diagnostics(rawReceipt: boolean, nativeRow: boolean): SavedSearchDraftDiagnostics };
  const unavailable = (observer: SavedSearchDraftDiagnostics['observer']): Witness => ({
    dispose: () => {}, bindMarker: () => {}, confirm: () => undefined,
    diagnostics: (rawReceipt, nativeRow) => ({ observer, rawReceipt: rawReceipt ? 'present' : 'missing', nativeRow: nativeRow ? 'present' : 'missing', confirmation: nativeRow ? 'not-attempted' : 'native-row-missing' }),
  });
  if (request.action !== 'add' || !['rffield', 'dffield'].includes(request.dropdownName)) return undefined;
  const doc = target.ownerDocument;
  insertionWitnesses.get(doc)?.dispose();
  const root = doc.documentElement, url = doc.location.href, form = target.form;
  const machine = request.dropdownName === 'rffield' ? 'returnfields' : 'detailfields';
  const tables = doc.querySelectorAll<HTMLTableElement>(`table[id="${machine}_splits"]`);
  if (!form) return unavailable('missing-form');
  if (tables.length !== 1) return unavailable('missing-machine');
  if (tables[0].closest('form') !== form) return unavailable('owner-mismatch');
  const table = tables[0];
  const nativeSlot = (row: Element) => {
    const match = row.id.match(new RegExp(`^${machine}_row_([1-9]\\d{0,2})$`));
    return Boolean(match && row.getAttribute('data-line-number') === match[1]);
  };
  const rows = () => Array.from(table.querySelectorAll<HTMLTableRowElement>(`tr[id^="${machine}_row_"]`))
    .filter(row => row.closest('table') === table && nativeSlot(row) && row.cells.length >= 2 && !row.querySelector('input,select,textarea,[contenteditable]'));
  const baseline = rows();
  if (baseline.length >= 500) return unavailable('baseline-bound');
  let confirmation: SavedSearchDraftDiagnostics['confirmation'] = 'not-attempted';
  let revoked = false, committed = false;
  let revocation: SavedSearchResultOccurrence['getRevocationReason'] extends () => infer Reason ? Reason : never;
  let candidate: HTMLTableRowElement | undefined;
  let candidateCell: HTMLTableCellElement | undefined;
  let candidateValue: string | undefined;
  let finalRows: HTMLTableRowElement[] | undefined;
  let receipt: Readonly<SavedSearchOccurrenceReceipt> | undefined;
  const insertionEvent = 'nsp-saved-search-draft-inserted';
  let marker: HTMLElement | undefined;
  let finalNotice: SavedSearchOccurrenceReceipt | undefined;
  let noticeCount = 0, invalidNotice = false;
  let removalStarted = false, removalObserved = false, removalCount = 0, removalBad = false;
  let removalContinuity: (() => boolean) | undefined;
  let activeTransition: SavedSearchRemovalTransition | undefined;
  let firstRefusal: OccurrenceRefusal | undefined;
  let remainingBytes = 1_000_000;
  const seen = new Map<HTMLTableRowElement, { slots: Set<string>; cell: HTMLTableCellElement | undefined; value: string; invalidations: Set<SavedSearchCandidateInvalidation> }>();
  let candidateNodes: SavedSearchDraftDiagnostics['candidateNodes'];
  let candidateInvalidations: readonly SavedSearchCandidateInvalidation[] | undefined;
  const nativeContinuity = captureNewDraftNativeContinuity(doc, url, request);
  const values = () => Array.from(doc.querySelectorAll<HTMLInputElement>('input[name="searchtype"], input[name="id"], input[name="searchid"]'))
    .map(control => [control, control.value] as const);
  const identity = values();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const dispose = (reason: NonNullable<typeof revocation> = 'candidate-history') => {
    if (revoked) return;
    revoked = true; revocation = reason;
    observer.disconnect();
    doc.removeEventListener(insertionEvent, onInsertionNotice, true);
    if (timer !== undefined) clearTimeout(timer);
    table.removeEventListener('input', onInput, true);
    table.removeEventListener('change', onChange, true);
    runtime.removeEventListener('abort', onRuntimeAbort);
    if (insertionWitnesses.get(doc) === ledger) insertionWitnesses.delete(doc);
  };
  const onInput = () => { if (!revoked) firstRefusal ??= 'input-event'; dispose('input-event'); };
  const onChange = () => { if (!revoked) firstRefusal ??= 'change-event'; dispose('change-event'); };
  const onRuntimeAbort = () => { if (!revoked) firstRefusal ??= 'runtime-retired'; dispose('runtime-retired'); };
  const consider = (node: Node) => {
    if (!(node instanceof Element)) return;
    const added = [...(node.matches(`tr[id^="${machine}_row_"]`) ? [node] : []), ...node.querySelectorAll(`tr[id^="${machine}_row_"]`)];
    for (const element of added) {
      const row = element as HTMLTableRowElement;
      if (!nativeSlot(row)) continue;
      if (baseline.includes(row)) continue;
      const prior = seen.get(row);
      if (prior) prior.invalidations.add('rediscovery');
      else if (seen.size >= 1000) { dispose(); return; }
      else {
        const value = nativeOccurrenceMarkup(row);
        remainingBytes -= value.length;
        if (value.length > 100000 || remainingBytes < 0) { dispose(); return; }
        seen.set(row, { slots: new Set([row.id]), cell: row.cells[1], value, invalidations: new Set() });
      }
    }
  };
  const process = (records: MutationRecord[]) => {
    if (revoked) return;
    // The independently registered bounded ledger retains all provisional
    // history. No page event can create this service-owned transition.
    if (removalStarted && activeTransition) return;
    if (records.length > 2000) { firstRefusal ??= 'history-bounds'; dispose(); return; }
    // MutationRecord nodes are live references. Recover historical native slots
    // before selector-based discovery, even when the old row is now detached,
    // renamed or missing its ID/line attributes and was never entered in seen.
    for (const record of records) {
      if (record.type !== 'attributes' || !(record.target instanceof HTMLTableRowElement) || baseline.includes(record.target)) continue;
      const slot = record.attributeName === 'id' && new RegExp(`^${machine}_row_([1-9]\\d{0,2})$`).test(record.oldValue ?? '') ? record.oldValue
        : record.attributeName === 'data-line-number' && /^[1-9]\d{0,2}$/.test(record.oldValue ?? '') ? `${machine}_row_${record.oldValue}` : undefined;
      if (!slot) continue;
      const row = record.target;
      let state = seen.get(row);
      if (!state) {
        if (seen.size >= 1000) { dispose(); return; }
        // Historical-only entries can never become a valid survivor, so retain
        // no draft markup for them. Their slot is enough to revoke ambiguity.
        state = { slots: new Set<string>(), cell: undefined, value: '', invalidations: new Set() };
        seen.set(row, state);
      }
      state.slots.add(slot); state.invalidations.add('native-slot-history');
    }
    for (const record of records) {
      const element = record.target instanceof Element ? record.target : record.target.parentElement;
      const ownedRoot = element?.closest(occurrenceOwned);
      if (ownedRoot && !ownedRoot.matches('td,th,tr,table')) continue;
      if (record.type === 'attributes' && ['class', 'style', 'data-nsp-field-highlight'].includes(record.attributeName ?? '')) continue;
      if (record.type === 'childList') {
        const changes = [...record.addedNodes, ...record.removedNodes];
        if (changes.length && changes.every(node => node instanceof Element && node.matches(occurrenceOwned) && !node.matches('td,th,tr,table'))) continue;
      }
      const removesExpectedTarget = removalStarted && record.type === 'childList' && candidate
        && [...record.removedNodes].some(node => node === candidate || (node instanceof Element && node.contains(candidate!)));
      if (removesExpectedTarget) removalObserved = true;
      // Arming is not a write boundary: keep the sealed baseline intact until
      // the expected target removal is actually observed in record order.
      if (committed && !removalObserved && finalRows?.some(row => record.target === row || row.contains(record.target)
        || (record.type === 'childList' && [...record.removedNodes].some(node => node === row || (node instanceof Element && node.contains(row)))))) { firstRefusal ??= 'history-before-target'; dispose(); return; }
      if (record.type === 'childList') {
        for (const removed of record.removedNodes) {
          if (removed === table || removed === form || removed === root
            || (removed instanceof Element && (removed.contains(table) || removed.contains(form)))
          ) { firstRefusal ??= 'history-owner'; dispose(); return; }
          for (const [row, state] of seen) {
            if (removed === row || (removed instanceof Element && removed.contains(row))) {
              state.invalidations.add('removal');
              if (removalStarted && row === candidate) removalCount += 1;
            }
          }
        }
        for (const [row, state] of seen) {
          if (record.target === row || row.contains(record.target)) { state.invalidations.add('candidate-childlist'); if (removalStarted && row === candidate) removalBad = true; }
        }
        for (const node of record.addedNodes) {
          if (record.target === table || table.contains(record.target)) consider(node);
        }
      } else if (record.target === table || record.target === form) { firstRefusal ??= 'history-owner'; dispose(); return; }
      else {
        for (const [row, state] of seen) {
          if (record.target === row && record.type === 'attributes') {
            if (record.attributeName === 'id' && record.oldValue) state.slots.add(record.oldValue);
            if (record.attributeName === 'data-line-number' && record.oldValue) state.slots.add(`${machine}_row_${record.oldValue}`);
          }
          if (record.target === row || row.contains(record.target)) {
            state.invalidations.add(record.type === 'attributes' ? 'candidate-attribute' : 'candidate-text');
            if (removalStarted && row === candidate) removalBad = true;
          }
        }
      }
    }
  };
  const observer = new MutationObserver(process);
  const ledger = { dispose };
  observer.observe(doc, { childList: true, subtree: true, attributes: true, attributeOldValue: true, characterData: true });
  insertionWitnesses.set(doc, ledger);
  table.addEventListener('input', onInput, true);
  table.addEventListener('change', onChange, true);
  runtime.addEventListener('abort', onRuntimeAbort, { once: true });
  timer = setTimeout(() => dispose('runtime-retired'), 300_000);
  const isCurrent = () => {
    process(observer.takeRecords());
    const currentRows = rows();
    if (revoked || runtime.aborted || doc !== document || doc.documentElement !== root || doc.location.href !== url
      || !form.isConnected || target.form !== form || !target.isConnected || !nativeContinuity()
      || doc.querySelectorAll(`[id="${machine}_splits"]`).length !== 1 || doc.getElementById(table.id) !== table
      || table.closest('form') !== form || !table.isConnected
      || identity.some(([control, value]) => !control.isConnected || control.value !== value)
      || (committed && (!candidate || !candidateCell || !candidate.isConnected || candidate.closest('table') !== table
        || candidate.cells[1] !== candidateCell || nativeOccurrenceMarkup(candidate) !== candidateValue || seen.get(candidate)?.invalidations.size
        || candidate.querySelector('input, select, textarea, [contenteditable]')
        || currentRows.length !== finalRows?.length || currentRows.some((row, index) => row !== finalRows?.[index])))) {
      if (!revoked) firstRefusal ??= 'occurrence-stale';
      dispose(runtime.aborted ? 'runtime-retired' : (doc !== document || doc.documentElement !== root || doc.location.href !== url) ? 'scope-stale' : 'candidate-history');
    }
    return !revoked;
  };
  const onInsertionNotice = (event: Event) => {
    // This page-visible notification is correlation only. Authority still
    // requires the exact typed Apply receipt after transport/finalization.
    noticeCount += 1;
    if (noticeCount !== 1 || revoked || committed) { invalidNotice = true; return; }
    try {
      process(observer.takeRecords());
      const raw: unknown = (event as CustomEvent<unknown>).detail;
      if (typeof raw !== 'string' || raw.length > 2048) throw new Error();
      const detail: unknown = JSON.parse(raw);
      if (!detail || typeof detail !== 'object' || Array.isArray(detail)
        || Object.keys(detail).length !== 3 || !('phase' in detail) || detail.phase !== 'inserted'
        || !('markerId' in detail) || detail.markerId !== marker?.id
        || !('receipt' in detail) || !isSavedSearchOccurrenceReceipt(detail.receipt)) throw new Error();
      const value = detail.receipt, row = event.target;
      if (!marker?.isConnected || marker.closest('form') !== form || !isCurrent()
        || !value.nativeRow || value.fieldId !== request.fieldValues?.[0] || value.dropdownName !== request.dropdownName
        || !(row instanceof HTMLTableRowElement) || baseline.includes(row) || row.closest('table') !== table
        || !nativeSlot(row) || row.id !== value.nativeRow.id || row.getAttribute('data-line-id') !== value.nativeRow.key
        || !row.cells[1] || row.querySelector('input,select,textarea,[contenteditable]')) throw new Error();
      const valueMarkup = nativeOccurrenceMarkup(row), currentRows = rows();
      if (valueMarkup.length > 100000 || sha256Hex(valueMarkup) !== value.nativeRow.revision
        || currentRows.length !== baseline.length + 1 || currentRows[value.line] !== row) throw new Error();
      // SDK-verified redraws before this notice are provisional. From this
      // exact target onward retain every mutation, including same-markup ABA.
      // No occurrence is exposed until confirm compares the returned receipt.
      seen.clear();
      seen.set(row, { slots: new Set([row.id]), cell: row.cells[1], value: valueMarkup, invalidations: new Set() });
      finalNotice = structuredClone(value);
    } catch { invalidNotice = true; }
  };
  return {
    dispose,
    bindMarker(value: HTMLElement): void {
      if (marker || revoked) { invalidNotice = true; return; }
      marker = value;
      doc.addEventListener(insertionEvent, onInsertionNotice, true);
    },
    diagnostics(rawReceipt: boolean, nativeRow: boolean): SavedSearchDraftDiagnostics {
      return { observer: 'observing', rawReceipt: rawReceipt ? 'present' : 'missing', nativeRow: nativeRow ? 'present' : 'missing', confirmation,
        ...(candidateNodes ? { candidateNodes } : {}), ...(candidateInvalidations?.length ? { candidateInvalidations } : {}) };
    },
    confirm(value: SavedSearchOccurrenceReceipt): SavedSearchResultOccurrence | undefined {
      if (!value.nativeRow) { confirmation = 'native-row-missing'; dispose(); return undefined; }
      if (!isCurrent()) { confirmation = 'scope-stale'; dispose(); return undefined; }
      if (noticeCount && (invalidNotice || !finalNotice || finalNotice.fieldId !== value.fieldId
        || finalNotice.dropdownName !== value.dropdownName || finalNotice.line !== value.line || finalNotice.revision !== value.revision
        || finalNotice.nativeRow?.id !== value.nativeRow.id || finalNotice.nativeRow.key !== value.nativeRow.key
        || finalNotice.nativeRow.revision !== value.nativeRow.revision)) {
        confirmation = 'candidate-count'; dispose(); return undefined;
      }
      const matches = [...seen].filter(([, state]) => state.slots.has(value.nativeRow!.id));
      if (matches.length !== 1 || matches[0][1].invalidations.size) {
        candidateNodes = matches.length === 0 ? 'zero' : matches.length === 1 ? 'one' : 'two-plus';
        candidateInvalidations = [...new Set(matches.flatMap(([, state]) => [...state.invalidations]))].sort();
        confirmation = 'candidate-count'; dispose(); return undefined;
      }
      [candidate] = matches[0]; candidateCell = matches[0][1].cell; candidateValue = matches[0][1].value;
      if (!candidateCell || candidate.getAttribute('data-line-id') !== value.nativeRow.key
        || candidateValue.length > 100000 || sha256Hex(candidateValue) !== value.nativeRow.revision) { confirmation = 'row-signature'; dispose(); return undefined; }
      const currentRows = rows();
      // Numeric position only correlates an already unique observed insertion;
      // field attribution comes exclusively from the verified SDK receipt.
      if (value.fieldId !== request.fieldValues?.[0] || value.dropdownName !== request.dropdownName
        || currentRows.length !== baseline.length + 1 || currentRows[value.line] !== candidate
        || candidate.getAttribute('data-line-number') !== String(value.line + 1)
        || candidate.id !== `${machine}_row_${value.line + 1}`) { confirmation = 'row-count'; dispose(); return undefined; }
      receipt = Object.freeze({ ...value, nativeRow: Object.freeze({ ...value.nativeRow }) }); finalRows = currentRows; committed = true;
      if (!isCurrent()) { confirmation = 'scope-stale'; return undefined; }
      confirmation = 'confirmed';
      doc.removeEventListener(insertionEvent, onInsertionNotice, true);
      return { receipt, table, isCurrent, getRevocationReason: () => revocation, getRemovalRefusal: () => firstRefusal, dispose,
        createRemovalTransition() {
          if (activeTransition || removalStarted || !request.joinId || request.dropdownName !== 'rffield' || !table.contains(target)
            || !target.closest('tr') || target.closest('tr')!.id.startsWith('returnfields_row_') || currentRows.at(-1) !== candidate || !isCurrent()) return undefined;
          activeTransition = createSavedSearchRemovalTransition(table, candidate!, sha256Hex, crypto.randomUUID()); return activeTransition;
        },
        isRemovalCurrent() {
          try { return revocation === 'removal-consumed' && Boolean(removalContinuity?.()); }
          catch { return false; }
        },
        beginRemoval(transition) {
          if (removalStarted || !isCurrent()) return false;
          if (transition && transition !== activeTransition) return false;
          removalStarted = true;
          return true;
        },
        finishRemoval(transition) {
          if (activeTransition && transition === activeTransition) {
            const valid = !revoked && removalStarted && transition.isAccepted() && transition.isCurrent() && nativeContinuity() && !runtime.aborted;
            if (valid) removalContinuity = () => transition.isCurrent() && nativeContinuity() && !runtime.aborted;
            else firstRefusal ??= 'finish-rejected';
            dispose(valid ? 'removal-consumed' : 'candidate-history');
            return valid;
          }
          process(observer.takeRecords());
          const liveRows = rows();
          const targetHistory = [...seen.values()].filter(state => state.slots.has(receipt!.nativeRow!.id));
          const valid = !revoked && removalStarted && removalCount === 1 && !removalBad
            && !candidate!.isConnected && targetHistory.length === 1
            && !liveRows.some(row => row.getAttribute('data-line-id') === receipt!.nativeRow!.key)
            && liveRows.length === finalRows!.length - 1
            && doc === document && doc.documentElement === root && doc.location.href === url
            && form.isConnected && target.form === form && table.isConnected && table.closest('form') === form
            && doc.getElementById(table.id) === table && nativeContinuity() && !runtime.aborted;
          if (valid) {
            const ancestors: [Node, Node | null][] = [];
            let ancestor: Node | null = table;
            while (ancestor && ancestors.length < 64) { ancestors.push([ancestor, ancestor.parentNode]); ancestor = ancestor.parentNode; }
            const ancestryBounded = !ancestor;
            const targetFormAttribute = target.getAttribute('form'), targetId = target.id, targetName = target.name;
            const formId = form.getAttribute('id'), formName = form.getAttribute('name');
            const survivors: { row: HTMLTableRowElement; cells: HTMLTableCellElement[]; markup: string }[] = [];
            let bytes = 0, bounded = true;
            for (const row of liveRows) {
              const markup = nativeOccurrenceMarkup(row); bytes += markup.length;
              if (markup.length > 100000 || bytes > 1_000_000) { bounded = false; break; }
              survivors.push({ row, cells: Array.from(row.cells), markup });
            }
            // The insertion observer is about to retire. Before rendering the
            // later audit return, recheck actual public nodes, never a Finder
            // cache or a same-markup replacement. This is no write authority.
            removalContinuity = () => {
              const currentRows = rows();
              return ancestryBounded && bounded && !runtime.aborted && doc === document && doc.documentElement === root && doc.location.href === url
                && form.isConnected && target.isConnected && target.form === form && table.isConnected && table.closest('form') === form
                && target.id === targetId && doc.getElementById(targetId) === target && target.name === targetName && target.getAttribute('form') === targetFormAttribute
                && form.getAttribute('id') === formId && form.getAttribute('name') === formName
                && doc.querySelectorAll(`[id="${machine}_splits"]`).length === 1 && doc.getElementById(table.id) === table
                && ancestors.every(([node, parent]) => node.parentNode === parent) && nativeContinuity()
                && currentRows.length === survivors.length && survivors.every((entry, index) => currentRows[index] === entry.row
                  && entry.row.cells.length === entry.cells.length && entry.cells.every((cell, slot) => entry.row.cells[slot] === cell)
                  && nativeOccurrenceMarkup(entry.row) === entry.markup);
            };
          }
          // Consuming this DOM certificate is not a successful receiver/audit
          // outcome. Keep it distinguishable from invalid history while those
          // boundaries are still pending; the occurrence remains unusable.
          if (!valid) firstRefusal ??= 'finish-rejected';
          dispose(valid ? 'removal-consumed' : 'candidate-history');
          return valid;
        },
      };
    },
  };
}

/** Revocation only: MAIN still certifies route, native identity/type and SDK.
 * Value hashes cannot detect an identical clone of the separate main form or
 * its native identity/type controls between the two one-shot operations. */
function captureNewDraftNativeContinuity(doc: Document, url: string, request: SavedSearchDraftRequest): () => boolean {
  const flags = new URL(url).searchParams.getAll('e');
  if (flags.length !== 1 || flags[0] !== 'F' || request.dropdownName !== 'rffield'
    || (request.action !== 'add' && request.action !== 'remove')) return () => true;
  const read = () => {
    const forms = Array.from(doc.querySelectorAll<HTMLFormElement>('form[id="main_form"], form[name="main_form"]'));
    const types = Array.from(doc.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input[name="searchtype"], input#searchtype, select[name="searchtype"], select#searchtype'));
    const identities = Array.from(doc.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea'))
      .filter(control => control.form && forms.includes(control.form)
        && (control.id === 'id' || control.name === 'id' || control.id === 'searchid' || control.name === 'searchid'));
    const controls = [...types, ...identities];
    return { forms, controls, owners: controls.map(control => control.form),
      attributes: JSON.stringify([forms.map(form => [form.getAttribute('id'), form.getAttribute('name')]),
        controls.map(control => [control.tagName, control.id, control.name, control.type, control.getAttribute('form')])]) };
  };
  const original = read();
  // A missing/ambiguous initial source remains the receiver's typed refusal,
  // never permission inferred from this content-world reference capture.
  return () => {
    const current = read();
    return current.attributes === original.attributes && current.forms.length === original.forms.length
      && current.controls.length === original.controls.length
      && current.forms.every((form, index) => form === original.forms[index] && form.isConnected)
      && current.controls.every((control, index) => control === original.controls[index]
        && control.isConnected && control.form === original.owners[index]);
  };
}

/** Supplemental content-world evidence. Never logged, exported or persisted. */
function captureNativeEvidence(doc: Document): string | undefined {
  const fields = Array.from(doc.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea'));
  if (fields.length > 2000) return undefined;
  const values = fields.filter((field) => !field.closest(owned)
    && !/^(password|file|button|submit|reset|image)$/i.test(field.type)
    && !/(csrf|token|session|nonce|password|credential|secret)/i.test(`${field.name} ${field.id}`)).map((field) => [
    field.id, field.name, field.value, field.disabled,
    field.tagName === 'INPUT' ? (field as HTMLInputElement).checked : null,
    field.tagName === 'SELECT' ? Array.from((field as HTMLSelectElement).options).map((option) => [option.value, option.selected]) : null,
  ]);
  const rows = Array.from(doc.querySelectorAll('[id^="returnfields_row_"], [id^="detailfields_row_"], .ns-dropdown[data-options]'));
  if (rows.length > 1000) return undefined;
  const evidence = JSON.stringify([values, rows.map((row) => [row.id, row.getAttribute('data-options'), row.textContent])]);
  return evidence.length <= 1_500_000 ? sha256Hex(evidence) : undefined;
}

function savedSearchDraftBaseOutcomeMessage(result: SavedSearchDraftExecution): string {
  if (result.auditPending) return t('fieldOptionDraftAuditPending', 'The draft action has an unresolved audit outcome. Review the native draft before another action.');
  switch (result.outcome) {
    case 'blocked': return t('fieldOptionDraftBlocked', 'Draft editing was blocked. Review the current editable search and its diagnostics before retrying.');
    case 'partial': return t('fieldOptionDraftPartial', 'Only part of the draft action was verified. Processing stopped; review the native draft before retrying.');
    case 'unknown': return t('fieldOptionDraftUnknown', 'The draft outcome could not be verified. Do not repeat the action without checking NetSuite.');
    case 'delegated': return t('fieldOptionDraftDelegated', 'Selection handed to NetSuite. Continue in its native dialog; no search was saved.');
    case 'applied': return t('fieldOptionDraftApplied', 'The draft change was verified. No search was saved.');
  }
}

export function savedSearchDraftOutcomeMessage(result: SavedSearchDraftExecution): string {
  const base = savedSearchDraftBaseOutcomeMessage(result);
  const diagnostic = result.diagnostic;
  if (result.auditPending || result.outcome === 'applied' || !diagnostic) return base;
  if (!isSavedSearchReceiverDiagnostic(diagnostic) && !['content-target', 'content-runtime', 'content-evidence', 'content-stale-before-snapshot', 'content-snapshot-transport', 'content-snapshot-invalid', 'content-stale-after-snapshot', 'content-audit-intent', 'content-stale-after-intent', 'content-apply-response', 'content-finalization'].includes(diagnostic)) return base;
  return `${base} ${t('fieldOptionDraftDiagnosticStage', 'Verification stage, not a confirmed cause:')} [${diagnostic}]`;
}

/** Machine-readable, privacy-bounded Finder readout. It identifies a stopped
 * verification stage only; it neither proves a native cause nor grants access. */
export function savedSearchDraftDiagnosticReadout(result: SavedSearchDraftExecution): string | undefined {
  const diagnostic = result.diagnostics;
  if (!diagnostic || diagnostic.confirmation === 'confirmed') return undefined;
  const candidate = diagnostic.candidateNodes ? `;candidateNodes=${diagnostic.candidateNodes}` : '';
  const invalidations = diagnostic.candidateInvalidations?.length ? `;candidateInvalidations=${diagnostic.candidateInvalidations.join(',')}` : '';
  return `${t('fieldOptionDraftDiagnosticStage', 'Verification stage, not a confirmed cause:')} [observer=${diagnostic.observer};rawReceipt=${diagnostic.rawReceipt};nativeRow=${diagnostic.nativeRow};confirmation=${diagnostic.confirmation}${candidate}${invalidations}]`;
}

/** One explicit gesture, durable intent, frozen target and no automatic retry. */
export async function runAuditedSavedSearchDraft(input: SavedSearchDraftExecutionRequest): Promise<SavedSearchDraftExecution> {
  const diagnostic: { -readonly [Key in keyof SavedSearchRemovalDiagnostic]: SavedSearchRemovalDiagnostic[Key] } = {
    stage: 'unknown', phase: 'unknown', finish: 'unknown', refusal: 'unknown', receiver: 'unknown', audit: 'unknown',
    intentCheck: 'not-observed',
    transitionReason: 'not-observed',
  };
  let lastPublished: Readonly<SavedSearchRemovalDiagnostic> | undefined;
  const captureRefusal = () => {
    try {
      const reason = input.occurrence?.getRemovalRefusal();
      if (reason && diagnostic.refusal === 'unknown') diagnostic.refusal = reason;
    } catch { /* Optional diagnostic readers cannot affect the operation. */ }
  };
  const publish = (stage: SavedSearchRemovalDiagnostic['stage']) => {
    diagnostic.stage = stage; captureRefusal();
    if (lastPublished && (['stage', 'phase', 'finish', 'refusal', 'receiver', 'audit', 'intentCheck', 'transitionReason'] as const).every(key => lastPublished![key] === diagnostic[key])) return;
    lastPublished = Object.freeze({ ...diagnostic });
    try { input.onDiagnostic?.(lastPublished); } catch { /* Observation grants no authority. */ }
  };
  const refuse = (reason: SavedSearchRemovalDiagnostic['refusal']) => {
    captureRefusal(); if (diagnostic.refusal === 'unknown') diagnostic.refusal = reason;
  };
  publish('start');
  const blocked: SavedSearchDraftExecution = { outcome: 'blocked', affectedCount: 0, auditPending: false };
  const stop = (reason: SavedSearchDraftExecution['diagnostic']): SavedSearchDraftExecution => {
    refuse(reason ?? 'unknown'); publish('final'); return { ...blocked, diagnostic: reason };
  };
  const doc = input.target.ownerDocument;
  const root = doc.documentElement;
  const url = doc.location.href;
  const frame = doc.defaultView?.frameElement;
  const form = input.target.form;
  const formAttribute = input.target.getAttribute('form');
  // This content service never retargets an operation into a foreign document.
  if (doc !== document || doc.defaultView !== window || activeDocuments.has(doc)
    || !form || form.ownerDocument !== doc || !form.isConnected) return stop('content-target');
  const runtimeSignal = getSavedSearchDraftRuntimeSignal(url, doc);
  if (!runtimeSignal) return stop('content-runtime');
  const nativeContinuity = captureNewDraftNativeContinuity(doc, url, input.request);
  const insertion = observeResultInsertion(input.target, input.request, runtimeSignal);
  let transferred = false;
  const evidence = captureNativeEvidence(doc);
  if (!evidence) { insertion?.dispose(); return stop('content-evidence'); }
  const request = structuredClone(input.request);
  let removalPhase: 'live' | 'armed' | 'spent' | 'invalid' = 'live';
  if (input.occurrence) diagnostic.phase = removalPhase;
  const removalSpent = (): boolean => removalPhase === 'spent';
  if (input.occurrence && (request.action !== 'remove' || JSON.stringify(request.expectedOccurrence) !== JSON.stringify(input.occurrence.receipt)
    || !input.occurrence.isCurrent())) { insertion?.dispose(); return stop('content-target'); }
  let transition: SavedSearchRemovalTransition | undefined;
  try { transition = input.occurrence?.createRemovalTransition?.(); }
  catch { input.occurrence?.dispose(); return stop('content-target'); }
  if (transition) request.transitionPlan = transition.plan;
  let terminalResult: SavedSearchDraftExecution | undefined;
  let checkingIntent = false;
  // Record the already evaluated boolean, in place: never replay a guard or
  // publish between guards (occurrence/transition checks can drain or consume).
  const intentCheck = (value: boolean, check: Exclude<NonNullable<SavedSearchRemovalDiagnostic['intentCheck']>, 'not-observed' | 'passed'>): boolean => {
    if (checkingIntent && !value && diagnostic.intentCheck === 'not-observed') diagnostic.intentCheck = check;
    return value;
  };
  const baseCurrent = (): boolean => intentCheck(!runtimeSignal.aborted && !input.signal?.aborted, 'runtime-lifetime')
    && intentCheck(input.isCurrent(), 'caller-current')
    && intentCheck(doc.documentElement === root && doc.location.href === url, 'document-continuity')
    && intentCheck(input.target.isConnected && doc.getElementById(request.inputId) === input.target
      && form.isConnected && input.target.form === form && input.target.getAttribute('form') === formAttribute, 'target-form-continuity')
    && intentCheck(nativeContinuity(), 'native-continuity')
    && intentCheck(!frame || (frame.isConnected && (frame as HTMLIFrameElement).contentDocument === doc), 'frame-continuity');
  const current = (): boolean => baseCurrent() && intentCheck(!input.occurrence
    || (transition && removalPhase === 'armed' && transition.isCurrent())
    || ((removalPhase === 'live' || removalPhase === 'armed') && input.occurrence.isCurrent()), 'occurrence-current');
  const unchanged = (): boolean => current() && intentCheck(captureNativeEvidence(doc) === evidence, 'native-evidence');
  if (!unchanged()) { insertion?.dispose(); transition?.dispose(); return stop('content-stale-before-snapshot'); }
  activeDocuments.add(doc);
  let intent: HighRiskAuditEntryV2 | undefined;
  let dispatched = false;
  // Revocation only, never authority/credentials or a hostile-page boundary.
  // A synchronous node-local probe checks the original content-world form even
  // before MAIN first captures it. A cloned marker has no owning listener.
  const marker = doc.createElement('span');
  marker.id = `nsp-draft-${crypto.randomUUID()}`;
  marker.hidden = true;
  marker.setAttribute('data-nsp-draft-lifetime', '');
  insertion?.bindMarker(marker);
  const ownershipProbe = 'nsp-saved-search-draft-current';
  const observedFinish = () => {
    diagnostic.finish = 'attempted';
    try {
      const result = input.occurrence!.finishRemoval(transition);
      diagnostic.finish = result ? 'accepted' : 'refused'; return result;
    } catch (error) { diagnostic.finish = 'threw'; throw error; }
  };
  const revalidate = (event: Event) => {
    let stage: SavedSearchRemovalDiagnostic['stage'] = 'probe';
    try {
      if (event.target !== marker || !event.cancelable) { removalPhase = 'invalid'; revoke(); return; }
      const rawDetail: unknown = (event as CustomEvent).detail;
      if (rawDetail === undefined || rawDetail === null) {
        if (current()) event.preventDefault(); else { removalPhase = 'invalid'; revoke(); }
        return;
      }
      // String detail crosses Firefox MAIN/content worlds without cloneInto.
      // MDN CustomEvent documents that non-string detail can throw there.
      if (typeof rawDetail !== 'string' || rawDetail.length > 1024) { removalPhase = 'invalid'; revoke(); return; }
      const detail: unknown = JSON.parse(rawDetail);
      const expected = request.expectedOccurrence;
      if (!input.occurrence || !expected || !detail || typeof detail !== 'object' || Array.isArray(detail)
        || Object.keys(detail).length !== 4 || Object.keys(detail).some(key => !['phase', 'revision', 'line', 'fieldId'].includes(key))
        || !('revision' in detail) || detail.revision !== expected.revision || !('line' in detail) || detail.line !== expected.line
        || !('fieldId' in detail) || detail.fieldId !== expected.fieldId || !('phase' in detail)) {
        removalPhase = 'invalid'; revoke(); return;
      }
      stage = detail.phase === 'before-remove' ? 'before-remove' : detail.phase === 'after-remove' ? 'after-remove' : 'probe';
      if (transition && removalPhase === 'armed' && ['before-remove', 'after-remove'].includes(String(detail.phase)) && baseCurrent() && transition.isCurrent()) {
        // Revocation probe only: no positive consumption/receipt from page events.
        event.preventDefault();
      } else if (detail.phase === 'before-remove' && removalPhase === 'live' && current() && input.occurrence.beginRemoval()) {
        removalPhase = 'armed'; event.preventDefault();
      } else if (detail.phase === 'after-remove' && removalPhase === 'armed' && baseCurrent() && observedFinish()) {
        removalPhase = 'spent'; event.preventDefault();
      } else { removalPhase = 'invalid'; revoke(); }
    } catch { removalPhase = 'invalid'; revoke(); }
    finally {
      diagnostic.phase = removalPhase;
      if (removalPhase === 'invalid') refuse('probe-rejected');
      publish(stage);
    }
  };
  const revoke = () => {
    marker.removeEventListener(ownershipProbe, revalidate);
    marker.remove();
  };
  marker.addEventListener(ownershipProbe, revalidate);
  input.signal?.addEventListener('abort', revoke, { once: true });
  runtimeSignal.addEventListener('abort', revoke, { once: true });
  const complete = async (result: SavedSearchDraftExecution): Promise<SavedSearchDraftExecution> => {
    revoke(); // A timeout must revoke before waiting for durable finalization.
    if (!intent) return result;
    diagnostic.audit = 'completion-pending'; publish('audit-completion');
    try {
      await completeHighRiskAction(intent, {
        status: result.outcome === 'applied' ? 'success' : result.outcome === 'blocked' ? 'blocked'
          : result.outcome === 'partial' ? 'error' : 'delegated-unobservable',
        result: `Saved Search draft action ${result.outcome}; ${result.affectedCount} verified changes. No native save invoked.`,
      });
      diagnostic.audit = 'finalized';
      if (result.outcome === 'applied' && diagnostic.refusal === 'unknown') diagnostic.refusal = 'none';
      publish('audit-completion');
      return result;
    } catch { diagnostic.audit = 'unresolved'; refuse('content-finalization'); publish('audit-completion'); return { ...result, auditPending: true, diagnostic: 'content-finalization' }; }
  };
  let phase: SavedSearchDraftExecution['diagnostic'] = 'content-snapshot-transport';
  try {
    const snapshotOperation = { ...request, kind: 'savedSearchDraftSnapshot' as const, url };
    publish('snapshot');
    const snapshot = await runRecordWriteOperation(snapshotOperation, 5000);
    if (!unchanged()) return stop('content-stale-after-snapshot');
    if (!snapshot.ok) return stop('content-snapshot-transport');
    if (!snapshot.data || typeof snapshot.data !== 'object' || !validateSavedSearchDraftResult(snapshotOperation, snapshot.data as unknown as Record<string, unknown>)) return stop('content-snapshot-invalid');
    if ('rejected' in snapshot.data && snapshot.data.rejected === true) return stop(snapshot.data.diagnostic);
    if (!('hash' in snapshot.data) || typeof snapshot.data.hash !== 'string') return stop('content-snapshot-invalid');
    const hash = snapshot.data.hash;
    phase = 'content-audit-intent';
    publish('audit-intent');
    intent = await beginHighRiskAction({
      actionId: 'edit-current-draft',
      featureId: 'saved-search-draft-editor',
      operation: 'savedSearchDraftEdit',
      riskLevel: 'write',
      pageUrl: url,
      targetUrl: url,
      role: buildFeatureExclusionContext(url, doc).role,
      target: `saved-search-draft:${request.dropdownName}`,
      safeguards: {
        backup: { hash: 'not-applicable', state: 'not-created' }, dryRun: false,
        payload: { hash: `sha256:${hash}`, marker: `saved-search-draft:${request.action}` },
      },
    });
    diagnostic.audit = 'intent-observed'; publish('audit-intent');
    checkingIntent = true;
    if (!unchanged()) return await complete(stop('content-stale-after-intent'));
    form.appendChild(marker);
    if (transition) {
      const observeStart = (started: boolean): boolean => {
        try {
          const reason = transition!.getStartReason();
          diagnostic.transitionReason = ['not-observed', 'none', 'history', 'lifecycle', 'control-state', 'entry', 'consumed', 'limits', 'unknown'].includes(reason) ? reason : 'unknown';
        } catch { diagnostic.transitionReason = 'unknown'; }
        return started;
      };
      if (!intentCheck(input.occurrence!.beginRemoval(transition), 'removal-begin')
        || !intentCheck(observeStart(transition.start()), 'transition-start')) return await complete(stop('content-stale-after-intent'));
      removalPhase = 'armed'; diagnostic.phase = removalPhase;
    }
    if (diagnostic.intentCheck === 'not-observed') diagnostic.intentCheck = 'passed';
    checkingIntent = false;
    dispatched = true;
    phase = 'content-apply-response';
    const applyOperation = { ...request, kind: 'savedSearchDraftApply' as const, expectedHash: hash, auditId: intent.id, cancelMarkerId: marker.id, url };
    publish('apply-call');
    const response = await runRecordWriteOperation(applyOperation, 5000);
    // Once dispatched, closing the panel cannot undo the native action. The
    // durable outcome is still finalized, but the caller must suppress stale UI.
    if (!response.ok || !response.data || typeof response.data !== 'object' || !validateSavedSearchDraftResult(applyOperation, response.data as unknown as Record<string, unknown>)) {
      refuse('content-apply-response'); publish('receiver-return');
      return await complete({ outcome: 'unknown', affectedCount: 0, auditPending: false, diagnostic: 'content-apply-response' });
    }
    const result = response.data as Extract<SavedSearchDraftResult, { kind: 'savedSearchDraftApply' }>;
    if (transition && result.outcome === 'applied') {
      if (!result.removalReceipt || !baseCurrent() || !transition.accept(result.removalReceipt.segments) || !observedFinish()) {
        removalPhase = 'invalid'; refuse('content-apply-response');
        return await complete({ outcome: 'unknown', affectedCount: 0, auditPending: false, diagnostic: 'content-apply-response' });
      }
      removalPhase = 'spent'; diagnostic.phase = removalPhase;
    }
    diagnostic.receiver = `validated-${result.outcome}`;
    if (result.outcome !== 'applied') refuse(result.diagnostic && isSavedSearchReceiverDiagnostic(result.diagnostic) ? result.diagnostic : 'receiver-result');
    publish('receiver-return');
    if (result.outcome !== 'blocked' && !(input.occurrence ? baseCurrent() && removalSpent() : current())) { refuse('content-apply-response'); return await complete({ outcome: 'unknown', affectedCount: 0, auditPending: false, diagnostic: 'content-apply-response' }); }
    const finalized = await complete({ outcome: result.outcome, affectedCount: result.affectedCount, line: result.line, auditPending: false, ...(result.diagnostic && isSavedSearchReceiverDiagnostic(result.diagnostic) ? { diagnostic: result.diagnostic } : {}) });
    terminalResult = finalized;
    if (transition && finalized.outcome === 'applied' && finalized.auditPending) {
      return { ...finalized, outcome: 'unknown', affectedCount: 0 };
    }
    if (transition && finalized.outcome === 'applied' && (!baseCurrent() || !transition.isCurrent())) {
      refuse('terminal-continuity'); return { ...finalized, outcome: 'unknown', affectedCount: 0, diagnostic: 'content-apply-response' };
    }
    if (finalized.outcome === 'applied' && !finalized.auditPending && insertion) {
      const receipt = result.receipt;
      const occurrence = receipt && current() ? insertion.confirm(receipt) : undefined;
      finalized.diagnostics = insertion.diagnostics(Boolean(receipt), Boolean(receipt?.nativeRow));
      if (occurrence) { finalized.occurrence = occurrence; transferred = true; }
    }
    return finalized;
  } catch {
    refuse(phase);
    return await complete({ outcome: dispatched ? 'unknown' : 'blocked', affectedCount: 0, auditPending: false, diagnostic: phase });
  } finally {
    revoke();
    input.signal?.removeEventListener('abort', revoke);
    runtimeSignal.removeEventListener('abort', revoke);
    activeDocuments.delete(doc);
    // Snapshot observations before generic disposal can erase their provenance.
    if (diagnostic.finish === 'unknown') diagnostic.finish = 'not-observed';
    publish('final');
    if (transition && terminalResult?.outcome === 'applied' && (!baseCurrent() || !transition.isCurrent())) {
      Object.assign(terminalResult, { outcome: 'unknown', affectedCount: 0, diagnostic: 'content-apply-response' });
    }
    transition?.dispose();
    if (!transferred) insertion?.dispose();
    input.occurrence?.dispose();
  }
}
