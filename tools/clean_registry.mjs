import fs from 'fs';

let content = fs.readFileSync('src/core/feature-registry.ts', 'utf-8');
const startStr = "const navigationManifestBase = {";
const endStr = "export const featureRegistry: RegisteredFeatureDefinition[] = [";
const startIdx = content.indexOf(startStr);
const endIdx = content.indexOf(endStr);

if (startIdx !== -1 && endIdx !== -1) {
  content = content.substring(0, startIdx) + content.substring(endIdx);
  // Also need to remove the imports of ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY
  // and ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY which might cause unused import errors.
  content = content.replace(/import\s*\{\s*ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY\s*\}\s*from\s*'[^']+';/g, '');
  content = content.replace(/import\s*\{\s*ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY,\s*ACCOUNT_SWITCHER_COLLAPSE_POLICY_JSON_SETTING_KEY,\s*\}\s*from\s*'[^']+';/g, '');
  
  fs.writeFileSync('src/core/feature-registry.ts', content);
}
