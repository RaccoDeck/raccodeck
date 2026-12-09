import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { isInsideRaccoDeckOwnedSurface } from '../../core/netsuite/dom-fields';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { sha256Hex } from '../../core/security/hash';
import { runSavedSearchSummaryPublicRowOperation } from '../../core/page-bridge/page-write-runner';
import type { SavedSearchSummaryPublicRowApply } from '../../core/page-bridge/saved-search-summary-native-contract';
import { captureSummaryPublicCohort, type SummaryPublicCohort } from '../../core/write/saved-search-summary-public-cohort';
import { createSummaryPublicCohortWitness, createSummaryPublicAdmissionHistory, type SummaryPublicAdmissionHistory, type SummaryPublicCohortWitness, type SummaryPublicWitnessRevocation } from '../../core/write/saved-search-summary-public-witness';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import { registerSavedSearchSummaryRuntime } from '../../core/write/saved-search-summary-authorization';
import {
  beginHighRiskAction,
  completeHighRiskAction,
  type CreateHighRiskAuditEntryV2Input,
} from '../../core/storage/write-power-mode';
import { t } from '../../ui/i18n';
import { reserveOwnedAppearance, sanitizeOwnedAppearanceDiagnostic, type OwnedAppearanceDiagnostic, type OwnedAppearanceReservation, type OwnedAppearanceLease } from '../../core/ui-kit/owned-appearance-coordination';
import { captureSummaryTargets, summaryTargetsAreCurrent, summaryTargetsSupportValue, type SummaryTargets } from './summary-targets';

const TOOLBAR_ID = 'nsp-summary-mass-setter-toolbar';
const statusTimers = new WeakMap<Document, number>();
const toolbarOwners = new WeakMap<Document, HTMLElement>();
const toolbarTransactions = new WeakMap<Document, AbortController>();
const toolbarAvailabilityRefreshers = new WeakMap<Document, () => void>();
const toolbarObservers = new WeakMap<Document, () => void>();
let toolbarSequence = 0;
let visibleOperationSequence = 0;
let activeDocument: Document | undefined;
let activeScope: FeatureContext['scope'];
const visibleGestureState = new WeakMap<Document, { root: Element; url: string; locked: boolean; running: boolean }>();

export const SUMMARY_OPTIONS = [
  { value: '', label: '-- None (Reset) --' },
  { value: 'GROUP', label: 'Group' },
  { value: 'SUM', label: 'Sum' },
  { value: 'COUNT', label: 'Count' },
  { value: 'AVG', label: 'Average' },
  { value: 'MIN', label: 'Minimum' },
  { value: 'MAX', label: 'Maximum' },
];

function auditHash(value: unknown): `sha256:${string}` {
  return `sha256:${sha256Hex(JSON.stringify(value))}`;
}

function gestureLock(doc: Document): { locked: boolean; running: boolean } {
  const root = doc.documentElement, url = doc.location.href;
  const current = visibleGestureState.get(doc);
  if (current?.root === root && current.url === url) return current;
  const next = { root, url, locked: false, running: false };
  visibleGestureState.set(doc, next);
  return next;
}

function summaryUnavailableReason(targets: SummaryTargets, targetValue: string, doc?: Document): string | undefined {
  if (!targets.ok && doc && (targetValue === '' || targetValue === 'GROUP')) {
    const cohort = captureSummaryPublicCohort(doc), lock = gestureLock(doc);
    if (cohort?.rows.some(row => row.eligible) && !lock.locked && !lock.running) return undefined;
  }
  if (!targets.ok) {
    if (targets.reason === 'ambiguous') return t('summaryMassSetterAmbiguous', 'Summary controls are ambiguous. No fields will be changed.');
    if (targets.reason === 'empty') return t('summaryMassSetterNoEligible', 'No visible, enabled Results summary controls are available.');
    return t('summaryMassSetterUnsupported', 'Bulk summary changes are not supported for this Results editor yet. No fields will be changed.');
  }
  if (!summaryTargetsSupportValue(targets, targetValue)) return t('summaryMassSetterValueUnavailable', 'The selected summary type is unavailable for one or more visible Results rows.');
  return undefined;
}

function buildVisibleSummaryGestureAuditInput(targetValue: string, baseline: SummaryPublicCohort, pageUrl: string, role?: string): Omit<CreateHighRiskAuditEntryV2Input, 'status'> {
  return {
    actionId: 'apply-visible-summary-controller', featureId: 'saved-search-summary-mass-setter', operation: 'savedSearchSummaryApply',
    pageUrl, targetUrl: pageUrl, role, result: 'Saved Search public Summary row intent recorded.', riskLevel: 'write',
    target: `visible-summary-rows:${baseline.rows.filter(row => row.eligible).length}`,
    safeguards: { backup: { hash: 'not-applicable', state: 'not-created' }, dryRun: false,
      payload: { hash: auditHash({ targetValue, label: targetValue === 'GROUP' ? 'Group' : '', batchFingerprint: baseline.fingerprint }),
        marker: `summary-controller:${targetValue === 'GROUP' ? 'group' : 'none'}` } },
  };
}

/** Local technical tokens only. Phase is the first failure, or terminal success;
 * request-called means this runner was invoked, not a native transport dispatch. */
interface SummaryPublicDiagnostic {
  phase: 'none' | 'capture' | 'witness-open' | 'audit-intent' | 'pre-row' | 'bind' | 'row-request' | 'row-confirm' | 'successor' | 'audit-completion' | 'complete' | 'unchanged';
  auditAck: boolean;
  rowRequestCalled: boolean;
  captureReason?: 'gesture-busy' | 'appearance-busy' | 'appearance-ownership' | 'appearance-lifecycle' | 'appearance-blocked'
    | 'page-or-selection' | 'cohort-unavailable' | 'no-eligible-rows';
  revocation?: SummaryPublicWitnessRevocation;
  appearance?: Readonly<OwnedAppearanceDiagnostic>;
}

/** Serial public-row transactions: only the actual receipt plus its witness may
 * advance cohort references. The witness observes before any audit await. */
export async function runAuditedSummaryPublicBatch(
  targetValue: string,
  doc: Document = document,
  pageUrl = doc.location.href,
  dependencies: SummaryAuditDependencies = {},
  ownerIsCurrent: () => boolean = () => true,
  signal?: AbortSignal,
  onDiagnostic?: (diagnostic: Readonly<SummaryPublicDiagnostic>) => void,
  admissionStartedAt = performance.now(),
): Promise<{ auditPending?: boolean; count: number; ok: boolean; unchanged?: boolean; unchangedCount?: number; error?: string }> {
  const diagnostic: SummaryPublicDiagnostic = { phase: 'none', auditAck: false, rowRequestCalled: false };
  const publish = () => { try { onDiagnostic?.(Object.freeze({ ...diagnostic })); } catch { /* Diagnostic output grants no authority. */ } };
  const fail = (phase: SummaryPublicDiagnostic['phase']) => { if (diagnostic.phase === 'none') diagnostic.phase = phase; publish(); };
  const failCapture = (reason: NonNullable<SummaryPublicDiagnostic['captureReason']>) => {
    diagnostic.captureReason ??= reason; fail('capture');
  };
  const lock = gestureLock(doc);
  if (lock.locked || lock.running) { failCapture('gesture-busy'); return { count: 0, ok: false, error: 'No current committed Summary cohort is available.' }; }
  if (!Number.isFinite(admissionStartedAt)) { failCapture('appearance-lifecycle'); return { count: 0, ok: false }; }
  // Reserve before producer prepare (or diagnostics) can reenter. The exact lock
  // object belongs to this gesture; a replaced document has a different lock.
  lock.running = true;
  const admissionDeadline = Math.min(admissionStartedAt, performance.now()) + 2000;
  const abort = new AbortController();
  let appearance: OwnedAppearanceLease | undefined, witness: SummaryPublicCohortWitness | undefined;
  let reservation: OwnedAppearanceReservation | undefined, history: SummaryPublicAdmissionHistory | undefined, admissionTimer: number | undefined;
  const stop = () => {
    // Consumer OFF retires the witness and hold immediately, even while old
    // audit IO is still pending. A later finally cannot release a new holder.
    try { abort.abort(); }
    finally { try { witness?.dispose(); } finally { appearance?.release(); } }
  };
  signal?.addEventListener('abort', stop, { once: true });
  if (signal?.aborted) abort.abort();
  try {
    const reserved = reserveOwnedAppearance(doc, abort.signal, value => { diagnostic.appearance ??= value; });
    if (!reserved.ok) {
      const reason = { busy: 'appearance-busy', ownership: 'appearance-ownership', lifecycle: 'appearance-lifecycle', blocked: 'appearance-blocked' } as const;
      failCapture(reason[reserved.reason]); return { count: 0, ok: false, error: 'No current committed Summary cohort is available.' };
    }
    reservation = reserved.reservation;
    history = createSummaryPublicAdmissionHistory(doc, { signal: abort.signal,
      isCurrent: () => !signal?.aborted && ownerIsCurrent(),
      onRevocation: () => abort.abort() });
    if (!history) { failCapture('appearance-lifecycle'); return { count: 0, ok: false }; }
    const initial = captureSummaryPublicCohort(doc);
    const pageOrSelectionRejected = (targetValue !== '' && targetValue !== 'GROUP') || !isSavedSearchEditPage(pageUrl) || doc.location.href !== pageUrl;
    if (pageOrSelectionRejected || !initial) {
      failCapture(pageOrSelectionRejected ? 'page-or-selection' : 'cohort-unavailable');
      return { count: 0, ok: false, error: 'No current committed Summary cohort is available.' };
    }
    if (!history.bind(initial)) { failCapture('appearance-lifecycle'); return { count: 0, ok: false }; }
    const keys = initial.rows.filter(row => row.eligible).map(row => row.key);
    if (!keys.length) { failCapture('no-eligible-rows'); return { count: 0, ok: false, error: 'No eligible Summary rows are available.' }; }
    const expectedRole = buildFeatureExclusionContext(pageUrl, doc).role;
    admissionTimer = doc.defaultView?.setTimeout(() => abort.abort(), Math.max(0, admissionDeadline - performance.now()));
    if (reservation.requiresAdmission) {
      const refusal = await reservation.admitEmpty(admissionDeadline, history);
      if (refusal) {
        const reason = { busy: 'appearance-busy', ownership: 'appearance-ownership', lifecycle: 'appearance-lifecycle', blocked: 'appearance-blocked' } as const;
        failCapture(reason[refusal]); return { count: 0, ok: false };
      }
    }
    if (!history.isCurrent() || performance.now() >= admissionDeadline) { failCapture('appearance-lifecycle'); return { count: 0, ok: false }; }
    const acquired = reservation.acquire();
    if (!acquired.ok) {
      const reason = { busy: 'appearance-busy', ownership: 'appearance-ownership', lifecycle: 'appearance-lifecycle', blocked: 'appearance-blocked' } as const;
      failCapture(reason[acquired.reason]); return { count: 0, ok: false };
    }
    appearance = acquired.lease; publish();
    if (!appearance.isCurrent() || !history.isCurrent()) { failCapture('appearance-lifecycle'); return { count: 0, ok: false }; }
    const stable = () => {
      try { return Boolean(appearance?.isCurrent()) && !signal?.aborted && ownerIsCurrent() && doc.documentElement === initial.root && initial.root.isConnected
        && doc.location.href === initial.url && buildFeatureExclusionContext(pageUrl, doc).role === expectedRole
        && (!initial.frame || (initial.frame.isConnected && 'contentDocument' in initial.frame && initial.frame.contentDocument === doc)); }
      catch { return false; }
    };
    let cohort = initial;
    const open = () => createSummaryPublicCohortWitness(cohort, { markerId: `nsp-summary-public-row-${Date.now()}-${++visibleOperationSequence}`,
      signal: abort.signal, isCurrent: stable, admissionHistory: history, onRevocation: reason => {
        diagnostic.revocation ??= reason; publish();
      } });
    let count = 0, unchangedCount = 0;
    witness = open();
    if (!witness) { fail('witness-open'); return { count, ok: false, error: 'The committed Summary cohort changed before application.' }; }
    if (!history.isCurrent() || !witness.isCurrent() || !reservation.takeLease() || !history.isCurrent()
      || performance.now() >= admissionDeadline || abort.signal.aborted) {
      failCapture('appearance-lifecycle'); return { count, ok: false };
    }
    history.dispose(); history = undefined;
    if (admissionTimer !== undefined) { doc.defaultView?.clearTimeout(admissionTimer); admissionTimer = undefined; }
    const label = targetValue === 'GROUP' ? 'Group' : '';
    if (initial.rows.filter(row => row.eligible).every(row => row.cells.find(cell => cell.value[0] === 'rfsummary')?.value[1] === label)) {
      const current = witness.isCurrent();
      if (current) { diagnostic.phase = 'unchanged'; publish(); } else fail('pre-row');
      return { count, ok: current, unchanged: current, unchangedCount: current ? keys.length : 0 };
    }
    const auditInput = buildVisibleSummaryGestureAuditInput(targetValue, initial, pageUrl, dependencies.role ?? expectedRole);
    let intent: Awaited<ReturnType<typeof beginHighRiskAction>>;
    try { intent = await (dependencies.begin ?? beginHighRiskAction)(auditInput); diagnostic.auditAck = true; publish(); }
    catch { fail('audit-intent'); return { count, ok: false, error: 'Summary application could not record its audit intent.' }; }
    const complete = async (status: 'success' | 'blocked' | 'error', result: string, ok: boolean) => {
      let auditPending = false;
      try { await (dependencies.complete ?? completeHighRiskAction)(intent, { status, result }); }
      catch { auditPending = true; fail('audit-completion'); }
      const current = Boolean(stable() && witness?.isCurrent());
      if (ok && !current) { lock.locked = true; fail('audit-completion'); }
      if (ok && current && diagnostic.phase === 'none') { diagnostic.phase = 'complete'; publish(); }
      return { count, unchangedCount, ok: ok && current, unchanged: ok && count === 0, ...(auditPending ? { auditPending } : {}) };
    };
    for (const key of keys) {
      if (!stable() || !witness?.isCurrent()) { fail('pre-row'); return await complete('blocked', `Summary stopped after ${count} verified changes because its cohort or lifecycle changed.`, false); }
      const row = cohort.rows.find(row => row.key === key && row.eligible);
      if (!row) { fail('pre-row'); return await complete('blocked', `Summary stopped after ${count} verified changes because an eligible row changed.`, false); }
      if (row.cells.find(cell => cell.value[0] === 'rfsummary')?.value[1] === label) { unchangedCount++; continue; }
      const issuedAt = Date.now();
      const operation: SavedSearchSummaryPublicRowApply = {
        kind: 'savedSearchSummaryPublicRowApply', featureId: 'saved-search-summary-mass-setter', selection: targetValue === 'GROUP' ? 'group' : 'none',
        formId: 'returnfields_form', tableId: 'returnfields_splits', rowId: row.id, rowLine: row.line, rowKey: row.key,
        baselineFingerprint: cohort.fingerprint, cohortFingerprint: cohort.cohortFingerprint, batchFingerprint: initial.fingerprint,
        auditPayloadHash: String(auditInput.safeguards?.payload?.hash ?? '').replace(/^sha256:/, ''), auditId: intent.id,
        markerId: witness.marker.id, nonce: `nsp-summary-row-${issuedAt}-${++visibleOperationSequence}`, issuedAt, expiresAt: issuedAt + 5000, url: pageUrl,
      };
      if (!witness.bind(operation)) { fail('bind'); return await complete('blocked', `Summary stopped before dispatch after ${count} verified changes.`, false); }
      try {
        diagnostic.rowRequestCalled = true; publish();
        const result = await runSavedSearchSummaryPublicRowOperation(operation);
        const next = result.ok && result.data.outcome === 'committed-visible' ? witness.confirm(result.data) : undefined;
        if (!next || !stable()) {
          fail(result.ok && result.data.outcome === 'committed-visible' ? 'row-confirm' : 'row-request');
          lock.locked = true;
          return await complete('error', `Summary outcome is unresolved after ${count} verified changes. Review NetSuite before another action.`, false);
        }
        count++; cohort = next;
      } catch {
        fail('row-request'); lock.locked = true;
        return await complete('error', `Summary transport failed after ${count} verified changes. Review NetSuite before another action.`, false);
      }
      // Synchronous handoff: create the next pre-audit witness without awaiting
      // anything after retiring the confirmed one. Last witness covers final audit.
      witness.dispose(); witness = open();
      if (!witness) { fail('successor'); lock.locked = true; return await complete('error', `Summary successor changed after ${count} verified changes.`, false); }
    }
    return await complete('success', `Summary accounted for ${count} changed and ${unchangedCount} unchanged eligible rows.`, true);
  } finally {
    // The last witness must retire before fresh producer reconciliation. Every
    // early return/throw after admission uses this same cleanup boundary.
    try { witness?.dispose(); }
    finally {
      try { abort.abort(); signal?.removeEventListener('abort', stop); }
      finally {
        if (admissionTimer !== undefined) doc.defaultView?.clearTimeout(admissionTimer);
        history?.dispose(); reservation?.release(); appearance?.release(); lock.running = false;
      }
    }
    toolbarAvailabilityRefreshers.get(doc)?.();
  }
}

export function buildSummaryMassSetterAuditInput(
  targetValue: string,
  beforeValues: Array<{ id: string; value: string }>,
  pageUrl: string,
  role?: string,
): Omit<CreateHighRiskAuditEntryV2Input, 'status'> {
  return {
    actionId: 'apply-visible-summary-types',
    featureId: 'saved-search-summary-mass-setter',
    operation: 'savedSearchSummaryApply',
    pageUrl,
    result: 'Saved Search summary type application intent recorded.',
    riskLevel: 'write',
    role,
    safeguards: {
      backup: { hash: 'not-applicable', state: 'not-created' },
      dryRun: false,
      payload: {
        hash: auditHash({ beforeValues, targetValue }),
        marker: `summary:${targetValue || 'none'}`,
      },
    },
    target: `visible-summary-fields:${beforeValues.length}`,
    targetUrl: pageUrl,
  };
}

interface SummaryAuditDependencies {
  begin?: typeof beginHighRiskAction;
  complete?: typeof completeHighRiskAction;
  role?: string;
}

export async function runAuditedSummaryApply(
  targetValue: string,
  doc: Document = document,
  pageUrl = doc.location?.href || location.href,
  dependencies: SummaryAuditDependencies = {},
  ownerIsCurrent: () => boolean = () => true,
): Promise<{ auditPending?: boolean; count: number; ok: boolean; unchanged?: boolean; error?: string }> {
  if (!isSavedSearchEditPage(pageUrl)) {
    return { count: 0, ok: false, error: 'The current page is not a Saved Search editor.' };
  }
  if (!SUMMARY_OPTIONS.some((option) => option.value === targetValue)) {
    return { count: 0, ok: false, error: 'The selected summary type is not supported.' };
  }

  const targets = captureSummaryTargets(doc);
  const unavailable = summaryUnavailableReason(targets, targetValue);
  if (!targets.ok || unavailable) return { count: 0, ok: false, error: unavailable };
  const beforeValues = targets.controls.map(({ id, name, value }, index) => ({ id: id || name || `summary-${index + 1}`, value }));
  const beforeControls = targets.controls.map(({ control }) => control);
  const root = doc.documentElement, liveUrl = doc.location?.href;
  const frame = doc.defaultView?.frameElement;
  const expectedRole = buildFeatureExclusionContext(pageUrl, doc).role;
  const targetIsCurrent = () => {
    try {
      return ownerIsCurrent() && doc.documentElement === root && root.isConnected && doc.location?.href === liveUrl
        && buildFeatureExclusionContext(pageUrl, doc).role === expectedRole
        && (!frame || (frame.isConnected && 'contentDocument' in frame && frame.contentDocument === doc));
    } catch { return false; }
  };
  const controlsAreCurrent = () => targetIsCurrent() && summaryTargetsAreCurrent(doc, targets);
  if (!controlsAreCurrent()) return { count: 0, ok: false, error: 'Visible summary fields changed before application.' };
  if (beforeControls.every(control => control.value === targetValue)) return { count: 0, ok: true, unchanged: true };
  const role = dependencies.role ?? buildFeatureExclusionContext(pageUrl, doc).role;
  let intent: Awaited<ReturnType<typeof beginHighRiskAction>>;
  try {
    intent = await (dependencies.begin ?? beginHighRiskAction)(
      buildSummaryMassSetterAuditInput(targetValue, beforeValues, pageUrl, role),
    );
  } catch {
    return {
      count: 0,
      ok: false,
      error: 'Summary types were not changed because the audit intent could not be stored.',
    };
  }

  if (!controlsAreCurrent()) {
    await (dependencies.complete ?? completeHighRiskAction)(intent, {
      result: 'Saved Search summary type application was blocked because visible controls changed.',
      status: 'blocked',
    }).catch(() => undefined);
    return { count: 0, ok: false, error: 'Visible summary fields changed before application.' };
  }

  const applied = applyCapturedSummaryType(targetValue, doc, beforeControls, controlsAreCurrent, index => {
    targets.controls[index].value = targetValue;
  });
  const count = applied.count;
  const alreadyChanged = () => count
    ? ` ${t('summaryMassSetterAlreadyChanged', '$1 visible field(s) may already have changed.').replace('$1', String(count))}`
    : '';
  if (applied.error || !applied.current) {
    const error = (applied.error ?? t('summaryMassSetterStopped', 'Summary application stopped because the visible fields or page lifetime changed.')) + alreadyChanged();
    let auditPending = false;
    try {
      await (dependencies.complete ?? completeHighRiskAction)(intent, {
        result: error,
        status: applied.error ? 'error' : 'blocked',
      });
    } catch { auditPending = true; }
    return { ...(auditPending ? { auditPending } : {}), count, ok: false, error };
  }

  let auditPending = false;
  try {
    await (dependencies.complete ?? completeHighRiskAction)(intent, {
      result: `Applied the selected summary type to ${count} visible field(s).`,
      status: 'success',
    });
  } catch { auditPending = true; }
  if (!controlsAreCurrent()) {
    return {
      ...(auditPending ? { auditPending } : {}), count, ok: false,
      error: t('summaryMassSetterStaleCompletion', 'The page lifetime changed while audit completion was pending.') + alreadyChanged(),
    };
  }
  return { ...(auditPending ? { auditPending } : {}), count, ok: true };
}

export function isSavedSearchEditPage(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      isNetSuiteHostname(parsed.hostname) &&
      parsed.pathname.toLowerCase().endsWith('/app/common/search/search.nl')
    );
  } catch {
    return false;
  }
}

export function applySummaryTypeToAllRows(
  targetValue: string,
  doc: Document = document,
): number {
  if (!SUMMARY_OPTIONS.some((option) => option.value === targetValue)) return 0;
  const targets = captureSummaryTargets(doc);
  if (!targets.ok || !summaryTargetsSupportValue(targets, targetValue)) return 0;
  const applied = applyCapturedSummaryType(targetValue, doc, targets.controls.map(({ control }) => control), () => summaryTargetsAreCurrent(doc, targets), index => { targets.controls[index].value = targetValue; });
  if (applied.error) throw applied.cause;
  return applied.count;
}

function applyCapturedSummaryType(
  targetValue: string,
  doc: Document,
  selects: readonly HTMLSelectElement[],
  isCurrent: () => boolean,
  noteValue: (index: number) => void = () => undefined,
): { count: number; current: boolean; error?: string; cause?: unknown } {
  let updatedCount = 0;
  const PageEvent = ((doc.defaultView ?? window) as Window & typeof globalThis).Event;

  try {
    for (const [index, select] of selects.entries()) {
      if (!isCurrent()) return { count: updatedCount, current: false };
      if (
        select.value !== targetValue &&
        Array.from(select.options).some((option) => option.value === targetValue)
      ) {
        select.value = targetValue;
        updatedCount += 1;
        noteValue(index);
        // Native listeners can dispose the owner, replace controls or navigate.
        // Count the already assigned value, then stop before any further event.
        if (!isCurrent()) return { count: updatedCount, current: false };
        select.dispatchEvent(new PageEvent('input', { bubbles: true }));
        if (!isCurrent()) return { count: updatedCount, current: false };
        select.dispatchEvent(new PageEvent('change', { bubbles: true }));
        if (!isCurrent()) return { count: updatedCount, current: false };
      }
    }
  } catch (error) {
    return { count: updatedCount, current: false, error: error instanceof Error ? error.message : String(error), cause: error };
  }
  return { count: updatedCount, current: isCurrent() };
}

export function mountSummaryMassSetterToolbar(
  doc: Document = document,
  auditDependencies: SummaryAuditDependencies = {},
  pageUrl = doc.location?.href || location.href,
  context?: FeatureContext,
): HTMLElement | null {
  if (doc.getElementById(TOOLBAR_ID)) return null;

  const targetContainer = doc.getElementById('returnfields_splits');

  if (!targetContainer || isInsideRaccoDeckOwnedSurface(targetContainer) || targetContainer.closest('[id^="nsp-"]')) return null;

  const toolbar = doc.createElement('div');
  toolbar.id = TOOLBAR_ID;
  toolbar.setAttribute('data-nsp-injected', 'saved-search-summary-mass-setter');
  toolbar.setAttribute('data-testid', 'summary-mass-toolbar');
  const transaction = new AbortController();
  const root = doc.documentElement, liveUrl = doc.location?.href;
  const hostDocument = context?.uiAdapter?.hostDocument ?? doc;
  const hostUrl = hostDocument.location?.href;
  const hostRoot = hostDocument.documentElement;
  const hostRole = buildFeatureExclusionContext(pageUrl, hostDocument).role;
  const frame = doc.defaultView?.frameElement;
  const current = () => {
    try {
      return toolbarOwners.get(doc) === toolbar && toolbar.isConnected && doc.documentElement === root
        && doc.location?.href === liveUrl && !context?.scope?.signal.aborted
        && hostDocument.location?.href === hostUrl && hostDocument.documentElement === hostRoot && hostRoot.isConnected
        && buildFeatureExclusionContext(pageUrl, hostDocument).role === hostRole
        && (!context?.uiAdapter || context.uiAdapter.contentDocument === doc)
        && (!frame || (frame.isConnected && 'contentDocument' in frame && frame.contentDocument === doc));
    } catch { return false; }
  };
  toolbar.style.display = 'flex';
  toolbar.style.alignItems = 'center';
  toolbar.style.gap = '8px';
  toolbar.style.padding = '6px 12px';
  toolbar.style.marginBottom = '8px';
  toolbar.style.backgroundColor = '#f0f4f8';
  toolbar.style.border = '1px solid #d0d7de';
  toolbar.style.borderRadius = '4px';
  toolbar.style.fontSize = '12px';
  toolbar.style.color = '#24292f';

  const label = doc.createElement('span');
  label.style.fontWeight = '600';
  label.append(createSvgIcon(doc, 'bolt'), ` ${t('summaryMassSetterLabel', 'Set summary type for visible rows')}:`);

  const select = doc.createElement('select');
  select.setAttribute('data-testid', 'summary-mass-select');
  select.setAttribute('aria-label', t('summaryMassSetterLabel', 'Set summary type for visible rows'));
  select.style.padding = '3px 8px';
  select.style.fontSize = '12px';
  select.style.borderRadius = '3px';
  select.style.border = '1px solid #c0c6cc';

  for (const opt of SUMMARY_OPTIONS) {
    const optEl = doc.createElement('option');
    optEl.value = opt.value;
    optEl.textContent = t(`summaryMassSetterOption${opt.value || 'None'}`, opt.label);
    select.appendChild(optEl);
  }

  const applyBtn = doc.createElement('button');
  applyBtn.type = 'button';
  applyBtn.setAttribute('data-testid', 'summary-mass-apply-btn');
  applyBtn.textContent = t('summaryMassSetterApply', 'Apply to visible rows');
  applyBtn.style.padding = '3px 10px';
  applyBtn.style.backgroundColor = '#0969da';
  applyBtn.style.color = '#ffffff';
  applyBtn.style.border = 'none';
  applyBtn.style.borderRadius = '3px';
  applyBtn.style.cursor = 'pointer';

  const statusText = doc.createElement('span');
  statusText.setAttribute('data-testid', 'summary-mass-status');
  statusText.setAttribute('role', 'status');
  statusText.setAttribute('aria-live', 'polite');
  statusText.setAttribute('aria-atomic', 'true');
  statusText.style.color = '#1a7f37';
  statusText.style.fontWeight = 'bold';

  // Local UAT attributes, all finite tokens (no values/IDs/URLs/errors):
  // data-nsp-summary-phase: first failing module check, or complete/unchanged.
  // ...-audit-ack: observed only after beginHighRiskAction fulfills successfully.
  // ...-row-request: runner called, never a claim of native transport dispatch.
  // ...-witness-{reason,phase,type,zone,attribute}: first actual revocation only;
  // normal disposal stays none. Unknown attribute names become other.
  // ...-attribute-category and ...-target-kind are finite technical classes;
  // annotation categories never establish mutation authorship or ownership.
  // ...-technical-attribute is an optional finite name token, never its value.
  // Survive the 3s feedback timer; next select change/accepted Apply resets them.
  const renderDiagnostic = (value: Readonly<SummaryPublicDiagnostic>) => {
    if (!current()) return;
    toolbar.setAttribute('data-nsp-summary-phase', value.phase);
    toolbar.setAttribute('data-nsp-summary-capture-reason', value.captureReason ?? 'none');
    toolbar.setAttribute('data-nsp-summary-audit-ack', value.auditAck ? 'observed' : 'not-observed');
    toolbar.setAttribute('data-nsp-summary-row-request', value.rowRequestCalled ? 'called' : 'not-called');
    // These fields describe the actual first refusal; they never probe owners.
    const appearance = sanitizeOwnedAppearanceDiagnostic(value.appearance);
    try {
      for (const key of ['stage', 'participant', 'category', 'budget'] as const) toolbar.setAttribute(`data-nsp-summary-appearance-${key}`, appearance[key]);
    } catch { /* A diagnostic DOM failure cannot change the operation result. */ }
    for (const key of ['reason', 'phase', 'type', 'zone', 'attribute'] as const) {
      toolbar.setAttribute(`data-nsp-summary-witness-${key}`, value.revocation?.[key] ?? 'none');
    }
    toolbar.setAttribute('data-nsp-summary-witness-attribute-category', value.revocation?.attributeCategory ?? 'none');
    toolbar.setAttribute('data-nsp-summary-witness-target-kind', value.revocation?.targetKind ?? 'none');
    toolbar.setAttribute('data-nsp-summary-witness-technical-attribute', value.revocation?.technicalAttribute ?? 'none');
  };
  const resetDiagnostic = () => renderDiagnostic({ phase: 'none', auditAck: false, rowRequestCalled: false });
  let retainTerminalOutcome = false;
  let availabilityReason: string | undefined;
  const refreshAvailability = () => {
    if (applyBtn.getAttribute('aria-busy') === 'true') return availabilityReason;
    const reason = summaryUnavailableReason(captureSummaryTargets(doc), select.value, doc);
    applyBtn.disabled = Boolean(reason);
    if (!retainTerminalOutcome) {
      if (reason && statusText.textContent !== reason) { statusText.textContent = reason; statusText.style.color = '#b91c1c'; }
      if (!reason && availabilityReason) statusText.textContent = '';
    }
    availabilityReason = reason;
    return reason;
  };
  select.onchange = () => { retainTerminalOutcome = false; resetDiagnostic(); availabilityReason = undefined; statusText.textContent = ''; refreshAvailability(); };
  refreshAvailability();

  applyBtn.onclick = async () => {
    const gestureStartedAt = performance.now();
    if (!current() || applyBtn.disabled) return;
    retainTerminalOutcome = false;
    resetDiagnostic();
    applyBtn.disabled = true;
    applyBtn.setAttribute('aria-busy', 'true');
    const selectTargets = captureSummaryTargets(doc);
    const visibleGesture = !selectTargets.ok;
    if (visibleGesture) statusText.textContent = t('summaryMassSetterPreparing', 'Preparing the Summary change…');
    const result = selectTargets.ok
      ? await runAuditedSummaryApply(select.value, doc, pageUrl, auditDependencies, current)
      : await runAuditedSummaryPublicBatch(select.value, doc, pageUrl, auditDependencies, current, transaction.signal, renderDiagnostic, gestureStartedAt);
    if (!current()) return;
    // Availability remains live, but must not replace an unresolved write/audit
    // outcome with a generic empty-editor hint after native controls disappear.
    retainTerminalOutcome = !result.ok || Boolean(result.auditPending);
    applyBtn.disabled = Boolean(summaryUnavailableReason(captureSummaryTargets(doc), select.value, doc));
    applyBtn.removeAttribute('aria-busy');
    statusText.style.color = result.ok ? (result.auditPending ? '#92400e' : '#1a7f37') : '#b91c1c';
    statusText.textContent = result.unchanged
      ? t('summaryMassSetterUnchanged', 'All eligible visible Results rows already have the selected summary type. No fields changed.')
      : result.ok
      ? `${t('summaryMassSetterApplied', 'Applied to')} ${result.count} ${t(
          'summaryMassSetterVisibleRows',
          'visible row(s).',
        )}${result.auditPending ? ` ${t('summaryMassSetterAuditPending', 'Audit completion is pending.')}` : ''}`
      : visibleGesture
      ? t('summaryMassSetterVisibleNativeFailed', 'Visible Summary change could not be completed. Review NetSuite before another action.')
        + (result.count ? ` ${t('summaryMassSetterAlreadyChanged', '$1 visible field(s) may already have changed.').replace('$1', String(result.count))}` : '')
      : result.error ?? t('summaryMassSetterFailed', 'Summary types were not changed.');
    const previous = statusTimers.get(doc);
    if (previous !== undefined) doc.defaultView?.clearTimeout(previous);
    const timer = doc.defaultView?.setTimeout(() => {
      if (current() && statusText.isConnected) {
        if (!retainTerminalOutcome) statusText.textContent = '';
        refreshAvailability();
      }
    }, 3000);
    if (timer !== undefined) statusTimers.set(doc, timer);
  };

  toolbar.appendChild(label);
  toolbar.appendChild(select);
  toolbar.appendChild(applyBtn);
  toolbar.appendChild(statusText);

  targetContainer.insertAdjacentElement('beforebegin', toolbar);
  toolbarOwners.set(doc, toolbar);
  resetDiagnostic();
  toolbarTransactions.set(doc, transaction);
  toolbarAvailabilityRefreshers.set(doc, () => { if (current()) refreshAvailability(); });
  let stopObserving: (() => void) | undefined;
  const disposeOwnedToolbar = () => {
    // A detached toolbar may deliver after another toolbar has taken this
    // document's WeakMap slots. Retire this subscription before checking owner.
    stopObserving?.();
    transaction.abort();
    if (toolbarOwners.get(doc) === toolbar) cleanupSummaryMassSetterToolbar(doc);
    else toolbar.remove();
  };
  stopObserving = subscribeDomMutations(`saved-search-summary-mass-setter:${++toolbarSequence}`, mutations => {
    if (!current()) { disposeOwnedToolbar(); return; }
    if (mutations.some(mutation => !toolbar.contains(mutation.target))) refreshAvailability();
  }, doc.documentElement, { attributes: true, attributeFilter: ['hidden', 'disabled', 'aria-disabled', 'aria-hidden', 'style', 'class', 'id', 'name', 'form', 'value', 'multiple'] });
  toolbarObservers.set(doc, stopObserving);
  context?.scope?.add(disposeOwnedToolbar);
  return toolbar;
}

export function cleanupSummaryMassSetterToolbar(doc: Document = document): void {
  toolbarAvailabilityRefreshers.delete(doc);
  toolbarTransactions.get(doc)?.abort(); toolbarTransactions.delete(doc);
  toolbarObservers.get(doc)?.(); toolbarObservers.delete(doc);
  const timer = statusTimers.get(doc);
  if (timer !== undefined) doc.defaultView?.clearTimeout(timer);
  statusTimers.delete(doc);
  toolbarOwners.get(doc)?.remove(); toolbarOwners.delete(doc);
}

export const entry: FeatureEntry = {
  onEnable(context: FeatureContext) {
    const pageDocument = context.uiAdapter?.contentDocument ?? document;
    const pageUrl = context.url || pageDocument.location.href;
    if (isSavedSearchEditPage(pageUrl)) {
      activeDocument = pageDocument;
      activeScope = context.scope;
      if (context.scope) registerSavedSearchSummaryRuntime(pageDocument, pageUrl, context.scope);
      mountSummaryMassSetterToolbar(pageDocument, {}, pageUrl, context);
    }
  },
  onDisable(context) {
    if (activeScope && context.scope !== activeScope) return;
    const contextDocument = context.uiAdapter?.contentDocument ?? document;
    cleanupSummaryMassSetterToolbar(activeDocument ?? contextDocument);
    if (activeDocument && activeDocument !== contextDocument) cleanupSummaryMassSetterToolbar(contextDocument);
    activeDocument = undefined;
    activeScope = undefined;
  },
  onPageLoad(context: FeatureContext) {
    const pageDocument = context.uiAdapter?.contentDocument ?? document;
    const pageUrl = context.url || pageDocument.location.href;
    if (activeDocument && activeDocument !== pageDocument) cleanupSummaryMassSetterToolbar(activeDocument);
    if (isSavedSearchEditPage(pageUrl)) {
      activeDocument = pageDocument;
      activeScope = context.scope;
      if (context.scope) registerSavedSearchSummaryRuntime(pageDocument, pageUrl, context.scope);
      mountSummaryMassSetterToolbar(pageDocument, {}, pageUrl, context);
    }
  },
};

export default entry;
