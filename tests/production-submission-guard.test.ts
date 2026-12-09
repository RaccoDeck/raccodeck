// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { productionSubmissionGuardManifest } from '../src/modules/production-submission-guard/module.manifest';
import productionSubmissionGuardEntry, {
  attachProductionSubmissionInterceptor,
  closeProductionGuardModal,
  isCriticalActionButton,
  isProductionEnvironment,
  mountProductionGuardBadge,
  showProductionGuardModal,
} from '../src/modules/production-submission-guard/module.entry';
import { LifecycleScope } from '../src/platform/contracts';

describe('production-submission-guard', () => {
  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    closeProductionGuardModal();
    document.body.innerHTML = '';
  });

  it('declares expected manifest configuration', () => {
    expect(productionSubmissionGuardManifest).toMatchObject({
      id: 'production-submission-guard',
      version: '0.1.0',
      categoryKey: 'categoryDeveloper',
      pack: 'admin-developer',
      groupKey: 'developer-tools',
      surface: 'inline',
      type: 'auto',
      runtime: 'content',
      defaultEnabled: false,
      riskLevel: 'read',
      iconKey: 'shield',
    });
    expect(productionSubmissionGuardManifest.settings?.length).toBe(2);
    expect(productionSubmissionGuardManifest.experimental).toBe(false);
  });

  it('identifies production environments and ignores sandbox/preview', () => {
    expect(isProductionEnvironment('https://123456.app.netsuite.com/app/common/entity/cust.nl')).toBe(true);
    expect(isProductionEnvironment('https://123456-sb1.app.netsuite.com/app/common/entity/cust.nl')).toBe(false);
    expect(isProductionEnvironment('https://123456-rp.app.netsuite.com/app/common/entity/cust.nl')).toBe(false);
    expect(isProductionEnvironment('https://google.com')).toBe(false);
  });

  it('detects critical save and delete action buttons', () => {
    document.body.innerHTML = `
      <form id="main_form">
        <input type="button" id="submitter" value="Save" />
        <input type="button" id="secondarysubmitter" value="Save & Edit" />
        <input type="button" id="delete_btn" value="Delete" />
        <input type="button" id="cancel_btn" value="Cancel" />
      </form>
    `;

    const saveBtn = document.getElementById('submitter');
    const saveEditBtn = document.getElementById('secondarysubmitter');
    const delBtn = document.getElementById('delete_btn');
    const cancelBtn = document.getElementById('cancel_btn');

    expect(isCriticalActionButton(saveBtn)).toEqual({
      isCritical: true,
      isDestructive: false,
      label: 'Save',
    });

    expect(isCriticalActionButton(saveEditBtn)).toEqual({
      isCritical: true,
      isDestructive: false,
      label: 'Save & Edit',
    });

    expect(isCriticalActionButton(delBtn)).toEqual({
      isCritical: true,
      isDestructive: true,
      label: 'Delete',
    });

    expect(isCriticalActionButton(cancelBtn)).toEqual({
      isCritical: false,
      isDestructive: false,
      label: '',
    });

    // Test settings toggle
    expect(isCriticalActionButton(saveBtn, { confirmOnSave: false })).toEqual({
      isCritical: false,
      isDestructive: false,
      label: '',
    });
    expect(isCriticalActionButton(delBtn, { confirmOnDelete: false })).toEqual({
      isCritical: false,
      isDestructive: false,
      label: '',
    });
  });

  it('mounts production safeguard badge', () => {
    document.body.innerHTML = `
      <div class="uir-page-title">
        <span class="title">Customer</span>
      </div>
      <input type="button" id="submitter" value="Save" />
    `;

    mountProductionGuardBadge(document, '123456');

    const badge = document.getElementById('nsp-prod-guard-badge');
    expect(badge).toBeTruthy();
    expect(badge?.textContent).toContain('PROD GUARD (123456)');
  });

  it('intercepts submit clicks, opens modal in shadow root, and handles cancel/confirm', () => {
    document.body.innerHTML = `
      <div class="uir-page-title"><span class="title">Invoice #1001</span></div>
      <input type="button" id="submitter" value="Save" />
    `;

    const saveBtn = document.getElementById('submitter') as HTMLInputElement;
    const nativeClick = vi.fn();
    saveBtn.addEventListener('click', nativeClick);

    const teardown = attachProductionSubmissionInterceptor(document, {}, '123456');

    // 1. Click save button
    saveBtn.click();

    // Native click should have been intercepted
    expect(nativeClick).not.toHaveBeenCalled();

    // Modal should be open in ShadowRoot
    const modalHost = document.getElementById('nsp-prod-guard-modal-container');
    expect(modalHost).toBeTruthy();
    const shadow = modalHost?.shadowRoot;
    expect(shadow).toBeTruthy();
    expect(shadow?.textContent).toContain('Production Safeguard');
    expect(shadow?.textContent).toContain('123456');

    // 2. Click Cancel button inside shadow root
    const cancelBtn = Array.from(shadow?.querySelectorAll('button') || []).find((b) => b.textContent?.includes('Cancel'));
    expect(cancelBtn).toBeTruthy();
    cancelBtn?.click();

    // Modal should be closed and nativeClick still not called
    expect(document.getElementById('nsp-prod-guard-modal-container')).toBeNull();
    expect(nativeClick).not.toHaveBeenCalled();

    // 3. Click save again and confirm
    saveBtn.click();
    const shadow2 = document.getElementById('nsp-prod-guard-modal-container')?.shadowRoot;
    const confirmBtn = Array.from(shadow2?.querySelectorAll('button') || []).find((b) => b.textContent?.includes('Confirm'));
    expect(confirmBtn).toBeTruthy();

    confirmBtn?.click();

    // Modal should close and native click should be dispatched via bypass
    expect(document.getElementById('nsp-prod-guard-modal-container')).toBeNull();
    expect(nativeClick).toHaveBeenCalled();

    teardown();
  });

  it('mounts on production page and disposes cleanly with LifecycleScope', () => {
    document.body.innerHTML = `
      <div class="uir-page-title"><span class="title">Vendor #500</span></div>
      <input type="button" id="submitter" value="Save" />
    `;

    const scope = new LifecycleScope();
    productionSubmissionGuardEntry.onPageLoad?.({
      url: 'https://123456.app.netsuite.com/app/common/entity/vend.nl',
      scope,
    });

    expect(document.getElementById('nsp-prod-guard-badge')).toBeTruthy();

    scope.dispose();
    expect(document.getElementById('nsp-prod-guard-badge')).toBeNull();
  });
});
