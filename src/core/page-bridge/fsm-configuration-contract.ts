/** Fixed FSM read scope. Mutation limits remain in the write contract. */
export const FSM_CONFIGURATION_RECORD_TYPE = 'customrecord_nx_configuration';
export const FSM_CONFIGURATION_JSON_FIELD = 'custrecord_nx_json';
export const FSM_SOURCE_MAX_CHARACTERS = 5_000_000;
export const FSM_CONFIGURATION_PAGE_SIZE = 100;

export interface FsmConfigurationContext { accountId: string; roleId: string }
export type FsmVersionMetadata =
  | { kind: 'version'; familyId: string; version: number; sourceId: string }
  | { kind: 'backup'; familyId: string; nonce: string; sourceId: string };
export interface FsmConfigurationSummary {
  id: string;
  name: string;
  isInactive: boolean;
  externalId: string;
  version: FsmVersionMetadata | null;
}
export interface FsmConfigurationSnapshot extends FsmConfigurationSummary {
  context: FsmConfigurationContext;
  source: string;
}
export interface FsmConfigurationListOptions { cursor?: string; pageSize?: number }
export interface FsmConfigurationReadOptions { id: string; context?: FsmConfigurationContext }
export interface FsmConfigurationListResult {
  status: 'complete' | 'empty' | 'incomplete' | 'denied' | 'unavailable';
  items: FsmConfigurationSummary[];
  nextCursor: string | null;
  context: FsmConfigurationContext | null;
  currentRecordId?: string;
  message?: string;
}
export interface FsmConfigurationReadResult {
  status: 'complete' | 'incomplete' | 'denied' | 'unavailable';
  snapshot: FsmConfigurationSnapshot | null;
  context: FsmConfigurationContext | null;
  message?: string;
}

export function isFsmConfigurationId(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);
}

export function parseFsmVersionMetadata(externalId: unknown): FsmVersionMetadata | null {
  if (typeof externalId !== 'string') return null;
  const match = /^raccodeck:fsm:v1:([1-9]\d{0,19}):(version|backup):([^:]+):source:([1-9]\d{0,19})$/i.exec(externalId);
  if (!match) return null;
  const [, familyId, kind, ordinal, sourceId] = match;
  if (kind.toLowerCase() === 'version') {
    const version = Number(ordinal);
    return /^[1-9]\d*$/.test(ordinal) && Number.isSafeInteger(version)
      ? { kind: 'version', familyId, version, sourceId } : null;
  }
  return /^[a-f\d]{8}-[a-f\d]{4}-[1-5][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(ordinal)
    ? { kind: 'backup', familyId, nonce: ordinal.toLowerCase(), sourceId } : null;
}

export function buildFsmVersionExternalId(metadata: FsmVersionMetadata): string {
  const ordinal = metadata.kind === 'version' ? metadata.version : metadata.nonce;
  const result = `raccodeck:fsm:v1:${metadata.familyId}:${metadata.kind}:${ordinal}:source:${metadata.sourceId}`.toLowerCase();
  if (!parseFsmVersionMetadata(result)) throw new Error('Invalid FSM version metadata.');
  return result;
}

export function fsmConfigurationFamilyId(summary: Pick<FsmConfigurationSummary, 'id' | 'version'>): string {
  return summary.version?.familyId ?? summary.id;
}

type Dict = Record<string, unknown>;
function object(value: unknown): value is Dict {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function keys(value: Dict, required: string[], optional: string[] = []): boolean {
  return required.every((key) => Object.hasOwn(value, key))
    && Object.keys(value).every((key) => required.includes(key) || optional.includes(key));
}
function text(value: unknown, max = 1_024): value is string {
  return typeof value === 'string' && value.length <= max;
}
export function isFsmConfigurationContext(value: unknown): value is FsmConfigurationContext {
  return object(value) && keys(value, ['accountId', 'roleId'])
    && typeof value.accountId === 'string' && /^[a-z\d_-]{1,128}$/i.test(value.accountId)
    && isFsmConfigurationId(value.roleId);
}
export function sameFsmConfigurationContext(a: FsmConfigurationContext, b: FsmConfigurationContext): boolean {
  return a.accountId === b.accountId && a.roleId === b.roleId;
}
export function isFsmConfigurationSummary(value: unknown): value is FsmConfigurationSummary {
  if (!object(value) || !keys(value, ['id', 'name', 'isInactive', 'externalId', 'version'])
    || !isFsmConfigurationId(value.id) || !text(value.name) || !text(value.externalId)
    || typeof value.isInactive !== 'boolean') return false;
  const parsed = parseFsmVersionMetadata(value.externalId);
  if (!parsed) return value.version === null;
  if (!object(value.version) || value.version.kind !== parsed.kind
    || value.version.familyId !== parsed.familyId || value.version.sourceId !== parsed.sourceId) return false;
  return parsed.kind === 'version'
    ? keys(value.version, ['kind', 'familyId', 'sourceId', 'version']) && value.version.version === parsed.version
    : keys(value.version, ['kind', 'familyId', 'sourceId', 'nonce']) && value.version.nonce === parsed.nonce;
}
export function isFsmConfigurationListOptions(value: unknown): value is FsmConfigurationListOptions {
  return object(value) && keys(value, [], ['cursor', 'pageSize'])
    && (value.cursor === undefined || isFsmConfigurationId(value.cursor))
    && (value.pageSize === undefined || (Number.isSafeInteger(value.pageSize) && Number(value.pageSize) >= 1 && Number(value.pageSize) <= FSM_CONFIGURATION_PAGE_SIZE));
}
export function isFsmConfigurationReadOptions(value: unknown): value is FsmConfigurationReadOptions {
  return object(value) && keys(value, ['id'], ['context']) && isFsmConfigurationId(value.id)
    && (value.context === undefined || isFsmConfigurationContext(value.context));
}
export function isFsmConfigurationListResult(value: unknown, options?: FsmConfigurationListOptions): value is FsmConfigurationListResult {
  if (!object(value) || !keys(value, ['status', 'items', 'nextCursor', 'context'], ['currentRecordId', 'message'])
    || !Array.isArray(value.items) || value.items.length > (options?.pageSize ?? FSM_CONFIGURATION_PAGE_SIZE)
    || !value.items.every(isFsmConfigurationSummary)
    || (value.context !== null && !isFsmConfigurationContext(value.context))
    || (value.currentRecordId !== undefined && !isFsmConfigurationId(value.currentRecordId))
    || (value.message !== undefined && !text(value.message, 4_096))) return false;
  let previous = options?.cursor;
  for (const item of value.items) {
    if (previous && BigInt(item.id) <= BigInt(previous)) return false;
    previous = item.id;
  }
  if (value.nextCursor !== null && (!isFsmConfigurationId(value.nextCursor)
    || value.status !== 'incomplete' || value.items.length === 0 || value.nextCursor !== previous)) return false;
  if (value.status === 'denied' || value.status === 'unavailable') {
    return value.items.length === 0 && value.nextCursor === null && value.currentRecordId === undefined;
  }
  if (value.context === null) return false;
  if (value.status === 'empty') return value.items.length === 0 && value.nextCursor === null;
  return value.status === 'complete' || value.status === 'incomplete';
}
export function isFsmConfigurationReadResult(value: unknown, options?: FsmConfigurationReadOptions): value is FsmConfigurationReadResult {
  if (!object(value) || !keys(value, ['status', 'snapshot', 'context'], ['message'])
    || (value.context !== null && !isFsmConfigurationContext(value.context))
    || (value.message !== undefined && !text(value.message, 4_096))) return false;
  if (value.status !== 'complete') {
    return ['incomplete', 'denied', 'unavailable'].includes(String(value.status)) && value.snapshot === null;
  }
  if (!isFsmConfigurationContext(value.context) || !object(value.snapshot)
    || !keys(value.snapshot, ['id', 'name', 'isInactive', 'externalId', 'version', 'source', 'context'])
    || !text(value.snapshot.source, FSM_SOURCE_MAX_CHARACTERS)
    || !isFsmConfigurationContext(value.snapshot.context)
    || !sameFsmConfigurationContext(value.context, value.snapshot.context)
    || (options?.context && !sameFsmConfigurationContext(value.context, options.context))
    || (options?.id && value.snapshot.id !== options.id)) return false;
  const { source: _source, context: _context, ...summary } = value.snapshot;
  return isFsmConfigurationSummary(summary);
}
