// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Window as HappyWindow } from 'happy-dom';
import { LifecycleScope } from '../src/platform/contracts';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { getObserverBusDiagnostics, resetObserverBus, subscribeDomMutations } from '../src/core/observer/observer-bus';
import guardian, { getDraftIdentity } from '../src/modules/desktop-draft-guardian/module.entry';
import { computeScopedDraftKey, getDraftFromStorage } from '../src/modules/desktop-draft-guardian/draft-storage';
import { disposeLocaleRuntime } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));

const windows: HappyWindow[] = [];
const scopes: LifecycleScope[] = [];
const subscriptions: Array<() => void> = [];
async function record(recordId: '12' | '13' = '12') {
  const win = new HappyWindow({
    url: `https://test123.app.netsuite.com/app/crm/support/case.nl?id=${recordId}`,
    settings: { navigation: { disableChildFrameNavigation: true, disableChildPageNavigation: true, disableMainFrameNavigation: true } },
  });
  windows.push(win);
  const doc = win.document as unknown as Document;
  doc.body.className = 'uir-classic';
  doc.body.innerHTML = '<span data-role-name="Role A"></span><form id="form-a"><textarea id="memo" name="memo">Server text</textarea></form><form id="form-b"><textarea id="other">Other text</textarea></form>';
  const field = doc.querySelector<HTMLTextAreaElement>('#memo')!;
  const storage = win.sessionStorage;
  const identity = getDraftIdentity(doc, field);
  expect(identity).toMatchObject({ account: 'TEST123', role: 'Role A', recordId });
  expect(identity.instance).toBeUndefined();
  const key = computeScopedDraftKey(identity);
  const input = (target: HTMLTextAreaElement, value: string) => {
    target.value = value;
    target.dispatchEvent(new win.Event('input', { bubbles: true }) as unknown as Event);
  };
  const mount = async () => {
    const scope = new LifecycleScope(); scopes.push(scope);
    const adapter = resolveNetSuiteUiAdapter(doc);
    expect(adapter.contentDocument).toBe(doc);
    await guardian.onPageLoad?.({ url: doc.location.href, scope, uiAdapter: adapter });
    return scope;
  };
  const scope = await mount();
  return { win, doc, field, storage, identity, key, input, mount, scope };
}
async function recovery() {
  const mounted = await record();
  mounted.input(mounted.field, 'Retained A');
  await mounted.scope.dispose();
  mounted.field.value = 'Server text';
  const scope = await mounted.mount();
  const banner = mounted.doc.querySelector<HTMLElement>('.nsp-draft-guardian-banner')!;
  expect(banner.querySelector('pre')?.textContent).toBe('Retained A');
  const [restore, discard] = Array.from(banner.querySelectorAll<HTMLButtonElement>('button'));
  return { ...mounted, scope, banner, restore: restore!, discard: discard! };
}
const delivery = async () => { await new Promise(resolve => setTimeout(resolve, 30)); };
beforeEach(() => resetObserverBus());
afterEach(async () => {
  for (const scope of scopes.splice(0)) await scope.dispose();
  for (const release of subscriptions.splice(0)) release();
  resetObserverBus(); disposeLocaleRuntime(); vi.restoreAllMocks();
  for (const win of windows.splice(0)) await win.happyDOM.close();
});

describe('Draft Guardian real mounted editor lifetime', () => {
  it.each([false, true])('bounds live recovery resources across 30 replacements with retained draft=%s and preserves other owners', async withDraft => {
    const r = await record();
    r.storage.setItem('fixture-unrelated', 'untouched');
    let scopeA = r.scope;
    if (withDraft) {
      r.input(r.field, 'Retained across replacements');
      const sibling = r.doc.querySelector<HTMLTextAreaElement>('#other')!;
      r.input(sibling, 'Sibling draft stays intact');
      await scopeA.dispose(); r.field.value = 'Server text'; scopeA = await r.mount();
    }
    const scopeB = await r.mount();
    const foreign = vi.fn(); const releaseForeign = subscribeDomMutations('101:foreign', foreign, r.doc);
    subscriptions.push(releaseForeign);
    const stored = Array.from({ length: r.storage.length }, (_, index) => {
      const key = r.storage.key(index)!; return [key, r.storage.getItem(key)] as const;
    });
    const expectedSubscriptions = withDraft ? 5 : 3; // Two discovery owners, optional current banners, foreign owner.
    let current = r.field;
    for (let index = 0; index < 30; index += 1) {
      const old = current;
      const oldBanners = Array.from(r.doc.querySelectorAll<HTMLElement>('.nsp-draft-guardian-banner'));
      current = old.cloneNode(true) as HTMLTextAreaElement;
      old.replaceWith(current); await delivery();
      expect(r.doc.querySelectorAll('.nsp-draft-guardian-banner')).toHaveLength(withDraft ? 2 : 0);
      expect(getObserverBusDiagnostics()).toMatchObject({ activeRoots: 1, activeSubscriptions: expectedSubscriptions, callbackFailures: 0 });
      for (const banner of oldBanners) {
        expect(banner.isConnected).toBe(false);
        banner.querySelector<HTMLButtonElement>('button')?.click();
        banner.querySelectorAll<HTMLButtonElement>('button')[1]?.click();
      }
      const before = old.value; r.input(old, 'retired input has no authority');
      expect(old.value).toBe('retired input has no authority');
      for (const [key, raw] of stored) expect(r.storage.getItem(key)).toBe(raw);
      expect(r.storage.length).toBe(stored.length);
      expect(current.value).toBe(before); // Neither stale banner may restore into the replacement.
    }
    await scopeA.dispose();
    expect(r.doc.querySelectorAll('.nsp-draft-guardian-banner')).toHaveLength(withDraft ? 1 : 0);
    expect(getObserverBusDiagnostics()).toMatchObject({ activeRoots: 1, activeSubscriptions: withDraft ? 3 : 2 });
    r.input(current, 'The second mount remains active');
    expect(getDraftFromStorage(r.storage, r.key)?.value).toBe('The second mount remains active');
    await scopeB.dispose();
    const raw = r.storage.getItem(r.key);
    r.input(current, 'disabled input has no authority');
    expect(r.storage.getItem(r.key)).toBe(raw);
    expect(r.doc.querySelectorAll('.nsp-draft-guardian-banner')).toHaveLength(0);
    expect(getObserverBusDiagnostics()).toMatchObject({ activeRoots: 1, activeSubscriptions: 1, callbackFailures: 0 });
    foreign.mockClear(); r.doc.body.append(r.doc.createElement('div')); await delivery();
    expect(foreign).toHaveBeenCalled(); releaseForeign();
    expect(getObserverBusDiagnostics()).toMatchObject({ activeRoots: 0, activeSubscriptions: 0 });
    expect(r.storage.getItem('fixture-unrelated')).toBe('untouched');
  });

  it.each(['12', '13'] as const)('captures late and replaced editors on case %s, then stops detached and disabled listeners', async recordId => {
    const r = await record(recordId);
    const foreign = vi.fn(); subscriptions.push(subscribeDomMutations('100:foreign', foreign, r.doc));
    const late = r.doc.createElement('textarea'); late.id = 'late'; late.name = 'memo-late';
    r.doc.querySelector('#form-a')!.append(late);
    await delivery();
    r.input(late, ' exact late text ');
    const lateKey = computeScopedDraftKey(getDraftIdentity(r.doc, late));
    expect(getDraftFromStorage(r.storage, lateKey)?.value).toBe(' exact late text ');
    const replacement = r.field.cloneNode(true) as HTMLTextAreaElement;
    r.field.replaceWith(replacement);
    await delivery();
    r.input(replacement, 'replacement capture');
    expect(getDraftFromStorage(r.storage, r.key)?.value).toBe('replacement capture');
    r.input(r.field, 'detached late write');
    expect(getDraftFromStorage(r.storage, r.key)?.value).toBe('replacement capture');
    await r.scope.dispose();
    expect(getObserverBusDiagnostics()).toMatchObject({ activeRoots: 1, activeSubscriptions: 1, callbackFailures: 0 });
    const raw = r.storage.getItem(r.key);
    r.input(replacement, 'disabled late write');
    expect(r.storage.getItem(r.key)).toBe(raw);
    foreign.mockClear(); r.doc.body.append(r.doc.createElement('div')); await delivery();
    expect(foreign).toHaveBeenCalled();
  });

  it.each(['newer text', 'Retained A'])('old banner A preserves a newer captured revision B (%s), even at equal timestamps', async value => {
    vi.spyOn(Date, 'now').mockReturnValue(1791126000000);
    const r = await recovery();
    const rawA = r.storage.getItem(r.key)!;
    const scopeB = await r.mount();
    r.input(r.field, value);
    const rawB = r.storage.getItem(r.key)!;
    expect(JSON.parse(rawB).timestamp).toBe(JSON.parse(rawA).timestamp);
    r.field.value = 'Server text';
    r.discard.click();
    expect(r.storage.getItem(r.key)).toBe(rawB);
    expect(rawB).not.toBe(rawA);
    expect(r.banner.isConnected).toBe(true);
    expect(r.banner.textContent).toContain('newer draft is retained');
    await r.scope.dispose();
    expect(r.doc.querySelectorAll('.nsp-draft-guardian-banner')).toHaveLength(1);
    r.input(r.field, 'B survives A cleanup');
    expect(getDraftFromStorage(r.storage, r.key)?.value).toBe('B survives A cleanup');
    await scopeB.dispose();
  });

  it('keeps the real banner and exact draft when removeItem throws', async () => {
    const r = await recovery();
    const raw = r.storage.getItem(r.key);
    vi.spyOn(r.storage, 'removeItem').mockImplementation(() => { throw new Error('authored storage fault'); });
    r.discard.click();
    expect(r.storage.getItem(r.key)).toBe(raw);
    expect(r.banner.isConnected).toBe(true);
    expect(r.banner.textContent).toContain('could not be discarded');
    expect(r.field.value).toBe('Server text');
  });

  it('retains the real banner and raw draft when rereading its discard receipt fails', async () => {
    const r = await recovery();
    const raw = r.storage.getItem(r.key);
    const fault = vi.spyOn(r.storage, 'getItem').mockImplementation(() => { throw new Error('authored read fault'); });
    r.discard.click(); fault.mockRestore();
    expect(r.storage.getItem(r.key)).toBe(raw);
    expect(r.banner.isConnected).toBe(true);
    expect(r.banner.textContent).toContain('could not be discarded');
  });

  it('revalidates native form after a reentrant storage read before removing any draft', async () => {
    const r = await recovery();
    const raw = r.storage.getItem(r.key);
    const original = r.storage.getItem.bind(r.storage);
    const read = vi.spyOn(r.storage, 'getItem').mockImplementation(key => {
      const value = original(key);
      r.field.setAttribute('form', 'form-b');
      return value;
    });
    const remove = vi.spyOn(r.storage, 'removeItem');
    r.discard.click(); read.mockRestore();
    expect(remove).not.toHaveBeenCalled(); expect(r.storage.getItem(r.key)).toBe(raw);
    expect(r.banner.isConnected).toBe(true); expect(r.field.value).toBe('Server text');
  });

  it.each((['reparent', 'form-attribute'] as const).flatMap(change =>
    (['restore', 'discard', 'input'] as const).map(action => ({ change, action }))))(
    'rejects stale native form authority after $change before $action', async ({ change, action }) => {
      const r = await recovery();
      const raw = r.storage.getItem(r.key);
      const other = r.doc.querySelector<HTMLTextAreaElement>('#other')!;
      const events = vi.fn(); other.addEventListener('input', events);
      if (change === 'reparent') r.doc.querySelector('#form-b')!.append(r.field);
      else r.field.setAttribute('form', 'form-b');
      if (action === 'restore') r.restore.click();
      if (action === 'discard') r.discard.click();
      if (action === 'input') r.input(r.field, 'must not capture in other form');
      expect(r.storage.getItem(r.key)).toBe(raw);
      expect(r.field.value).toBe(action === 'input' ? 'must not capture in other form' : 'Server text');
      expect(other.value).toBe('Other text'); expect(events).not.toHaveBeenCalled();
      // Returning the very same old node/attribute never grants a fresh attachment.
      await delivery(); r.doc.querySelector('#form-a')!.append(r.field); r.field.removeAttribute('form');
      await delivery(); r.input(r.field, 'same stale node returned');
      expect(r.storage.getItem(r.key)).toBe(raw);
    },
  );

  it.each(['form', 'form-attribute', 'role', 'disable'] as const)('stops restoration between native events after reentrant %s invalidation', async change => {
    const r = await recovery();
    const nativeChange = vi.fn(); const focus = vi.spyOn(r.field, 'focus');
    r.field.addEventListener('change', nativeChange);
    r.field.addEventListener('input', () => {
      if (change === 'form') r.doc.querySelector('#form-b')!.append(r.field);
      if (change === 'form-attribute') r.field.setAttribute('form', 'form-b');
      if (change === 'role') r.doc.querySelector('[data-role-name]')!.setAttribute('data-role-name', 'Role B');
      if (change === 'disable') void r.scope.dispose();
    });
    r.restore.click();
    expect(r.field.value).toBe('Retained A'); // The first dispatched native effect is not rolled back.
    expect(nativeChange).not.toHaveBeenCalled(); expect(focus).not.toHaveBeenCalled();
    expect(r.storage.getItem(r.key)).not.toBeNull();
    if (change !== 'disable') expect(r.banner.textContent).toContain('stopped');
  });

  it('retains and explicitly discards an attributed unversioned v2 receipt without rewriting it', async () => {
    const r = await record();
    await r.scope.dispose();
    const legacyV2 = JSON.stringify({ key: r.key, fieldId: 'memo', value: 'Old attributed text', timestamp: 1000, url: r.doc.location.href, identity: r.identity });
    r.storage.setItem(r.key, legacyV2);
    const scope = await r.mount();
    expect(r.storage.getItem(r.key)).toBe(legacyV2);
    const banner = r.doc.querySelector<HTMLElement>('.nsp-draft-guardian-banner')!;
    banner.querySelectorAll<HTMLButtonElement>('button')[1]!.click();
    expect(r.storage.getItem(r.key)).toBeNull(); expect(banner.isConnected).toBe(false);
    await scope.dispose();
  });
});
