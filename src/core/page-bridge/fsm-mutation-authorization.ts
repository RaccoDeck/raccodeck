import { browser } from 'wxt/browser';
import { FEATURE_SETTINGS_STORAGE_KEY, FEATURE_TOGGLES_STORAGE_KEY } from '../storage/feature-storage-keys';
import { evaluateFeatureExclusion, FEATURE_EXCLUSION_POLICY_SETTING_KEY, parseFeatureExclusionPolicyJson, ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID } from '../storage/feature-exclusions';
import { isHighRiskAuditEntryV2, sanitizeHighRiskAuditUrl } from '../storage/high-risk-audit';
import { HIGH_RISK_AUDIT_LOG_STORAGE_KEY } from '../storage/write-power-mode';
import { getNetSuiteUrlContext } from '../netsuite/detector';
import { fsmMutationPayloadHash, type FsmMutationOperation } from './fsm-mutation-contract';
function object(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }
/** Authority is a durable, matching extension audit intent. Recovery additionally
 * requires the account queue's retained operation; it never grants a new write. */
export async function getFsmMutationAuthorizationError(operation: FsmMutationOperation, matchingRecoveryLock: boolean): Promise<string | undefined> {
  try {
    if (operation.audit.payloadHash !== fsmMutationPayloadHash(operation)) return 'FSM proposal does not match its reviewed payload hash.';
    const stored = await browser.storage.local.get([FEATURE_TOGGLES_STORAGE_KEY, FEATURE_SETTINGS_STORAGE_KEY, HIGH_RISK_AUDIT_LOG_STORAGE_KEY]);
    const toggles: unknown = stored[FEATURE_TOGGLES_STORAGE_KEY];
    if (!object(toggles) || toggles['nextservice-config-json'] !== true) return 'FSM Configuration Studio is not enabled.';
    const entries: unknown = stored[HIGH_RISK_AUDIT_LOG_STORAGE_KEY];
    const matching = Array.isArray(entries) ? entries.filter((entry) => object(entry) && entry.id === operation.audit.intentId) : [];
    if (matching.length !== 1 || !isHighRiskAuditEntryV2(matching[0])) return 'FSM operation requires a durable audit intent.';
    const intent = matching[0]; const age = Date.now() - Date.parse(intent.timestamp); const url = sanitizeHighRiskAuditUrl(operation.url);
    const statusAllowed = operation.recoverOnly && matchingRecoveryLock
      ? ['intent-recorded', 'timeout', 'error', 'blocked', 'success', 'delegated-unobservable'].includes(intent.status)
      : intent.status === 'intent-recorded' && age >= 0 && age < 60_000;
    if (!statusAllowed || (operation.recoverOnly && !matchingRecoveryLock)
      || intent.featureId !== 'nextservice-config-json' || intent.actionId !== operation.kind || intent.operation !== operation.kind
      || intent.riskLevel !== 'write' || intent.account.toLowerCase() !== operation.context.accountId.toLowerCase() || intent.role !== operation.context.roleId
      || intent.pageUrl !== url || intent.targetUrl !== url || intent.safeguards.payload.hash !== operation.audit.payloadHash
      || intent.safeguards.payload.marker !== `fsm:${operation.operationId}`) return 'FSM audit intent does not match this reviewed operation and context.';
    if (toggles[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID] !== true) return undefined;
    const settings: unknown = stored[FEATURE_SETTINGS_STORAGE_KEY]; const exclusion = object(settings) ? settings[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID] : undefined;
    const raw = object(exclusion) ? exclusion[FEATURE_EXCLUSION_POLICY_SETTING_KEY] : undefined;
    if (raw !== undefined && typeof raw !== 'string') return 'The active feature exclusion policy is invalid.';
    const parsed = parseFeatureExclusionPolicyJson(raw);
    if (parsed.errors.length || (typeof raw === 'string' && raw.trim() && JSON.parse(raw).rules.length !== parsed.policy.rules.length)) return 'The active feature exclusion policy is invalid.';
    const context = { ...getNetSuiteUrlContext(operation.url), role: undefined };
    for (const rule of parsed.policy.rules) {
      if (evaluateFeatureExclusion('nextservice-config-json', { rules: [{ ...rule, roles: undefined }] }, context).excluded) {
        return rule.roles?.length ? 'FSM operation cannot authenticate an applicable role exclusion.' : 'FSM operation is excluded by the active feature policy.';
      }
    }
    return undefined;
  } catch { return 'FSM durable audit authorization could not be verified.'; }
}
