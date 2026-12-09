import { isNetSuiteHostname } from '../netsuite/hosts';
import { sha256Hex } from '../security/hash';

/** Value-free, one-row native Summary controller boundary. It carries no DOM
 * selector, option code, controller reference, or hidden native value. */
export type SummaryNativeSelection = 'none' | 'group';

export interface SavedSearchSummaryNativeApply {
  kind: 'savedSearchSummaryNativeApply';
  featureId: 'saved-search-summary-mass-setter';
  selection: SummaryNativeSelection;
  inputId: string;
  inputName: 'inpt_rfsummary';
  formId: 'returnfields_form';
  tableId: 'returnfields_splits';
  rowId: string;
  rowLine: number;
  targetFingerprint: string;
  baselineFingerprint: string;
  batchFingerprint: string;
  auditPayloadHash: string;
  auditId: string;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
  url: string;
}

export interface SavedSearchSummaryNativeResult {
  kind: 'savedSearchSummaryNativeApply';
  selection: SummaryNativeSelection;
  outcome: 'committed-visible' | 'delegated' | 'blocked' | 'unsupported' | 'unknown';
  affectedCount: 0 | 1;
  displayLabel?: string;
}

const HASH = /^[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const NONCE = /^nsp-summary-[A-Za-z0-9-]{1,100}$/;
const INPUT = /^inpt_rfsummary_[1-9]\d{0,2}$/;
const ROW = /^returnfields_row_[1-9]\d{0,2}$/;
const keys = ['kind', 'featureId', 'selection', 'inputId', 'inputName', 'formId', 'tableId', 'rowId', 'rowLine', 'targetFingerprint', 'baselineFingerprint', 'batchFingerprint', 'auditPayloadHash', 'auditId', 'nonce', 'issuedAt', 'expiresAt', 'url'];

function exactKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).length === allowed.length && Object.keys(value).every(key => allowed.includes(key));
}

function savedSearchUrl(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > 4096) return false;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && !url.port && url.pathname === '/app/common/search/search.nl'; } catch { return false; }
}

export function validateSavedSearchSummaryNativeOperation(value: unknown): value is SavedSearchSummaryNativeApply {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return exactKeys(v, keys) && v.kind === 'savedSearchSummaryNativeApply' && v.featureId === 'saved-search-summary-mass-setter'
    && (v.selection === 'none' || v.selection === 'group') && typeof v.inputId === 'string' && INPUT.test(v.inputId)
    && v.inputName === 'inpt_rfsummary' && v.formId === 'returnfields_form' && v.tableId === 'returnfields_splits'
    && typeof v.rowId === 'string' && ROW.test(v.rowId) && typeof v.rowLine === 'number' && Number.isInteger(v.rowLine) && v.rowLine >= 1 && v.rowLine <= 500
    && typeof v.targetFingerprint === 'string' && HASH.test(v.targetFingerprint) && typeof v.baselineFingerprint === 'string' && HASH.test(v.baselineFingerprint)
    && typeof v.batchFingerprint === 'string' && HASH.test(v.batchFingerprint) && typeof v.auditPayloadHash === 'string' && HASH.test(v.auditPayloadHash) && typeof v.auditId === 'string' && ID.test(v.auditId)
    && typeof v.nonce === 'string' && NONCE.test(v.nonce) && typeof v.issuedAt === 'number' && typeof v.expiresAt === 'number' && Number.isInteger(v.issuedAt) && Number.isInteger(v.expiresAt)
    && v.issuedAt <= Date.now() && Date.now() < v.expiresAt && v.expiresAt > v.issuedAt && v.expiresAt - v.issuedAt <= 5000 && savedSearchUrl(v.url);
}

export function validateSavedSearchSummaryNativeResult(operation: SavedSearchSummaryNativeApply, value: unknown): value is SavedSearchSummaryNativeResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (!exactKeys(v, Object.hasOwn(v, 'displayLabel') ? ['kind', 'selection', 'outcome', 'affectedCount', 'displayLabel'] : ['kind', 'selection', 'outcome', 'affectedCount'])
    || v.kind !== operation.kind || v.selection !== operation.selection || !['committed-visible', 'delegated', 'blocked', 'unsupported', 'unknown'].includes(String(v.outcome))
    || (v.affectedCount !== 0 && v.affectedCount !== 1)) return false;
  const label = operation.selection === 'group' ? 'Group' : '';
  if (v.outcome === 'committed-visible') return v.affectedCount === 1 && v.displayLabel === label;
  return v.affectedCount === 0 && v.displayLabel === undefined;
}

/** A separate committed-row contract. Its receiver must own activation as well
 * as set/OK; this schema alone supplies neither authority nor native evidence. */
export interface SavedSearchSummaryPublicRowApply {
  kind: 'savedSearchSummaryPublicRowApply';
  featureId: 'saved-search-summary-mass-setter';
  selection: SummaryNativeSelection;
  formId: 'returnfields_form';
  tableId: 'returnfields_splits';
  rowId: string;
  rowLine: number;
  rowKey: string;
  baselineFingerprint: string;
  cohortFingerprint: string;
  batchFingerprint: string;
  auditPayloadHash: string;
  auditId: string;
  markerId: string;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
  url: string;
}

export interface SavedSearchSummaryPublicRowReceipt {
  auditId: string;
  nonce: string;
  markerId: string;
  requestHash: string;
  rowKey: string;
  beforeFingerprint: string;
  cohortFingerprint: string;
  finalFingerprint: string;
}

export type SavedSearchSummaryPublicRowResult = {
  kind: 'savedSearchSummaryPublicRowApply';
  selection: SummaryNativeSelection;
} & ({ outcome: 'committed-visible'; affectedCount: 1; displayLabel: string; receipt: SavedSearchSummaryPublicRowReceipt }
  | { outcome: 'blocked' | 'unsupported' | 'unknown'; affectedCount: 0 });

const PUBLIC_ROW_KEYS: readonly (keyof SavedSearchSummaryPublicRowApply)[] = [
  'kind', 'featureId', 'selection', 'formId', 'tableId', 'rowId', 'rowLine', 'rowKey',
  'baselineFingerprint', 'cohortFingerprint', 'batchFingerprint', 'auditPayloadHash',
  'auditId', 'markerId', 'nonce', 'issuedAt', 'expiresAt', 'url',
];
const PUBLIC_RECEIPT_KEYS = ['auditId', 'nonce', 'markerId', 'requestHash', 'rowKey', 'beforeFingerprint', 'cohortFingerprint', 'finalFingerprint'];
const PUBLIC_ROW_NONCE = /^nsp-summary-row-[A-Za-z0-9-]{1,100}$/;
const PUBLIC_ROW_MARKER = /^nsp-summary-public-row-[A-Za-z0-9-]{1,100}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const matches = (value: unknown, pattern: RegExp): value is string => typeof value === 'string' && pattern.test(value);
export type SavedSearchSummaryOperation = SavedSearchSummaryNativeApply | SavedSearchSummaryPublicRowApply;
/** Discriminant only; wire validation and runtime/audit authorization still apply. */
export function isSavedSearchSummaryOperation(value: unknown): value is SavedSearchSummaryOperation {
  return record(value) && (value.kind === 'savedSearchSummaryNativeApply' || value.kind === 'savedSearchSummaryPublicRowApply');
}

function publicRowShape(value: unknown, requireCurrent: boolean): value is SavedSearchSummaryPublicRowApply {
  if (!record(value) || !exactKeys(value, PUBLIC_ROW_KEYS)) return false;
  const v = value;
  if (v.kind !== 'savedSearchSummaryPublicRowApply' || v.featureId !== 'saved-search-summary-mass-setter'
    || (v.selection !== 'group' && v.selection !== 'none') || v.formId !== 'returnfields_form' || v.tableId !== 'returnfields_splits'
    || typeof v.rowLine !== 'number' || !Number.isInteger(v.rowLine) || v.rowLine < 1 || v.rowLine > 500
    || v.rowId !== `returnfields_row_${v.rowLine}` || !matches(v.rowKey, UUID)
    || !matches(v.baselineFingerprint, HASH) || !matches(v.cohortFingerprint, HASH) || !matches(v.batchFingerprint, HASH)
    || !matches(v.auditPayloadHash, HASH) || !matches(v.auditId, ID) || !matches(v.markerId, PUBLIC_ROW_MARKER) || !matches(v.nonce, PUBLIC_ROW_NONCE)
    || typeof v.issuedAt !== 'number' || !Number.isInteger(v.issuedAt) || typeof v.expiresAt !== 'number' || !Number.isInteger(v.expiresAt)
    || v.expiresAt <= v.issuedAt || v.expiresAt - v.issuedAt > 5000 || !savedSearchUrl(v.url)) return false;
  try { if (!isNetSuiteHostname(new URL(v.url as string).hostname)) return false; } catch { return false; }
  return !requireCurrent || (v.issuedAt <= Date.now() && Date.now() < v.expiresAt);
}

export function validateSavedSearchSummaryPublicRowOperation(value: unknown): value is SavedSearchSummaryPublicRowApply {
  return publicRowShape(value, true);
}

/** Correlation digest of the exact validated request, never a native revision. */
export function savedSearchSummaryPublicRowRequestHash(operation: SavedSearchSummaryPublicRowApply): string {
  return sha256Hex(JSON.stringify(PUBLIC_ROW_KEYS.map(key => operation[key])));
}

export function validateSavedSearchSummaryPublicRowResult(operation: SavedSearchSummaryPublicRowApply, value: unknown): value is SavedSearchSummaryPublicRowResult {
  if (!publicRowShape(operation, false) || !record(value) || value.kind !== operation.kind || value.selection !== operation.selection) return false;
  const v = value;
  if (v.outcome !== 'committed-visible') return typeof v.outcome === 'string' && ['blocked', 'unsupported', 'unknown'].includes(v.outcome)
    && exactKeys(v, ['kind', 'selection', 'outcome', 'affectedCount']) && v.affectedCount === 0;
  if (!publicRowShape(operation, true) || !exactKeys(v, ['kind', 'selection', 'outcome', 'affectedCount', 'displayLabel', 'receipt'])
    || v.affectedCount !== 1 || v.displayLabel !== (operation.selection === 'group' ? 'Group' : '') || !record(v.receipt)
    || !exactKeys(v.receipt, PUBLIC_RECEIPT_KEYS)) return false;
  const receipt = v.receipt;
  return receipt.auditId === operation.auditId && receipt.nonce === operation.nonce && receipt.markerId === operation.markerId
    && receipt.requestHash === savedSearchSummaryPublicRowRequestHash(operation) && receipt.rowKey === operation.rowKey
    && receipt.beforeFingerprint === operation.baselineFingerprint && receipt.cohortFingerprint === operation.cohortFingerprint
    && matches(receipt.finalFingerprint, HASH);
}
