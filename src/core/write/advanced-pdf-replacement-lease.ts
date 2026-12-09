import { browser } from 'wxt/browser';
import { advancedPdfEditorContentHash, advancedPdfTemplateUrlMatches, isAdvancedPdfEditorInstanceId, isAdvancedPdfEditorKey, type AdvancedPdfEditorSnapshot } from '../page-bridge/advanced-pdf-editor';
import { sha256JsonAuditHash } from '../security/hash';
import { isHighRiskAuditEntryV2, sanitizeHighRiskAuditUrl } from '../storage/high-risk-audit';
import { buildFeatureExclusionContext, evaluateFeatureExclusion, FEATURE_EXCLUSION_POLICY_SETTING_KEY, parseFeatureExclusionPolicyJson, ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID } from '../storage/feature-exclusions';
import { getNetSuiteUrlContext } from '../netsuite/detector';
import { stringIdRoleSignature } from './automated-string-id-lease';

export interface AdvancedPdfReplacementOperation {
  kind: 'advancedPdfEditorReplace'; phase: 'capture' | 'execute' | 'release'; leaseId: string; intentId: string;
  issuedAt: number; expiresAt: number; url: string; role: string; auditRole: string; templateId: string; editorKey: string; editorInstanceId: string;
  source: string; replacement: string; sourceHash: string; replacementHash: string; payloadHash: string;
}
export type AdvancedPdfReplacementResult = { kind: 'advancedPdfEditorReplace'; phase: 'capture' | 'release'; leaseId: string }
  | { kind: 'advancedPdfEditorReplace'; phase: 'execute'; leaseId: string; editorInstanceId: string; beforeHash: string; afterHash: string; beforeLength: number; afterLength: number; outcome: 'applied' };
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
export const isPdfReplacement = (value: unknown): value is AdvancedPdfReplacementOperation => record(value) && value.kind === 'advancedPdfEditorReplace';
export const pdfReplacementCurrent = (op: AdvancedPdfReplacementOperation) => Date.now() >= op.issuedAt && Date.now() < op.expiresAt;
export function pdfReplacementPayload(op: Pick<AdvancedPdfReplacementOperation, 'templateId' | 'editorKey' | 'editorInstanceId' | 'source' | 'replacement'>) {
  return { templateId: op.templateId, editorKey: op.editorKey, editorInstanceId: op.editorInstanceId, source: op.source, replacement: op.replacement };
}
export function validatePdfReplacement(value: unknown): value is AdvancedPdfReplacementOperation {
  if (!record(value) || Object.keys(value).sort().join(',') !== ['kind','phase','leaseId','intentId','issuedAt','expiresAt','url','role','auditRole','templateId','editorKey','editorInstanceId','source','replacement','sourceHash','replacementHash','payloadHash'].sort().join(',')
    || !isPdfReplacement(value) || !['capture','execute','release'].includes(value.phase) || typeof value.leaseId !== 'string' || !/^nsp_pdf_[a-f0-9]{32}$/.test(value.leaseId)
    || typeof value.intentId !== 'string' || !/^hra2:[a-zA-Z0-9_:-]{1,255}$/.test(value.intentId) || !Number.isSafeInteger(value.issuedAt) || !Number.isSafeInteger(value.expiresAt)
    || value.expiresAt <= value.issuedAt || value.expiresAt - value.issuedAt > 30000 || typeof value.url !== 'string'
    || !advancedPdfTemplateUrlMatches(value.url, value.templateId) || !isAdvancedPdfEditorKey(value.editorKey) || !isAdvancedPdfEditorInstanceId(value.editorInstanceId)
    || typeof value.role !== 'string' || value.role.length > 256 || typeof value.auditRole !== 'string' || !value.auditRole || value.auditRole.length > 120 || typeof value.source !== 'string' || typeof value.replacement !== 'string'
    || value.source.length > 1_000_000 || value.replacement.length > 1_000_000) return false;
  return value.sourceHash === advancedPdfEditorContentHash(value.source) && value.replacementHash === advancedPdfEditorContentHash(value.replacement)
    && value.payloadHash === sha256JsonAuditHash(pdfReplacementPayload(value));
}
const leases = new Map<string, () => boolean>();
export const pdfReplacementLeaseError = (op: AdvancedPdfReplacementOperation) => op.phase === 'release' || pdfReplacementCurrent(op) && leases.get(op.leaseId)?.()
  ? undefined : 'The reviewed PDF modal lifetime is no longer current.';
export function registerPdfReplacementLease(root: HTMLElement, signal: AbortSignal, current: () => boolean, url: string) {
  const doc = document.documentElement, parent = root.parentNode, role = stringIdRoleSignature(), issuedAt = Date.now();
  if (root.ownerDocument !== document || root.id !== 'nsp-pdf-formatter-diff-modal' || root.getRootNode() !== document || !parent || !browser.storage.onChanged?.addListener) return;
  let frame: Element | null; try { frame = window.frameElement; } catch { return; } if (frame) return;
  const leaseId = 'nsp_pdf_' + crypto.randomUUID().replace(/-/g, ''), marker = document.createElement('span'); let revoked = false;
  marker.id = leaseId; marker.hidden = true; marker.setAttribute('data-nsp-pdf-role', role);
  const valid = () => !revoked && !signal.aborted && current() && root.isConnected && root.parentNode === parent && parent.isConnected
    && document.documentElement === doc && root.ownerDocument === document && root.getRootNode() === document && location.href === url && stringIdRoleSignature() === role;
  if (!valid()) return;
  const revoke = () => { if (revoked) return; revoked = true; leases.delete(leaseId); marker.remove(); observer.disconnect(); signal.removeEventListener('abort', revoke); browser.storage.onChanged.removeListener(storage); window.removeEventListener('popstate', check); };
  const check = () => { if (!valid()) revoke(); };
  const storage = (changes: Record<string, unknown>, area: string) => { if (area === 'local' && ('featureToggles' in changes || 'featureSettings' in changes)) revoke(); };
  const observer = new MutationObserver(check); root.append(marker); observer.observe(document, { subtree: true, childList: true, attributes: true });
  signal.addEventListener('abort', revoke, { once: true }); browser.storage.onChanged.addListener(storage); window.addEventListener('popstate', check);
  leases.set(leaseId, () => { check(); return valid() && marker.parentNode === root && document.getElementById(leaseId) === marker; });
  return { leaseId, issuedAt, expiresAt: issuedAt + 30000, role, auditRole: buildFeatureExclusionContext(url, document).role || 'unknown', revoke };
}
export async function pdfReplacementAuthorizationError(op: AdvancedPdfReplacementOperation) {
  if (op.phase === 'release') return;
  if (!pdfReplacementCurrent(op)) return 'PDF replacement absolute deadline expired.';
  try {
    const state = await browser.storage.local.get(['featureToggles', 'featureSettings', 'highRiskAuditLog']);
    if (!pdfReplacementCurrent(op) || !record(state.featureToggles) || state.featureToggles['advanced-pdf-formatter-diff'] !== true) return 'PDF formatter is disabled or expired.';
    const audit = Array.isArray(state.highRiskAuditLog) ? state.highRiskAuditLog.find(entry => isHighRiskAuditEntryV2(entry) && entry.id === op.intentId) : undefined;
    if (!isHighRiskAuditEntryV2(audit) || audit.status !== 'intent-recorded' || audit.featureId !== 'advanced-pdf-formatter-diff' || audit.actionId !== 'apply-formatted-source'
      || audit.operation !== 'advancedPdfEditorReplace' || audit.riskLevel !== 'write' || audit.role !== op.auditRole
      || audit.pageUrl !== sanitizeHighRiskAuditUrl(op.url) || audit.targetUrl !== sanitizeHighRiskAuditUrl(op.url) || audit.targetLabel !== `template:${op.templateId}:${op.editorKey}`
      || audit.safeguards.dryRun !== false || audit.safeguards.payload.hash !== op.payloadHash || audit.safeguards.payload.marker !== op.leaseId
      || Date.parse(audit.timestamp) < op.issuedAt - 1000 || Date.parse(audit.timestamp) > Date.now() + 1000) return 'Matching PDF audit intent is unavailable.';
    if (state.featureToggles[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID] === true) {
      const settings = state.featureSettings, raw = record(settings) && record(settings[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID]) ? settings[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID][FEATURE_EXCLUSION_POLICY_SETTING_KEY] : undefined;
      if (raw !== undefined && typeof raw !== 'string') return 'PDF exclusion policy invalid.';
      const parsed = parseFeatureExclusionPolicyJson(raw);
      if (parsed.errors.length || typeof raw === 'string' && raw.trim() && JSON.parse(raw).rules.length !== parsed.policy.rules.length) return 'PDF exclusion policy invalid.';
      if (evaluateFeatureExclusion('advanced-pdf-formatter-diff', parsed.policy, { ...getNetSuiteUrlContext(op.url), role: op.auditRole }).excluded) return 'PDF formatter is excluded.';
    }
  } catch { return 'PDF authorization unavailable.'; }
}
