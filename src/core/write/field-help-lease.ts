import { browser } from 'wxt/browser';
import type { FieldHelpWriteOperation } from '../page-bridge/page-write-runner';
import { sha256JsonAuditHash } from '../security/hash';
import { matchesNetSuiteMatchPatterns } from '../netsuite/hosts';
import { getNetSuiteUrlContext } from '../netsuite/detector';
import { FEATURE_SETTINGS_STORAGE_KEY, FEATURE_TOGGLES_STORAGE_KEY } from '../storage/feature-storage-keys';
import { buildFeatureExclusionContext, evaluateFeatureExclusion, FEATURE_EXCLUSION_POLICY_SETTING_KEY, parseFeatureExclusionPolicyJson, ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID } from '../storage/feature-exclusions';
import { isHighRiskAuditEntryV2, sanitizeHighRiskAuditUrl } from '../storage/high-risk-audit';

export type FieldHelpScopedMutation = FieldHelpWriteOperation | {
  kind: 'fieldHelpViewValue'; fieldId: string; recordType: string; recordId: string;
  beforeValue: string; value: string; valueHash: string; url: string;
};
export interface FieldHelpScopedWriteOperation {
  kind: 'fieldHelpScopedWrite'; featureId: 'advanced-field-help-panel'; leaseId: string;
  phase: 'capture' | 'execute' | 'release';
  markerId: string; intentId: string; issuedAt: number; expiresAt: number;
  payloadHash: string; url: string; mutation: FieldHelpScopedMutation;
}
export interface FieldHelpLeaseOwner { root: HTMLElement; signal: AbortSignal; isCurrent(): boolean }
type Grant = { owner: FieldHelpLeaseOwner; ownerDoc: Document; marker: HTMLElement; root: Element; control: Element; display: Element | null; anchors: string;
  frame: Element | null; role: string | undefined; pageUrl: string; revoke(): void };
const grants = new Map<string, Grant>();
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const keys = (value: Record<string, unknown>, expected: string[]) => Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));
const identifier = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(value);
export function urlsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  try {
    const u1 = new URL(a);
    const u2 = new URL(b);
    return u1.origin === u2.origin && u1.pathname === u2.pathname && u1.search === u2.search;
  } catch {
    return false;
  }
}
function cssEscape(value: string): string {
  return globalThis.CSS?.escape?.(value) ?? value.replace(/["\\]/g, '\\$&');
}
function isOwnerDocumentValid(ownerDoc: Document | null | undefined, topDoc: Document): boolean {
  if (!ownerDoc) return false;
  if (ownerDoc === topDoc) return true;
  try {
    const frame = ownerDoc.defaultView?.frameElement;
    if (frame && (frame.ownerDocument === topDoc || frame.ownerDocument?.defaultView?.frameElement?.ownerDocument === topDoc)) {
      return frame.isConnected;
    }
  } catch {
    // Cross-origin or restricted frame
  }
  try {
    const iframes = topDoc.querySelectorAll('iframe');
    for (let i = 0; i < iframes.length; i++) {
      const f = iframes[i];
      if (f.isConnected && (f.contentDocument === ownerDoc || f.contentWindow?.document === ownerDoc)) {
        return true;
      }
    }
  } catch {
    // Ignore iframe query errors
  }
  return false;
}
function findFieldHelpControl(doc: Document, fieldId: string, view = false): Element | null {
  const node = doc.getElementById(fieldId);
  if (node && ['INPUT', 'SELECT', 'TEXTAREA'].includes(node.tagName)) return node;
  const escaped = cssEscape(fieldId);
  const input = doc.querySelector<Element>(
    `input#${escaped}, select#${escaped}, textarea#${escaped}, input[name="${escaped}"], select[name="${escaped}"], textarea[name="${escaped}"], input[id^="hddn_${escaped}"]`
  );
  if (input) return input;
  const named = doc.querySelectorAll(`[name="${escaped}"]`);
  if (named.length > 0) {
    const inputElement = Array.from(named).find(el => ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName));
    if (inputElement) return inputElement;
    if (named.length === 1) return named[0];
  }
  if (node) return node;
  return view ? doc.getElementById(`${fieldId}_val`) : null;
}
function roleSignature(doc: Document): string {
  return ['[data-role-name]', '[data-ns-role]', '[aria-label*="role" i]', '[title*="role" i]', '#spn_cRR_d1'].map(selector => {
    const node = doc.querySelector(selector);
    return node ? [node.textContent, node.getAttribute('data-role-name'), node.getAttribute('data-ns-role'), node.getAttribute('aria-label'), node.getAttribute('title')].join('\n') : '';
  }).join('\n');
}
function displayControl(doc: Document, fieldId: string): Element | null {
  const escaped = cssEscape(fieldId);
  const exact = doc.querySelector<Element>(`input[name="inpt_${escaped}"], input#inpt_${escaped}, #${escaped}_fs input[role="combobox"]`);
  if (exact) return exact;
  const nodes = doc.querySelectorAll<Element>(`input[id^="inpt_${escaped}"]`);
  return nodes[0] ?? null;
}
function anchorSignature(control: Element, display: Element | null): string {
  return JSON.stringify([control, display].map(node => node ? [node.tagName, node.getAttribute('id'), node.getAttribute('name'), node.getAttribute('type')] : null));
}
export const isFieldHelpScopedWrite = (value: unknown): value is FieldHelpScopedWriteOperation => record(value) && value.kind === 'fieldHelpScopedWrite';
export function fieldHelpLeaseCurrent(op: FieldHelpScopedWriteOperation): boolean {
  return op.issuedAt <= Date.now() && Date.now() < op.expiresAt && op.expiresAt - op.issuedAt <= 5000;
}
export const fieldHelpPayloadHash = (mutation: FieldHelpScopedMutation): `sha256:${string}` => sha256JsonAuditHash(mutation);
export function validateFieldHelpScopedWrite(value: unknown, validateLegacy: (value: unknown) => boolean): value is FieldHelpScopedWriteOperation {
  if (!record(value) || !keys(value, ['kind', 'featureId', 'leaseId', 'markerId', 'intentId', 'issuedAt', 'expiresAt', 'payloadHash', 'url', 'mutation', 'phase'])
    || !['capture', 'execute', 'release'].includes(String(value.phase))
    || value.kind !== 'fieldHelpScopedWrite' || value.featureId !== 'advanced-field-help-panel'
    || !identifier(value.leaseId) || !identifier(value.markerId) || typeof value.intentId !== 'string' || !/^hra2:[a-zA-Z0-9_:-]{1,255}$/.test(value.intentId)
    || !Number.isSafeInteger(value.issuedAt) || !Number.isSafeInteger(value.expiresAt)
    || Number(value.expiresAt) <= Number(value.issuedAt) || Number(value.expiresAt) - Number(value.issuedAt) > 5000
    || typeof value.payloadHash !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(value.payloadHash)
    || typeof value.url !== 'string' || !record(value.mutation) || value.mutation.url !== value.url) return false;
  try { const url = new URL(value.url); if (url.protocol !== 'https:' || url.username || url.password || url.port || !matchesNetSuiteMatchPatterns(url.href)) return false; } catch { return false; }
  const mutation = value.mutation;
  if (['fieldHelpSetValue', 'fieldHelpSetMandatory', 'fieldHelpSetDisabled'].includes(String(mutation.kind))) {
    if (!validateLegacy(mutation)) return false;
  } else if (mutation.kind === 'fieldHelpViewValue') {
    if (!keys(mutation, ['kind', 'fieldId', 'recordType', 'recordId', 'beforeValue', 'value', 'valueHash', 'url'])
      || typeof mutation.fieldId !== 'string' || !/^[a-zA-Z_][a-zA-Z0-9_]{0,255}$/.test(mutation.fieldId)
      || typeof mutation.recordType !== 'string' || !/^[a-zA-Z_][a-zA-Z0-9_]{0,99}$/.test(mutation.recordType)
      || typeof mutation.recordId !== 'string' || !/^[1-9][0-9]{0,19}$/.test(mutation.recordId)
      || typeof mutation.beforeValue !== 'string' || mutation.beforeValue.length > 1000000
      || typeof mutation.value !== 'string' || mutation.value.length > 1000000
      || typeof mutation.valueHash !== 'string' || !/^[a-f0-9]{16}$/.test(mutation.valueHash)) return false;
  } else return false;
  return value.payloadHash === fieldHelpPayloadHash(mutation as FieldHelpScopedMutation);
}
export function registerFieldHelpLease(fieldId: string, pageUrl: string, owner: FieldHelpLeaseOwner, view = false): { leaseId: string; markerId: string; revoke(): void } | undefined {
  if (!isOwnerDocumentValid(owner.root.ownerDocument, document) || owner.signal.aborted || !owner.root.isConnected || !owner.isCurrent()
    || !urlsMatch(document.location.href, pageUrl) || !matchesNetSuiteMatchPatterns(pageUrl)) return;
  const leaseId = `nsp_fh_${crypto.randomUUID().replace(/-/g, '')}`;
  const marker = document.createElement('span'); marker.id = leaseId; marker.hidden = true;
  marker.setAttribute('data-nsp-field-help-lease', leaseId); document.body.append(marker);
  const control = findFieldHelpControl(document, fieldId, view);
  const display = displayControl(document, fieldId);
  if (!control || (!['INPUT', 'SELECT', 'TEXTAREA'].includes(control.tagName) && !(view && control.id === `${fieldId}_val`))) {
    marker.remove();
    return;
  }
  const anchors = anchorSignature(control, display);
  marker.setAttribute('data-nsp-field-help-anchors', anchors);
  const signature = roleSignature(document);
  if (signature.length > 16384) { marker.remove(); return; }
  marker.setAttribute('data-nsp-field-help-role', signature);
  let frame: Element | null = null;
  try { frame = window.frameElement; } catch { frame = null; }
  const revoke = () => {
    const owned = grants.get(leaseId); if (!owned || owned.marker !== marker) return;
    grants.delete(leaseId); owner.signal.removeEventListener('abort', revoke);
    const attribute = `data-nsp-fh-${leaseId}`;
    if (!control.isConnected && control.getAttribute(attribute) === leaseId) control.removeAttribute(attribute);
    if (document.getElementById(marker.id) === marker && marker.getAttribute('data-nsp-field-help-lease') === leaseId) marker.remove();
  };
  grants.set(leaseId, { owner, ownerDoc: owner.root.ownerDocument, marker, control, display, anchors, frame, root: document.documentElement,
    role: buildFeatureExclusionContext(pageUrl, document).role, pageUrl, revoke });
  owner.signal.addEventListener('abort', revoke, { once: true });
  return { leaseId, markerId: marker.id, revoke };
}
export function getFieldHelpLeaseError(op: FieldHelpScopedWriteOperation): string | undefined {
  const grant = grants.get(op.leaseId);
  try {
    let currentFrame: Element | null = null;
    try { currentFrame = window.frameElement; } catch { currentFrame = null; }
    if (!fieldHelpLeaseCurrent(op) || !grant || grant.owner.signal.aborted || !grant.owner.isCurrent() || !grant.owner.root.isConnected
      || grant.owner.root.ownerDocument !== grant.ownerDoc || !isOwnerDocumentValid(grant.owner.root.ownerDocument, document)
      || grant.root !== document.documentElement || !urlsMatch(document.location.href, op.url)
      || !urlsMatch(grant.pageUrl, op.url) || grant.marker.id !== op.markerId || document.getElementById(op.markerId) !== grant.marker
      || grant.marker.getAttribute('data-nsp-field-help-lease') !== op.leaseId
      || findFieldHelpControl(document, op.mutation.fieldId, op.mutation.kind === 'fieldHelpViewValue') !== grant.control
      || displayControl(document, op.mutation.fieldId) !== grant.display || anchorSignature(grant.control, grant.display) !== grant.anchors
      || grant.marker.getAttribute('data-nsp-field-help-anchors') !== grant.anchors
      || buildFeatureExclusionContext(op.url, document).role !== grant.role
      || grant.marker.getAttribute('data-nsp-field-help-role') !== roleSignature(document)
      || (grant.frame && (currentFrame !== grant.frame || !grant.frame.isConnected || !('contentDocument' in grant.frame) || grant.frame.contentDocument !== document))) {
      grant?.revoke(); return 'Field Help lifetime was revoked or its exact target changed.';
    }
    return undefined;
  } catch { grant?.revoke(); return 'Field Help lifetime could not be verified.'; }
}
export function revokeFieldHelpLease(leaseId: string): void { grants.get(leaseId)?.revoke(); }
export function hasFieldHelpNativeMetadata(leaseId: string): boolean {
  if (!identifier(leaseId)) return false;
  return Array.from(document.querySelectorAll(`[data-nsp-fh-${leaseId}]`)).some(node => node.getAttribute(`data-nsp-fh-${leaseId}`) === leaseId);
}
export async function getFieldHelpScopedAuthorizationError(op: FieldHelpScopedWriteOperation): Promise<string | undefined> {
  if (!fieldHelpLeaseCurrent(op) || !matchesNetSuiteMatchPatterns(op.url) || op.payloadHash !== fieldHelpPayloadHash(op.mutation)) return 'Field Help request is expired, changed or outside NetSuite.';
  try {
    const state = await browser.storage.local.get([FEATURE_TOGGLES_STORAGE_KEY, FEATURE_SETTINGS_STORAGE_KEY, 'highRiskAuditLog']);
    if (!fieldHelpLeaseCurrent(op)) return 'Field Help expired while waiting for authorization.';
    const toggles = state[FEATURE_TOGGLES_STORAGE_KEY];
    if (!record(toggles) || op.phase !== 'release' && toggles['advanced-field-help-panel'] !== true) return 'Advanced Field Help is disabled.';
    const entries = state.highRiskAuditLog;
    const audit = Array.isArray(entries) ? entries.find(entry => isHighRiskAuditEntryV2(entry) && entry.id === op.intentId) : undefined;
    const child = op.mutation;
    const actionId = child.kind === 'fieldHelpViewValue' ? 'set-view-body-field' : child.kind === 'fieldHelpSetValue' ? 'set-live-value' : child.kind === 'fieldHelpSetMandatory' ? 'set-mandatory' : 'set-disabled';
    const target = child.kind === 'fieldHelpViewValue' ? `${child.recordType}:${child.recordId}:${child.fieldId}` : child.fieldId;
    if (!isHighRiskAuditEntryV2(audit) || audit.status !== 'intent-recorded' || audit.featureId !== op.featureId
      || audit.actionId !== actionId || audit.operation !== (child.kind === 'fieldHelpViewValue' ? 'bodyField' : child.kind)
      || audit.targetLabel !== target || audit.pageUrl !== sanitizeHighRiskAuditUrl(op.url) || audit.targetUrl !== sanitizeHighRiskAuditUrl(op.url)
      || audit.safeguards.payload.hash !== op.payloadHash || Date.parse(audit.timestamp) < op.issuedAt - 1000
      || Date.parse(audit.timestamp) > Date.now() + 1000) return 'Field Help matching recent durable audit intent is unavailable.';
    if (op.phase !== 'release' && toggles[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID] === true) {
      const settings = state[FEATURE_SETTINGS_STORAGE_KEY]; const configured = record(settings) ? settings[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID] : undefined;
      const raw = record(configured) ? configured[FEATURE_EXCLUSION_POLICY_SETTING_KEY] : undefined;
      if (raw !== undefined && typeof raw !== 'string') return 'Field Help exclusion policy is invalid.';
      const parsed = parseFeatureExclusionPolicyJson(raw); if (parsed.errors.length || (typeof raw === 'string' && raw.trim() && JSON.parse(raw).rules.length !== parsed.policy.rules.length)) return 'Field Help exclusion policy is invalid.';
      for (const rule of parsed.policy.rules) if (evaluateFeatureExclusion(op.featureId, { rules: [{ ...rule, roles: undefined }] }, getNetSuiteUrlContext(op.url)).excluded)
        return rule.roles?.length ? 'Field Help cannot verify an applicable role exclusion.' : 'Field Help is excluded.';
    }
    return undefined;
  } catch { return 'Field Help authorization could not be verified.'; }
}
