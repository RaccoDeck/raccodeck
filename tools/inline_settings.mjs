import fs from 'fs';
import path from 'path';

// Define the settings objects
const navigationSettings = `[
  {
    key: 'placementMode',
    labelKey: 'settingPlacementModeLabel',
    control: 'select',
    defaultValue: 'auto',
    options: [
      { value: 'auto', labelKey: 'settingPlacementModeAutoLabel' },
      { value: 'top', labelKey: 'settingPlacementModeTopLabel' },
    ],
  },
] as const`;

const copyToolSettings = `[
  {
    key: 'detachedCopyButton',
    labelKey: 'settingDetachedCopyButtonLabel',
    control: 'toggle',
    defaultValue: true,
  },
] as const`;

const titleSettings = `[
  {
    key: 'includeRecordId',
    labelKey: 'settingIncludeRecordIdLabel',
    control: 'toggle',
    defaultValue: true,
  },
] as const`;

const badgeColorSettings = `[
  {
    key: 'applyToProd',
    labelKey: 'settingApplyToProdLabel',
    control: 'toggle',
    defaultValue: true,
  },
  {
    key: 'applyToSb',
    labelKey: 'settingApplyToSbLabel',
    control: 'toggle',
    defaultValue: true,
  },
  {
    key: 'applyToRp',
    labelKey: 'settingApplyToRpLabel',
    control: 'toggle',
    defaultValue: true,
  },
  {
    key: 'applyToTstdrv',
    labelKey: 'settingApplyToTstdrvLabel',
    control: 'toggle',
    defaultValue: true,
  },
] as const`;

const accountBadgesSettings = `[
  {
    key: 'annotateMyRoles',
    labelKey: 'settingAnnotateMyRolesLabel',
    control: 'toggle',
    defaultValue: true,
  },
  {
    key: 'showSyntheticBadges',
    labelKey: 'settingShowSyntheticBadgesLabel',
    control: 'toggle',
    defaultValue: true,
  },
] as const`;

const accountSwitcherGroupingSettings = `[
  {
    key: 'placementMode',
    labelKey: 'settingPlacementModeLabel',
    control: 'select',
    defaultValue: 'auto',
    options: [
      { value: 'auto', labelKey: 'settingPlacementModeAutoLabel' },
      { value: 'top', labelKey: 'settingPlacementModeTopLabel' },
    ],
  },
  {
    key: 'accountSwitcherGroupingConfigJson',
    labelKey: 'settingAccountSwitcherGroupingConfigJsonLabel',
    descriptionKey: 'settingAccountSwitcherGroupingConfigJsonDescription',
    control: 'textarea',
    defaultValue: '',
  },
] as const`;

const accountSwitcherCollapseSettings = `[
  {
    key: 'placementMode',
    labelKey: 'settingPlacementModeLabel',
    control: 'select',
    defaultValue: 'auto',
    options: [
      { value: 'auto', labelKey: 'settingPlacementModeAutoLabel' },
      { value: 'top', labelKey: 'settingPlacementModeTopLabel' },
    ],
  },
  {
    key: 'accountSwitcherCollapseDefaultMode',
    labelKey: 'settingAccountSwitcherCollapseDefaultModeLabel',
    control: 'select',
    defaultValue: 'current-context',
    options: [
      { value: 'current-context', labelKey: 'settingAccountSwitcherCollapseModeCurrentContextLabel' },
      { value: 'all-collapsed', labelKey: 'settingAccountSwitcherCollapseModeAllCollapsedLabel' },
      { value: 'favorites-open', labelKey: 'settingAccountSwitcherCollapseModeFavoritesOpenLabel' },
      { value: 'all-expanded', labelKey: 'settingAccountSwitcherCollapseModeAllExpandedLabel' },
    ],
  },
  {
    key: 'accountSwitcherCollapsePolicyJson',
    labelKey: 'settingAccountSwitcherCollapsePolicyJsonLabel',
    descriptionKey: 'settingAccountSwitcherCollapsePolicyJsonDescription',
    control: 'textarea',
    defaultValue: '',
  },
] as const`;

const mappings = {
  'account-badges': accountBadgesSettings,
  'account-badge-colors': badgeColorSettings,
  'account-switcher-grouping': accountSwitcherGroupingSettings,
  'account-switcher-collapse': accountSwitcherCollapseSettings,
  'better-page-titles': titleSettings,
  'role-finder': navigationSettings,
  'account-id-display': copyToolSettings
};

for (const [mod, settingsArray] of Object.entries(mappings)) {
  const p = path.join('src/modules', mod, 'module.manifest.ts');
  let content = fs.readFileSync(p, 'utf-8');
  // Remove import { xyzSettings } from './config';
  content = content.replace(/import { .*? } from '\.\/config';\n/, '');
  // Replace settings: [...xyzSettings] with settings: [...]
  content = content.replace(/settings: \[\.\.\..*?\],/, `settings: ${settingsArray},`);
  fs.writeFileSync(p, content);
}
