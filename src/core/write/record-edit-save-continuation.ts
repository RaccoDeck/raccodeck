import { isHighRiskAuditEntryV2, type HighRiskAuditEntryV2 } from '../storage/high-risk-audit';
import { resolveSameOriginNetSuiteHttpsUrl } from '../netsuite/hosts';
import { sha256Hex } from '../security/hash';
import { sameRecordActionRoute, isKnownRecordEditRoute, type RecordActionRouteIdentity } from '../netsuite/record-action-route';

export interface RecordEditSaveIdentity {
  accountId: string; roleId: string; recordType: string; recordId: string;
}
export interface RecordEditSaveContinuationInput {
  auditId: string; binding: RecordEditSaveIdentity; pageUrl: string; tabId: number; frameId: number;
  /** Extension-private registered Document generation, never marker-derived. */
  runtimeId?: string; documentId?: string; registered?: boolean; contentUrl?: string;
  dispatchExpiresAt?: number;
}
export type RecordEditSaveStatus = 'edit-not-engaged' | 'awaiting-edit-result' | 'edit-acknowledged' | 'edit-transport-unobservable' | 'recovery-eligible'
  | 'save-claimed' | 'save-claimed-transition' | 'closed';
interface ContinuationOptions {
  now?: () => number;
  readAuthority: (auditId: string) => Promise<{ enabled: boolean; intent?: HighRiskAuditEntryV2 }>;
}
const MAX_AGE_MS = 60_000;
const MAX_OWNERS = 64;
const normalizeAccount = (value: string) => value.toLowerCase().replace(/_/g, '-');

/** Internal metadata only; neither an untrusted page marker nor a true toggle
 * constitutes evidence of an unbroken activation. No business values retained. */
export function recordEditSaveBindingHash(binding: RecordEditSaveIdentity, pageUrl: string): `sha256:${string}` {
  return `sha256:${sha256Hex(JSON.stringify([new URL(pageUrl).origin,
    normalizeAccount(binding.accountId), binding.roleId, binding.recordType, binding.recordId]))}`;
}

function validInput(input: RecordEditSaveContinuationInput): boolean {
  try {
    const b = input.binding;
    const url = resolveSameOriginNetSuiteHttpsUrl(input.pageUrl, input.pageUrl);
    return Boolean(url && Number.isSafeInteger(input.tabId) && input.tabId >= 0
      && Number.isSafeInteger(input.frameId) && input.frameId >= 0
      && typeof input.auditId === 'string' && input.auditId.length <= 128
      && b && /^[a-z\d_-]{1,80}$/i.test(b.accountId) && /^[1-9]\d{0,19}$/.test(b.roleId)
      && /^[a-z][a-z\d_]{0,99}$/i.test(b.recordType) && /^[1-9]\d{0,19}$/.test(b.recordId)
      && url.hostname.startsWith(normalizeAccount(b.accountId) + '.'));
  } catch { return false; }
}
interface PendingContinuation {
  key: string; owner: object; revision: number; bindingHash: string; auditId: string;
  expiresAt: number; editUsed?: boolean; editAcknowledged?: boolean; editAuthorized?: boolean;
  pageUrl: string; enteredEdit: boolean; routeIdentity: RecordActionRouteIdentity;
  originDocument?: string; originRuntime?: string;
  editState?: 'reserved' | 'pending' | 'acknowledged' | 'unobservable';
}
/** Background-owned, deliberately ephemeral. Worker restart loses permission
 * instead of reconstructing authority from a page-controlled storage value. */
export class RecordEditSaveContinuationBroker {
  private readonly pending = new Map<string, PendingContinuation>();
  // A consumed claim is not claimable again, but remains revocable while its
  // final authority read is in flight. Completed claims leave this index.
  private readonly inFlight = new Map<string, PendingContinuation>();
  private readonly owners = new Map<string, { owner: object; expiresAt: number }>();
  // Status-only tombstones hold no executable authority. Future content
  // reconciliation can preserve a later Save's effect truth through them.
  private readonly consumed = new Map<string, { grant: PendingContinuation; mode: 'ordinary' | 'native-edit-transition'; authorized: boolean; closed: boolean }>();
  private revision = 0;
  constructor(private readonly options: ContinuationOptions) {}
  private now(): number { return (this.options.now ?? Date.now)(); }
  private sweep(): void {
    const time = this.now();
    for (const [token, grant] of this.pending) if (grant.expiresAt <= time) this.pending.delete(token);
    for (const [token, grant] of this.inFlight) if (grant.expiresAt <= time) this.inFlight.delete(token);
    for (const [token, value] of this.consumed) if (value.grant.expiresAt <= time) this.consumed.delete(token);
    for (const [key, owner] of this.owners) if (owner.expiresAt <= time) this.owners.delete(key);
  }
  private current(grant: PendingContinuation): boolean {
    return grant.revision === this.revision && grant.expiresAt > this.now()
      && this.owners.get(grant.key)?.owner === grant.owner;
  }
  private dispatchCurrent(grant: PendingContinuation, input: RecordEditSaveContinuationInput): boolean {
    return input.dispatchExpiresAt === undefined || (Number.isSafeInteger(input.dispatchExpiresAt)
      && input.dispatchExpiresAt > this.now() && input.dispatchExpiresAt <= grant.expiresAt);
  }
  private async authority(input: RecordEditSaveContinuationInput, delegated = false): Promise<HighRiskAuditEntryV2 | undefined> {
    const state = await this.options.readAuthority(input.auditId);
    const audit = state.intent;
    if (!state.enabled || !isHighRiskAuditEntryV2(audit) || audit.id !== input.auditId
      || audit.featureId !== 'save-and-edit-button' || audit.operation !== 'recordEditAndSave'
      || audit.actionId !== 'record-edit-and-save' || (delegated ? audit.status !== 'delegation-authorized'
        : !['intent-recorded', 'delegation-authorized'].includes(audit.status))
      || audit.riskLevel !== 'write' || audit.role !== input.binding.roleId
      || normalizeAccount(audit.account) !== normalizeAccount(input.binding.accountId)
      || audit.safeguards.dryRun !== false || audit.safeguards.payload.marker !== 'record-edit-and-save'
      || audit.safeguards.payload.hash !== recordEditSaveBindingHash(input.binding, input.pageUrl)) return;
    const time = Date.parse(audit.timestamp);
    if (!Number.isFinite(time) || time > this.now() || time + MAX_AGE_MS <= this.now()) return;
    return audit;
  }
  async prepare(input: RecordEditSaveContinuationInput): Promise<{ token: string; expiresAt: number } | undefined> {
    if (!validInput(input)) return;
    input = { ...input, binding: { ...input.binding } };
    this.sweep();
    const key = `${input.tabId}:${input.frameId}`;
    if (!this.owners.has(key) && this.owners.size >= MAX_OWNERS) return;
    const owner = {}, revision = this.revision;
    this.owners.set(key, { owner, expiresAt: this.now() + MAX_AGE_MS });
    for (const [token, grant] of this.pending) if (grant.key === key) this.pending.delete(token);
    try {
      const audit = await this.authority(input);
      if (!audit || revision !== this.revision || this.owners.get(key)?.owner !== owner) return;
      const expiresAt = Date.parse(audit.timestamp) + MAX_AGE_MS;
      if (expiresAt <= this.now()) return;
      const token = crypto.randomUUID();
      this.owners.set(key, { owner, expiresAt });
      this.pending.set(token, { key, owner, revision, expiresAt, auditId: input.auditId,
        originDocument: input.documentId, originRuntime: input.registered ? input.runtimeId : undefined,
        pageUrl: input.pageUrl, enteredEdit: isKnownRecordEditRoute(input.pageUrl),
        routeIdentity: Object.freeze({ recordType: input.binding.recordType, recordId: input.binding.recordId }),
        bindingHash: recordEditSaveBindingHash(input.binding, input.pageUrl) });
      return { token, expiresAt };
    } catch { return; }
    finally {
      if (this.owners.get(key)?.owner === owner && ![...this.pending.values()].some(grant => grant.owner === owner)) this.owners.delete(key);
    }
  }
  async claim(token: string, input: RecordEditSaveContinuationInput): Promise<boolean> {
    if (!validInput(input)) return false;
    input = { ...input, binding: { ...input.binding } };
    const grant = this.pending.get(token);
    if (!grant) return false;
    const recovery = this.recoveryEligible(grant, input);
    if (grant.editUsed && !grant.editAcknowledged && !recovery) return false;
    // Consume before awaiting. Two contexts can never acquire the same flow.
    this.pending.delete(token);
    this.inFlight.set(token, grant);
    this.sweep();
    if (this.consumed.size >= MAX_OWNERS) this.consumed.delete(this.consumed.keys().next().value!);
    const consumed = { grant, mode: recovery ? 'native-edit-transition' as const : 'ordinary' as const, authorized: false, closed: false };
    this.consumed.set(token, consumed);
    try {
      if (!validInput(input) || !this.current(grant) || !this.dispatchCurrent(grant, input) || grant.key !== `${input.tabId}:${input.frameId}`
        || !sameRecordActionRoute(grant.pageUrl, input.pageUrl, grant.routeIdentity)
        || (grant.enteredEdit && !isKnownRecordEditRoute(input.pageUrl))
        || grant.auditId !== input.auditId || grant.bindingHash !== recordEditSaveBindingHash(input.binding, input.pageUrl)) return false;
      const audit = await this.authority(input, true);
      consumed.authorized = Boolean(audit && this.inFlight.get(token) === grant
        && this.current(grant) && this.dispatchCurrent(grant, input));
      return consumed.authorized;
    } catch { return false; }
    finally {
      consumed.closed = !consumed.authorized;
      if (this.inFlight.get(token) === grant) this.inFlight.delete(token);
      if (this.owners.get(grant.key)?.owner === grant.owner) this.owners.delete(grant.key);
    }
  }
  async verify(token: string, input: RecordEditSaveContinuationInput): Promise<boolean> {
    if (!validInput(input)) return false;
    input = { ...input, binding: { ...input.binding } };
    const grant = this.pending.get(token);
    if (grant?.key === `${input.tabId}:${input.frameId}` && !sameRecordActionRoute(grant.pageUrl, input.pageUrl, grant.routeIdentity)) {
      this.cancel(token, input); return false;
    }
    if (!grant || !this.current(grant) || !this.dispatchCurrent(grant, input) || grant.key !== `${input.tabId}:${input.frameId}`
      || grant.auditId !== input.auditId || grant.bindingHash !== recordEditSaveBindingHash(input.binding, input.pageUrl)) return false;
    try { return Boolean(await this.authority(input, true)) && this.current(grant) && this.dispatchCurrent(grant, input) && this.pending.get(token) === grant; }
    catch { return false; }
  }
  async authorizeNative(token: string, step: 'edit' | 'save', input: RecordEditSaveContinuationInput): Promise<boolean> {
    if (step === 'save') return this.claim(token, input);
    const grant = this.pending.get(token);
    if (!grant || grant.editUsed) return false;
    // Reserve synchronously so concurrent retries cannot dispatch Edit twice.
    grant.editUsed = true; grant.editState = 'reserved';
    const authorized = await this.verify(token, input);
    if (authorized && this.pending.get(token) === grant) grant.editAuthorized = true;
    if (!authorized && this.pending.get(token) === grant) this.closeEdit(token);
    return authorized;
  }
  async acknowledgeEdit(token: string, input: RecordEditSaveContinuationInput): Promise<boolean> {
    const grant = this.pending.get(token);
    if (!grant?.editUsed || !await this.verify(token, input) || this.pending.get(token) !== grant) return false;
    grant.editAcknowledged = true; grant.editState = 'acknowledged';
    return true;
  }
  async ready(token: string, input: RecordEditSaveContinuationInput): Promise<boolean> {
    const grant = this.pending.get(token);
    return Boolean(grant && (grant.editAcknowledged || this.recoveryEligible(grant, input)) && await this.verify(token, input));
  }
  private recoveryEligible(grant: PendingContinuation, input: RecordEditSaveContinuationInput): boolean {
    return grant.editState === 'unobservable' && input.registered === true
      && Boolean(grant.originRuntime && input.runtimeId && grant.originRuntime !== input.runtimeId)
      && (!grant.originDocument || Boolean(input.documentId && grant.originDocument !== input.documentId))
      // Embedded content whose host survives is deliberately unproved here.
      && input.contentUrl === input.pageUrl && isKnownRecordEditRoute(input.pageUrl);
  }
  engageEdit(token: string, input: RecordEditSaveContinuationInput): boolean {
    const grant = this.pending.get(token);
    if (!grant || !this.current(grant) || !this.dispatchCurrent(grant, input) || !grant.editAuthorized || grant.editState !== 'reserved'
      || !validInput(input) || grant.auditId !== input.auditId || grant.pageUrl !== input.pageUrl
      || grant.bindingHash !== recordEditSaveBindingHash(input.binding, input.pageUrl)
      || grant.key !== `${input.tabId}:${input.frameId}` || grant.originDocument !== input.documentId
      || grant.originRuntime !== (input.registered ? input.runtimeId : undefined)) return false;
    grant.editState = 'pending'; return true;
  }
  loseEditTransport(token: string): void {
    const grant = this.pending.get(token);
    if (grant && this.current(grant) && grant.editState === 'pending') grant.editState = 'unobservable';
  }
  closeEdit(token: string): void {
    const grant = this.pending.get(token);
    if (grant) this.cancel(token, { tabId: Number(grant.key.split(':')[0]), frameId: Number(grant.key.split(':')[1]) });
  }
  consumedMode(token: string): 'ordinary' | 'native-edit-transition' | undefined {
    this.sweep();
    const consumed = this.consumed.get(token);
    return consumed?.authorized ? consumed.mode : undefined;
  }
  private claimedStatus(token: string, input: RecordEditSaveContinuationInput): RecordEditSaveStatus | undefined {
    const used = this.consumed.get(token);
    if (!used) return;
    const grant = used.grant;
    if (grant.key !== `${input.tabId}:${input.frameId}` || grant.auditId !== input.auditId
      || grant.bindingHash !== recordEditSaveBindingHash(input.binding, input.pageUrl)
      || !sameRecordActionRoute(grant.pageUrl, input.pageUrl, grant.routeIdentity) || used.closed
      || (!used.authorized && (this.inFlight.get(token) !== grant || !this.current(grant)))) return 'closed';
    // Status only: a completed claim remains immutable; an awaiting claim must
    // still have its exact revocable owner. Neither result grants another Save.
    return used.mode === 'native-edit-transition' ? 'save-claimed-transition' : 'save-claimed';
  }
  async status(token: string, input: RecordEditSaveContinuationInput): Promise<RecordEditSaveStatus> {
    if (!validInput(input)) return 'closed';
    input = { ...input, binding: { ...input.binding } };
    this.sweep();
    const claimed = this.claimedStatus(token, input);
    if (claimed) return claimed;
    const grant = this.pending.get(token);
    if (!grant) return 'closed';
    const verified = await this.verify(token, input);
    this.sweep();
    // verify deliberately refuses consumed authority. Consumption during its
    // await is not closure: reconcile the exact current tombstone before an old
    // Document can cancel a live Save or terminalize the Save owner's audit.
    const consumed = this.claimedStatus(token, input);
    if (consumed) return consumed;
    if (!verified || this.pending.get(token) !== grant) return 'closed';
    if (grant.editAcknowledged) return 'edit-acknowledged';
    return this.recoveryEligible(grant, input) ? 'recovery-eligible'
      : grant.editState === 'unobservable' ? 'edit-transport-unobservable'
        : grant.editState === 'pending' ? 'awaiting-edit-result' : 'edit-not-engaged';
  }
  cancel(token: string, scope: { tabId: number; frameId: number }): boolean {
    const grant = this.pending.get(token) ?? this.inFlight.get(token);
    if (!grant || grant.key !== `${scope.tabId}:${scope.frameId}`) return false;
    this.pending.delete(token);
    if (this.inFlight.get(token) === grant) this.inFlight.delete(token);
    const consumed = this.consumed.get(token);
    if (consumed?.grant === grant && !consumed.authorized) consumed.closed = true;
    if (this.owners.get(grant.key)?.owner === grant.owner) this.owners.delete(grant.key);
    return true;
  }
  observeNavigation(tabId: number, pageUrl: string): void {
    for (const [token, grant] of [...this.pending, ...this.inFlight]) {
      if (!grant.key.startsWith(`${tabId}:`)) continue;
      const editing = isKnownRecordEditRoute(pageUrl);
      if (!sameRecordActionRoute(grant.pageUrl, pageUrl, grant.routeIdentity) || (grant.enteredEdit && !editing)) {
        this.cancel(token, { tabId, frameId: Number(grant.key.split(':')[1]) });
      } else if (editing) grant.enteredEdit = true;
    }
  }
  revoke(): void {
    this.revision++;
    this.pending.clear();
    this.inFlight.clear();
    this.consumed.clear();
    this.owners.clear();
  }
}
