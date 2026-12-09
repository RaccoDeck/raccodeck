import { isComputedVisible } from '../dom/visible';
import { FORMULA_OWNED_SELECTOR, FORMULA_SENSITIVE_FIELD_PATTERN, qualifyFormulaHelperTarget } from '../netsuite/formula-inspection';
import { sanitizeNetSuiteUrl } from '../netsuite/url-sanitization';
import { sha256Hex } from '../security/hash';
import { buildFeatureExclusionContext } from '../storage/feature-exclusions';
import { getFeatureToggles, isFeatureEnabled } from '../storage/feature-toggles';
import { beginHighRiskAction, completeHighRiskAction, type HighRiskAuditEntryV2 } from '../storage/write-power-mode';

type FormulaTarget = HTMLInputElement | HTMLTextAreaElement;
const FORMULA_TEXT_LIMIT = 100_000;
const FORMULA_CANDIDATE_LIMIT = 1_000;
const activeReplacements = new WeakSet<FormulaTarget>();

/** Native draft identity only: a nearby mention of Formula never qualifies a memo. */
function isEligible(target: Element, pageUrl: string): target is FormulaTarget {
  const doc = target.ownerDocument;
  const view = doc.defaultView;
  const textControl = view
    ? target instanceof view.HTMLTextAreaElement || target instanceof view.HTMLInputElement
    : target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement;
  if (!textControl) return false;
  const field = target as FormulaTarget;
  if (field.id.length > 96 || field.name.length > 96) return false;
  if (!field.isConnected || field.disabled || field.readOnly || field.closest(FORMULA_OWNED_SELECTOR)) return false;
  if (field.tagName === 'INPUT' && (field as HTMLInputElement).type !== 'text') return false;
  const identity = `${field.id} ${field.name}`;
  const nativeFormulaId = /^formula(?:text|numeric|currency|percent|integer|float|date|datetime|html)?(?:_\d+)?$/i;
  // Results keeps this shared input cached outside the machine until its cell
  // is activated. A suffix match would also accept unrelated native fields.
  const resultsOwner = field.form;
  const resultsFormula = field.id === 'rfformula' && field.name === 'rfformula'
    && new URL(pageUrl).pathname === '/app/common/search/search.nl'
    && resultsOwner?.id === 'returnfields_form'
    && doc.querySelectorAll('form#returnfields_form').length === 1
    && doc.getElementById('returnfields_form') === resultsOwner
    && field.closest('#returnfields_splits') !== null;
  return Boolean((nativeFormulaId.test(field.id) || nativeFormulaId.test(field.name) || resultsFormula)
    && !FORMULA_SENSITIVE_FIELD_PATTERN.test(identity)
    && field.value.length <= FORMULA_TEXT_LIMIT && isComputedVisible(field));
}

/** No arbitrary text area fallback and no first-match choice on ambiguous pages. */
export function findUniqueFormulaDraftTarget(doc: Document, pageUrl: string): FormulaTarget | undefined {
  try {
    if (!/\/app\/(?:common\/search\/search|common\/custom\/(?:entitycustfield|itemcustfield|customfield))\.nl$/i.test(new URL(pageUrl).pathname)) return undefined;
    if (!qualifyFormulaHelperTarget(pageUrl, doc, doc.location?.href ?? pageUrl).allowed) return undefined;
    const controls = doc.querySelectorAll('textarea, input[type="text"], input:not([type])');
    if (controls.length > FORMULA_CANDIDATE_LIMIT) return undefined;
    const eligible = [...controls].filter(control => isEligible(control, pageUrl));
    return eligible.length === 1 ? eligible[0] : undefined;
  } catch { return undefined; }
}

export interface FormulaDraftReplacementRequest {
  actionId: string;
  featureId: string;
  expectedValue: string;
  getCurrentTargetUrl: () => string;
  isCurrent: () => boolean;
  pageUrl: string;
  signal: AbortSignal;
  target: FormulaTarget;
  targetUrl: string;
  text: string;
}
export interface FormulaDraftReplacementResult {
  auditPending: boolean;
  ok: boolean;
  partial: boolean;
  replaced: boolean;
  reason?: 'changed' | 'result-changed' | 'unavailable' | 'audit' | 'native';
}

/** Whole unsaved DOM draft replacement. No Save, submit or MAIN-world API. */
export async function runAuditedFormulaDraftReplacement(request: FormulaDraftReplacementRequest): Promise<FormulaDraftReplacementResult> {
  const target = request.target;
  const doc = target.ownerDocument;
  const documentRoot = doc.documentElement;
  const formOwner = target.form;
  const resultsCell = target.id === 'rfformula' ? target.closest('td') : null;
  const identity = `${target.id}\u0000${target.name}`;
  const role = buildFeatureExclusionContext(request.targetUrl, doc).role;
  const current = (expected: string): boolean => {
    try {
      return !request.signal.aborted && request.isCurrent()
        && target.ownerDocument === doc && doc.documentElement === documentRoot
        && target.form === formOwner
        && (!resultsCell || target.closest('td') === resultsCell)
        && request.getCurrentTargetUrl() === request.targetUrl
        && buildFeatureExclusionContext(request.targetUrl, doc).role === role
        && findUniqueFormulaDraftTarget(doc, request.targetUrl) === target
        && `${target.id}\u0000${target.name}` === identity && target.value === expected;
    } catch { return false; }
  };
  const failed = (reason: FormulaDraftReplacementResult['reason']): FormulaDraftReplacementResult => ({ auditPending: false, ok: false, partial: false, replaced: false, reason });
  if (typeof request.text !== 'string' || request.text.length > FORMULA_TEXT_LIMIT || !current(request.expectedValue)) return failed('changed');
  if (activeReplacements.has(target)) return failed('unavailable');
  activeReplacements.add(target);
  try {
    const enabled = (): Promise<boolean> => getFeatureToggles().then(toggles => isFeatureEnabled({ id: request.featureId, defaultEnabled: false }, toggles));
    if (!await enabled() || !current(request.expectedValue)) return failed('changed');
    const fieldId = (target.name || target.id).replace(/[^A-Za-z0-9._:-]/g, '-').slice(0, 96);
    let intent: HighRiskAuditEntryV2;
    try {
      intent = await beginHighRiskAction({
        actionId: request.actionId,
        featureId: request.featureId,
        operation: 'formulaDraftReplace',
        pageUrl: sanitizeNetSuiteUrl(request.pageUrl),
        targetUrl: sanitizeNetSuiteUrl(request.targetUrl),
        target: `formula-field:${fieldId}`,
        role,
        riskLevel: 'write',
        result: 'Unsaved Formula draft replacement intent recorded; outcome pending.',
        safeguards: {
          backup: { hash: 'not-applicable', state: 'not-created' },
          dryRun: false,
          payload: { hash: `sha256:${sha256Hex(JSON.stringify({ before: sha256Hex(request.expectedValue), after: sha256Hex(request.text), fieldId }))}`, marker: `formula-field:${fieldId}` },
        },
      });
    } catch { return failed('audit'); }
    const finish = async (status: 'success' | 'error' | 'blocked', result: string): Promise<boolean> => {
      try { await completeHighRiskAction(intent, { status, result }); return true; }
      catch { return false; }
    };
    if (!await enabled() || !current(request.expectedValue)) {
      const recorded = await finish('blocked', 'Formula draft replacement blocked: activation, target, native value, editor, role or document changed. No native update started.');
      return { ...failed('changed'), auditPending: !recorded };
    }
    let attempted = false;
    let completeNative = false;
    try {
      attempted = true;
      target.value = request.text;
      const EventConstructor = doc.defaultView?.Event ?? Event;
      if (!current(request.text)) throw new Error('Target changed after value assignment.');
      target.dispatchEvent(new EventConstructor('input', { bubbles: true }));
      if (!current(request.text)) throw new Error('Target changed during input event.');
      target.dispatchEvent(new EventConstructor('change', { bubbles: true }));
      if (!current(request.text)) throw new Error('Target changed during change event.');
      completeNative = true;
    } catch { /* Native listeners can fail after retaining a value. Never claim rollback. */ }
    let retained: boolean | undefined;
    try { retained = target.value === request.text; } catch { completeNative = false; }
    const recorded = await finish(completeNative ? 'success' : 'error', completeNative
      ? 'Formula text replaced in the unsaved native draft; input/change completed and value was observed retained. No Save invoked.'
      : `Formula replacement had partial native effects: update attempted=${attempted}; captured control retained replacement=${retained ?? 'unknown'}. Native event sequence did not complete; no rollback or Save was invoked.`);
    // Finalization can await storage while the user edits the native control.
    // Keep the audit of the observed effect, but do not present an old retained
    // result as the current draft or adopt the newer value as our baseline.
    let stillRetained = false;
    try {
      stillRetained = target.ownerDocument === doc && doc.documentElement === documentRoot
        && target.form === formOwner && (!resultsCell || target.closest('td') === resultsCell)
        && target.isConnected && findUniqueFormulaDraftTarget(doc, request.targetUrl) === target
        && `${target.id}\u0000${target.name}` === identity && target.value === request.text;
    } catch { /* The retained outcome is now unavailable. */ }
    return {
      auditPending: !recorded, ok: completeNative && stillRetained,
      partial: attempted && !completeNative, replaced: stillRetained,
      reason: completeNative ? stillRetained ? undefined : 'result-changed' : 'native',
    };
  } finally { activeReplacements.delete(target); }
}
