// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkAndResumePendingEditAndSave,
  EDIT_AND_SAVE_STORAGE_KEY,
  findNativeEditButton,
  findNativeSaveButton,
} from '../src/core/netsuite/record-edit-and-save';
import { getContextualQuickActions } from '../src/core/quick-actions';

const viewUrl = 'https://fixture.app.netsuite.com/app/accounting/transactions/salesord.nl?id=777';
function setPage(url: string): void {
  Object.defineProperty(window, 'location', { configurable: true, value: new URL(url), writable: true });
}
function pending(): void {
  sessionStorage.setItem(EDIT_AND_SAVE_STORAGE_KEY, JSON.stringify({
    recordId: '777', timestamp: Date.now(), url: viewUrl,
  }));
}
function saveControl(): ReturnType<typeof vi.fn> {
  document.body.innerHTML = '<button id="submitter" type="button">Save</button>';
  const saved = vi.fn();
  document.querySelector('button')!.addEventListener('click', saved);
  return saved;
}

describe('Edit and Save action identity and pending-target safety', () => {
  beforeEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
    sessionStorage.clear();
    setPage(viewUrl);
  });
  afterEach(() => {
    vi.useRealTimers();
    sessionStorage.clear();
  });

  it.each(['Delete', 'Cancel', 'More actions'])('does not identify %s as Edit from action-bar order', (other) => {
    document.body.innerHTML = `<div data-testid="record-actions">
      <button id="other" type="button">${other}</button>
      <button id="native-edit" type="button">Edit</button>
    </div>`;
    expect(findNativeEditButton(document)?.id).toBe('native-edit');
  });

  it('rejects an action bar with no positively identified Edit operation', () => {
    document.body.innerHTML = '<div data-testid="record-actions"><button type="button">Delete</button></div>';
    expect(findNativeEditButton(document)).toBeUndefined();
  });

  it('does not mistake Save and Delete or Save and Copy for plain Save', () => {
    document.body.innerHTML = `<div data-automation-id="header-actions">
      <button data-automation-id="header-action-save-and-delete">Save and Delete</button>
      <button data-automation-id="header-action-save-and-copy">Save and Copy</button>
    </div>`;
    expect(findNativeSaveButton(document)).toBeUndefined();
  });

  it('ignores a hidden native action ancestor and uses the visible Edit control', () => {
    document.body.innerHTML = `<section hidden><button id="edit" type="button">Edit</button></section>
      <div data-testid="record-actions"><button id="visible-edit" type="button">Modifier</button></div>`;
    expect(findNativeEditButton(document)?.id).toBe('visible-edit');
  });

  it('does not resume on a different record type with the same internal ID', () => {
    pending();
    setPage('https://fixture.app.netsuite.com/app/common/entity/custjob.nl?id=777&e=T');
    const saved = saveControl();
    expect(checkAndResumePendingEditAndSave(document)).toBe(false);
    expect(saved).not.toHaveBeenCalled();
  });

  it('does not resume when the current record identity is unknown', () => {
    pending();
    setPage('https://fixture.app.netsuite.com/app/accounting/transactions/salesord.nl?e=T');
    const saved = saveControl();
    expect(checkAndResumePendingEditAndSave(document)).toBe(false);
    expect(saved).not.toHaveBeenCalled();
  });

  it('revalidates the record after waiting for the native form', () => {
    vi.useFakeTimers();
    pending();
    setPage(`${viewUrl}&e=T`);
    document.body.innerHTML = '<div>Form initializing</div>';
    checkAndResumePendingEditAndSave(document);
    setPage('https://fixture.app.netsuite.com/app/accounting/transactions/salesord.nl?id=888&e=T');
    const saved = saveControl();
    vi.advanceTimersByTime(150);
    expect(saved).not.toHaveBeenCalled();
  });

  it('does not expose an implicit write just because the read/export toolbar is active', () => {
    document.body.innerHTML = '<div class="uir-buttons"><button id="edit">Edit</button></div>';
    const actions = getContextualQuickActions(viewUrl, document, { enabledFeatureIds: ['contextual-actions-toolbar'], limit: 10 });
    expect(actions.some(action => action.id === 'edit-and-save-record')).toBe(false);
  });

  it('attributes Edit/Save to the existing explicitly enabled write owner', () => {
    document.body.innerHTML = '<div class="uir-buttons"><button id="edit">Edit</button></div>';
    const action = getContextualQuickActions(viewUrl, document, { enabledFeatureIds: ['save-and-edit-button'], limit: 10 })
      .find(candidate => candidate.id === 'edit-and-save-record');
    expect(action).toMatchObject({ featureId: 'save-and-edit-button', riskLevel: 'write' });
  });
});
