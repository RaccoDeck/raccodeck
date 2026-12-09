import type { FeatureEntry, FeatureContext } from '../../core/feature-contract';
import {
  buildFeatureExclusionContext,
  FEATURE_EXCLUSION_POLICY_SETTING_KEY,
  parseFeatureExclusionPolicyJson,
} from '../../core/storage/feature-exclusions';
import { createDataTable } from '../../core/ui-kit/data-table';
import { t } from '../../ui/i18n';

export function renderPolicyDiagnostics(container: HTMLElement, context: FeatureContext): void {
  const ownerDocument = container.ownerDocument;
  const contentDocument = context.uiAdapter?.contentDocument ?? document;
  const policyJson = context.settings?.[FEATURE_EXCLUSION_POLICY_SETTING_KEY];
  const parsed = parseFeatureExclusionPolicyJson(policyJson);
  const exclusionContext = buildFeatureExclusionContext(context.url, contentDocument);

  const root = ownerDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = [
    `${parsed.policy.rules.length} ${t('roleAccountFeatureExclusionsRuleCountLabel', 'exclusion rule(s) loaded')}`,
    `${t('roleAccountFeatureExclusionsAccountLabel', 'Account')}: ${
      exclusionContext.accountId ?? t('roleAccountFeatureExclusionsUnknownLabel', 'unknown')
    }`,
    `${t('roleAccountFeatureExclusionsEnvironmentLabel', 'Environment')}: ${exclusionContext.environment}`,
    `${t('roleAccountFeatureExclusionsPageTypeLabel', 'Page type')}: ${exclusionContext.pageType}`,
  ].join(' - ');
  root.append(summary);

  if (parsed.errors.length > 0) {
    const errors = ownerDocument.createElement('pre');
    errors.textContent = parsed.errors.join('\n');
    root.append(errors);
  }

  const { table, body } = createDataTable(
    [
      t('roleAccountFeatureExclusionsFieldLabel', 'Field'),
      t('roleAccountFeatureExclusionsValueLabel', 'Value'),
    ],
    {
      caption: t('roleAccountFeatureExclusionsTableCaption', 'Current NetSuite exclusion context'),
      document: ownerDocument,
    },
  );
  for (const [label, value] of [
    [
      t('roleAccountFeatureExclusionsAccountLabel', 'Account'),
      exclusionContext.accountId ?? t('roleAccountFeatureExclusionsUnknownValue', '(unknown)'),
    ],
    [t('roleAccountFeatureExclusionsEnvironmentLabel', 'Environment'), exclusionContext.environment],
    [t('roleAccountFeatureExclusionsPageTypeLabel', 'Page type'), exclusionContext.pageType],
    [
      t('roleAccountFeatureExclusionsRoleLabel', 'Role'),
      exclusionContext.role ?? t('roleAccountFeatureExclusionsNotVisibleValue', '(not visible)'),
    ],
    [t('roleAccountFeatureExclusionsHostLabel', 'Host'), exclusionContext.hostname],
  ]) {
    const row = ownerDocument.createElement('tr');
    const th = ownerDocument.createElement('th');
    th.scope = 'row';
    th.textContent = label;
    const td = ownerDocument.createElement('td');
    td.textContent = value;
    row.append(th, td);
    body.append(row);
  }
  root.append(table);

  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  renderPanel(container, context) {
    renderPolicyDiagnostics(container, context);
  },
};

export default entry;
