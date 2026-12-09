import { resolveSameOriginNetSuiteHttpsUrl } from '../netsuite/hosts';
import { isComputedVisible } from '../dom/visible';
import { sanitizeNetSuiteUrl } from '../netsuite/url-sanitization';
import { sha256Hex } from '../security/hash';
import { buildFeatureExclusionContext } from '../storage/feature-exclusions';
import { findUniqueFormulaDraftTarget } from './formula-draft-replacement';
import {
  beginHighRiskAction,
  completeHighRiskAction,
  type BeginHighRiskActionInput,
  type HighRiskAuditEntryV2,
} from '../storage/write-power-mode';

const FORMULA_DRAFT_TEXT_LIMIT = 100_000;
const FORMULA_INSERT_TEXT_LIMIT = 20_000;
const OWNED_FORMULA_TARGET_SELECTOR = [
  '#nsp-command-center',
  '[data-nsp-command-center]',
  '[data-nsp-command-center-host]',
  '[data-nsp-workbench]',
  '[data-nsp-workbench-host]',
  '[data-nsp-overlay-portal]',
  '[id^="nsp-"]',
].join(', ');
const SENSITIVE_FORMULA_TARGET_PATTERN = /(?:password|passwd|pwd|secret|token|credential|authorization|auth[_ -]?code|csrf|signature|private[_ -]?key|certificate|cookie|session)/i;
const activeFormulaInsertions = new WeakSet<HTMLInputElement | HTMLTextAreaElement>();

export interface FormulaDraftInsertionDependencies {
  begin?: typeof beginHighRiskAction;
  complete?: typeof completeHighRiskAction;
  role?: string;
}

export interface FormulaDraftInsertionRequest {
  actionId: string;
  featureId: string;
  getCurrentTargetUrl?: () => string;
  isCurrent?: () => boolean;
  pageUrl: string;
  signal?: AbortSignal;
  target: HTMLInputElement | HTMLTextAreaElement;
  targetUrl?: string;
  text: string;
  replacementRange?: { start: number; end: number };
}

export interface FormulaDraftInsertionResult {
  auditPending: boolean;
  error?: string;
  inserted: boolean;
  ok: boolean;
  partial?: boolean;
  resultChanged?: boolean;
}

interface FormulaOwner {
  document: Document;
  root: HTMLElement;
  body: HTMLElement;
  frame: Element | null;
}

interface FormulaDraftSnapshot {
  afterValue: string;
  beforeValue: string;
  end: number;
  fieldId: string;
  pageUrl: string;
  start: number;
  targetUrl: string;
  liveUrl: string;
  selectionStart: number;
  selectionEnd: number;
  document: Document;
  owners: FormulaOwner[];
  form: HTMLFormElement | null;
  cell: Element | null;
  identity: string;
  role: string | undefined;
}

function cleanIdentifier(value: string): string {
  return value.trim().replace(/[^A-Za-z0-9._:-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 96);
}

function formulaTargetHint(target: HTMLInputElement | HTMLTextAreaElement): string {
  return [
    target.id,
    target.name,
    target.getAttribute('aria-label'),
    target.closest<HTMLElement>('.uir-field-wrapper, [data-field-name], td, div')?.getAttribute('data-field-name'),
    target.closest<HTMLElement>('.uir-field-wrapper, [data-field-name], td, div')?.textContent,
  ].filter(Boolean).join(' ');
}

export function isAuditableFormulaDraftTarget(
  target: Element | null | undefined,
): target is HTMLInputElement | HTMLTextAreaElement {
  if (!target) return false;
  const view = target.ownerDocument.defaultView;
  const textControl = view
    ? target instanceof view.HTMLInputElement || target instanceof view.HTMLTextAreaElement
    : target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
  if (!textControl) return false;
  const field = target as HTMLInputElement | HTMLTextAreaElement;
  if (!field.isConnected || field.disabled || field.readOnly || !isComputedVisible(field) || field.closest(OWNED_FORMULA_TARGET_SELECTOR)) return false;
  if (field.tagName === 'INPUT' && field.type && field.type !== 'text') return false;
  const hint = formulaTargetHint(field);
  if ((field.id === 'rfformula' || field.name === 'rfformula')
    && findUniqueFormulaDraftTarget(field.ownerDocument, field.ownerDocument.location?.href ?? '') !== field) return false;
  return /formula/i.test(hint) && !SENSITIVE_FORMULA_TARGET_PATTERN.test(hint);
}

function resolveAuditUrls(request: FormulaDraftInsertionRequest): { pageUrl: string; targetUrl: string } | undefined {
  const pageTarget = resolveSameOriginNetSuiteHttpsUrl(request.pageUrl, request.pageUrl);
  if (!pageTarget) return undefined;
  const target = resolveSameOriginNetSuiteHttpsUrl(request.targetUrl ?? request.pageUrl, pageTarget.href);
  if (!target || target.origin !== pageTarget.origin) return undefined;
  return {
    pageUrl: sanitizeNetSuiteUrl(pageTarget.href),
    targetUrl: sanitizeNetSuiteUrl(target.href),
  };
}

function normalizedUrl(value: string, expected: string): string | undefined {
  const url = resolveSameOriginNetSuiteHttpsUrl(value, expected);
  if (!url) return undefined;
  url.hash = '';
  return url.href;
}

function captureOwners(document: Document): FormulaOwner[] | undefined {
  const owners: FormulaOwner[] = [];
  const visited = new Set<Document>();
  try {
    let current = document;
    while (true) {
      if (visited.has(current) || visited.size >= 32 || !current.documentElement || !current.body) return undefined;
      visited.add(current);
      const frame = current.defaultView?.frameElement ?? null;
      owners.push({ document: current, root: current.documentElement, body: current.body, frame });
      if (!frame) return owners;
      if (!('contentDocument' in frame) || frame.contentDocument !== current) return undefined;
      current = frame.ownerDocument;
    }
  } catch { return undefined; }
}

function captureSnapshot(request: FormulaDraftInsertionRequest): FormulaDraftSnapshot | undefined {
  try { return captureQualifiedSnapshot(request); } catch { return undefined; }
}

function captureQualifiedSnapshot(request: FormulaDraftInsertionRequest): FormulaDraftSnapshot | undefined {
  if (request.signal?.aborted || request.isCurrent?.() === false) return undefined;
  if (!isAuditableFormulaDraftTarget(request.target)) return undefined;
  if (!request.text || request.text.length > FORMULA_INSERT_TEXT_LIMIT) return undefined;
  if (request.target.value.length > FORMULA_DRAFT_TEXT_LIMIT) return undefined;
  const urls = resolveAuditUrls(request);
  if (!urls) return undefined;
  const document = request.target.ownerDocument;
  const liveUrl = normalizedUrl(request.targetUrl ?? request.pageUrl, request.pageUrl);
  if (!liveUrl || normalizedUrl(document.location?.href ?? '', liveUrl) !== liveUrl) return undefined;
  const owners = captureOwners(document);
  if (!owners) return undefined;
  const selectionStart = request.target.selectionStart ?? request.target.value.length;
  const selectionEnd = request.target.selectionEnd ?? selectionStart;
  const start = request.replacementRange?.start ?? selectionStart;
  const end = request.replacementRange?.end ?? selectionEnd;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > request.target.value.length) {
    return undefined;
  }
  const afterValue = `${request.target.value.slice(0, start)}${request.text}${request.target.value.slice(end)}`;
  if (afterValue.length > FORMULA_DRAFT_TEXT_LIMIT) return undefined;
  const rawFieldId = request.target.name || request.target.id || request.target.getAttribute('aria-label') || 'formula-draft';
  const normalizedFieldId = cleanIdentifier(rawFieldId) || `formula-${sha256Hex(rawFieldId).slice(0, 16)}`;
  return {
    afterValue,
    beforeValue: request.target.value,
    end,
    fieldId: normalizedFieldId,
    pageUrl: urls.pageUrl,
    start,
    targetUrl: urls.targetUrl,
    liveUrl, selectionStart, selectionEnd, document, owners,
    form: request.target.form,
    cell: request.target.closest('td'),
    identity: `${request.target.id}\u0000${request.target.name}`,
    role: buildFeatureExclusionContext(liveUrl, document).role,
  };
}

function isSnapshotCurrent(request: FormulaDraftInsertionRequest, snapshot: FormulaDraftSnapshot, after = false): boolean {
  try {
    const target = request.target;
    if (request.signal?.aborted || request.isCurrent?.() === false || !isAuditableFormulaDraftTarget(target)) return false;
    if (target.ownerDocument !== snapshot.document || target.form !== snapshot.form || target.closest('td') !== snapshot.cell
      || `${target.id}\u0000${target.name}` !== snapshot.identity) return false;
    for (const owner of snapshot.owners) {
      if (owner.document.documentElement !== owner.root || owner.document.body !== owner.body || !owner.root.isConnected
        || (owner.document.defaultView?.frameElement ?? null) !== owner.frame
        || owner.frame && (!owner.frame.isConnected || !isComputedVisible(owner.frame as HTMLElement, OWNED_FORMULA_TARGET_SELECTOR)
          || !('contentDocument' in owner.frame) || owner.frame.contentDocument !== owner.document)) return false;
    }
    if (normalizedUrl(snapshot.document.location?.href ?? '', snapshot.liveUrl) !== snapshot.liveUrl
      || request.getCurrentTargetUrl && normalizedUrl(request.getCurrentTargetUrl(), snapshot.liveUrl) !== snapshot.liveUrl
      || buildFeatureExclusionContext(snapshot.liveUrl, snapshot.document).role !== snapshot.role) return false;
    const expectedCursor = snapshot.start + request.text.length;
    return target.value === (after ? snapshot.afterValue : snapshot.beforeValue)
      && (target.selectionStart ?? target.value.length) === (after ? expectedCursor : snapshot.selectionStart)
      && (target.selectionEnd ?? target.value.length) === (after ? expectedCursor : snapshot.selectionEnd);
  } catch { return false; }
}

function buildIntentInput(
  request: FormulaDraftInsertionRequest,
  snapshot: FormulaDraftSnapshot,
  role: string | undefined,
): BeginHighRiskActionInput {
  const payloadHash = sha256Hex(JSON.stringify({
    afterHash: sha256Hex(snapshot.afterValue),
    beforeHash: sha256Hex(snapshot.beforeValue),
    fieldId: snapshot.fieldId,
    insertedHash: sha256Hex(request.text),
    selection: [snapshot.start, snapshot.end],
  }));
  return {
    actionId: request.actionId,
    featureId: request.featureId,
    operation: 'formulaDraftInsert',
    pageUrl: snapshot.pageUrl,
    result: 'Formula draft insertion intent recorded; outcome pending.',
    riskLevel: 'write',
    role,
    safeguards: {
      backup: { hash: 'not-applicable', state: 'not-created' },
      dryRun: false,
      payload: {
        hash: `sha256:${payloadHash}`,
        marker: `formula-field:${snapshot.fieldId}`,
      },
    },
    target: `formula-field:${snapshot.fieldId}`,
    targetUrl: snapshot.targetUrl,
  };
}

async function completeQuietly(
  complete: typeof completeHighRiskAction,
  intent: HighRiskAuditEntryV2,
  result: string,
  status: 'blocked' | 'error',
): Promise<boolean> {
  try {
    await complete(intent, { result, status });
    return true;
  } catch {
    return false;
  }
}

export async function runAuditedFormulaDraftInsertion(
  request: FormulaDraftInsertionRequest,
  dependencies: FormulaDraftInsertionDependencies = {},
): Promise<FormulaDraftInsertionResult> {
  const snapshot = captureSnapshot(request);
  if (!snapshot || !isSnapshotCurrent(request, snapshot)) {
    return { auditPending: false, error: 'No eligible bounded Formula draft is available.', inserted: false, ok: false };
  }
  if (activeFormulaInsertions.has(request.target)) {
    return { auditPending: false, error: 'A Formula draft insertion is already in progress.', inserted: false, ok: false };
  }
  const begin = dependencies.begin ?? beginHighRiskAction;
  const complete = dependencies.complete ?? completeHighRiskAction;
  const role = dependencies.role ?? buildFeatureExclusionContext(request.pageUrl, request.target.ownerDocument).role;
  activeFormulaInsertions.add(request.target);
  let intent: HighRiskAuditEntryV2;
  try {
    intent = await begin(buildIntentInput(request, snapshot, role));
  } catch {
    activeFormulaInsertions.delete(request.target);
    return {
      auditPending: false,
      error: 'Formula insertion was not started because its audit intent could not be stored.',
      inserted: false,
      ok: false,
    };
  }

  try {
    if (!isSnapshotCurrent(request, snapshot)) {
      const completed = await completeQuietly(
        complete,
        intent,
        'Formula insertion was blocked because the target, route, value, or selection changed.',
        'blocked',
      );
      return {
        auditPending: !completed,
        error: 'Formula insertion was blocked because the active draft changed. Review it and retry.',
        inserted: false,
        ok: false,
      };
    }

    try {
      request.target.value = snapshot.afterValue;
      const cursor = snapshot.start + request.text.length;
      request.target.setSelectionRange(cursor, cursor);
      const EventConstructor = request.target.ownerDocument.defaultView?.Event ?? Event;
      if (!isSnapshotCurrent(request, snapshot, true)) throw new Error('Formula target changed after assignment.');
      request.target.dispatchEvent(new EventConstructor('input', { bubbles: true }));
      if (!isSnapshotCurrent(request, snapshot, true)) throw new Error('Formula target changed during input.');
      request.target.dispatchEvent(new EventConstructor('change', { bubbles: true }));
      if (!isSnapshotCurrent(request, snapshot, true)) throw new Error('Formula target changed during change.');
      request.target.focus();
      if (!isSnapshotCurrent(request, snapshot, true)) throw new Error('Formula target changed during focus.');
    } catch {
      const completed = await completeQuietly(
        complete,
        intent,
        'Formula draft insertion had partial native effects; no rollback or Save was confirmed.',
        'error',
      );
      return {
        auditPending: !completed,
        error: 'Formula insertion had partial native effects. Review the draft before another insertion.',
        inserted: false,
        ok: false,
        partial: true,
      };
    }

    if (request.target.value !== snapshot.afterValue) {
      const completed = await completeQuietly(
        complete,
        intent,
        'Formula draft insertion was not retained by the native field.',
        'error',
      );
      return {
        auditPending: !completed,
        error: 'NetSuite did not retain the inserted formula text.',
        inserted: false,
        ok: false,
      };
    }

    let auditPending = false;
    try {
      await complete(intent, {
        result: 'Formula text inserted into the active unsaved draft; no native save was invoked.',
        status: 'success',
      });
    } catch {
      auditPending = true;
    }
    if (!isSnapshotCurrent(request, snapshot, true)) return {
      auditPending, inserted: false, ok: false, resultChanged: true,
      error: 'Formula insertion was observed, but the active target changed during audit finalization. Review the newer draft before another insertion.',
    };
    return { auditPending, inserted: true, ok: true };
  } finally {
    activeFormulaInsertions.delete(request.target);
  }
}
