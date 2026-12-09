import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { detectNetSuiteBusinessRoute } from '../../core/netsuite/detector';
import { detectNetSuiteEnvironment, extractAccountId } from '../../core/netsuite/detector';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { appendCopyButton, appendMetric } from '../../core/ui-kit/content';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { renderRolePermissionDiffComponent } from './role-diff';
import { t } from '../../ui/i18n';
import type { ResultProvenance } from '../../core/results/result-provenance';
import { findNativeEditButton } from '../../core/netsuite/record-edit-and-save';

export interface ContextualPermissionAssessment {
  activeRole: string;
  environment: string;
  accountId?: string;
  pageType: string;
  recordType?: string;
  recordId?: string;
  variant: string;
  canView: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canCreate: boolean;
  canTransform: boolean;
  /** Legacy can* fields are observations of controls, never verified rights. */
  assessedLevel: 'Unknown (not verified)';
  provenance: ResultProvenance;
  editableFieldCount: number;
  readOnlyFieldCount: number;
  detectedActions: string[];
  customActions: string[];
}

export function inferRecordType(urlLike: string): string | undefined {
  try {
    const parsed = new URL(urlLike);
    const customRectype = parsed.searchParams.get('rectype');
    if (customRectype) return customRectype;

    const nextMatch = parsed.pathname.toLowerCase().match(/^\/next\/([a-z][a-z0-9-]*)\//);
    if (nextMatch && nextMatch[1] !== 'home' && nextMatch[1] !== 'profile') {
      return nextMatch[1];
    }

    const leaf = parsed.pathname.split('/').pop()?.toLowerCase();
    if (leaf?.endsWith('.nl')) {
      const base = leaf.slice(0, -3);
      if (base === 'card' || base.includes('search')) return undefined;
      const aliases: Record<string, string> = {
        custjob: 'customer',
        salesord: 'salesorder',
        purchord: 'purchaseorder',
        vendbill: 'vendorbill',
        item: 'item',
        invoice: 'invoice',
        cashsale: 'cashsale',
        estimate: 'estimate',
        opprtnty: 'opportunity',
      };
      return aliases[base] ?? base;
    }
  } catch {
    // fallback
  }
  return undefined;
}

export function detectActiveRole(doc: Document = document): string {
  const selectors = [
    '#spn_cRR_d1',
    '[data-role-name]',
    '[data-ns-role]',
    '.ns-role',
    '[aria-label*="role" i]',
    'span.uir-role-name',
  ];
  for (const selector of selectors) {
    const el = doc.querySelector<HTMLElement>(selector);
    const text = (el?.getAttribute('data-role-name') ?? el?.getAttribute('data-ns-role') ?? el?.textContent ?? '').trim();
    if (text && text.length > 1 && text.length < 80) return text;
  }
  return 'Unknown';
}

export function assessContextualPermissions(
  doc: Document = document,
  pageUrl: string = location.href,
): ContextualPermissionAssessment {
  const route = detectNetSuiteBusinessRoute(pageUrl);
  const activeRole = detectActiveRole(doc);
  const hostname = new URL(pageUrl).hostname;
  const environment = detectNetSuiteEnvironment(hostname);
  const accountId = extractAccountId(hostname);
  const recordType = route.recordType ?? inferRecordType(pageUrl);

  const detectedActions: string[] = [];

  // Detect Edit capability
  const hasEdit = Boolean(findNativeEditButton(doc));
  if (hasEdit) detectedActions.push('Edit');

  // Detect Delete capability
  const deleteSelectors = '#delete, #btn_delete, [data-action="delete" i], input[value="Delete" i]';
  const hasDelete = Boolean(doc.querySelector(deleteSelectors));
  if (hasDelete) detectedActions.push('Delete');

  // Detect Create / Copy capability
  const createSelectors = '#copy, #makecopy, #new, [data-action="copy" i], input[value="Make Copy" i], input[value="New" i]';
  const hasCreate = Boolean(doc.querySelector(createSelectors));
  if (hasCreate) detectedActions.push('Create / Copy');

  // Detect Transform capability (Fulfill, Invoice, Payment, etc.)
  const transformSelectors = '#fulfill, #invoice, #bill, #payment, #credit, input[value="Fulfill" i], input[value="Invoice" i]';
  const hasTransform = Boolean(doc.querySelector(transformSelectors));
  if (hasTransform) detectedActions.push('Transform');

  const canView = Boolean(doc.body?.childElementCount);
  if (canView) detectedActions.unshift('View');

  // Controls and routes cannot establish effective account permissions.
  const assessedLevel = 'Unknown (not verified)' as const;

  // Count fields
  const inputs = Array.from(doc.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input:not([type="hidden"]), select, textarea'));
  let editableCount = 0;
  let readOnlyCount = 0;

  for (const input of inputs) {
    const isReadOnly = ('readOnly' in input && Boolean((input as HTMLInputElement | HTMLTextAreaElement).readOnly)) || input.getAttribute('aria-readonly') === 'true';
    if (input.disabled || isReadOnly || input.getAttribute('aria-disabled') === 'true') {
      readOnlyCount++;
    } else {
      editableCount++;
    }
  }

  // Detect Custom script / workflow actions
  const customActionElements = Array.from(doc.querySelectorAll<HTMLElement>(
    'button[id^="custpage_" i], input[id^="custpage_" i], .uir-custom-button, [data-custom-action]'
  ));
  const customActions: string[] = [];
  for (const el of customActionElements) {
    const label = ((el as HTMLInputElement).value || el.textContent || '').trim();
    if (label && !customActions.includes(label)) {
      customActions.push(label);
    }
  }

  return {
    activeRole,
    environment,
    accountId,
    pageType: route.pageType,
    recordType,
    recordId: route.recordId,
    variant: route.variant,
    canView,
    canEdit: hasEdit,
    canDelete: hasDelete,
    canCreate: hasCreate,
    canTransform: hasTransform,
    assessedLevel,
    provenance: { source: 'native-ui-controls', asOf: new Date().toISOString(), state: 'unknown',
      reason: 'DOM observations do not verify effective account permissions or role identity.' },
    editableFieldCount: editableCount,
    readOnlyFieldCount: readOnlyCount,
    detectedActions,
    customActions,
  };
}

export function serializeAssessmentMarkdown(assessment: ContextualPermissionAssessment, url: string): string {
  const lines = [
    '# NetSuite Contextual UI Observations',
    '',
    'Account permissions are unknown. Visible controls and role labels are observations, not an access or compliance audit.',
    '',
    `**Page URL**: ${url}`,
    `**Observed Role Label (unverified)**: ${assessment.activeRole}`,
    `**Environment**: ${assessment.environment.toUpperCase()}${assessment.accountId ? ` (Account: ${assessment.accountId})` : ''}`,
    `**Page Type**: ${assessment.pageType}${assessment.recordType ? ` / Record: ${assessment.recordType}` : ''}${assessment.recordId ? ` (#${assessment.recordId})` : ''}`,
    `**Assessed Access Level**: ${assessment.assessedLevel}`,
    `**Source**: ${assessment.provenance.source}; observed ${assessment.provenance.asOf}; state ${assessment.provenance.state}`,
    '',
    '## Observed Page Content and Actions',
    `- **Page Content**: ${assessment.canView ? 'Detected' : 'Not detected' }`,
    `- **Edit**: ${assessment.canEdit ? 'Control detected' : 'Control not detected' }`,
    `- **Delete**: ${assessment.canDelete ? 'Control detected' : 'Control not detected' }`,
    `- **Create / Copy**: ${assessment.canCreate ? 'Control detected' : 'Control not detected' }`,
    `- **Transform (Fulfill/Invoice)**: ${assessment.canTransform ? 'Control detected' : 'Control not detected' }`,
    '',
    '## Field Level Statistics',
    `- Editable form controls: ${assessment.editableFieldCount}`,
    `- Read-only form controls: ${assessment.readOnlyFieldCount}`,
  ];

  if (assessment.customActions.length > 0) {
    lines.push('', '## Observed Custom Action Controls', ...assessment.customActions.map((action) => `- [Action] ${action}`));
  }

  lines.push('', `*Generated by RaccoDeck Role & Permission Inspector on ${new Date().toISOString()}*`);
  return lines.join('\n');
}

export function renderRolePermissionInspectorPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
): void {
  const target = resolveFeatureContentTarget(
    context,
    container.ownerDocument,
    (pathname) => /\.nl$/i.test(pathname),
  );
  const assessment = assessContextualPermissions(target.contentDocument, target.expectedUrl);
  const markdown = serializeAssessmentMarkdown(assessment, target.expectedUrl);

  const root = container.ownerDocument.createElement('div');
  root.className = 'nsp-role-permission-inspector-root';
  root.dataset.resultSource = assessment.provenance.source;
  root.dataset.resultState = assessment.provenance.state;
  root.dataset.resultAsOf = assessment.provenance.asOf;

  const style = container.ownerDocument.createElement('style');
  style.textContent = `
    .nsp-role-permission-inspector-root {
      display: flex;
      flex-direction: column;
      gap: 12px;
      font-family: var(--oj-core-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);
      font-size: 13px;
      color: var(--nsp-rds-text-primary, #161513);
    }
    .nsp-role-permission-inspector-root :is(input, select, textarea) { color: var(--nsp-rds-text-primary, #161513); }
    .nsp-rpi-tabs {
      display: flex;
      gap: 8px;
      border-bottom: 1px solid var(--nsp-rds-border-enabled, #e2e8f0);
      padding-bottom: 8px;
    }
    .nsp-rpi-card {
      background: var(--nsp-rds-surface-base, #ffffff);
      border: 1px solid var(--nsp-rds-border-enabled, #e5e7eb);
      border-radius: 6px;
      padding: 12px 14px;
    }
    .nsp-rpi-badge {
      display: inline-flex;
      align-items: center;
      padding: 3px 8px;
      border-radius: 4px;
      font-weight: 600;
      font-size: 12px;
      background: #eff6ff;
      color: #1d4ed8;
      margin-left: 6px;
    }
    .nsp-rpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
      gap: 8px;
      margin: 10px 0;
    }
    .nsp-rpi-grid-item {
      padding: 8px 10px;
      background: var(--nsp-rds-surface-subtle, #f8fafc);
      border: 1px solid var(--nsp-rds-border-enabled, #f1f5f9);
      border-radius: 4px;
      text-align: center;
    }
    .nsp-rpi-grid-label {
      font-size: 11px;
      color: var(--nsp-rds-text-secondary, #64748b);
      margin-bottom: 4px;
    }
    .nsp-rpi-grid-val {
      font-weight: 600;
      font-size: 12px;
    }
    .nsp-rpi-permitted {
      color: #15803d;
    }
    .nsp-rpi-denied {
      color: var(--nsp-rds-text-secondary, #94a3b8);
    }
  `;
  root.append(style);

  // Tab Header
  const tabBar = container.ownerDocument.createElement('div');
  tabBar.className = 'nsp-rpi-tabs';

  const tabAssessBtn = container.ownerDocument.createElement('button');
  tabAssessBtn.type = 'button';
  tabAssessBtn.className = 'nsp-rpi-tab-btn';
  tabAssessBtn.setAttribute('aria-pressed', 'true');
  tabAssessBtn.style.cssText = 'padding: 6px 12px; font-size: 12px; font-weight: 600; border-radius: 4px; border: 1px solid #0b57d0; background: #0b57d0; color: #ffffff; cursor: pointer;';
  tabAssessBtn.textContent = t('roleInspectorObservedTab', 'Observed page controls');

  const tabDiffBtn = container.ownerDocument.createElement('button');
  tabDiffBtn.type = 'button';
  tabDiffBtn.className = 'nsp-rpi-tab-btn';
  tabDiffBtn.setAttribute('aria-pressed', 'false');
  tabDiffBtn.style.cssText = 'padding: 6px 12px; font-size: 12px; font-weight: 500; border-radius: 4px; border: 1px solid var(--nsp-rds-border-enabled, #cbd5e1); background: var(--nsp-rds-surface-subtle, #f8fafc); color: var(--nsp-rds-text-primary, #334155); cursor: pointer;';
  tabDiffBtn.textContent = t('roleDiffIllustrativeTitle', 'Illustrative role permission comparison');

  tabBar.append(tabAssessBtn, tabDiffBtn);
  root.append(tabBar);

  // Assess Container
  const assessContainer = container.ownerDocument.createElement('div');
  assessContainer.className = 'nsp-rpi-assess-container';
  assessContainer.style.cssText = 'display: flex; flex-direction: column; gap: 12px;';

  // Summary Metrics
  const notice = container.ownerDocument.createElement('p');
  notice.textContent = t('roleInspectorObservationNotice', 'Account permissions are unverified. The role label and page controls are observations only; their presence or absence does not prove access rights.');
  assessContainer.append(notice);
  appendMetric(assessContainer, t('roleInspectorRoleLabel', 'Observed role label'), assessment.activeRole === 'Unknown' ? t('roleInspectorUnknown', 'Unknown') : assessment.activeRole);
  appendMetric(assessContainer, t('roleInspectorRightsLabel', 'Account permissions'), t('roleInspectorRightsUnknown', 'Unknown (not verified)'));
  if (assessment.recordType) {
    appendMetric(assessContainer, t('roleInspectorRecordType', 'Record context'), `${assessment.recordType}${assessment.recordId ? ` (#${assessment.recordId})` : ''}`);
  }

  // Permissions Grid Card
  const gridCard = container.ownerDocument.createElement('div');
  gridCard.className = 'nsp-rpi-card';

  const gridTitle = container.ownerDocument.createElement('div');
  gridTitle.style.fontWeight = '600';
  gridTitle.style.marginBottom = '6px';
  gridTitle.textContent = t('roleInspectorObservedActions', 'Observed record actions');
  gridCard.append(gridTitle);

  const grid = container.ownerDocument.createElement('div');
  grid.className = 'nsp-rpi-grid';

  const actions = [
    { label: t('roleInspectorPageContent', 'Page content'), allowed: assessment.canView },
    { label: t('roleInspectorEdit', 'Edit'), allowed: assessment.canEdit },
    { label: t('roleInspectorDelete', 'Delete'), allowed: assessment.canDelete },
    { label: t('roleInspectorCreate', 'Create / Copy'), allowed: assessment.canCreate },
    { label: t('roleInspectorTransform', 'Transform'), allowed: assessment.canTransform },
  ];

  for (const act of actions) {
    const item = container.ownerDocument.createElement('div');
    item.className = 'nsp-rpi-grid-item';
    const l = container.ownerDocument.createElement('div');
    l.className = 'nsp-rpi-grid-label';
    l.textContent = act.label;
    const v = container.ownerDocument.createElement('div');
    v.className = `nsp-rpi-grid-val ${act.allowed ? 'nsp-rpi-permitted' : 'nsp-rpi-denied'}`;
    v.textContent = act.allowed ? t('roleInspectorControlDetected', 'Observed') : t('roleInspectorControlAbsent', 'Not observed');
    item.append(l, v);
    grid.append(item);
  }
  gridCard.append(grid);
  assessContainer.append(gridCard);

  // Custom Actions Card (if any detected)
  if (assessment.customActions.length > 0) {
    const customCard = container.ownerDocument.createElement('div');
    customCard.className = 'nsp-rpi-card';
    const customTitle = container.ownerDocument.createElement('div');
    customTitle.style.cssText = 'font-weight: 600; font-size: 12px; margin-bottom: 6px; color: var(--nsp-rds-text-primary, #1e293b);';
    customTitle.textContent = `${t('roleInspectorCustomActions', 'Observed custom action controls')} (${assessment.customActions.length})`;
    customCard.append(customTitle);

    const customWrap = container.ownerDocument.createElement('div');
    customWrap.style.cssText = 'display: flex; flex-wrap: wrap; gap: 6px;';
    for (const ca of assessment.customActions) {
      const badge = container.ownerDocument.createElement('span');
      badge.style.cssText = 'display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; font-size: 11px; background: var(--nsp-rds-surface-subtle, #f1f5f9); border: 1px solid var(--nsp-rds-border-enabled, #e2e8f0); border-radius: 4px; color: var(--nsp-rds-text-primary, #334155);';
      const icon = createSvgIcon(container.ownerDocument, 'sparkles', { size: 12 });
      if (icon) badge.append(icon);
      badge.append(container.ownerDocument.createTextNode(ca));
      customWrap.append(badge);
    }
    customCard.append(customWrap);
    assessContainer.append(customCard);
  }

  // Toolbar
  const toolbar = container.ownerDocument.createElement('div');
  toolbar.style.display = 'flex';
  toolbar.style.flexWrap = 'wrap';
  toolbar.style.gap = '8px';
  toolbar.style.margin = '4px 0';

  appendCopyButton(toolbar, t('roleInspectorCopyMarkdown', 'Copy observations (Markdown)'), () => markdown);
  appendCopyButton(toolbar, t('roleInspectorCopyJson', 'Copy observations (JSON)'), () => JSON.stringify(assessment, null, 2));

  const roleLink = container.ownerDocument.createElement('a');
  roleLink.href = new URL('/app/setup/role.nl', target.expectedUrl).href;
  roleLink.target = '_blank';
  roleLink.rel = 'noopener noreferrer';
  roleLink.textContent = t('roleInspectorManageRoles', 'Open Manage Roles');
  roleLink.style.cssText = 'display: inline-flex; align-items: center; font-size: 12px; color: #0b57d0; text-decoration: none; padding: 4px 8px; border: 1px solid var(--nsp-rds-border-enabled, #d1d5db); border-radius: 4px;';
  toolbar.append(roleLink);

  assessContainer.append(toolbar);

  // Markdown Preview
  const textarea = container.ownerDocument.createElement('textarea');
  textarea.rows = 10;
  textarea.readOnly = true;
  textarea.setAttribute('aria-label', t('roleInspectorCopyMarkdown', 'Copy observations (Markdown)'));
  textarea.style.cssText = 'width: 100%; box-sizing: border-box; font-family: monospace; font-size: 11px; padding: 8px; border: 1px solid var(--nsp-rds-border-enabled, #d1d5db); border-radius: 4px; background: var(--nsp-rds-surface-subtle, #f9fafb);';
  textarea.value = markdown;
  assessContainer.append(textarea);

  root.append(assessContainer);

  // Role Diff Container
  const diffContainer = container.ownerDocument.createElement('div');
  diffContainer.className = 'nsp-rpi-diff-container';
  diffContainer.style.display = 'none';
  diffContainer.append(renderRolePermissionDiffComponent(container.ownerDocument));
  root.append(diffContainer);

  // Tab Switch Handler
  tabAssessBtn.addEventListener('click', () => {
    tabAssessBtn.setAttribute('aria-pressed', 'true'); tabDiffBtn.setAttribute('aria-pressed', 'false');
    assessContainer.style.display = 'flex';
    diffContainer.style.display = 'none';
    tabAssessBtn.style.cssText = 'padding: 6px 12px; font-size: 12px; font-weight: 600; border-radius: 4px; border: 1px solid #0b57d0; background: #0b57d0; color: #ffffff; cursor: pointer;';
    tabDiffBtn.style.cssText = 'padding: 6px 12px; font-size: 12px; font-weight: 500; border-radius: 4px; border: 1px solid var(--nsp-rds-border-enabled, #cbd5e1); background: var(--nsp-rds-surface-subtle, #f8fafc); color: var(--nsp-rds-text-primary, #334155); cursor: pointer;';
  });

  tabDiffBtn.addEventListener('click', () => {
    tabAssessBtn.setAttribute('aria-pressed', 'false'); tabDiffBtn.setAttribute('aria-pressed', 'true');
    assessContainer.style.display = 'none';
    diffContainer.style.display = 'block';
    tabDiffBtn.style.cssText = 'padding: 6px 12px; font-size: 12px; font-weight: 600; border-radius: 4px; border: 1px solid #0b57d0; background: #0b57d0; color: #ffffff; cursor: pointer;';
    tabAssessBtn.style.cssText = 'padding: 6px 12px; font-size: 12px; font-weight: 500; border-radius: 4px; border: 1px solid var(--nsp-rds-border-enabled, #cbd5e1); background: var(--nsp-rds-surface-subtle, #f8fafc); color: var(--nsp-rds-text-primary, #334155); cursor: pointer;';
  });

  container.replaceChildren(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'role-permission-inspector', context });
  },
  renderPanel(container, context) {
    renderRolePermissionInspectorPanel(container, context);
  },
};

export default entry;
