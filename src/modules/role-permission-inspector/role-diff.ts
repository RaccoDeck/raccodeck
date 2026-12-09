import { createSvgIcon } from '../../core/icons/svg-icon';
import { t } from '../../ui/i18n';
import type { ResultProvenance } from '../../core/results/result-provenance';
import { PERMISSION_LEVEL_RANK, observePermissionLevel, type KnownPermissionLevel, type ObservedPermissionLevel } from '../../core/results/permission-level';
let roleDiffSequence = 0;

export type NetSuiteAccessLevel = KnownPermissionLevel;
export type ObservedAccessLevel = ObservedPermissionLevel;

export const ACCESS_LEVEL_WEIGHT = PERMISSION_LEVEL_RANK;

export interface RolePermissionEntry {
  category: 'Transactions' | 'Reports' | 'Lists' | 'Setup' | 'Custom Records';
  permission: string;
  level: NetSuiteAccessLevel;
}

export interface StandardRoleDefinition {
  id: string;
  name: string;
  description: string;
  permissions: RolePermissionEntry[];
}

export interface PermissionDiffItem {
  category: RolePermissionEntry['category'];
  permission: string;
  roleALevel: ObservedAccessLevel;
  roleBLevel: ObservedAccessLevel;
  diffType: 'identical' | 'elevated' | 'restricted' | 'unknown';
}

export const STANDARD_NETSUITE_ROLES: StandardRoleDefinition[] = [
  {
    id: 'administrator',
    name: 'Administrator',
    description: 'Illustrative fixed profile; not read from the current account.',
    permissions: [
      { category: 'Transactions', permission: 'Sales Order', level: 'Full' },
      { category: 'Transactions', permission: 'Invoice', level: 'Full' },
      { category: 'Transactions', permission: 'Purchase Order', level: 'Full' },
      { category: 'Transactions', permission: 'Journal Entry', level: 'Full' },
      { category: 'Transactions', permission: 'Make Journal Entries', level: 'Full' },
      { category: 'Transactions', permission: 'Item Fulfillment', level: 'Full' },
      { category: 'Lists', permission: 'Customers', level: 'Full' },
      { category: 'Lists', permission: 'Vendors', level: 'Full' },
      { category: 'Lists', permission: 'Items', level: 'Full' },
      { category: 'Lists', permission: 'Employees', level: 'Full' },
      { category: 'Reports', permission: 'Financial Statements', level: 'Full' },
      { category: 'Reports', permission: 'A/R Reports', level: 'Full' },
      { category: 'Reports', permission: 'SuiteAnalytics Workbooks', level: 'Full' },
      { category: 'Setup', permission: 'Company Information', level: 'Full' },
      { category: 'Setup', permission: 'Manage Roles', level: 'Full' },
      { category: 'Setup', permission: 'SuiteScript', level: 'Full' },
      { category: 'Setup', permission: 'Workflows', level: 'Full' },
      { category: 'Custom Records', permission: 'Custom Record Types', level: 'Full' },
    ],
  },
  {
    id: 'accountant',
    name: 'Accountant / Controller',
    description: 'Illustrative fixed profile; not read from the current account.',
    permissions: [
      { category: 'Transactions', permission: 'Sales Order', level: 'View' },
      { category: 'Transactions', permission: 'Invoice', level: 'Full' },
      { category: 'Transactions', permission: 'Purchase Order', level: 'Edit' },
      { category: 'Transactions', permission: 'Journal Entry', level: 'Full' },
      { category: 'Transactions', permission: 'Make Journal Entries', level: 'Full' },
      { category: 'Transactions', permission: 'Item Fulfillment', level: 'View' },
      { category: 'Lists', permission: 'Customers', level: 'Edit' },
      { category: 'Lists', permission: 'Vendors', level: 'Edit' },
      { category: 'Lists', permission: 'Items', level: 'View' },
      { category: 'Lists', permission: 'Employees', level: 'View' },
      { category: 'Reports', permission: 'Financial Statements', level: 'Full' },
      { category: 'Reports', permission: 'A/R Reports', level: 'Full' },
      { category: 'Reports', permission: 'SuiteAnalytics Workbooks', level: 'Edit' },
      { category: 'Setup', permission: 'Company Information', level: 'View' },
      { category: 'Setup', permission: 'Manage Roles', level: 'None' },
      { category: 'Setup', permission: 'SuiteScript', level: 'None' },
      { category: 'Setup', permission: 'Workflows', level: 'None' },
      { category: 'Custom Records', permission: 'Custom Record Types', level: 'View' },
    ],
  },
  {
    id: 'sales_rep',
    name: 'Sales Representative',
    description: 'Illustrative fixed profile; not read from the current account.',
    permissions: [
      { category: 'Transactions', permission: 'Sales Order', level: 'Edit' },
      { category: 'Transactions', permission: 'Invoice', level: 'View' },
      { category: 'Transactions', permission: 'Purchase Order', level: 'None' },
      { category: 'Transactions', permission: 'Journal Entry', level: 'None' },
      { category: 'Transactions', permission: 'Make Journal Entries', level: 'None' },
      { category: 'Transactions', permission: 'Item Fulfillment', level: 'View' },
      { category: 'Lists', permission: 'Customers', level: 'Edit' },
      { category: 'Lists', permission: 'Vendors', level: 'None' },
      { category: 'Lists', permission: 'Items', level: 'View' },
      { category: 'Lists', permission: 'Employees', level: 'None' },
      { category: 'Reports', permission: 'Financial Statements', level: 'None' },
      { category: 'Reports', permission: 'A/R Reports', level: 'View' },
      { category: 'Reports', permission: 'SuiteAnalytics Workbooks', level: 'View' },
      { category: 'Setup', permission: 'Company Information', level: 'None' },
      { category: 'Setup', permission: 'Manage Roles', level: 'None' },
      { category: 'Setup', permission: 'SuiteScript', level: 'None' },
      { category: 'Setup', permission: 'Workflows', level: 'None' },
      { category: 'Custom Records', permission: 'Custom Record Types', level: 'None' },
    ],
  },
  {
    id: 'warehouse_manager',
    name: 'Warehouse Manager',
    description: 'Illustrative fixed profile; not read from the current account.',
    permissions: [
      { category: 'Transactions', permission: 'Sales Order', level: 'View' },
      { category: 'Transactions', permission: 'Invoice', level: 'None' },
      { category: 'Transactions', permission: 'Purchase Order', level: 'View' },
      { category: 'Transactions', permission: 'Journal Entry', level: 'None' },
      { category: 'Transactions', permission: 'Make Journal Entries', level: 'None' },
      { category: 'Transactions', permission: 'Item Fulfillment', level: 'Full' },
      { category: 'Lists', permission: 'Customers', level: 'View' },
      { category: 'Lists', permission: 'Vendors', level: 'View' },
      { category: 'Lists', permission: 'Items', level: 'Full' },
      { category: 'Lists', permission: 'Employees', level: 'None' },
      { category: 'Reports', permission: 'Financial Statements', level: 'None' },
      { category: 'Reports', permission: 'A/R Reports', level: 'None' },
      { category: 'Reports', permission: 'SuiteAnalytics Workbooks', level: 'View' },
      { category: 'Setup', permission: 'Company Information', level: 'None' },
      { category: 'Setup', permission: 'Manage Roles', level: 'None' },
      { category: 'Setup', permission: 'SuiteScript', level: 'None' },
      { category: 'Setup', permission: 'Workflows', level: 'None' },
      { category: 'Custom Records', permission: 'Custom Record Types', level: 'None' },
    ],
  },
  {
    id: 'employee_center',
    name: 'Employee Center',
    description: 'Illustrative fixed profile; not read from the current account.',
    permissions: [
      { category: 'Transactions', permission: 'Sales Order', level: 'None' },
      { category: 'Transactions', permission: 'Invoice', level: 'None' },
      { category: 'Transactions', permission: 'Purchase Order', level: 'Create' },
      { category: 'Transactions', permission: 'Journal Entry', level: 'None' },
      { category: 'Transactions', permission: 'Make Journal Entries', level: 'None' },
      { category: 'Transactions', permission: 'Item Fulfillment', level: 'None' },
      { category: 'Lists', permission: 'Customers', level: 'None' },
      { category: 'Lists', permission: 'Vendors', level: 'None' },
      { category: 'Lists', permission: 'Items', level: 'View' },
      { category: 'Lists', permission: 'Employees', level: 'View' },
      { category: 'Reports', permission: 'Financial Statements', level: 'None' },
      { category: 'Reports', permission: 'A/R Reports', level: 'None' },
      { category: 'Reports', permission: 'SuiteAnalytics Workbooks', level: 'None' },
      { category: 'Setup', permission: 'Company Information', level: 'None' },
      { category: 'Setup', permission: 'Manage Roles', level: 'None' },
      { category: 'Setup', permission: 'SuiteScript', level: 'None' },
      { category: 'Setup', permission: 'Workflows', level: 'None' },
      { category: 'Custom Records', permission: 'Custom Record Types', level: 'None' },
    ],
  },
];

/**
 * Compare permissions between two role definitions and classify differentials.
 */
export function compareRolePermissions(
  roleA: StandardRoleDefinition,
  roleB: StandardRoleDefinition,
): PermissionDiffItem[] {
  const mapA = new Map<string, RolePermissionEntry>();
  for (const p of roleA.permissions) {
    mapA.set(`${p.category}::${p.permission}`, p);
  }

  const mapB = new Map<string, RolePermissionEntry>();
  for (const p of roleB.permissions) {
    mapB.set(`${p.category}::${p.permission}`, p);
  }

  const allKeys = Array.from(new Set([...mapA.keys(), ...mapB.keys()])).sort();
  const diffs: PermissionDiffItem[] = [];

  for (const key of allKeys) {
    const entryA = mapA.get(key);
    const entryB = mapB.get(key);
    const { category, permission } = (entryA ?? entryB)!;
    const levelA = observePermissionLevel(entryA?.level), levelB = observePermissionLevel(entryB?.level);

    let diffType: PermissionDiffItem['diffType'] = 'identical';
    if (levelA === 'Unknown' || levelB === 'Unknown') {
      diffType = 'unknown';
    } else if (ACCESS_LEVEL_WEIGHT[levelB] > ACCESS_LEVEL_WEIGHT[levelA]) {
      diffType = 'elevated';
    } else if (ACCESS_LEVEL_WEIGHT[levelB] < ACCESS_LEVEL_WEIGHT[levelA]) {
      diffType = 'restricted';
    }

    diffs.push({
      category,
      permission,
      roleALevel: levelA,
      roleBLevel: levelB,
      diffType,
    });
  }

  return diffs;
}

/**
 * Render the side-by-side Role Permission Diff UI component.
 */
export function renderRolePermissionDiffComponent(
  doc: Document,
  initialRoleAId = 'sales_rep',
  initialRoleBId = 'accountant',
): HTMLElement {
  const container = doc.createElement('div');
  container.className = 'nsp-role-diff-container';
  const provenance: ResultProvenance = { source: 'illustrative-role-profiles', asOf: 'not-observed', state: 'estimated',
    reason: 'Fixed examples, not current account roles or effective permissions.' };
  container.dataset.resultSource = provenance.source;
  container.dataset.resultState = provenance.state;
  container.dataset.resultAsOf = provenance.asOf;
  container.style.cssText = `
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 14px;
    background: var(--nsp-rds-surface-base, #ffffff);
    border: 1px solid var(--nsp-rds-border-enabled, #e2e8f0);
    border-radius: 6px;
    font-family: var(--nsp-rds-font-primary, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);
    font-size: 13px;
  `;
  const notice = doc.createElement('p');
  notice.textContent = t('roleInspectorExampleNotice', 'These fixed role profiles are illustrative examples. Account roles, custom roles and effective permissions are not loaded. This is not an access or compliance audit.');
  container.append(notice);
  const prefix = `nsp-role-examples-${++roleDiffSequence}`;

  // Controls Row (Role A Selector, Role B Selector, Diff-only Toggle, Search)
  const controlsRow = doc.createElement('div');
  controlsRow.style.cssText = 'display: flex; gap: 12px; flex-wrap: wrap; align-items: flex-end;';

  // Role A Select
  const roleAWrap = doc.createElement('div');
  roleAWrap.style.cssText = 'display: flex; flex-direction: column; gap: 4px;';
  const roleALabel = doc.createElement('label');
  roleALabel.style.cssText = 'font-size: 11px; font-weight: 600; color: var(--nsp-rds-text-secondary, #475569);';
  roleALabel.textContent = t('roleInspectorBaseExample', 'Base example (A):');
  const roleASelect = doc.createElement('select');
  roleASelect.className = 'nsp-role-diff-select-a';
  roleASelect.id = `${prefix}-a`; roleALabel.htmlFor = roleASelect.id;
  roleASelect.style.cssText = 'padding: 6px 10px; font-size: 12px; border: 1px solid var(--nsp-rds-border-enabled, #cbd5e1); border-radius: 4px; background: var(--nsp-rds-surface-base, #ffffff);';

  // Role B Select
  const roleBWrap = doc.createElement('div');
  roleBWrap.style.cssText = 'display: flex; flex-direction: column; gap: 4px;';
  const roleBLabel = doc.createElement('label');
  roleBLabel.style.cssText = 'font-size: 11px; font-weight: 600; color: var(--nsp-rds-text-secondary, #475569);';
  roleBLabel.textContent = t('roleDiffComparisonLabel', 'Role B (comparison example):');
  const roleBSelect = doc.createElement('select');
  roleBSelect.className = 'nsp-role-diff-select-b';
  roleBSelect.id = `${prefix}-b`; roleBLabel.htmlFor = roleBSelect.id;
  roleBSelect.style.cssText = 'padding: 6px 10px; font-size: 12px; border: 1px solid var(--nsp-rds-border-enabled, #cbd5e1); border-radius: 4px; background: var(--nsp-rds-surface-base, #ffffff);';

  STANDARD_NETSUITE_ROLES.forEach((r) => {
    const optA = doc.createElement('option');
    optA.value = r.id;
    optA.textContent = `${r.name} (${t('roleDiffIllustrativeLabel', 'illustrative')})`;
    if (r.id === initialRoleAId) optA.selected = true;
    roleASelect.append(optA);

    const optB = doc.createElement('option');
    optB.value = r.id;
    optB.textContent = `${r.name} (${t('roleDiffIllustrativeLabel', 'illustrative')})`;
    if (r.id === initialRoleBId) optB.selected = true;
    roleBSelect.append(optB);
  });

  roleASelect.value = initialRoleAId;
  roleBSelect.value = initialRoleBId;

  roleAWrap.append(roleALabel, roleASelect);
  roleBWrap.append(roleBLabel, roleBSelect);

  // Search Filter
  const searchWrap = doc.createElement('div');
  searchWrap.style.cssText = 'display: flex; flex-direction: column; gap: 4px; flex-grow: 1;';
  const searchLabel = doc.createElement('label');
  searchLabel.style.cssText = 'font-size: 11px; font-weight: 600; color: var(--nsp-rds-text-secondary, #475569);';
  searchLabel.textContent = t('roleInspectorFilter', 'Filter permission:');
  const searchInput = doc.createElement('input');
  searchInput.type = 'text';
  searchInput.className = 'nsp-role-diff-search';
  searchInput.id = `${prefix}-search`; searchLabel.htmlFor = searchInput.id;
  searchInput.placeholder = t('roleInspectorSearch', 'Search by name or category...');
  searchInput.style.cssText = 'padding: 6px 10px; font-size: 12px; border: 1px solid var(--nsp-rds-border-enabled, #cbd5e1); border-radius: 4px;';
  searchWrap.append(searchLabel, searchInput);
  for (const control of [roleASelect, roleBSelect, searchInput]) {
    control.style.background = 'var(--nsp-rds-surface-base, #ffffff)';
    control.style.color = 'var(--nsp-rds-text-primary, #161513)';
  }

  // Diff Only Toggle
  const toggleWrap = doc.createElement('label');
  toggleWrap.style.cssText = 'display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; cursor: pointer; padding-bottom: 6px;';
  const diffOnlyCheckbox = doc.createElement('input');
  diffOnlyCheckbox.type = 'checkbox';
  diffOnlyCheckbox.className = 'nsp-role-diff-only-toggle';
  diffOnlyCheckbox.checked = true;
  toggleWrap.append(diffOnlyCheckbox, doc.createTextNode(t('roleInspectorOnlyDifferences', 'Show differences and unknowns only')));

  controlsRow.append(roleAWrap, roleBWrap, searchWrap, toggleWrap);
  container.append(controlsRow);

  // Stats / Metrics Bar
  const metricsBar = doc.createElement('div');
  metricsBar.setAttribute('role', 'status');
  metricsBar.setAttribute('aria-live', 'polite');
  metricsBar.setAttribute('aria-atomic', 'true');
  metricsBar.style.cssText = 'display: flex; gap: 8px; flex-wrap: wrap; margin-top: 4px;';
  container.append(metricsBar);

  // Table Container
  const tableContainer = doc.createElement('div');
  tableContainer.style.cssText = 'overflow-x: auto; border: 1px solid var(--nsp-rds-border-enabled, #e2e8f0); border-radius: 6px; margin-top: 4px;';
  container.append(tableContainer);

  function getAccessPill(level: ObservedAccessLevel): HTMLElement {
    const pill = doc.createElement('span');
    pill.style.cssText = 'display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 600;';
    switch (level) {
      case 'Full':
        pill.style.background = 'var(--nsp-rds-surface-info, #f6fafc)';
        pill.style.color = 'var(--nsp-rds-text-info, #00688c)';
        break;
      case 'Edit':
        pill.style.background = 'var(--nsp-rds-surface-info, #f6fafc)';
        pill.style.color = 'var(--nsp-rds-text-info, #00688c)';
        break;
      case 'Create':
        pill.style.background = 'var(--nsp-rds-surface-info, #f6fafc)';
        pill.style.color = 'var(--nsp-rds-text-info, #00688c)';
        break;
      case 'View':
        pill.style.background = 'var(--nsp-rds-surface-subtle, #f5f4f2)';
        pill.style.color = 'var(--nsp-rds-text-primary, #161513)';
        break;
      case 'None':
      default:
        pill.style.background = 'var(--nsp-rds-surface-subtle, #f5f4f2)';
        pill.style.color = 'var(--nsp-rds-text-secondary, #64748b)';
        pill.style.border = '1px solid var(--nsp-rds-border-enabled, #e2e8f0)';
        break;
    }
    pill.textContent = level === 'Unknown' ? t('roleInspectorUnknown', 'Unknown') : t(`roleInspectorLevel${level}`, level);
    return pill;
  }

  function getDeltaBadge(diffType: PermissionDiffItem['diffType']): HTMLElement {
    const badge = doc.createElement('span');
    badge.style.cssText = 'display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 600;';
    if (diffType === 'elevated') {
      badge.style.background = 'var(--nsp-rds-surface-success, #f4fceb)';
      badge.style.color = 'var(--nsp-rds-text-success, #436b1d)';
      badge.append(createSvgIcon(doc, 'check', { size: 12 }), doc.createTextNode(t('roleInspectorElevated', 'Higher in example B')));
    } else if (diffType === 'restricted') {
      badge.style.background = 'var(--nsp-rds-surface-warning, #fff8e6)';
      badge.style.color = 'var(--nsp-rds-text-warning, #8f520a)';
      badge.append(createSvgIcon(doc, 'warning', { size: 12 }), doc.createTextNode(t('roleInspectorRestricted', 'Lower in example B')));
    } else {
      badge.style.background = 'var(--nsp-rds-surface-subtle, #f5f4f2)';
      badge.style.color = 'var(--nsp-rds-text-secondary, #64748b)';
      badge.textContent = diffType === 'unknown' ? t('roleInspectorUnknown', 'Unknown') : t('roleInspectorIdentical', 'Identical examples');
    }
    return badge;
  }

  function renderTable() {
    const roleA = STANDARD_NETSUITE_ROLES.find((r) => r.id === roleASelect.value) ?? STANDARD_NETSUITE_ROLES[0];
    const roleB = STANDARD_NETSUITE_ROLES.find((r) => r.id === roleBSelect.value) ?? STANDARD_NETSUITE_ROLES[1];

    const diffs = compareRolePermissions(roleA, roleB);
    const query = searchInput.value.toLowerCase().trim();
    const diffOnly = diffOnlyCheckbox.checked;

    const filtered = diffs.filter((item) => {
      if (diffOnly && item.diffType === 'identical') return false;
      if (query && !item.permission.toLowerCase().includes(query) && !item.category.toLowerCase().includes(query)) return false;
      return true;
    });

    // Update Metrics
    metricsBar.replaceChildren();
    const totalDiffs = diffs.filter((d) => d.diffType === 'elevated' || d.diffType === 'restricted').length;
    const unknown = diffs.filter(d => d.diffType === 'unknown').length;
    const elevated = diffs.filter((d) => d.diffType === 'elevated').length;
    const restricted = diffs.filter((d) => d.diffType === 'restricted').length;

    const mTotal = doc.createElement('span');
    mTotal.style.cssText = 'padding: 4px 10px; background: var(--nsp-rds-surface-subtle, #f8fafc); border: 1px solid var(--nsp-rds-border-enabled, #e2e8f0); border-radius: 4px; font-size: 11px; font-weight: 600; color: var(--nsp-rds-text-primary, #334155);';
    mTotal.textContent = `${t('roleInspectorKnownDifferences', 'Known example differences')}: ${totalDiffs} / ${diffs.length}; ${t('roleInspectorUnknown', 'Unknown')}: ${unknown}`;

    const mElev = doc.createElement('span');
    mElev.style.cssText = 'padding: 4px 10px; background: #dcfce7; border: 1px solid #bbf7d0; border-radius: 4px; font-size: 11px; font-weight: 600; color: #15803d;';
    mElev.textContent = `${t('roleInspectorElevated', 'Higher in example B')}: ${elevated}`;

    const mRestr = doc.createElement('span');
    mRestr.style.cssText = 'padding: 4px 10px; background: #fef3c7; border: 1px solid #fde68a; border-radius: 4px; font-size: 11px; font-weight: 600; color: #b45309;';
    mRestr.textContent = `${t('roleInspectorRestricted', 'Lower in example B')}: ${restricted}`;

    metricsBar.append(mTotal, mElev, mRestr);

    // Build Table
    const table = doc.createElement('table');
    table.style.cssText = 'width: 100%; border-collapse: collapse; text-align: left; font-size: 12px;';

    const caption = doc.createElement('caption');
    caption.textContent = t('roleDiffIllustrativeTitle', 'Illustrative role permission comparison');
    table.append(caption);
    const thead = doc.createElement('thead');
    thead.style.background = 'var(--nsp-rds-surface-subtle, #f5f4f2)';
    const headRow = doc.createElement('tr');
    for (const label of [t('roleInspectorCategory', 'Category'), t('roleInspectorPermission', 'Permission'), roleA.name, roleB.name, t('roleInspectorComparison', 'Example comparison')]) {
      const cell = doc.createElement('th'); cell.scope = 'col'; cell.style.padding = '8px 12px'; cell.textContent = label; headRow.append(cell);
    }
    thead.append(headRow);
    table.append(thead);

    const tbody = doc.createElement('tbody');
    if (filtered.length === 0) {
      const emptyRow = doc.createElement('tr');
      const empty = doc.createElement('td'); empty.colSpan = 5;
      empty.textContent = t('roleInspectorNoExampleMatch', 'No example permissions match the current filter.'); emptyRow.append(empty);
      tbody.append(emptyRow);
    } else {
      filtered.forEach((item, idx) => {
        const tr = doc.createElement('tr');
        tr.style.background = idx % 2 === 0 ? 'var(--nsp-rds-surface-base, #ffffff)' : 'var(--nsp-rds-surface-subtle, #f5f4f2)';
        tr.style.borderBottom = '1px solid var(--nsp-rds-border-enabled, #f1f5f9)';

        const tdCat = doc.createElement('td');
        tdCat.style.padding = '6px 12px';
        tdCat.style.fontWeight = '600';
        tdCat.style.color = 'var(--nsp-rds-text-secondary, #64748b)';
        tdCat.textContent = item.category;

        const tdPerm = doc.createElement('td');
        tdPerm.style.padding = '6px 12px';
        tdPerm.style.fontWeight = '600';
        tdPerm.style.color = 'var(--nsp-rds-text-primary, #161513)';
        tdPerm.textContent = item.permission;

        const tdA = doc.createElement('td');
        tdA.style.padding = '6px 12px';
        tdA.append(getAccessPill(item.roleALevel));

        const tdB = doc.createElement('td');
        tdB.style.padding = '6px 12px';
        tdB.append(getAccessPill(item.roleBLevel));

        const tdDiff = doc.createElement('td');
        tdDiff.style.padding = '6px 12px';
        tdDiff.append(getDeltaBadge(item.diffType));

        tr.append(tdCat, tdPerm, tdA, tdB, tdDiff);
        tbody.append(tr);
      });
    }
    table.append(tbody);
    tableContainer.replaceChildren(table);
  }

  roleASelect.addEventListener('change', renderTable);
  roleBSelect.addEventListener('change', renderTable);
  diffOnlyCheckbox.addEventListener('change', renderTable);
  searchInput.addEventListener('input', renderTable);

  renderTable();
  return container;
}
