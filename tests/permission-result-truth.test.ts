// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { assessContextualPermissions, detectActiveRole, renderRolePermissionInspectorPanel, serializeAssessmentMarkdown } from '../src/modules/role-permission-inspector/module.entry';
import { compareRolePermissions, renderRolePermissionDiffComponent, type StandardRoleDefinition } from '../src/modules/role-permission-inspector/role-diff';
import { computeRoleDiff } from '../src/modules/role-permission-diff-viewer/module.entry';
const url = 'https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=777';
const role = (id: string, permissions: StandardRoleDefinition['permissions']): StandardRoleDefinition => ({ id, name: id, description: 'Synthetic supplied profile', permissions });
describe('permission observations remain distinct from account authority', () => {
  beforeEach(() => { document.body.innerHTML = ''; (window as any).happyDOM.setURL(url); });
  it('does not turn a missing permission into explicit None or a verified restriction', () => {
    const result = compareRolePermissions(role('a', [{ category: 'Lists', permission: 'Customers', level: 'View' }]), role('b', []));
    expect(result).toMatchObject([{ roleALevel: 'View', roleBLevel: 'Unknown', diffType: 'unknown' }]);
  });
  it('uses the same unknown/explicit-None distinction in the existing role diff viewer', () => {
    const a = { id: 'a', name: 'A', permissions: { Customers: { category: 'Lists' as const, level: 'View' as const } } };
    expect(computeRoleDiff(a, { id: 'b', name: 'B', permissions: {} })[0]).toMatchObject({ levelB: 'Unknown', status: 'missing_in_b' });
    expect(computeRoleDiff(a, { id: 'b', name: 'B', permissions: { Customers: { category: 'Lists', level: 'None' } } })[0].status).toBe('different_level');
  });
  it('keeps explicitly supplied None distinct from missing and malformed levels', () => {
    const a = role('a', [{ category: 'Lists', permission: 'Customers', level: 'None' }]);
    expect(compareRolePermissions(a, role('b', [{ category: 'Lists', permission: 'Customers', level: 'View' }]))[0].diffType).toBe('elevated');
    expect(compareRolePermissions(a, role('b', [{ category: 'Lists', permission: 'Customers', level: 'unexpected' as any }]))[0])
      .toMatchObject({ roleBLevel: 'Unknown', diffType: 'unknown' });
  });
  it('preserves complete permission names when they include a separator', () => {
    const a = role('a', [{ category: 'Custom Records', permission: 'Custom::Read', level: 'View' }]);
    expect(compareRolePermissions(a, a)[0].permission).toBe('Custom::Read');
  });
  it('does not infer a permission level from Edit/Delete controls or the current route', () => {
    document.body.innerHTML = '<button id="edit">Edit</button><button id="delete">Delete</button>';
    const assessment = assessContextualPermissions(document, url);
    expect(assessment.canEdit).toBe(true); // Retained field: observed control, not account authority.
    expect(assessment.assessedLevel).toContain('Unknown');
    expect(assessment).toMatchObject({ provenance: { source: 'native-ui-controls', state: 'unknown' } });
    expect(serializeAssessmentMarkdown(assessment, url)).not.toContain('Permitted');
    const panel = document.createElement('div'); renderRolePermissionInspectorPanel(panel, { url });
    expect(panel.querySelector('.nsp-rpi-assess-container')?.textContent).not.toContain('Permitted');
  });
  it('reports an absent role label as unknown', () => { expect(detectActiveRole(document)).toBe('Unknown'); });
  it('does not report an Edit control solely from an edit route or native Save button', () => {
    document.body.innerHTML = '<button id="btn_multibutton_submitter">Save</button>';
    expect(assessContextualPermissions(document, url + '&e=T').canEdit).toBe(false);
  });
  it('labels the comparison as illustrative and associates the selectors with labels', () => {
    const panel = renderRolePermissionDiffComponent(document); document.body.append(panel);
    expect(panel.dataset.resultSource).toBe('illustrative-role-profiles');
    expect(panel.dataset.resultState).toBe('estimated');
    expect(panel.textContent).toMatch(/illustrative|example/i);
    for (const select of panel.querySelectorAll('select')) {
      expect(select.id).not.toBe('');
      expect([...panel.querySelectorAll('label')].some(label => label.htmlFor === select.id)).toBe(true);
    }
    expect(panel.querySelector('caption')).not.toBeNull();
    expect([...panel.querySelectorAll('th')].every(th => th.scope === 'col')).toBe(true);
  });
});
