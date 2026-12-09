// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getContextualQuickActions } from '../src/core/quick-actions';
import {
  checkAndResumePendingEditAndSave,
  EDIT_AND_SAVE_STORAGE_KEY,
  executeRecordEditAndSave,
  findNativeEditButton,
  findNativeSaveButton,
  hasPendingRecordEditSave,
  isNetSuiteRecordInEditMode,
  resolveRecordDocument,
} from '../src/core/netsuite/record-edit-and-save';
import { sameRecordActionRoute, isKnownRecordEditRoute } from '../src/core/netsuite/record-action-route';
import type { FeatureContext } from '../src/core/feature-contract';

const browserMock = vi.hoisted(() => ({
  storage: {
    local: {
      get: vi.fn(async () => ({})),
      set: vi.fn(async () => undefined),
    },
  },
  runtime: {
    sendMessage: vi.fn(async () => ({ ok: true })),
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

describe('Record Edit and Save (NS Utils Parity)', () => {
  beforeEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    sessionStorage.clear();
    document.documentElement.innerHTML = '';
    vi.useRealTimers();
  });

  describe('DOM resolution & button detection across Classic, Redwood, Next', () => {
    it('detects Classic NetSuite Edit and Save buttons', () => {
      document.body.innerHTML = `
        <div class="uir-page-title-buttons">
          <input type="button" id="edit" name="edit" value="Edit" class="pgBntB">
          <input type="button" id="submitter" name="submitter" value="Save" class="pgBntG">
        </div>
      `;

      expect(findNativeEditButton(document)?.id).toBe('edit');
      expect(findNativeSaveButton(document)?.id).toBe('submitter');
    });

    it('detects Redwood NetSuite Edit and Save buttons', () => {
      document.body.innerHTML = `
        <div class="ns-header-actions">
          <button id="edit" data-automation-id="button-edit">Edit</button>
          <button id="submitter" data-automation-id="button-save">Save</button>
        </div>
      `;

      expect(findNativeEditButton(document)?.id).toBe('edit');
      expect(findNativeSaveButton(document)?.id).toBe('submitter');
    });

    it('detects Oracle JET oj-button variants', () => {
      document.body.innerHTML = `
        <oj-button id="edit" data-automation-id="button-edit">Edit</oj-button>
        <oj-button id="submitter" data-automation-id="button-save">Save</oj-button>
      `;

      expect(findNativeEditButton(document)?.id).toBe('edit');
      expect(findNativeSaveButton(document)?.id).toBe('submitter');
    });

    it('resolves inside NetSuite Next classicIframe', () => {
      document.body.dataset.pageTheme = 'next';
      const iframe = document.createElement('iframe');
      iframe.id = 'classicIframe';
      document.body.append(iframe);

      const frameDoc = iframe.contentDocument!;
      frameDoc.body.innerHTML = `
        <div class="uir-page-title-buttons">
          <input type="button" id="edit" value="Edit">
          <input type="button" id="submitter" value="Save">
        </div>
      `;

      expect(resolveRecordDocument(document)).toBe(frameDoc);
      expect(findNativeEditButton(document)?.id).toBe('edit');
      expect(findNativeSaveButton(document)?.id).toBe('submitter');
    });

    it('ignores disabled or hidden buttons', () => {
      document.body.innerHTML = `
        <button id="edit" disabled>Edit</button>
        <button id="submitter" style="display: none;">Save</button>
      `;

      expect(findNativeEditButton(document)).toBeUndefined();
      expect(findNativeSaveButton(document)).toBeUndefined();
    });
  });

  describe('isNetSuiteRecordInEditMode', () => {
    it('detects edit mode from URL parameter e=T or edit=T', () => {
      expect(isNetSuiteRecordInEditMode('https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=100&e=T')).toBe(true);
      expect(isNetSuiteRecordInEditMode('https://1234.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=1&id=2&edit=T')).toBe(true);
      expect(isNetSuiteRecordInEditMode('https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=100')).toBe(false);
    });

    it('detects NetSuite Next edit mode URLs', () => {
      expect(isNetSuiteRecordInEditMode('https://1234.app.netsuite.com/next/sales-order/100/edit')).toBe(true);
      expect(isNetSuiteRecordInEditMode('https://1234.app.netsuite.com/next/sales-order/edit/100')).toBe(true);
      expect(isNetSuiteRecordInEditMode('https://1234.app.netsuite.com/next/records/sales-order/edit/100')).toBe(true);
      expect(isNetSuiteRecordInEditMode('https://1234.app.netsuite.com/next/sales-order/100')).toBe(false);
    });

    it('detects edit mode from DOM if URL has no e parameter but Save button is present', () => {
      document.body.innerHTML = '<input type="button" id="submitter" value="Save">';
      expect(isNetSuiteRecordInEditMode('https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=100', document)).toBe(true);
    });
  });

  describe('hasPendingRecordEditSave', () => {
    it('returns false when storage is empty or invalid', () => {
      expect(hasPendingRecordEditSave(document)).toBe(false);

      sessionStorage.setItem(EDIT_AND_SAVE_STORAGE_KEY, JSON.stringify({ schemaVersion: 1, token: 'abc' }));
      expect(hasPendingRecordEditSave(document)).toBe(false);

      sessionStorage.setItem(EDIT_AND_SAVE_STORAGE_KEY, JSON.stringify({ schemaVersion: 2, token: '', expiresAt: Date.now() + 10000 }));
      expect(hasPendingRecordEditSave(document)).toBe(false);

      sessionStorage.setItem(EDIT_AND_SAVE_STORAGE_KEY, JSON.stringify({ schemaVersion: 2, token: 'abc', expiresAt: Date.now() - 1000 }));
      expect(hasPendingRecordEditSave(document)).toBe(false);
    });

    it('returns true when valid unexpired continuation token exists', () => {
      sessionStorage.setItem(EDIT_AND_SAVE_STORAGE_KEY, JSON.stringify({
        schemaVersion: 2,
        token: 'valid-continuation-token',
        expiresAt: Date.now() + 60_000,
      }));
      expect(hasPendingRecordEditSave(document)).toBe(true);
    });
  });

  describe('sameRecordActionRoute and isKnownRecordEditRoute', () => {
    it('recognizes edit routes across Classic, Redwood and Next', () => {
      expect(isKnownRecordEditRoute('https://system.netsuite.com/app/accounting/transactions/salesord.nl?id=1&e=T')).toBe(true);
      expect(isKnownRecordEditRoute('https://system.netsuite.com/next/sales-order/100/edit')).toBe(true);
      expect(isKnownRecordEditRoute('https://system.netsuite.com/next/sales-order/edit/100')).toBe(true);
      expect(isKnownRecordEditRoute('https://system.netsuite.com/next/records/sales-order/edit/100')).toBe(true);
      expect(isKnownRecordEditRoute('https://system.netsuite.com/next/sales-order/100')).toBe(false);
    });

    it('matches view to edit transition for Classic records', () => {
      const view = 'https://system.netsuite.com/app/accounting/transactions/salesord.nl?id=6606';
      const edit = 'https://system.netsuite.com/app/accounting/transactions/salesord.nl?id=6606&e=T&whence=';
      expect(sameRecordActionRoute(view, edit)).toBe(true);
    });

    it('matches view to edit transition for NetSuite Next records', () => {
      const view = 'https://system.netsuite.com/next/sales-order/6606';
      const editSuffix = 'https://system.netsuite.com/next/sales-order/6606/edit';
      const editMid = 'https://system.netsuite.com/next/sales-order/edit/6606';
      expect(sameRecordActionRoute(view, editSuffix)).toBe(true);
      expect(sameRecordActionRoute(view, editMid)).toBe(true);
    });

    it('rejects route mismatch across different records', () => {
      const a = 'https://system.netsuite.com/next/sales-order/6606';
      const b = 'https://system.netsuite.com/next/sales-order/edit/9999';
      expect(sameRecordActionRoute(a, b)).toBe(false);
    });
  });

  describe('executeRecordEditAndSave', () => {
    it('refuses a legacy caller without a scoped write owner in edit mode', async () => {
      document.body.innerHTML = '<input type="button" id="submitter" value="Save">';
      const saveBtn = document.querySelector<HTMLInputElement>('#submitter')!;
      const clickSpy = vi.spyOn(saveBtn, 'click');

      const context: FeatureContext = {
        url: 'https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=100&e=T',
      };

      const result = await executeRecordEditAndSave(context, document);
      expect(result.ok).toBe(false);
      expect(result.phase).toBe('error');
      expect(clickSpy).not.toHaveBeenCalled();
    });

    it('refuses a legacy caller without a scoped write owner in view mode', async () => {
      document.body.innerHTML = `
        <div class="uir-page-title-buttons">
          <input type="button" id="edit" value="Edit">
        </div>
      `;
      const editBtn = document.querySelector<HTMLInputElement>('#edit')!;
      const clickSpy = vi.spyOn(editBtn, 'click');

      const context: FeatureContext = {
        url: 'https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=555',
      };

      const result = await executeRecordEditAndSave(context, document);
      expect(result.ok).toBe(false);
      expect(result.phase).toBe('error');
      expect(clickSpy).not.toHaveBeenCalled();

      const stored = sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY);
      expect(stored).toBeNull();
    });

    it('returns error when record is not editable and has no ID', async () => {
      document.body.innerHTML = '<div>No buttons here</div>';

      const context: FeatureContext = {
        url: 'https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl',
      };

      const result = await executeRecordEditAndSave(context, document);
      expect(result.ok).toBe(false);
      expect(result.phase).toBe('error');
    });
  });

  describe('checkAndResumePendingEditAndSave', () => {
    it('purges an unbound legacy marker without authorizing native Save', async () => {
      sessionStorage.setItem(
        EDIT_AND_SAVE_STORAGE_KEY,
        JSON.stringify({ recordId: '777', timestamp: Date.now(),
          url: 'https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=777' }),
      );

      document.body.innerHTML = `
        <form id="main_form">
          <input type="button" id="submitter" value="Save">
        </form>
      `;
      const saveBtn = document.querySelector<HTMLInputElement>('#submitter')!;
      const clickSpy = vi.spyOn(saveBtn, 'click');

      // Set URL on window
      Object.defineProperty(window, 'location', {
        value: new URL('https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=777&e=T'),
        writable: true,
      });

      const onSave = vi.fn();
      const initiated = checkAndResumePendingEditAndSave(document, {
        onSaveTriggered: onSave,
      });

      expect(initiated).toBe(false);
      // Pending marker cleared immediately to prevent loops
      expect(sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)).toBeNull();

      expect(onSave).not.toHaveBeenCalled();
      expect(clickSpy).not.toHaveBeenCalled();
      expect(document.getElementById('nsp-edit-and-save-indicator')).toBeNull();
    });

    it('ignores expired flows older than 60 seconds', () => {
      sessionStorage.setItem(
        EDIT_AND_SAVE_STORAGE_KEY,
        JSON.stringify({ recordId: '777', timestamp: Date.now() - 70_000 }),
      );

      const initiated = checkAndResumePendingEditAndSave(document);
      expect(initiated).toBe(false);
      expect(sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)).toBeNull();
    });

    it('ignores flow if record ID does not match current page', () => {
      sessionStorage.setItem(
        EDIT_AND_SAVE_STORAGE_KEY,
        JSON.stringify({ recordId: '888', timestamp: Date.now() }),
      );

      Object.defineProperty(window, 'location', {
        value: new URL('https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=999&e=T'),
        writable: true,
      });

      const initiated = checkAndResumePendingEditAndSave(document);
      expect(initiated).toBe(false);
    });
  });

  describe('Quick Actions integration', () => {
    it('surfaces Edit and Save action on eligible records when its write owner is active', () => {
      document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';
      const actions = getContextualQuickActions(
        'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=333',
        document,
        { enabledFeatureIds: ['save-and-edit-button'], limit: 10 },
      );

      const editAndSaveAction = actions.find((a) => a.id === 'edit-and-save-record');
      expect(editAndSaveAction).toBeDefined();
      expect(editAndSaveAction?.label).toBe('Edit and Save');
      expect(editAndSaveAction?.priorityAction).toBe(true);
      expect(editAndSaveAction?.riskLevel).toBe('write');
      expect(editAndSaveAction?.section).toBe('more-actions');
    });

    it('surfaces Edit and Save action on NetSuite Next native record pages', () => {
      document.body.innerHTML = `
        <header data-testid="record-header" data-automation-id="header-title-wrapper">
          <h1>Sales Order 6606</h1>
          <div data-automation-id="header-actions">
            <button data-automation-id="header-action-edit">Edit</button>
          </div>
        </header>
      `;
      const actions = getContextualQuickActions(
        'https://td3050000.app.netsuite.com/next/sales-order/6606',
        document,
        { enabledFeatureIds: ['save-and-edit-button'], limit: 10 },
      );

      const editAndSaveAction = actions.find((a) => a.id === 'edit-and-save-record');
      expect(editAndSaveAction).toBeDefined();
      expect(editAndSaveAction?.label).toBe('Edit and Save');
    });

    it('surfaces Edit and Save action on NetSuite Next page with embedded classicIframe', () => {
      document.body.innerHTML = `
        <div data-page-theme="next">
          <header data-automation-id="page-title">Sales Order</header>
          <iframe id="classicIframe" src="/app/accounting/transactions/salesord.nl?id=6606"></iframe>
        </div>
      `;
      const iframe = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
      iframe.contentDocument!.body.innerHTML = '<div class="uir-buttons"><button id="edit">Edit</button></div>';

      const actions = getContextualQuickActions(
        'https://td3050000.app.netsuite.com/next/sales-order/6606',
        document,
        { enabledFeatureIds: ['save-and-edit-button'], limit: 10 },
      );

      const editAndSaveAction = actions.find((a) => a.id === 'edit-and-save-record');
      expect(editAndSaveAction).toBeDefined();
      expect(editAndSaveAction?.label).toBe('Edit and Save');
    });

    it('does not surface Edit and Save on search or home pages', () => {
      const searchActions = getContextualQuickActions(
        'https://td3050000.app.netsuite.com/app/common/search/searchresults.nl?searchid=12',
        document,
        { enabledFeatureIds: ['contextual-actions-toolbar'], limit: 10 },
      );
      expect(searchActions.map((a) => a.id)).not.toContain('edit-and-save-record');

      const homeActions = getContextualQuickActions(
        'https://td3050000.app.netsuite.com/app/center/card.nl',
        document,
        { enabledFeatureIds: ['contextual-actions-toolbar'], limit: 10 },
      );
      expect(homeActions.map((a) => a.id)).not.toContain('edit-and-save-record');
    });
  });
});
