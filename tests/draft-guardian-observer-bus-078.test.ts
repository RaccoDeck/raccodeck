// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Window as HappyWindow } from 'happy-dom';
import { getObserverBusDiagnostics, resetObserverBus, subscribeDomMutations } from '../src/core/observer/observer-bus';
import { createDraftRecoveryBanner, getDraftIdentity, setupDraftGuardian } from '../src/modules/desktop-draft-guardian/module.entry';
import { computeScopedDraftKey, saveDraftToStorage } from '../src/modules/desktop-draft-guardian/draft-storage';
import { disposeLocaleRuntime } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));

const cleanups: Array<() => void> = [];
function seed(field: HTMLTextAreaElement): void {
  const identity = getDraftIdentity(document, field);
  expect(saveDraftToStorage(sessionStorage, {
    key: computeScopedDraftKey(identity), fieldId: identity.fieldId, identity,
    value: `Retained ${field.id}`, timestamp: Date.now(), url: location.href,
    recordType: identity.recordType, recordId: identity.recordId,
  })).toBe(true);
}
function counts(roots: number, subscriptions: number): void {
  expect(getObserverBusDiagnostics()).toMatchObject({ activeRoots: roots, activeSubscriptions: subscriptions, callbackFailures: 0 });
}
beforeEach(() => {
  resetObserverBus();
  (window as unknown as HappyWindow).happyDOM.setURL('https://1234567.app.netsuite.com/app/crm/support/case.nl?id=42');
  document.body.innerHTML = '<span data-role-name="Role A"></span><textarea id="memo" name="memo" style="color: red">Native memo</textarea><textarea id="title" name="title">Native title</textarea>';
  sessionStorage.clear();
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  resetObserverBus(); disposeLocaleRuntime(); vi.restoreAllMocks();
  document.body.replaceChildren(); sessionStorage.clear();
});

describe('Draft Guardian shares its owning document observer', () => {
  it('releases only the removed banner and preserves a foreign subscriber, native fields and retained drafts on disable', async () => {
    const fields = Array.from(document.querySelectorAll('textarea'));
    fields.forEach(seed);
    const native = fields.map(field => ({ element: field, markup: field.outerHTML, value: field.value }));
    const stored = Array.from({ length: sessionStorage.length }, (_, index) => sessionStorage.key(index)!).map(key => [key, sessionStorage.getItem(key)]);
    const foreign = vi.fn();
    const releaseForeign = subscribeDomMutations('078:foreign', foreign, document); cleanups.push(releaseForeign);
    const cleanup = setupDraftGuardian(); cleanups.push(cleanup);
    const banners = Array.from(document.querySelectorAll<HTMLElement>('.nsp-draft-guardian-banner'));
    expect(banners).toHaveLength(2); counts(1, 4);
    await vi.waitFor(() => expect(foreign).toHaveBeenCalled());
    banners[0]!.remove();
    await vi.waitFor(() => counts(1, 3));
    expect(banners[1]!.isConnected).toBe(true);
    foreign.mockClear(); document.body.append(document.createElement('div'));
    await vi.waitFor(() => expect(foreign).toHaveBeenCalled());
    cleanup(); cleanup(); counts(1, 1);
    expect(banners[1]!.isConnected).toBe(false);
    for (const before of native) { expect(before.element.isConnected).toBe(true); expect(before.element.outerHTML).toBe(before.markup); expect(before.element.value).toBe(before.value); }
    fields[0]!.value = 'Uncaptured after disable'; fields[0]!.dispatchEvent(new Event('input', { bubbles: true }));
    expect(sessionStorage.length).toBe(stored.length);
    for (const [key, value] of stored) expect(sessionStorage.getItem(key!)).toBe(value);
    releaseForeign(); counts(0, 0);
  });

  it('cleans a banner appended and removed before the first real mutation delivery', async () => {
    const field = document.querySelector<HTMLTextAreaElement>('#memo')!;
    const banner = createDraftRecoveryBanner(document, field, { key: 'synthetic', fieldId: 'memo', value: 'Retained', timestamp: Date.now(), url: location.href }, vi.fn());
    counts(1, 1); field.before(banner); banner.remove();
    await vi.waitFor(() => counts(0, 0));
    expect(field.value).toBe('Native memo'); expect(field.isConnected).toBe(true);
  });

  it('gives separate banners for one field distinct subscriptions and stops them before queued delivery on disable', async () => {
    const fields = Array.from(document.querySelectorAll('textarea')); fields.forEach(seed);
    const first = setupDraftGuardian(); const second = setupDraftGuardian(); cleanups.push(first, second);
    counts(1, 6); expect(document.querySelectorAll('.nsp-draft-guardian-banner')).toHaveLength(4);
    first(); counts(1, 3); expect(document.querySelectorAll('.nsp-draft-guardian-banner')).toHaveLength(2);
    second(); counts(0, 0);
    await vi.waitFor(() => counts(0, 0));
    expect(document.querySelectorAll('.nsp-draft-guardian-banner')).toHaveLength(0);
    expect(fields.map(field => field.value)).toEqual(['Native memo', 'Native title']);
    expect(sessionStorage.length).toBe(2);
  });
});
