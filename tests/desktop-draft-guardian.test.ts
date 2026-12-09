// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Window as HappyWindow } from 'happy-dom';
import { LifecycleScope } from '../src/platform/contracts';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  computeDraftKey,
  computeScopedDraftKey,
  discardDraftIfCurrent,
  getDraftFromStorage,
  purgeDraftsMatchingPrefix,
  removeDraftFromStorage,
  saveDraftToStorage,
  type DraftRecord,
} from '../src/modules/desktop-draft-guardian/draft-storage';
import draftGuardian, {
  createDraftRecoveryBanner,
  isEligibleFormPage,
  setupDraftGuardian,
  getDraftIdentity,
} from '../src/modules/desktop-draft-guardian/module.entry';

class MockStorage implements Storage {
  private store = new Map<string, string>();
  get length() { return this.store.size; }
  clear() { this.store.clear(); }
  getItem(key: string) { return this.store.get(key) ?? null; }
  key(index: number) { return Array.from(this.store.keys())[index] ?? null; }
  removeItem(key: string) { this.store.delete(key); }
  setItem(key: string, value: string) { this.store.set(key, value); }
}

describe('desktop-draft-guardian storage engine', () => {
  it('gives equal value/time writes separate local revisions and rejects the old exact read receipt', () => {
    const storage = new MockStorage();
    const draft = { key: 'nsp_draft_receipt', fieldId: 'memo', value: 'same', timestamp: 1000, url: 'https://test.netsuite.com/case.nl' };
    expect(saveDraftToStorage(storage, draft)).toBe(true);
    const first = getDraftFromStorage(storage, draft.key)!;
    const rawA = storage.getItem(draft.key);
    expect(saveDraftToStorage(storage, draft)).toBe(true);
    const second = getDraftFromStorage(storage, draft.key)!;
    const rawB = storage.getItem(draft.key);
    expect(second.revision).not.toBe(first.revision);
    expect(rawB).not.toBe(rawA);
    expect(discardDraftIfCurrent(storage, first)).toBe('revision-changed');
    expect(storage.getItem(draft.key)).toBe(rawB);
    expect(discardDraftIfCurrent(storage, second)).toBe('removed');
    expect(storage.getItem(draft.key)).toBeNull();
    expect(draft).not.toHaveProperty('revision');
  });

  it('preserves legacy helpers but requires a real read receipt and a current target for guarded discard', () => {
    const storage = new MockStorage();
    const draft = { key: 'nsp_draft_legacy_receipt', fieldId: 'memo', value: 'old', timestamp: 1000, url: 'https://test.netsuite.com/case.nl' };
    const raw = JSON.stringify(draft); storage.setItem(draft.key, raw);
    expect(discardDraftIfCurrent(storage, draft)).toBe('failed');
    expect(storage.getItem(draft.key)).toBe(raw);
    const read = getDraftFromStorage(storage, draft.key)!;
    expect(discardDraftIfCurrent(storage, read, () => false)).toBe('failed');
    expect(storage.getItem(draft.key)).toBe(raw);
    expect(discardDraftIfCurrent(storage, read)).toBe('removed');
  });

  it('computes stable draft keys', () => {
    const key = computeDraftKey('https://123456.app.netsuite.com/app/crm/support/case.nl?id=12', 'memo', 'case', '12');
    expect(key).toContain('nsp_draft_case_12_');
    expect(key).toContain('_memo');
  });

  it('saves, retrieves, and removes drafts', () => {
    const storage = new MockStorage();
    const draft: DraftRecord = {
      key: 'nsp_draft_case_1_memo',
      fieldId: 'memo',
      value: 'Important customer follow-up notes.',
      timestamp: Date.now(),
      url: 'https://test.netsuite.com/case.nl',
    };

    saveDraftToStorage(storage, draft);
    const retrieved = getDraftFromStorage(storage, draft.key);
    expect(retrieved).not.toBeNull();
    expect(retrieved?.value).toBe('Important customer follow-up notes.');

    removeDraftFromStorage(storage, draft.key);
    expect(getDraftFromStorage(storage, draft.key)).toBeNull();
  });

  it('retains stale drafts older than maxAge for explicit review', () => {
    const storage = new MockStorage();
    const staleDraft: DraftRecord = {
      key: 'nsp_draft_old',
      fieldId: 'memo',
      value: 'Old text',
      timestamp: Date.now() - 100000000, // 27 hours ago
      url: 'https://test.netsuite.com/case.nl',
    };

    saveDraftToStorage(storage, staleDraft);
    const retrieved = getDraftFromStorage(storage, staleDraft.key, 3600000); // 1 hour max age
    expect(retrieved?.value).toBe('Old text');
    expect(retrieved?.stale).toBe(true);
    expect(storage.getItem(staleDraft.key)).not.toBeNull();
  });

  it('supports explicit prefix removal without implying native save success', () => {
    const storage = new MockStorage();
    storage.setItem('nsp_draft_a', '1');
    storage.setItem('nsp_draft_b', '2');
    storage.setItem('other_key', '3');

    const purged = purgeDraftsMatchingPrefix(storage, 'nsp_draft_');
    expect(purged).toBe(2);
    expect(storage.getItem('nsp_draft_a')).toBeNull();
    expect(storage.getItem('other_key')).toBe('3');
  });
});

describe('desktop-draft-guardian mounted capture and recovery', () => {
  const windows: HappyWindow[] = [];
  const mountedScopes: LifecycleScope[] = [];

  async function mountedRecord(recordId: '12' | '13') {
    // Actual happy-dom Window URL and Storage; all navigation/network remains disabled.
    const contentWindow = new HappyWindow({
      url: `https://test123.app.netsuite.com/app/crm/support/case.nl?id=${recordId}`,
      settings: { navigation: { disableChildFrameNavigation: true, disableChildPageNavigation: true, disableMainFrameNavigation: true } },
    });
    windows.push(contentWindow);
    const doc = contentWindow.document as unknown as Document;
    doc.body.className = 'uir-classic';
    doc.body.innerHTML = '<span data-role-name="Role A"></span><form id="record-form"><textarea id="memo" name="memo">Server text</textarea><input id="required-field" required value="valid"></form>';
    const field = doc.querySelector<HTMLTextAreaElement>('#memo')!;
    const storage = contentWindow.sessionStorage;
    const identity = getDraftIdentity(doc, field);
    expect(identity).toMatchObject({ account: 'TEST123', role: 'Role A', recordType: 'case', recordId, fieldId: 'memo' });
    expect(identity.instance).toBeUndefined();
    const key = computeScopedDraftKey(identity);
    const mount = async () => {
      const scope = new LifecycleScope();
      mountedScopes.push(scope);
      const adapter = resolveNetSuiteUiAdapter(doc);
      expect(adapter.contentDocument).toBe(doc);
      expect(adapter.supports('content-document')).toBe(true);
      await draftGuardian.onPageLoad?.({ url: doc.location.href, scope, uiAdapter: adapter });
      return scope;
    };
    const capture = (value: string) => {
      field.value = value;
      field.dispatchEvent(new contentWindow.Event('input', { bubbles: true }) as unknown as Event);
      expect(getDraftFromStorage(storage, key)?.value).toBe(value);
    };
    const scope = await mount();
    return { doc, contentWindow, field, storage, identity, key, scope, mount, capture };
  }

  async function recovery(recordId: '12' | '13', value = ' Captured text ') {
    const record = await mountedRecord(recordId);
    record.capture(value);
    await record.scope.dispose();
    record.field.value = 'Server text';
    const scope = await record.mount();
    const banner = record.doc.querySelector<HTMLElement>('.nsp-draft-guardian-banner')!;
    const restore = banner.querySelector<HTMLButtonElement>('button')!;
    expect(banner).not.toBeNull();
    expect(banner.querySelector('pre')?.textContent).toBe(value);
    expect(banner.querySelector('[data-native-save]')?.textContent).toContain('not been confirmed');
    return { ...record, scope, banner, restore, value };
  }

  afterEach(async () => {
    for (const scope of mountedScopes.splice(0)) await scope.dispose();
    for (const contentWindow of windows.splice(0)) await contentWindow.happyDOM.close();
    vi.restoreAllMocks();
  });

  it.each(['12', '13'] as const)('captures exact short and empty input through the real mounted listener on case %s', async recordId => {
    const record = await mountedRecord(recordId);
    record.capture(' x ');
    expect(getDraftFromStorage(record.storage, record.key)).toMatchObject({ value: ' x ', identity: record.identity, recordId });
    record.capture('');
    expect(getDraftFromStorage(record.storage, record.key)?.value).toBe('');
    await record.scope.dispose();
    record.field.value = 'disabled edit';
    record.field.dispatchEvent(new record.contentWindow.Event('input', { bubbles: true }) as unknown as Event);
    expect(getDraftFromStorage(record.storage, record.key)?.value).toBe('');
  });

  it.each(['12', '13'] as const)('remounts actual capture into recovery and restores with content-window events on case %s', async recordId => {
    const record = await recovery(recordId);
    const input = vi.fn(), change = vi.fn();
    record.field.addEventListener('input', input);
    record.field.addEventListener('change', change);
    const focus = vi.spyOn(record.field, 'focus');
    record.restore.click();
    expect(record.field.value).toBe(record.value);
    expect(input).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledOnce();
    expect(input.mock.calls[0][0]).toBeInstanceOf(record.contentWindow.Event);
    expect(change.mock.calls[0][0]).toBeInstanceOf(record.contentWindow.Event);
    expect(focus).toHaveBeenCalledOnce();
    expect(record.doc.querySelector('.nsp-draft-guardian-banner')).toBeNull();
    expect(getDraftFromStorage(record.storage, record.key)?.value).toBe(record.value);
  });

  it.each((['12', '13'] as const).flatMap(recordId =>
    (['value', 'node', 'url', 'role', 'unknown-role'] as const).map(guard => ({ recordId, guard }))))(
    'rejects stale recovery after $guard changes on case $recordId without overwrite or native events', async ({ recordId, guard }) => {
      const record = await recovery(recordId);
      const input = vi.fn(), change = vi.fn();
      record.doc.addEventListener('input', input);
      record.doc.addEventListener('change', change);
      const oldFocus = vi.spyOn(record.field, 'focus');
      let currentField = record.field;
      if (guard === 'value') currentField.value = 'User changed text';
      if (guard === 'node') {
        currentField = record.field.cloneNode(true) as HTMLTextAreaElement;
        currentField.value = 'Replacement text';
        record.field.replaceWith(currentField);
      }
      if (guard === 'url') record.contentWindow.history.replaceState(null, '', '/app/crm/support/case.nl?id=99');
      if (guard === 'role') record.doc.querySelector('[data-role-name]')!.setAttribute('data-role-name', 'Role B');
      if (guard === 'unknown-role') record.doc.querySelector('[data-role-name]')!.remove();
      const newFocus = currentField === record.field ? oldFocus : vi.spyOn(currentField, 'focus');
      const before = currentField.value;
      const rawDraft = record.storage.getItem(record.key);
      record.restore.click();
      expect(currentField.value).toBe(before);
      expect(record.field.value).toBe(guard === 'value' ? 'User changed text' : 'Server text');
      expect(input).not.toHaveBeenCalled();
      expect(change).not.toHaveBeenCalled();
      expect(oldFocus).not.toHaveBeenCalled();
      expect(newFocus).not.toHaveBeenCalled();
      expect(record.storage.getItem(record.key)).toBe(rawDraft);
      expect(record.banner.textContent).toContain('draft was not applied');
    },
  );

  it.each((['12', '13'] as const).flatMap(recordId =>
    (['validation-refused', 'prevented-submit', 'foreign-submit'] as const).map(outcome => ({ recordId, outcome }))))(
    'retains actual captured drafts after $outcome on case $recordId without inferring native save', async ({ recordId, outcome }) => {
      const record = await mountedRecord(recordId);
      record.capture('Retained exact draft');
      const rawDraft = record.storage.getItem(record.key);
      const form = record.doc.querySelector<HTMLFormElement>('#record-form')!;
      const submit = vi.fn((event: Event) => event.preventDefault());
      form.addEventListener('submit', submit);
      if (outcome === 'validation-refused') {
        record.doc.querySelector<HTMLInputElement>('#required-field')!.value = '';
        expect(form.checkValidity()).toBe(false);
        form.requestSubmit();
        expect(submit).not.toHaveBeenCalled();
      } else if (outcome === 'prevented-submit') {
        expect(form.checkValidity()).toBe(true);
        form.requestSubmit();
        expect(submit).toHaveBeenCalledOnce();
        expect(submit.mock.calls[0][0].defaultPrevented).toBe(true);
      } else {
        const foreign = record.doc.createElement('form');
        record.doc.body.append(foreign);
        foreign.dispatchEvent(new record.contentWindow.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event);
        expect(submit).not.toHaveBeenCalled();
      }
      expect(record.storage.getItem(record.key)).toBe(rawDraft);
      await record.scope.dispose();
      record.field.value = 'Server text';
      await record.mount();
      expect(record.doc.querySelector('.nsp-draft-guardian-banner [data-native-save]')?.textContent).toContain('not been confirmed');
      expect(record.storage.getItem(record.key)).toBe(rawDraft);
    },
  );
});

describe('desktop-draft-guardian DOM & UI', () => {
  beforeEach(() => {
    document.body.innerHTML = '<span data-role-name="Role A"></span><form><textarea name="memo">Original</textarea><button id="btn_multibutton_submitter" type="submit">Save</button></form>';
    (window as unknown as HappyWindow).happyDOM.setURL('https://td3050000.app.netsuite.com/app/crm/support/case.nl?id=12');
  });
  it('identifies eligible form pages', () => {
    expect(isEligibleFormPage('https://123456.app.netsuite.com/app/crm/support/case.nl')).toBe(true);
    expect(isEligibleFormPage('https://123456.app.netsuite.com/app/login/login.nl')).toBe(false);
  });

  it('renders recovery banner and restores draft value on click', () => {
    const container = document.createElement('div');
    const textarea = document.createElement('textarea');
    container.append(textarea);
    document.body.append(container);

    const draft: DraftRecord = {
      key: 'nsp_draft_test',
      fieldId: 'memo',
      value: 'Restored customer solution text.',
      timestamp: Date.now(),
      url: 'https://test.netsuite.com',
    };

    let dismissed = false;
    const banner = createDraftRecoveryBanner(document, textarea, draft, () => {
      dismissed = true;
    });

    container.insertBefore(banner, textarea);
    expect(container.querySelector('.nsp-draft-guardian-banner')).toBeTruthy();

    const restoreBtn = banner.querySelector('button') as HTMLButtonElement;
    expect(restoreBtn.textContent).toContain('Restore');
    restoreBtn.click();

    expect(textarea.value).toBe('Restored customer solution text.');
    expect(container.querySelector('.nsp-draft-guardian-banner')).toBeNull();
  });

  it('sets up draft guardian and cleans up properly', () => {
    const storage = new MockStorage();
    const container = document.createElement('div');
    const textarea = document.createElement('textarea');
    textarea.name = 'memo';
    container.append(textarea);
    document.body.append(container);

    const cleanup = setupDraftGuardian(document, storage);
    expect(typeof cleanup).toBe('function');

    cleanup();
    expect(document.querySelector('.nsp-draft-guardian-banner')).toBeNull();
  });

  it('isolates observed roles and records; duplicate or unknown fields stay per instance', () => {
    const field = document.querySelector<HTMLTextAreaElement>('textarea')!;
    const first = getDraftIdentity(document, field);
    expect(first.instance).toBeUndefined();
    document.querySelector('[data-role-name]')!.setAttribute('data-role-name', 'Role B');
    expect(computeScopedDraftKey(getDraftIdentity(document, field))).not.toBe(computeScopedDraftKey(first));
    window.history.replaceState(null, '', '/app/crm/support/case.nl?id=13');
    expect(getDraftIdentity(document, field).recordId).toBe('13');
    document.querySelector('[data-role-name]')!.remove();
    const duplicate = field.cloneNode(true) as HTMLTextAreaElement;
    field.parentElement!.append(duplicate);
    expect(getDraftIdentity(document, field).instance).toBeTruthy();
    expect(computeScopedDraftKey(getDraftIdentity(document, field))).not.toBe(computeScopedDraftKey(getDraftIdentity(document, duplicate)));
  });

  it('retains short and intentionally empty edits immediately, including after an unconfirmed submit', () => {
    const storage = new MockStorage();
    const field = document.querySelector<HTMLTextAreaElement>('textarea')!;
    const key = computeScopedDraftKey(getDraftIdentity(document, field));
    const cleanup = setupDraftGuardian(document, storage);
    field.value = ' x ';
    field.dispatchEvent(new Event('input'));
    expect(getDraftFromStorage(storage, key)?.value).toBe(' x ');
    field.value = '';
    field.dispatchEvent(new Event('input'));
    document.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(getDraftFromStorage(storage, key)?.value).toBe('');
    cleanup();
    field.value = 'after disable';
    field.dispatchEvent(new Event('input'));
    expect(getDraftFromStorage(storage, key)?.value).toBe('');
  });

  it('offers recovery over prefilled text but protects typing and role changes after the banner', () => {
    const storage = new MockStorage();
    const field = document.querySelector<HTMLTextAreaElement>('textarea')!;
    const identity = getDraftIdentity(document, field);
    const key = computeScopedDraftKey(identity);
    saveDraftToStorage(storage, { key, fieldId: 'memo', value: '', timestamp: Date.now(), url: location.href, identity });
    const cleanup = setupDraftGuardian(document, storage);
    const restore = document.querySelector<HTMLButtonElement>('.nsp-draft-guardian-banner button')!;
    expect(restore).not.toBeNull();
    field.value = 'typing';
    restore.click();
    expect(field.value).toBe('typing');
    field.value = 'Original';
    document.querySelector('[data-role-name]')!.setAttribute('data-role-name', 'Role B');
    restore.click();
    expect(field.value).toBe('Original');
    cleanup();
  });

  it('retains legacy data without restoration and preserves previous data when storage rejects an edit', () => {
    const storage = new MockStorage();
    storage.setItem('nsp_draft_generic_new_memo', JSON.stringify({ value: 'legacy' }));
    const field = document.querySelector<HTMLTextAreaElement>('textarea')!;
    const identity = getDraftIdentity(document, field);
    const key = computeScopedDraftKey(identity);
    saveDraftToStorage(storage, { key, fieldId: 'memo', value: 'previous', timestamp: Date.now(), url: location.href, identity });
    const cleanup = setupDraftGuardian(document, storage);
    expect(document.body.textContent).toContain('unattributed');
    vi.spyOn(storage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    field.value = 'edited';
    field.dispatchEvent(new Event('input'));
    expect(document.body.textContent).toContain('not been backed up');
    expect(getDraftFromStorage(storage, key)?.value).toBe('previous');
    expect(storage.getItem('nsp_draft_generic_new_memo')).not.toBeNull();
    cleanup();
  });

  it('does not trust malformed stored values or remove their raw contents', () => {
    const storage = new MockStorage();
    const raw = JSON.stringify({ key: 'nsp_draft_bad', fieldId: 'memo', value: {}, timestamp: null, url: location.href });
    storage.setItem('nsp_draft_bad', raw);
    expect(getDraftFromStorage(storage, 'nsp_draft_bad')).toBeNull();
    expect(storage.getItem('nsp_draft_bad')).toBe(raw);
  });

  it('validates v2 identity, key and record metadata before offering a draft', () => {
    const storage = new MockStorage();
    const field = document.querySelector<HTMLTextAreaElement>('textarea')!;
    const identity = getDraftIdentity(document, field);
    const key = computeScopedDraftKey(identity);
    const draft = { key, fieldId: 'memo', value: 'valid', timestamp: Date.now(), url: location.href, identity };
    for (const change of [{ identity: { ...identity, role: 'forged other role' } }, { fieldId: 'other' }, { recordId: '13' }, { url: 'https://different.app.netsuite.com/app/crm/support/case.nl?id=12' }]) {
      storage.setItem(key, JSON.stringify({ ...draft, ...change }));
      expect(getDraftFromStorage(storage, key)).toBeNull();
      expect(storage.getItem(key)).not.toBeNull();
    }
  });

  it('retains an instance draft after field replacement and reports it without exposing its contents', () => {
    const storage = new MockStorage();
    document.querySelector('[data-role-name]')!.remove();
    const field = document.querySelector<HTMLTextAreaElement>('textarea')!;
    const firstCleanup = setupDraftGuardian(document, storage);
    field.value = 'retained private fixture draft';
    field.dispatchEvent(new Event('input'));
    firstCleanup();
    field.replaceWith(field.cloneNode(true));
    const cleanup = setupDraftGuardian(document, storage);
    expect(document.body.textContent).toContain('unattributed');
    expect(document.body.textContent).not.toContain('retained private fixture draft');
    expect(document.querySelector('.nsp-draft-guardian-banner button')).toBeNull();
    expect(storage.length).toBe(1);
    cleanup();
  });
});
