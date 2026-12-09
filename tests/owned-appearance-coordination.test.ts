// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { registerOwnedAppearance, tryAcquireOwnedAppearance, tryAcquireOwnedAppearanceDetailed, reserveOwnedAppearance, invalidateOwnedAppearance, sanitizeOwnedAppearanceDiagnostic } from '../src/core/ui-kit/owned-appearance-coordination';

describe('document-local owned appearance coordination', () => {
  it('bounds every rendered diagnostic field and exposes no participant payload', () => {
    const diagnostic = sanitizeOwnedAppearanceDiagnostic({ stage: 'private-url', participant: 'private-id', category: 'private-error', budget: 'private-token' } as never);
    expect(diagnostic).toEqual({ stage: 'none', participant: 'none', category: 'none', budget: 'none' });
    expect(Object.isFrozen(diagnostic)).toBe(true);
  });
  it.each(['admit-false', 'admit-throw', 'prepare-false', 'prepare-throw'] as const)('passively attributes %s without a second participant invocation', async mode => {
    const doc = document.implementation.createHTMLDocument(), diagnostic = vi.fn();
    const prepare = vi.fn(() => { if (mode === 'prepare-throw') throw Error('private-error'); return false; });
    const admitEmpty = vi.fn(async () => { if (mode === 'admit-throw') throw Error('private-error'); return false; });
    const participant = registerOwnedAppearance(doc, { kind: 'finder', prepare, isCurrent: () => true, resume: vi.fn(),
      ...(mode.startsWith('admit') ? { admitEmpty } : {}) });
    const reserved = reserveOwnedAppearance(doc, new AbortController().signal, diagnostic); if (!reserved.ok) throw Error('reservation');
    try {
      if (mode.startsWith('admit')) expect(await reserved.reservation.admitEmpty(performance.now() + 2000,
        { createDocumentMarker: () => ({ token: 'private-marker', set: () => true, remove: () => true }) })).toBe('blocked');
      else expect(reserved.reservation.acquire()).toEqual({ ok: false, reason: 'blocked' });
      expect(diagnostic).toHaveBeenCalledExactlyOnceWith({ stage: mode.startsWith('admit') ? 'admit' : 'acquire', participant: 'finder',
        category: mode === 'admit-throw' ? 'callback-rejected' : mode === 'prepare-throw' ? 'callback-threw' : mode.startsWith('admit') ? 'admission-false' : 'prepare-false', budget: 'none' });
      expect(prepare).toHaveBeenCalledTimes(mode.startsWith('admit') ? 0 : 1);
      expect(admitEmpty).toHaveBeenCalledTimes(mode.startsWith('admit') ? 1 : 0);
    } finally { reserved.reservation.release(); participant.dispose(); }
  });
  it('keeps first refusal finite, ignores invalid category and isolates a throwing diagnostic sink', () => {
    const doc = document.implementation.createHTMLDocument(), diagnostic = vi.fn(() => { throw Error('sink'); });
    const prepare = vi.fn((report?: (category: unknown, budget?: unknown) => void) => { report?.('https://private.invalid', 'secret'); return false; });
    const participant = registerOwnedAppearance(doc, { kind: 'popup', prepare, isCurrent: () => true, resume: vi.fn() });
    const reserved = reserveOwnedAppearance(doc, new AbortController().signal, diagnostic); if (!reserved.ok) throw Error('reservation');
    try {
      expect(reserved.reservation.acquire()).toEqual({ ok: false, reason: 'blocked' });
      expect(reserved.reservation.acquire()).toEqual({ ok: false, reason: 'busy' });
      expect(diagnostic).toHaveBeenCalledExactlyOnceWith({ stage: 'acquire', participant: 'popup', category: 'prepare-false', budget: 'none' });
      expect(prepare).toHaveBeenCalledTimes(1);
    } finally { reserved.reservation.release(); participant.dispose(); }
  });
  it('reports reserve busy without probing, and never emits a successful participant hint', () => {
    const doc = document.implementation.createHTMLDocument(), diagnostic = vi.fn();
    const prepare = vi.fn((report?: (category: string) => void) => { report?.('sampling'); return true; });
    const participant = registerOwnedAppearance(doc, { kind: 'surfaces', prepare, isCurrent: () => true, resume: vi.fn() });
    const holder = tryAcquireOwnedAppearance(doc)!; expect(prepare).toHaveBeenCalledTimes(1);
    expect(reserveOwnedAppearance(doc, new AbortController().signal, diagnostic)).toEqual({ ok: false, reason: 'busy' });
    expect(diagnostic).toHaveBeenCalledExactlyOnceWith({ stage: 'reserve', participant: 'none', category: 'busy', budget: 'none' });
    expect(prepare).toHaveBeenCalledTimes(1); holder.release(); participant.dispose();
  });
  it('does not attribute a document-wide lifetime refusal to an uncalled participant', async () => {
    const doc = document.implementation.createHTMLDocument(), diagnostic = vi.fn(), admitEmpty = vi.fn(async () => true);
    const participant = registerOwnedAppearance(doc, { kind: 'popup', prepare: () => true, isCurrent: () => false, resume: vi.fn(), admitEmpty });
    const reserved = reserveOwnedAppearance(doc, new AbortController().signal, diagnostic); if (!reserved.ok) throw Error('reservation');
    try {
      expect(await reserved.reservation.admitEmpty(performance.now() + 2000, { createDocumentMarker: () => undefined })).toBe('lifecycle');
      expect(diagnostic).toHaveBeenCalledExactlyOnceWith({ stage: 'admit', participant: 'none', category: 'lifecycle', budget: 'none' });
      expect(admitEmpty).not.toHaveBeenCalled();
    } finally { reserved.reservation.release(); participant.dispose(); }
  });
  it('cannot acquire a popup opt-in reservation before its fresh admission and refuses a second admission attempt', async () => {
    const doc = document.implementation.createHTMLDocument(), admitEmpty = vi.fn(async () => true);
    const participant = registerOwnedAppearance(doc, { prepare: () => true, isCurrent: () => true, resume: vi.fn(), admitEmpty });
    const reserved = reserveOwnedAppearance(doc, new AbortController().signal); if (!reserved.ok) throw Error('reservation');
    const early = reserved.reservation.acquire();
    try { expect(early).toEqual({ ok: false, reason: 'blocked' }); }
    finally { if (early.ok) early.lease.release(); reserved.reservation.release(); }
    const next = reserveOwnedAppearance(doc, new AbortController().signal); if (!next.ok) throw Error('reservation');
    const markers = { createDocumentMarker: () => ({ token: 'unit-marker', set: () => true, remove: () => true }) };
    try {
      expect(await next.reservation.admitEmpty(performance.now() + 2000, markers)).toBeUndefined();
      expect(await next.reservation.admitEmpty(performance.now() + 2000, markers)).toBe('busy');
      expect(admitEmpty).toHaveBeenCalledTimes(1);
    } finally { next.reservation.release(); participant.dispose(); }
  });
  it('refuses a foreign holder before opt-in IO and always requests fresh admission even when idle', async () => {
    const doc = document.implementation.createHTMLDocument(), admitEmpty = vi.fn(async () => true), prepare = vi.fn(() => true);
    const participant = registerOwnedAppearance(doc, { prepare, isCurrent: () => true, resume: vi.fn(), admitEmpty });
    const holder = tryAcquireOwnedAppearance(doc)!;
    expect(reserveOwnedAppearance(doc, new AbortController().signal)).toEqual({ ok: false, reason: 'busy' }); expect(admitEmpty).not.toHaveBeenCalled(); holder.release();
    for (let index = 0; index < 2; index++) {
      const reserved = reserveOwnedAppearance(doc, new AbortController().signal); if (!reserved.ok) throw Error('reservation');
      expect(reserved.reservation.requiresAdmission).toBe(true);
      expect(await reserved.reservation.admitEmpty(performance.now() + 2000, { createDocumentMarker: () => ({ token: 'unit-marker', set: () => true, remove: () => true }) })).toBeUndefined();
      expect(admitEmpty).toHaveBeenCalledTimes(index + 1); reserved.reservation.release();
    }
    participant.dispose();
  });
  it('reserves without preparing or holding and transfers one real lease without an abort gap', () => {
    const doc = document.implementation.createHTMLDocument(), prepare = vi.fn(() => true), resume = vi.fn(), controller = new AbortController();
    const participant = registerOwnedAppearance(doc, { prepare, isCurrent: () => true, resume });
    const reserved = reserveOwnedAppearance(doc, controller.signal); expect(reserved.ok).toBe(true); if (!reserved.ok) return;
    expect(prepare).not.toHaveBeenCalled(); expect(participant.held()).toBe(false); expect(participant.suspended()).toBe(true);
    expect(tryAcquireOwnedAppearanceDetailed(doc)).toEqual({ ok: false, reason: 'busy' });
    const acquired = reserved.reservation.acquire(); expect(acquired.ok).toBe(true); expect(prepare).toHaveBeenCalledTimes(1);
    expect(reserved.reservation.acquire()).toEqual({ ok: false, reason: 'busy' });
    controller.abort(); // A resolved acquisition has not yet been taken by a consumer.
    expect(reserved.reservation.takeLease()).toBeUndefined(); expect(participant.held()).toBe(false);
    expect(participant.suspended()).toBe(false); expect(resume).toHaveBeenCalledTimes(1);
    reserved.reservation.release(); expect(resume).toHaveBeenCalledTimes(1); participant.dispose();
  });
  it('keeps a successfully taken lease owned by its consumer and never releases a new generation', () => {
    const doc = document.implementation.createHTMLDocument(), controller = new AbortController(), resume = vi.fn();
    const participant = registerOwnedAppearance(doc, { prepare: () => true, isCurrent: () => true, resume });
    const reserved = reserveOwnedAppearance(doc, controller.signal); if (!reserved.ok) throw Error('reservation');
    expect(reserved.reservation.acquire().ok).toBe(true);
    const lease = reserved.reservation.takeLease()!; expect(lease.isCurrent()).toBe(true);
    controller.abort(); reserved.reservation.release(); expect(lease.isCurrent()).toBe(true); expect(resume).not.toHaveBeenCalled();
    lease.release(); expect(resume).toHaveBeenCalledTimes(1);
    const next = tryAcquireOwnedAppearance(doc)!; reserved.reservation.release(); expect(next.isCurrent()).toBe(true); next.release(); participant.dispose();
  });
  it.each(['invalidate', 'replace', 'body', 'abort-in-prepare'] as const)('refuses a reservation after %s without re-adopting participants', mode => {
    const doc = document.implementation.createHTMLDocument(), controller = new AbortController(), resumes = vi.fn();
    const participant = registerOwnedAppearance(doc, { prepare: () => { if (mode === 'abort-in-prepare') controller.abort(); return true; }, isCurrent: () => true, resume: resumes });
    const reserved = reserveOwnedAppearance(doc, controller.signal); if (!reserved.ok) throw Error('reservation');
    let replacement: ReturnType<typeof registerOwnedAppearance> | undefined;
    if (mode === 'invalidate') invalidateOwnedAppearance(doc);
    if (mode === 'replace') { participant.dispose(); replacement = registerOwnedAppearance(doc, { prepare: () => true, isCurrent: () => true, resume: resumes }); }
    if (mode === 'body') doc.body.replaceWith(doc.createElement('body'));
    expect(reserved.reservation.acquire().ok).toBe(false); expect(reserved.reservation.takeLease()).toBeUndefined();
    reserved.reservation.release(); participant.dispose(); replacement?.dispose();
    const next = tryAcquireOwnedAppearance(doc)!; expect(next.isCurrent()).toBe(true); next.release();
  });
  it.each([['busy', 'busy'], ['ownership', 'ownership'], [false, 'blocked']] as const)('reports %s only from one actual prepare and preserves rollback', (prepared, reason) => {
    const doc = document.implementation.createHTMLDocument(), resume = vi.fn(), prepare = vi.fn(() => prepared);
    const participant = registerOwnedAppearance(doc, { prepare, isCurrent: () => true, resume });
    try {
      expect(tryAcquireOwnedAppearanceDetailed(doc)).toEqual({ ok: false, reason });
      expect(prepare).toHaveBeenCalledTimes(1); expect(resume).toHaveBeenCalledTimes(1); expect(participant.held()).toBe(false);
      expect(tryAcquireOwnedAppearance(doc)).toBeUndefined(); expect(prepare).toHaveBeenCalledTimes(2);
    } finally { participant.dispose(); }
    const result = tryAcquireOwnedAppearanceDetailed(doc);
    expect(result.ok).toBe(true); if (result.ok) result.lease.release();
  });
  it('keeps private preparation errors bounded and declines invalidation without exposing producers', () => {
    const doc = document.implementation.createHTMLDocument();
    const failed = registerOwnedAppearance(doc, { prepare: () => { throw Error('https://private.invalid/secret'); }, isCurrent: () => true, resume: vi.fn() });
    expect(tryAcquireOwnedAppearanceDetailed(doc)).toEqual({ ok: false, reason: 'blocked' }); failed.dispose();
    const retired = registerOwnedAppearance(doc, { prepare: () => { invalidateOwnedAppearance(doc); return true; }, isCurrent: () => true, resume: vi.fn() });
    expect(tryAcquireOwnedAppearanceDetailed(doc)).toEqual({ ok: false, reason: 'lifecycle' }); retired.dispose();
  });
  it('returns a bounded busy refusal on reentry and acquires only once on detailed success', () => {
    const doc = document.implementation.createHTMLDocument(), resume = vi.fn(); let nested: unknown;
    const prepare = vi.fn(() => { nested = tryAcquireOwnedAppearanceDetailed(doc); return true; });
    const participant = registerOwnedAppearance(doc, { prepare, isCurrent: () => true, resume });
    const result = tryAcquireOwnedAppearanceDetailed(doc);
    expect(result.ok).toBe(true); expect(nested).toEqual({ ok: false, reason: 'busy' }); expect(prepare).toHaveBeenCalledTimes(1);
    if (result.ok) { expect(result.lease.isCurrent()).toBe(true); result.lease.release(); result.lease.release(); }
    expect(resume).toHaveBeenCalledTimes(1); participant.dispose();
  });
  it('reports lifecycle before preparing a noncurrent producer or a document without a body', () => {
    const doc = document.implementation.createHTMLDocument(), prepare = vi.fn(() => true);
    const participant = registerOwnedAppearance(doc, { prepare, isCurrent: () => false, resume: vi.fn() });
    expect(tryAcquireOwnedAppearanceDetailed(doc)).toEqual({ ok: false, reason: 'lifecycle' }); expect(prepare).not.toHaveBeenCalled(); participant.dispose();
    doc.body.remove(); expect(tryAcquireOwnedAppearanceDetailed(doc)).toEqual({ ok: false, reason: 'lifecycle' });
  });
  it('maps an unknown runtime preparation token to a frozen bounded refusal', () => {
    const doc = document.implementation.createHTMLDocument();
    const participant = registerOwnedAppearance(doc, { prepare: () => 'private-token' as unknown as boolean, isCurrent: () => true, resume: vi.fn() });
    const result = tryAcquireOwnedAppearanceDetailed(doc);
    expect(result).toEqual({ ok: false, reason: 'blocked' }); expect(Object.isFrozen(result)).toBe(true); participant.dispose();
  });
  it('reserves before prepare, declines reentrancy and resumes once after release', () => {
    const doc = document.implementation.createHTMLDocument(), resume = vi.fn();
    let nested: unknown;
    const producer = registerOwnedAppearance(doc, { prepare: () => { nested = tryAcquireOwnedAppearance(doc); return true; }, isCurrent: () => true, resume });
    const lease = tryAcquireOwnedAppearance(doc)!;
    expect(lease.isCurrent()).toBe(true); expect(nested).toBeUndefined(); expect(producer.held()).toBe(true);
    lease.release(); lease.release(); expect(producer.held()).toBe(false); expect(resume).toHaveBeenCalledTimes(1); producer.dispose();
  });
  it.each(['refuse', 'throw', 'invalidate', 'register', 'unregister'] as const)('rolls back preparation on %s and leaves no holder', mode => {
    const doc = document.implementation.createHTMLDocument(), resume = vi.fn();
    const others: Array<{ dispose(): void }> = [];
    let first: ReturnType<typeof registerOwnedAppearance>;
    first = registerOwnedAppearance(doc, { prepare: () => {
      if (mode === 'throw') throw Error('prepare');
      if (mode === 'invalidate') invalidateOwnedAppearance(doc);
      if (mode === 'register') others.push(registerOwnedAppearance(doc, { prepare: () => true, isCurrent: () => true, resume }));
      if (mode === 'unregister') first.dispose();
      return mode !== 'refuse';
    }, isCurrent: () => true, resume });
    expect(tryAcquireOwnedAppearance(doc)).toBeUndefined(); expect(first.held()).toBe(false);
    first.dispose(); others.forEach(other => other.dispose());
    const lease = tryAcquireOwnedAppearance(doc)!; expect(lease.isCurrent()).toBe(true); lease.release();
  });
  it('isolates documents and invalidates before immediate producer cleanup', () => {
    const a = document.implementation.createHTMLDocument(), b = document.implementation.createHTMLDocument();
    const pa = registerOwnedAppearance(a, { prepare: () => true, isCurrent: () => true, resume: vi.fn() });
    const x = tryAcquireOwnedAppearance(a)!, y = tryAcquireOwnedAppearance(b)!;
    pa.invalidate(); expect(x.isCurrent()).toBe(false); expect(pa.held()).toBe(false); expect(y.isCurrent()).toBe(true);
    x.release(); y.release(); pa.dispose();
  });
  it.each(['producer-first', 'consumer-first'] as const)('supports %s teardown and attempts sibling resume after a fault', order => {
    const doc = document.implementation.createHTMLDocument(), resume = vi.fn();
    const a = registerOwnedAppearance(doc, { prepare: () => true, isCurrent: () => true, resume: () => { throw Error('resume'); } });
    const b = registerOwnedAppearance(doc, { prepare: () => true, isCurrent: () => true, resume });
    const lease = tryAcquireOwnedAppearance(doc)!;
    if (order === 'producer-first') { a.dispose(); b.dispose(); expect(lease.isCurrent()).toBe(false); lease.release(); expect(resume).not.toHaveBeenCalled(); }
    else { expect(() => lease.release()).not.toThrow(); expect(resume).toHaveBeenCalledTimes(1); a.dispose(); b.dispose(); }
    const next = tryAcquireOwnedAppearance(doc)!; lease.release(); expect(next.isCurrent()).toBe(true); next.release();
  });
  it('checks root/body identity and participant validity without accepting replacement owners', () => {
    const doc = document.implementation.createHTMLDocument(); let current = true;
    const participant = registerOwnedAppearance(doc, { prepare: () => true, isCurrent: () => current, resume: vi.fn() });
    const first = tryAcquireOwnedAppearance(doc)!; current = false; expect(first.isCurrent()).toBe(false); first.release();
    participant.dispose(); const second = tryAcquireOwnedAppearance(doc)!;
    doc.body.replaceWith(doc.createElement('body')); expect(second.isCurrent()).toBe(false); second.release();
  });
});
