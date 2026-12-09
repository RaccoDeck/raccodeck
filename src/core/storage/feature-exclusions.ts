import {
  getNetSuiteUrlContext,
  type NetSuiteEnvironment,
  type NetSuitePageType,
  type NetSuiteUrlContext,
} from '../netsuite/detector';

export const ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID = 'role-account-feature-exclusions';
export const FEATURE_EXCLUSION_POLICY_SETTING_KEY = 'policyJson';
export const DEFAULT_FEATURE_EXCLUSION_POLICY_JSON = '{\n  "rules": []\n}';

export interface FeatureExclusionRule {
  accountIds?: readonly string[];
  enabled?: boolean;
  environments?: readonly NetSuiteEnvironment[];
  featureIds?: readonly string[];
  id?: string;
  pageTypes?: readonly NetSuitePageType[];
  reason?: string;
  roles?: readonly string[];
  urlIncludes?: readonly string[];
}

export interface FeatureExclusionPolicy {
  rules: readonly FeatureExclusionRule[];
}

export interface FeatureExclusionParseResult {
  errors: readonly string[];
  policy: FeatureExclusionPolicy;
}

export interface FeatureExclusionContext {
  accountId?: string;
  environment: NetSuiteEnvironment;
  hostname: string;
  pageType: NetSuitePageType;
  role?: string;
  url: string;
}

export interface FeatureExclusionResult {
  excluded: boolean;
  reason?: string;
  ruleId?: string;
}

function cleanText(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ');
}

function normalize(value: string | null | undefined): string {
  return cleanText(value).toLowerCase();
}

function pageText(root: ParentNode): string {
  const body = root.nodeType === 9 ? (root as Document).body : root.querySelector?.('body');
  return cleanText(body?.textContent).slice(0, 4000);
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => (typeof entry === 'string' ? cleanText(entry) : '')).filter(Boolean);
}

function readRule(rawRule: unknown, index: number): FeatureExclusionRule | undefined {
  if (!rawRule || typeof rawRule !== 'object') return undefined;
  const source = rawRule as Record<string, unknown>;
  const id = typeof source.id === 'string' && source.id.trim() ? source.id.trim() : `rule-${index + 1}`;
  const rule: FeatureExclusionRule = {
    accountIds: readStringArray(source.accountIds),
    enabled: source.enabled === false ? false : true,
    environments: readStringArray(source.environments) as NetSuiteEnvironment[],
    featureIds: readStringArray(source.featureIds),
    id,
    pageTypes: readStringArray(source.pageTypes) as NetSuitePageType[],
    reason: typeof source.reason === 'string' ? cleanText(source.reason) : undefined,
    roles: readStringArray(source.roles),
    urlIncludes: readStringArray(source.urlIncludes),
  };

  if (
    !rule.featureIds?.length ||
    ![rule.accountIds, rule.environments, rule.pageTypes, rule.roles, rule.urlIncludes].some((items) => items?.length)
  ) {
    return undefined;
  }

  return rule;
}

export function parseFeatureExclusionPolicyJson(value: unknown): FeatureExclusionParseResult {
  if (typeof value !== 'string' || !value.trim()) {
    return { errors: [], policy: { rules: [] } };
  }

  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return { errors: ['Feature exclusion policy must be a JSON object.'], policy: { rules: [] } };
    }

    const rawRules = (parsed as Record<string, unknown>).rules;
    if (!Array.isArray(rawRules)) {
      return { errors: ['Feature exclusion policy must include a rules array.'], policy: { rules: [] } };
    }

    return {
      errors: [],
      policy: {
        rules: rawRules.map(readRule).filter((rule): rule is FeatureExclusionRule => Boolean(rule)),
      },
    };
  } catch (error) {
    return {
      errors: [error instanceof Error ? error.message : 'Unable to parse feature exclusion policy JSON.'],
      policy: { rules: [] },
    };
  }
}

function extractRoleName(value: string): string | undefined {
  // Role extraction must not depend on a particular tenant's private role name.
  const quotedRoleName = value.match(/"roleName"\s*:\s*"([^"]{1,120})"/i);
  if (quotedRoleName) return cleanText(quotedRoleName[1]);
  return undefined;
}

function findVisibleRole(root: ParentNode): string | undefined {
  const selectors = ['[data-role-name]', '[data-ns-role]', '[aria-label*="role" i]', '[title*="role" i]', '#spn_cRR_d1'];
  for (const selector of selectors) {
    const node = root.querySelector<HTMLElement>(selector);
    const text = cleanText(
      node?.getAttribute('data-role-name') ??
        node?.getAttribute('data-ns-role') ??
        node?.getAttribute('aria-label') ??
        node?.getAttribute('title') ??
        node?.textContent,
    );
    const roleName = extractRoleName(text);
    if (roleName) return roleName;
    if (text && text.length <= 120) return text;
  }
  return extractRoleName(pageText(root));
}

export function buildFeatureExclusionContext(
  url: string,
  root: ParentNode = document,
  urlContext: NetSuiteUrlContext = getNetSuiteUrlContext(url, root),
): FeatureExclusionContext {
  return {
    accountId: urlContext.accountId,
    environment: urlContext.environment,
    hostname: urlContext.hostname,
    pageType: urlContext.pageType,
    role: findVisibleRole(root),
    url: urlContext.url,
  };
}

function matchesStringList(value: string | undefined, allowed: readonly string[] | undefined): boolean {
  if (!allowed?.length) return true;
  if (allowed.some((entry) => normalize(entry) === '*')) return true;
  const normalizedValue = normalize(value);
  if (!normalizedValue) return false;
  return allowed.some((entry) => normalize(entry) === normalizedValue);
}

function normalizeAccountId(value: string | undefined): string {
  return cleanText(value).replaceAll('-', '_').toUpperCase();
}

function legacyAccountBase(value: string): string {
  return value.match(/^(?:TD|TSTDRV)(\d+)$/)?.[1]
    ?? value.match(/^(\d+)(?:_[A-Z0-9]+)+$/)?.[1]
    ?? value;
}

function matchesAccountIdList(value: string | undefined, allowed: readonly string[] | undefined): boolean {
  if (!allowed?.length) return true;
  if (allowed.some((entry) => normalize(entry) === '*')) return true;
  const normalizedValue = normalizeAccountId(value);
  if (!normalizedValue) return false;
  const legacyValue = legacyAccountBase(normalizedValue);
  return allowed.some((entry) => {
    const normalizedEntry = normalizeAccountId(entry);
    return normalizedEntry === normalizedValue || normalizedEntry === legacyValue;
  });
}

function matchesUrlIncludes(url: string, fragments: readonly string[] | undefined): boolean {
  if (!fragments?.length) return true;
  const normalizedUrl = url.toLowerCase();
  return fragments.some((fragment) => fragment && normalizedUrl.includes(fragment.toLowerCase()));
}

function ruleMatches(featureId: string, rule: FeatureExclusionRule, context: FeatureExclusionContext): boolean {
  if (rule.enabled === false) return false;
  if (!matchesStringList(featureId, rule.featureIds)) return false;
  if (!matchesAccountIdList(context.accountId, rule.accountIds)) return false;
  if (!matchesStringList(context.environment, rule.environments)) return false;
  if (!matchesStringList(context.pageType, rule.pageTypes)) return false;
  if (!matchesStringList(context.role, rule.roles)) return false;
  return matchesUrlIncludes(context.url, rule.urlIncludes);
}

export function evaluateFeatureExclusion(
  featureId: string,
  policy: FeatureExclusionPolicy,
  context: FeatureExclusionContext,
): FeatureExclusionResult {
  for (const rule of policy.rules) {
    if (!ruleMatches(featureId, rule, context)) continue;
    return {
      excluded: true,
      reason: rule.reason || `Excluded by ${rule.id ?? 'feature exclusion rule'}.`,
      ruleId: rule.id,
    };
  }

  return { excluded: false };
}
