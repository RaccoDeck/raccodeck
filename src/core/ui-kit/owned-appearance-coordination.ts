/** Coordinates owned appearance only. No DOM metadata, observer, timer or native
 * operation authority. Acquisition is synchronous; an exclusive reservation can
 * await opt-in admission without refreshing any consumer baseline. */
type Preparation = boolean | 'busy' | 'ownership';
const stages = ['none', 'reserve', 'admit', 'acquire'] as const;
const kinds = ['none', 'popup', 'surfaces', 'finder'] as const;
const categories = ['none', 'busy', 'ownership', 'lifecycle', 'admission-required', 'admission-false', 'prepare-false',
  'callback-threw', 'callback-rejected', 'cleanup-unverified', 'local-not-current', 'local-not-settled', 'deadline',
  'budget-insufficient', 'reader-blocked', 'reader-unavailable', 'flushing', 'sampling', 'marker-not-ready',
  'results-not-ready', 'finder-writing', 'finder-mutation', 'finder-visible'] as const;
const budgets = ['none', 'lt1500', 'ge1500'] as const;
export interface OwnedAppearanceDiagnostic {
  readonly stage: typeof stages[number]; readonly participant: typeof kinds[number];
  readonly category: typeof categories[number]; readonly budget: typeof budgets[number];
}
export type OwnedAppearanceReport = (category: OwnedAppearanceDiagnostic['category'], budget?: OwnedAppearanceDiagnostic['budget']) => void;
type DiagnosticSink = (value: Readonly<OwnedAppearanceDiagnostic>) => void;
/** Runtime allowlists: never serialize participant-provided text or exceptions. */
export function sanitizeOwnedAppearanceDiagnostic(value?: Partial<OwnedAppearanceDiagnostic>): Readonly<OwnedAppearanceDiagnostic> {
  return Object.freeze({ stage: stages.includes(value?.stage as never) ? value!.stage! : 'none',
    participant: kinds.includes(value?.participant as never) ? value!.participant! : 'none',
    category: categories.includes(value?.category as never) ? value!.category! : 'none',
    budget: budgets.includes(value?.budget as never) ? value!.budget! : 'none' });
}
type RefusalReporter = (stage: OwnedAppearanceDiagnostic['stage'], participant: Participant | undefined,
  category: OwnedAppearanceDiagnostic['category'], detail?: Partial<OwnedAppearanceDiagnostic>) => void;
function refusalReporter(sink?: DiagnosticSink): RefusalReporter {
  let reported = false;
  return (stage, participant, category, detail) => {
    if (reported) return; reported = true;
    try {
      const value = sanitizeOwnedAppearanceDiagnostic({ stage, participant: participant?.options.kind ?? 'none',
        category: detail?.category ?? category, budget: detail?.budget });
      sink?.(value);
    } catch { /* Observation has no operation authority. */ }
  };
}
function preparationDetail(): { value: Partial<OwnedAppearanceDiagnostic>; report: OwnedAppearanceReport } {
  const value: Partial<OwnedAppearanceDiagnostic> = {};
  return { value, report(category, budget) {
    if (!value.category && category !== 'none' && categories.includes(category)) {
      Object.assign(value, { category, budget: budgets.includes(budget as never) ? budget : 'none' });
    }
  } };
}
interface DocumentMarker { readonly token: string; set(): boolean; remove(): boolean }
export interface OwnedAppearanceAdmission { readonly signal: AbortSignal; readonly deadline: number; readonly marker: DocumentMarker; readonly report?: OwnedAppearanceReport }
interface ParticipantOptions { readonly kind?: OwnedAppearanceDiagnostic['participant']; prepare(report?: OwnedAppearanceReport): Preparation; isCurrent(): boolean; resume(): void; admitEmpty?(options: OwnedAppearanceAdmission): Promise<Preparation> }
interface Participant { options: ParticipantOptions; active: boolean }
interface ReservationState {
  valid: boolean; closed: boolean; taken: boolean; attempted: boolean; participants: Participant[];
  admissionAttempted: boolean; admissionPassed: boolean;
  root: Element; body: HTMLElement; lease?: OwnedAppearanceLease; resume(): void;
}
interface Holder { valid: boolean; released: boolean; participants: Participant[]; root: Element; body: HTMLElement; reservation?: ReservationState }
interface State { participants: Set<Participant>; holder?: Holder; reservation?: ReservationState }
const documents = new WeakMap<Document, State>();
const stateFor = (doc: Document): State => {
  let state = documents.get(doc);
  if (!state) { state = { participants: new Set() }; documents.set(doc, state); }
  return state;
};
export interface OwnedAppearanceLease { isCurrent(): boolean; release(): void }
export interface OwnedAppearanceParticipant { held(): boolean; suspended(): boolean; invalidate(): void; dispose(): void }
export type OwnedAppearanceRefusal = 'busy' | 'ownership' | 'lifecycle' | 'blocked';
export type OwnedAppearanceAcquisition = { readonly ok: true; readonly lease: OwnedAppearanceLease }
  | { readonly ok: false; readonly reason: OwnedAppearanceRefusal };
export interface OwnedAppearanceReservation {
  readonly requiresAdmission: boolean;
  isCurrent(): boolean;
  admitEmpty(deadline: number, markers: { createDocumentMarker(): DocumentMarker | undefined }): Promise<OwnedAppearanceRefusal | undefined>;
  acquire(): OwnedAppearanceAcquisition;
  /** The signal owns a provisional lease until this synchronous transfer. */
  takeLease(): OwnedAppearanceLease | undefined;
  release(): void;
}
export type OwnedAppearanceReservationResult = { readonly ok: true; readonly reservation: OwnedAppearanceReservation }
  | { readonly ok: false; readonly reason: OwnedAppearanceRefusal };

export function invalidateOwnedAppearance(doc: Document): void {
  const state = documents.get(doc), holder = state?.holder;
  if (holder) holder.valid = false;
  if (state?.reservation) state.reservation.valid = false;
}
export function registerOwnedAppearance(doc: Document, options: ParticipantOptions): OwnedAppearanceParticipant {
  const state = stateFor(doc), participant: Participant = { options, active: true };
  // A late mount is a real transition, never a member silently added to a hold.
  invalidateOwnedAppearance(doc); state.participants.add(participant);
  return {
    held: () => participant.active && Boolean(state.holder?.valid && !state.holder.released),
    suspended: () => participant.active && Boolean(state.reservation || (state.holder?.valid && !state.holder.released)),
    invalidate: () => { if (participant.active) invalidateOwnedAppearance(doc); },
    dispose() {
      if (!participant.active) return;
      invalidateOwnedAppearance(doc); participant.active = false; state.participants.delete(participant);
    },
  };
}
export function tryAcquireOwnedAppearance(doc: Document): OwnedAppearanceLease | undefined {
  const result = tryAcquireOwnedAppearanceDetailed(doc);
  return result.ok ? result.lease : undefined;
}
/** A refusal describes this actual acquisition only; no producer/state references
 * or exceptions leave the service. Never invoke acquisition just to probe UI. */
export function tryAcquireOwnedAppearanceDetailed(doc: Document): OwnedAppearanceAcquisition {
  return acquireOwnedAppearance(doc);
}

/** Pure exclusive reservation: no prepare/resume, DOM write or asynchronous work.
 * Callers must install history before evaluating participant callbacks. */
export function reserveOwnedAppearance(doc: Document, signal: AbortSignal, onDiagnostic?: DiagnosticSink): OwnedAppearanceReservationResult {
  const report = refusalReporter(onDiagnostic);
  const state = stateFor(doc);
  if (state.holder || state.reservation) { report('reserve', undefined, 'busy'); return { ok: false, reason: 'busy' }; }
  if (signal.aborted || !doc.documentElement || !doc.body) { report('reserve', undefined, 'lifecycle'); return { ok: false, reason: 'lifecycle' }; }
  let resumed = false;
  const requiresAdmission = [...state.participants].some(participant => Boolean(participant.options.admitEmpty));
  const retained: ReservationState = { valid: true, closed: false, taken: false, attempted: false,
    admissionAttempted: false, admissionPassed: !requiresAdmission,
    participants: [...state.participants], root: doc.documentElement, body: doc.body,
    resume() {
      if (resumed) return; resumed = true;
      for (const participant of retained.participants) {
        try { if (participant.active && state.participants.has(participant) && participant.options.isCurrent()) participant.options.resume(); }
        catch { /* Every still-current sibling owns its independent cleanup. */ }
      }
    },
  };
  state.reservation = retained;
  const current = () => {
    if (retained.closed || !retained.valid || signal.aborted || state.reservation !== retained) return false;
    try {
      if (doc.documentElement !== retained.root || doc.body !== retained.body || !retained.root.isConnected
        || state.participants.size !== retained.participants.length
        || retained.participants.some(participant => !participant.active || !state.participants.has(participant) || !participant.options.isCurrent())) retained.valid = false;
    } catch { retained.valid = false; }
    return retained.valid && !retained.closed && !signal.aborted && state.reservation === retained;
  };
  const release = () => {
    if (retained.closed) return;
    retained.closed = true; retained.valid = false; signal.removeEventListener('abort', release);
    if (state.reservation !== retained) return;
    state.reservation = undefined;
    if (retained.lease) retained.lease.release();
    else if (state.holder?.reservation === retained) state.holder.valid = false; // Prepare is still on-stack; its rollback resumes once.
    else retained.resume();
  };
  signal.addEventListener('abort', release, { once: true });
  if (signal.aborted) { release(); report('reserve', undefined, 'lifecycle'); return { ok: false, reason: 'lifecycle' }; }
  return { ok: true, reservation: {
    requiresAdmission,
    isCurrent: current,
    async admitEmpty(deadline, markers) {
      if (retained.admissionAttempted) { report('admit', undefined, 'busy'); return 'busy'; }
      retained.admissionAttempted = true;
      for (const participant of retained.participants) {
        if (!current() || performance.now() >= deadline) { report('admit', undefined, 'lifecycle'); return 'lifecycle'; }
        if (!participant.options.admitEmpty) continue;
        let marker: DocumentMarker | undefined;
        try { marker = markers.createDocumentMarker(); } catch { report('admit', undefined, 'ownership'); return 'ownership'; }
        if (!marker) { report('admit', undefined, 'ownership'); return 'ownership'; }
        const detail = preparationDetail();
        const accepted = await new Promise<Preparation>(resolve => {
          const finish = (value: Preparation) => { signal.removeEventListener('abort', aborted); resolve(value); };
          const aborted = () => finish(false);
          signal.addEventListener('abort', aborted, { once: true });
          if (signal.aborted) { finish(false); return; }
          try { void participant.options.admitEmpty!({ signal, deadline, marker, report: detail.report }).then(finish, () => { detail.report('callback-rejected'); finish(false); }); }
          catch { detail.report('callback-threw'); finish(false); }
        });
        if (accepted !== true) {
          const aborted = signal.aborted;
          const reason = aborted ? 'lifecycle' : accepted === 'busy' || accepted === 'ownership' ? accepted : 'blocked';
          report('admit', aborted ? undefined : participant, reason === 'blocked' ? 'admission-false' : reason, aborted ? undefined : detail.value); return reason;
        }
        if (!current() || performance.now() >= deadline) { report('admit', undefined, 'lifecycle'); return 'lifecycle'; }
      }
      retained.admissionPassed = true; return undefined;
    },
    acquire() {
      if (retained.attempted) { report('acquire', undefined, 'busy'); return { ok: false, reason: 'busy' }; }
      retained.attempted = true;
      if (retained.closed || !retained.valid || signal.aborted || state.reservation !== retained) { report('acquire', undefined, 'lifecycle'); return { ok: false, reason: 'lifecycle' }; }
      if (!retained.admissionPassed) { report('acquire', undefined, 'admission-required'); return { ok: false, reason: 'blocked' }; }
      const result = acquireOwnedAppearance(doc, retained, report);
      if (result.ok) {
        if (retained.closed || signal.aborted) { result.lease.release(); report('acquire', undefined, 'lifecycle'); return { ok: false, reason: 'lifecycle' }; }
        retained.lease = result.lease;
      }
      return result;
    },
    takeLease() {
      if (!retained.lease || !current() || !retained.lease.isCurrent() || !current()) return undefined;
      retained.taken = true; retained.closed = true; state.reservation = undefined;
      signal.removeEventListener('abort', release); return retained.lease;
    },
    release,
  } };
}

function acquireOwnedAppearance(doc: Document, reservation?: ReservationState, report = refusalReporter()): OwnedAppearanceAcquisition {
  let preparing: Participant | undefined;
  const refused = (reason: OwnedAppearanceRefusal, detail?: Partial<OwnedAppearanceDiagnostic>): OwnedAppearanceAcquisition => {
    report('acquire', reason === 'lifecycle' ? undefined : preparing, reason === 'blocked' ? 'prepare-false' : reason, detail); return Object.freeze({ ok: false, reason });
  };
  const state = stateFor(doc);
  if (state.holder || (state.reservation && state.reservation !== reservation)) return refused('busy');
  if (reservation && (state.reservation !== reservation || !reservation.valid || reservation.closed)) return refused('lifecycle');
  if (!doc.documentElement || !doc.body) return refused('lifecycle');
  const holder: Holder = { valid: true, released: false, participants: reservation?.participants ?? [...state.participants],
    root: reservation?.root ?? doc.documentElement, body: reservation?.body ?? doc.body, reservation };
  // Reserve before calling any producer: prepare can reenter or retire/register.
  state.holder = holder;
  const isCurrent = () => {
    if (!holder.valid || holder.released || state.holder !== holder) return false;
    if (reservation && !reservation.taken && (!reservation.valid || reservation.closed || state.reservation !== reservation)) return false;
    try {
      if (doc.documentElement !== holder.root || doc.body !== holder.body || !holder.root.isConnected
        || holder.participants.length !== state.participants.size
        || holder.participants.some(participant => !participant.active || !state.participants.has(participant) || !participant.options.isCurrent())) holder.valid = false;
    } catch { holder.valid = false; }
    return holder.valid;
  };
  const release = () => {
    if (holder.released) return;
    holder.released = true; holder.valid = false;
    if (state.holder !== holder) return;
    state.holder = undefined;
    if (reservation) { if (state.reservation !== reservation) reservation.resume(); return; }
    // Only still-registered, current producers reconcile freshly. One failure
    // cannot starve sibling cleanup or grant the retired holder any authority.
    for (const participant of holder.participants) {
      try { if (participant.active && state.participants.has(participant) && participant.options.isCurrent()) participant.options.resume(); }
      catch { /* A producer owns its failure/rollback; no transaction is revived. */ }
    }
  };
  const decline = (reason: OwnedAppearanceRefusal, detail?: Partial<OwnedAppearanceDiagnostic>) => { release(); return refused(reason, detail); };
  try {
    for (const participant of holder.participants) {
      preparing = participant;
      if (!isCurrent()) return decline('lifecycle');
      const detail = preparationDetail();
      const prepared = participant.options.prepare(detail.report);
      if (prepared !== true) return decline(prepared === 'busy' || prepared === 'ownership' ? prepared : 'blocked', detail.value);
      if (!isCurrent()) return decline('lifecycle');
    }
    if (!isCurrent()) return decline('lifecycle');
    return { ok: true, lease: { isCurrent, release } };
  } catch { return decline('blocked', { category: 'callback-threw' }); }
}
