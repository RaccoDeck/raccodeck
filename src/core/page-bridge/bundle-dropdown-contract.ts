import { sha256Hex } from '../security/hash';

export const BUNDLE_DROPDOWN_FEATURE = 'bundle-dropdown-enhancer' as const;
export const BUNDLE_DROPDOWN_MAX_OPTIONS = 2048;
export const BUNDLE_DROPDOWN_MAX_BYTES = 524288;
export interface BundleDropdownOption { text: string; value: string }
export type BundleDropdownPhase = 'snapshot' | 'probe' | 'open' | 'close' | 'release' | 'select' | 'view';
export interface BundleDropdownOperation {
  kind: 'bundleDropdown';
  featureId: typeof BUNDLE_DROPDOWN_FEATURE;
  dropdownName: 'bundlefilter';
  phase: BundleDropdownPhase;
  generation: string;
  cancelMarkerId: string;
  issuedAt: number;
  expiresAt: number;
  url: string;
  controllerId?: string;
  catalogueHash?: string;
  selectedValue?: string;
  rowToken?: string;
  index?: number;
  value?: string;
  view?: { viewId: string; labels: string[]; order: number[]; query: string; activeIndex: number | null };
}
export interface BundleDropdownStateResult {
  kind: 'bundleDropdown';
  phase: Exclude<BundleDropdownPhase, 'release'>;
  generation: string;
  controllerId: string;
  beforeHash: string;
  catalogueHash: string;
  options: BundleDropdownOption[];
  selection: string;
  count: number;
  popupToken: string | null;
  rows: { token: string; index: number }[];
  isOpen: boolean;
  outcome: 'observed' | 'opened' | 'closed' | 'selected' | 'viewed';
}
export interface BundleDropdownReleaseResult {
  kind: 'bundleDropdown';
  phase: 'release';
  generation: string;
  controllerId: string;
  outcome: 'released';
}
export type BundleDropdownResult = BundleDropdownStateResult | BundleDropdownReleaseResult;
const object = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const token = (v: unknown): v is string => typeof v === 'string' && /^nsp_bundle_[a-z0-9_]{1,96}$/i.test(v);
const hash = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
export function isBundleDropdownOperation(v: { kind?: unknown }): v is BundleDropdownOperation { return v.kind === 'bundleDropdown'; }
export function bundleDropdownHash(options: readonly BundleDropdownOption[]): string {
  return sha256Hex(JSON.stringify(options.map(option => [option.value, option.text])));
}
export function validBundleOptions(v: unknown): v is BundleDropdownOption[] {
  return Array.isArray(v) && v.length <= BUNDLE_DROPDOWN_MAX_OPTIONS && v.every(option => object(option)
    && Object.keys(option).length === 2 && Object.hasOwn(option, 'text') && Object.hasOwn(option, 'value')
    && typeof option.text === 'string' && option.text.length <= 512 && !/[\u0000-\u001f\u007f]/.test(option.text)
    && typeof option.value === 'string' && option.value.length <= 128 && !/[\u0000-\u001f\u007f]/.test(option.value));
}
export function bundleDeadlineCurrent(operation: Pick<BundleDropdownOperation, 'issuedAt' | 'expiresAt'>, now = Date.now()): boolean {
  return Number.isSafeInteger(operation.issuedAt) && Number.isSafeInteger(operation.expiresAt)
    && operation.issuedAt <= now && now < operation.expiresAt && operation.expiresAt > operation.issuedAt
    && operation.expiresAt - operation.issuedAt <= 5000;
}
export function validateBundleDropdownOperation(v: unknown): v is BundleDropdownOperation {
  if (!object(v)) return false;
  const base = ['kind', 'featureId', 'dropdownName', 'phase', 'generation', 'cancelMarkerId', 'issuedAt', 'expiresAt', 'url'];
  const effects = v.phase === 'select' ? ['catalogueHash', 'selectedValue', 'rowToken', 'index', 'value'] : v.phase === 'view' ? ['catalogueHash', 'selectedValue', 'view'] : [];
  if (!effects.every(key => Object.hasOwn(v, key))) return false;
  if (effects.length && (!hash(v.catalogueHash) || typeof v.selectedValue !== 'string' || v.selectedValue.length > 128 || /[\u0000-\u001f\u007f]/.test(v.selectedValue))) return false;
  if (v.phase === 'select' && (!Number.isInteger(v.index) || Number(v.index) < 0 || Number(v.index) >= 2048 || v.rowToken !== v.controllerId + '_' + v.index
    || typeof v.value !== 'string' || v.value.length > 128 || /[\u0000-\u001f\u007f]/.test(v.value))) return false;
  if (v.phase === 'view') {
    const view = v.view;
    const labelCount = object(view) && Array.isArray(view.labels) ? view.labels.length : -1;
    if (!object(view) || Object.keys(view).length !== 5 || !token(view.viewId) || !Array.isArray(view.labels) || view.labels.length > 2048
      || !view.labels.every(label => typeof label === 'string' && label.length <= 512 && !/[\u0000-\u001f\u007f]/.test(label))
      || !Array.isArray(view.order) || view.order.length !== view.labels.length || new Set(view.order).size !== view.order.length
      || !view.order.every(index => Number.isInteger(index) && Number(index) >= 0 && Number(index) < labelCount)
      || typeof view.query !== 'string' || view.query.length > 512 || /[\u0000-\u001f\u007f]/.test(view.query)
      || (view.activeIndex !== null && (!Number.isInteger(view.activeIndex) || Number(view.activeIndex) < 0 || Number(view.activeIndex) >= view.labels.length))) return false;
  }
  return base.every(key => Object.hasOwn(v, key)) && Object.keys(v).every(key => base.includes(key) || key === 'controllerId' || effects.includes(key))
    && v.kind === 'bundleDropdown' && v.featureId === BUNDLE_DROPDOWN_FEATURE && v.dropdownName === 'bundlefilter'
    && ['snapshot', 'probe', 'open', 'close', 'release', 'select', 'view'].includes(String(v.phase)) && token(v.generation) && token(v.cancelMarkerId)
    && typeof v.url === 'string' && v.url.length <= 4096 && Number.isSafeInteger(v.issuedAt) && Number.isSafeInteger(v.expiresAt)
    && Number(v.expiresAt) > Number(v.issuedAt) && Number(v.expiresAt) - Number(v.issuedAt) <= 5000
    && (v.phase === 'snapshot' ? v.controllerId === undefined || token(v.controllerId) : token(v.controllerId));
}
export function validateBundleDropdownResult(operation: BundleDropdownOperation, v: Record<string, unknown>): boolean {
  if (operation.phase === 'release') {
    const keys = ['kind', 'phase', 'generation', 'controllerId', 'outcome'];
    return keys.every(key => Object.hasOwn(v, key)) && Object.keys(v).length === keys.length
      && v.kind === operation.kind && v.phase === 'release' && token(v.generation) && v.generation === operation.generation
      && token(v.controllerId) && v.controllerId === operation.controllerId && v.outcome === 'released';
  }
  const keys = ['kind', 'phase', 'generation', 'controllerId', 'beforeHash', 'catalogueHash', 'options', 'selection', 'count', 'popupToken', 'rows', 'isOpen', 'outcome'];
  if (!keys.every(key => Object.hasOwn(v, key)) || Object.keys(v).length !== keys.length || v.kind !== operation.kind
    || v.phase !== operation.phase || v.generation !== operation.generation || !token(v.controllerId)
    || (operation.controllerId !== undefined && v.controllerId !== operation.controllerId) || !validBundleOptions(v.options)
    || v.count !== v.options.length || bundleDropdownHash(v.options) !== v.catalogueHash || v.beforeHash !== v.catalogueHash
    || typeof v.selection !== 'string' || v.selection.length > 128 || /[\u0000-\u001f\u007f]/.test(v.selection)
    || (v.popupToken !== null && v.popupToken !== v.controllerId) || typeof v.isOpen !== 'boolean' || !Array.isArray(v.rows)
    || v.rows.length > v.options.length || (v.popupToken === null && v.rows.length !== 0)
    || v.outcome !== ({ snapshot: 'observed', probe: 'observed', open: 'opened', close: 'closed', release: 'released', select: 'selected', view: 'viewed' } as const)[operation.phase]) return false;
  if ((operation.phase === 'select' || operation.phase === 'view') && v.catalogueHash !== operation.catalogueHash) return false;
  if (operation.phase === 'select' && (v.selection !== operation.value || v.options[operation.index!]?.value !== operation.value)) return false;
  if (operation.phase === 'view' && (v.selection !== operation.selectedValue || operation.view?.labels.length !== v.options.length)) return false;
  if ((operation.phase === 'open' && !v.isOpen) || (operation.phase === 'close' && v.isOpen)) return false;
  const indices = new Set<number>();
  for (const row of v.rows) {
    if (!object(row) || Object.keys(row).length !== 2 || !Number.isInteger(row.index) || Number(row.index) < 0 || Number(row.index) >= v.options.length
      || row.token !== v.controllerId + '_' + row.index || indices.has(Number(row.index))) return false;
    indices.add(Number(row.index));
  }
  return new TextEncoder().encode(JSON.stringify(v)).length <= BUNDLE_DROPDOWN_MAX_BYTES;
}
