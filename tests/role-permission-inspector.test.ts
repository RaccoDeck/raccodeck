// @vitest-environment happy-dom

import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import definition from '../src/modules/role-permission-inspector/module.definition';
import {
  detectActiveRole,
  assessContextualPermissions,
  serializeAssessmentMarkdown,
  renderRolePermissionInspectorPanel,
} from '../src/modules/role-permission-inspector/module.entry';
import {
  compareRolePermissions,
  renderRolePermissionDiffComponent,
  STANDARD_NETSUITE_ROLES,
} from '../src/modules/role-permission-inspector/role-diff';

const SO_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=12345';

describe('role-permission-inspector', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('validates manifest properties and inspirations', () => {
    expect(definition.manifest.id).toBe('role-permission-inspector');
    expect(definition.manifest.defaultEnabled).toBe(false);
    expect(definition.manifest.iconKey).toBe('shield');
    expect(definition.manifest.inspirations).toEqual([
      { sourceId: 'suitepreferences-for-netsuite' },
    ]);
  });

  it('detects active role name accurately', () => {
    document.body.innerHTML = '<span id="spn_cRR_d1">Administrator</span>';
    expect(detectActiveRole(document)).toBe('Administrator');

    document.body.innerHTML = '<div data-role-name="Sales Representative">Welcome</div>';
    expect(detectActiveRole(document)).toBe('Sales Representative');
  });

  it('observes Edit and Delete without claiming effective Full permission', () => {
    document.body.innerHTML = `
      <span id="spn_cRR_d1">Administrator</span>
      <button id="edit">Edit</button>
      <button id="delete">Delete</button>
      <input type="text" id="memo" value="Order 123" />
      <input type="text" id="locked" value="ReadOnly" disabled />
    `;

    const assessment = assessContextualPermissions(document, SO_URL);

    expect(assessment.activeRole).toBe('Administrator');
    expect(assessment.recordType).toBe('salesorder');
    expect(assessment.recordId).toBe('12345');
    expect(assessment.canView).toBe(true);
    expect(assessment.canEdit).toBe(true);
    expect(assessment.canDelete).toBe(true);
    expect(assessment.assessedLevel).toBe('Unknown (not verified)');
    expect(assessment.editableFieldCount).toBe(1);
    expect(assessment.readOnlyFieldCount).toBe(1);
  });

  it('observes Edit without claiming an account permission level', () => {
    document.body.innerHTML = `
      <span id="spn_cRR_d1">Order Clerk</span>
      <button id="edit">Edit</button>
      <input type="text" id="memo" value="Order 123" />
    `;

    const assessment = assessContextualPermissions(document, SO_URL);
    expect(assessment.canEdit).toBe(true);
    expect(assessment.canDelete).toBe(false);
    expect(assessment.assessedLevel).toBe('Unknown (not verified)');
  });

  it('observes page content without inferring View-only permission', () => {
    document.body.innerHTML = `
      <span id="spn_cRR_d1">Auditor</span>
      <div>No edit actions</div>
    `;

    const assessment = assessContextualPermissions(document, SO_URL);
    expect(assessment.canView).toBe(true);
    expect(assessment.canEdit).toBe(false);
    expect(assessment.assessedLevel).toBe('Unknown (not verified)');
  });

  it('serializes assessment to markdown and renders panel', () => {
    document.body.innerHTML = `
      <span id="spn_cRR_d1">Administrator</span>
      <button id="edit">Edit</button>
      <button id="delete">Delete</button>
    `;

    const assessment = assessContextualPermissions(document, SO_URL);
    const md = serializeAssessmentMarkdown(assessment, SO_URL);

    expect(md).toContain('Administrator');
    expect(md).toContain('Unknown (not verified)');
    expect(md).toContain('salesorder');

    const container = document.createElement('div');
    renderRolePermissionInspectorPanel(container, { url: SO_URL });

    expect(container.textContent).toContain('Administrator');
    expect(container.textContent).toContain('Unknown (not verified)');
    expect(container.textContent).toContain('Observed record actions');
    expect(container.querySelectorAll('button').length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector('textarea')?.value).toContain('Administrator');
  });

  it('detects custom script and workflow actions and renders them', () => {
    document.body.innerHTML = `
      <span id="spn_cRR_d1">Sales Ops</span>
      <button id="custpage_approve_order" class="uir-custom-button">Approve Order</button>
      <input type="button" id="custpage_sync_wms" value="Sync with WMS" />
    `;

    const assessment = assessContextualPermissions(document, SO_URL);
    expect(assessment.customActions).toEqual(['Approve Order', 'Sync with WMS']);

    const md = serializeAssessmentMarkdown(assessment, SO_URL);
    expect(md).toContain('Observed Custom Action Controls');
    expect(md).toContain('Approve Order');
    expect(md).toContain('Sync with WMS');
  });

  it('compares permissions between standard roles accurately', () => {
    const admin = STANDARD_NETSUITE_ROLES.find((r) => r.id === 'administrator')!;
    const salesRep = STANDARD_NETSUITE_ROLES.find((r) => r.id === 'sales_rep')!;
    const accountant = STANDARD_NETSUITE_ROLES.find((r) => r.id === 'accountant')!;

    expect(admin).toBeDefined();
    expect(salesRep).toBeDefined();
    expect(accountant).toBeDefined();

    const diff = compareRolePermissions(salesRep, accountant);
    expect(diff.length).toBeGreaterThan(0);

    const journalDiff = diff.find((d) => d.permission === 'Journal Entry');
    expect(journalDiff).toBeDefined();
    expect(journalDiff?.roleALevel).toBe('None');
    expect(journalDiff?.roleBLevel).toBe('Full');
    expect(journalDiff?.diffType).toBe('elevated');

    const fulfillmentDiff = diff.find((d) => d.permission === 'Item Fulfillment');
    expect(fulfillmentDiff).toBeDefined();
    expect(fulfillmentDiff?.roleALevel).toBe('View');
    expect(fulfillmentDiff?.roleBLevel).toBe('View');
    expect(fulfillmentDiff?.diffType).toBe('identical');
  });

  it('renders role permission diff component and handles filters', () => {
    const comp = renderRolePermissionDiffComponent(document, 'sales_rep', 'accountant');
    expect(comp.className).toContain('nsp-role-diff-container');

    const table = comp.querySelector('table');
    expect(table).not.toBeNull();
    expect(table?.textContent).toContain('Journal Entry');

    // Test search filter
    const searchInput = comp.querySelector<HTMLInputElement>('.nsp-role-diff-search');
    expect(searchInput).not.toBeNull();
    if (searchInput) {
      searchInput.value = 'Journal';
      searchInput.dispatchEvent(new Event('input'));
      expect(comp.textContent).toContain('Journal Entry');
      expect(comp.textContent).not.toContain('Customers');
    }

    // Test diff only checkbox
    const diffOnly = comp.querySelector<HTMLInputElement>('.nsp-role-diff-only-toggle');
    expect(diffOnly).not.toBeNull();
    if (diffOnly && searchInput) {
      searchInput.value = '';
      searchInput.dispatchEvent(new Event('input'));
      diffOnly.checked = true;
      diffOnly.dispatchEvent(new Event('change'));
      // Identical entries like Item Fulfillment should be filtered out
      expect(comp.textContent).not.toContain('Item Fulfillment');
    }
  });

  it('switches between Record Permissions and Role Diff tabs in panel', () => {
    const container = document.createElement('div');
    renderRolePermissionInspectorPanel(container, { url: SO_URL });

    const assessContainer = container.querySelector<HTMLElement>('.nsp-rpi-assess-container');
    const diffContainer = container.querySelector<HTMLElement>('.nsp-rpi-diff-container');
    expect(assessContainer?.style.display).not.toBe('none');
    expect(diffContainer?.style.display).toBe('none');

    const buttons = container.querySelectorAll<HTMLButtonElement>('.nsp-rpi-tab-btn');
    expect(buttons.length).toBe(2);

    // Switch to Role Diff
    buttons[1].click();
    expect(assessContainer?.style.display).toBe('none');
    expect(diffContainer?.style.display).toBe('block');

    // Switch back to Record Permissions
    buttons[0].click();
    expect(assessContainer?.style.display).toBe('flex');
    expect(diffContainer?.style.display).toBe('none');
  });
});
