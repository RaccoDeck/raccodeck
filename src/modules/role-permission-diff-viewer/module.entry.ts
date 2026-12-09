import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { t } from '../../ui/i18n';
import { createSvgIcon } from '../../core/icons/svg-icon';
import type { ResultProvenance } from '../../core/results/result-provenance';
import { PERMISSION_LEVEL_RANK, observePermissionLevel, type KnownPermissionLevel, type ObservedPermissionLevel } from '../../core/results/permission-level';

export type PermissionLevel = KnownPermissionLevel;
export type PermissionCategory = 'Transactions' | 'Reports' | 'Lists' | 'Setup' | 'Custom Records';

export interface PermissionDiffItem {
  category: PermissionCategory;
  levelA: ObservedPermissionLevel;
  levelB: ObservedPermissionLevel;
  name: string;
  status: 'identical' | 'different_level' | 'missing_in_b' | 'missing_in_a' | 'unknown';
}

export interface RoleDefinition {
  description?: string;
  id: string;
  name: string;
  permissions: Record<string, { category: PermissionCategory; level: PermissionLevel }>;
}

export const LEVEL_RANK = PERMISSION_LEVEL_RANK;

export const STANDARD_ROLES: RoleDefinition[] = [
  {
    id: 'administrator',
    name: 'Administrator',
    description: 'Illustrative fixed permission profile; not read from the current account',
    permissions: {
      'Sales Orders': { category: 'Transactions', level: 'Full' },
      'Invoices': { category: 'Transactions', level: 'Full' },
      'Purchase Orders': { category: 'Transactions', level: 'Full' },
      'Vendor Bills': { category: 'Transactions', level: 'Full' },
      'Customer Payments': { category: 'Transactions', level: 'Full' },
      'Journal Entries': { category: 'Transactions', level: 'Full' },
      'Customers': { category: 'Lists', level: 'Full' },
      'Vendors': { category: 'Lists', level: 'Full' },
      'Items': { category: 'Lists', level: 'Full' },
      'Accounts': { category: 'Lists', level: 'Full' },
      'Financial Statements': { category: 'Reports', level: 'Full' },
      'A/R Aging': { category: 'Reports', level: 'Full' },
      'A/P Aging': { category: 'Reports', level: 'Full' },
      'Saved Searches': { category: 'Reports', level: 'Full' },
      'Company Information': { category: 'Setup', level: 'Full' },
      'Accounting Preferences': { category: 'Setup', level: 'Full' },
      'SuiteScript': { category: 'Setup', level: 'Full' },
      'Custom Fields': { category: 'Setup', level: 'Full' },
      'Custom Records': { category: 'Custom Records', level: 'Full' },
    },
  },
  {
    id: 'accountant',
    name: 'Accountant',
    description: 'Illustrative fixed permission profile; not read from the current account',
    permissions: {
      'Sales Orders': { category: 'Transactions', level: 'View' },
      'Invoices': { category: 'Transactions', level: 'Edit' },
      'Purchase Orders': { category: 'Transactions', level: 'View' },
      'Vendor Bills': { category: 'Transactions', level: 'Edit' },
      'Customer Payments': { category: 'Transactions', level: 'Edit' },
      'Journal Entries': { category: 'Transactions', level: 'Edit' },
      'Customers': { category: 'Lists', level: 'View' },
      'Vendors': { category: 'Lists', level: 'View' },
      'Items': { category: 'Lists', level: 'View' },
      'Accounts': { category: 'Lists', level: 'Edit' },
      'Financial Statements': { category: 'Reports', level: 'View' },
      'A/R Aging': { category: 'Reports', level: 'View' },
      'A/P Aging': { category: 'Reports', level: 'View' },
      'Saved Searches': { category: 'Reports', level: 'Edit' },
      'Company Information': { category: 'Setup', level: 'View' },
      'Accounting Preferences': { category: 'Setup', level: 'None' },
      'SuiteScript': { category: 'Setup', level: 'None' },
      'Custom Fields': { category: 'Setup', level: 'None' },
      'Custom Records': { category: 'Custom Records', level: 'View' },
    },
  },
  {
    id: 'sales-rep',
    name: 'Sales Representative',
    description: 'Illustrative fixed permission profile; not read from the current account',
    permissions: {
      'Sales Orders': { category: 'Transactions', level: 'Create' },
      'Invoices': { category: 'Transactions', level: 'View' },
      'Purchase Orders': { category: 'Transactions', level: 'None' },
      'Vendor Bills': { category: 'Transactions', level: 'None' },
      'Customer Payments': { category: 'Transactions', level: 'None' },
      'Journal Entries': { category: 'Transactions', level: 'None' },
      'Customers': { category: 'Lists', level: 'Edit' },
      'Vendors': { category: 'Lists', level: 'None' },
      'Items': { category: 'Lists', level: 'View' },
      'Accounts': { category: 'Lists', level: 'None' },
      'Financial Statements': { category: 'Reports', level: 'None' },
      'A/R Aging': { category: 'Reports', level: 'None' },
      'A/P Aging': { category: 'Reports', level: 'None' },
      'Saved Searches': { category: 'Reports', level: 'View' },
      'Company Information': { category: 'Setup', level: 'None' },
      'Accounting Preferences': { category: 'Setup', level: 'None' },
      'SuiteScript': { category: 'Setup', level: 'None' },
      'Custom Fields': { category: 'Setup', level: 'None' },
      'Custom Records': { category: 'Custom Records', level: 'None' },
    },
  },
];

export function computeRoleDiff(roleA: RoleDefinition, roleB: RoleDefinition): PermissionDiffItem[] {
  const allKeys = new Set([...Object.keys(roleA.permissions), ...Object.keys(roleB.permissions)]);
  const diffs: PermissionDiffItem[] = [];

  for (const permName of allKeys) {
    const itemA = roleA.permissions[permName];
    const itemB = roleB.permissions[permName];

    const category = itemA?.category || itemB?.category || 'Transactions';
    const levelA = observePermissionLevel(itemA?.level);
    const levelB = observePermissionLevel(itemB?.level);

    let status: PermissionDiffItem['status'] = 'identical';
    if (!itemB) {
      status = 'missing_in_b';
    } else if (!itemA) {
      status = 'missing_in_a';
    } else if (levelA === 'Unknown' || levelB === 'Unknown') {
      status = 'unknown';
    } else if (levelA === levelB) {
      status = 'identical';
    } else {
      status = 'different_level';
    }

    diffs.push({
      category,
      name: permName,
      levelA,
      levelB,
      status,
    });
  }

  // Sort by category then name
  diffs.sort((a, b) => {
    if (a.category !== b.category) return a.category.localeCompare(b.category);
    return a.name.localeCompare(b.name);
  });

  return diffs;
}

export const entry: FeatureEntry = {
  renderPanel(container: HTMLElement, context: FeatureContext, helpers: FeaturePanelHelpers) {
    container.innerHTML = '';
    const ownerDocument = container.ownerDocument;
    const ownerWindow = ownerDocument.defaultView ?? window;

    let roleA = STANDARD_ROLES[0]; // Administrator
    let roleB = STANDARD_ROLES[1]; // Accountant
    let onlyDiffs = true;
    let searchQuery = '';

    const wrapper = ownerDocument.createElement('div');
    const provenance: ResultProvenance = { source: 'illustrative-role-profiles', asOf: 'not-observed', state: 'estimated', reason: 'Fixed examples; no account snapshot or observation date.' };
    wrapper.className = 'nsp-role-diff-panel';
    wrapper.setAttribute('data-testid', 'role-permission-diff-panel');
    wrapper.setAttribute('data-result-source', provenance.source);
    wrapper.setAttribute('data-result-state', provenance.state);
    wrapper.setAttribute('data-result-as-of', provenance.asOf);
    wrapper.style.cssText = 'display: flex; flex-direction: column; gap: 12px; font-family: sans-serif; font-size: 13px; color: #1e293b; max-height: 80vh; overflow-y: auto;';

    // Header
    const header = ownerDocument.createElement('div');
    header.style.cssText = 'display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e2e8f0; padding-bottom: 8px;';
    const heading = ownerDocument.createElement('div');
    heading.style.cssText = 'font-weight: 700; font-size: 15px; display: flex; align-items: center; gap: 6px;';
    heading.append(createSvgIcon(ownerDocument, 'settings'), ownerDocument.createTextNode(t('roleDiffIllustrativeTitle', 'Illustrative role permission comparison')));
    header.append(heading);
    wrapper.appendChild(header);
    const notice = ownerDocument.createElement('p');
    notice.setAttribute('data-testid', 'role-diff-source-notice');
    notice.style.cssText = 'margin: 0; color: #475569;';
    notice.textContent = t('roleDiffIllustrativeNotice', 'These three fixed example profiles are illustrative. Current account roles and custom roles are not loaded; this comparison is not an access or compliance audit.');
    wrapper.append(notice);
    const illustrativeRoleName = (role: RoleDefinition) => `${role.name} (${t('roleDiffIllustrativeLabel', 'illustrative')})`;

    // Role Selectors Row
    const selectorBox = ownerDocument.createElement('div');
    selectorBox.style.cssText = 'display: grid; grid-template-columns: 1fr 1fr; gap: 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px;';

    // Role A
    const colA = ownerDocument.createElement('div');
    colA.innerHTML = '<label style="font-weight: 600; font-size: 12px; display: block; margin-bottom: 4px;">Role A (Base Reference):</label>';
    const selectA = ownerDocument.createElement('select');
    selectA.setAttribute('data-testid', 'role-diff-select-a');
    selectA.style.cssText = 'width: 100%; padding: 4px 6px; font-size: 12px; border: 1px solid #cbd5e1; border-radius: 4px;';
    STANDARD_ROLES.forEach((r) => {
      const opt = ownerDocument.createElement('option');
      opt.value = r.id;
      opt.textContent = illustrativeRoleName(r);
      selectA.appendChild(opt);
    });
    selectA.value = roleA.id;
    colA.appendChild(selectA);
    selectorBox.appendChild(colA);

    // Role B
    const colB = ownerDocument.createElement('div');
    const labelB = ownerDocument.createElement('label');
    labelB.style.cssText = 'font-weight: 600; font-size: 12px; display: block; margin-bottom: 4px;';
    labelB.textContent = t('roleDiffComparisonLabel', 'Role B (comparison example):');
    colB.append(labelB);
    const selectB = ownerDocument.createElement('select');
    selectB.setAttribute('data-testid', 'role-diff-select-b');
    selectB.style.cssText = 'width: 100%; padding: 4px 6px; font-size: 12px; border: 1px solid #cbd5e1; border-radius: 4px;';
    STANDARD_ROLES.forEach((r) => {
      const opt = ownerDocument.createElement('option');
      opt.value = r.id;
      opt.textContent = illustrativeRoleName(r);
      selectB.appendChild(opt);
    });
    selectB.value = roleB.id;
    colB.appendChild(selectB);
    selectorBox.appendChild(colB);

    wrapper.appendChild(selectorBox);

    // Filters and Actions Row
    const filterRow = ownerDocument.createElement('div');
    filterRow.style.cssText = 'display: flex; gap: 10px; align-items: center; justify-content: space-between;';

    const searchInput = ownerDocument.createElement('input');
    searchInput.type = 'text';
    searchInput.placeholder = 'Search permission (e.g. Sales Orders, SuiteScript)...';
    searchInput.setAttribute('data-testid', 'role-diff-search-input');
    searchInput.style.cssText = 'flex: 1; padding: 4px 8px; font-size: 11px; border: 1px solid #cbd5e1; border-radius: 4px;';
    filterRow.appendChild(searchInput);

    const diffOnlyLabel = ownerDocument.createElement('label');
    diffOnlyLabel.style.cssText = 'display: flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap;';
    const diffOnlyCheck = ownerDocument.createElement('input');
    diffOnlyCheck.type = 'checkbox';
    diffOnlyCheck.checked = onlyDiffs;
    diffOnlyCheck.setAttribute('data-testid', 'role-diff-only-checkbox');
    diffOnlyLabel.appendChild(diffOnlyCheck);
    diffOnlyLabel.appendChild(ownerDocument.createTextNode('Show Only Differences'));
    filterRow.appendChild(diffOnlyLabel);

    const exportCsvBtn = ownerDocument.createElement('button');
    exportCsvBtn.type = 'button';
    exportCsvBtn.className = 'nsp-role-diff-btn is-primary';
    exportCsvBtn.setAttribute('data-testid', 'role-diff-export-csv');
    exportCsvBtn.style.cssText = 'padding: 4px 10px; font-size: 11px; font-weight: 600; cursor: pointer; border-radius: 4px; border: none; background: #2563eb; color: white; white-space: nowrap;';
    exportCsvBtn.append(createSvgIcon(ownerDocument, 'download'), ownerDocument.createTextNode(t('roleDiffIllustrativeExport', 'Export illustrative CSV')));
    filterRow.appendChild(exportCsvBtn);

    wrapper.appendChild(filterRow);

    // Metrics Box
    const metricsBox = ownerDocument.createElement('div');
    metricsBox.setAttribute('data-testid', 'role-diff-metrics');
    metricsBox.style.cssText = 'display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; font-size: 12px; text-align: center;';
    wrapper.appendChild(metricsBox);

    // Table Container
    const tableContainer = ownerDocument.createElement('div');
    tableContainer.style.cssText = 'border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; background: white;';

    const table = ownerDocument.createElement('table');
    table.setAttribute('data-testid', 'role-diff-table');
    table.style.cssText = 'width: 100%; border-collapse: collapse; font-size: 12px; text-align: left;';

    table.innerHTML = `
      <thead style="background: #f1f5f9; border-bottom: 1px solid #cbd5e1;">
        <tr>
          <th style="padding: 6px 8px; font-weight: 600; width: 120px;">Category</th>
          <th style="padding: 6px 8px; font-weight: 600;">Permission Name</th>
          <th style="padding: 6px 8px; font-weight: 600; width: 110px;">${roleA.name}</th>
          <th style="padding: 6px 8px; font-weight: 600; width: 110px;">${roleB.name}</th>
          <th style="padding: 6px 8px; font-weight: 600; width: 100px;">Status</th>
        </tr>
      </thead>
      <tbody></tbody>
    `;

    const tbody = table.querySelector('tbody')!;
    tableContainer.appendChild(table);
    wrapper.appendChild(tableContainer);

    function renderDiff() {
      const diffs = computeRoleDiff(roleA, roleB);

      // Update metrics
      const missingCount = diffs.filter((d) => d.status === 'missing_in_b' || d.status === 'missing_in_a').length;
      const diffLevelCount = diffs.filter((d) => d.status === 'different_level').length;
      const identicalCount = diffs.filter((d) => d.status === 'identical').length;

      metricsBox.innerHTML = `
        <div style="background: #fef2f2; border: 1px solid #fecdd3; border-radius: 4px; padding: 6px;"><strong style="color: #dc2626;">${missingCount} Missing</strong></div>
        <div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 4px; padding: 6px;"><strong style="color: #d97706;">${diffLevelCount} Level Mismatches</strong></div>
        <div style="background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 4px; padding: 6px;"><strong style="color: #059669;">${identicalCount} Identical</strong></div>
      `;

      tbody.innerHTML = '';
      const q = searchQuery.trim().toLowerCase();

      const filtered = diffs.filter((d) => {
        if (onlyDiffs && d.status === 'identical') return false;
        if (q && !d.name.toLowerCase().includes(q) && !d.category.toLowerCase().includes(q)) return false;
        return true;
      });

      if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="padding: 16px; text-align: center; color: #64748b;">No discrepancies found matching criteria.</td></tr>';
        return;
      }

      filtered.forEach((item) => {
        const tr = ownerDocument.createElement('tr');
        tr.setAttribute('data-testid', `role-diff-row-${item.name.replace(/\s+/g, '-').toLowerCase()}`);
        tr.style.cssText = 'border-bottom: 1px solid #f1f5f9;';

        const statusBadge =
          item.status === 'unknown' ? '<span>' + t('roleInspectorUnknown', 'Unknown') + '</span>' : item.status === 'identical'
            ? '<span style="color: #059669; font-weight: 600;">Match</span>'
            : item.status === 'missing_in_b'
              ? '<span style="color: #dc2626; font-weight: 600; background: #fef2f2; border: 1px solid #fecdd3; padding: 2px 4px; border-radius: 4px;">Missing in B</span>'
              : item.status === 'missing_in_a'
                ? '<span style="color: #dc2626; font-weight: 600;">Missing in A</span>'
                : '<span style="color: #d97706; font-weight: 600; background: #fffbeb; border: 1px solid #fde68a; padding: 2px 4px; border-radius: 4px;">Level Diff</span>';

        const levelBadgeA = `<span style="font-weight: 600; color: ${item.levelA === 'Full' ? '#059669' : item.levelA === 'None' ? '#dc2626' : '#2563eb'};">${item.levelA}</span>`;
        const levelBadgeB = `<span style="font-weight: 600; color: ${item.levelB === 'Full' ? '#059669' : item.levelB === 'None' ? '#dc2626' : '#2563eb'};">${item.levelB}</span>`;

        tr.innerHTML = `
          <td style="padding: 6px 8px; color: #64748b; font-size: 11px;">${item.category}</td>
          <td style="padding: 6px 8px; font-weight: 500;">${item.name}</td>
          <td style="padding: 6px 8px;">${levelBadgeA}</td>
          <td style="padding: 6px 8px;">${levelBadgeB}</td>
          <td style="padding: 6px 8px;">${statusBadge}</td>
        `;
        tbody.appendChild(tr);
      });
    }

    selectA.onchange = () => {
      roleA = STANDARD_ROLES.find((r) => r.id === selectA.value) || STANDARD_ROLES[0];
      table.querySelector('thead tr')!.children[2].textContent = illustrativeRoleName(roleA);
      renderDiff();
    };

    selectB.onchange = () => {
      roleB = STANDARD_ROLES.find((r) => r.id === selectB.value) || STANDARD_ROLES[1];
      table.querySelector('thead tr')!.children[3].textContent = illustrativeRoleName(roleB);
      renderDiff();
    };

    searchInput.oninput = () => {
      searchQuery = searchInput.value;
      renderDiff();
    };

    diffOnlyCheck.onchange = () => {
      onlyDiffs = diffOnlyCheck.checked;
      renderDiff();
    };

    exportCsvBtn.onclick = () => {
      const diffs = computeRoleDiff(roleA, roleB);
      const headers = ['Category', 'Permission Name', illustrativeRoleName(roleA), illustrativeRoleName(roleB), 'Status'];
      const rows = diffs.map((d) => [
        `"${d.category}"`,
        `"${d.name.replace(/"/g, '""')}"`,
        `"${d.levelA}"`,
        `"${d.levelB}"`,
        `"${d.status}"`,
      ]);
      const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      const blob = new ownerWindow.Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = ownerWindow.URL.createObjectURL(blob);
      const a = ownerDocument.createElement('a');
      a.href = url;
      a.download = `netsuite_role_diff_${roleA.id}_vs_${roleB.id}.csv`;
      a.click();
      ownerWindow.URL.revokeObjectURL(url);
      helpers.setStatus({ iconKey: 'check', text: `${t('roleDiffIllustrativeExported', 'Exported illustrative comparison')} (${diffs.length})`, tone: 'success' });
    };

    table.querySelector('thead tr')!.children[2].textContent = illustrativeRoleName(roleA);
    table.querySelector('thead tr')!.children[3].textContent = illustrativeRoleName(roleB);
    renderDiff();
    container.appendChild(wrapper);
  },
};

export default entry;
