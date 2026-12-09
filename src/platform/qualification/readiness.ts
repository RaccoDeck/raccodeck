import type { ModuleDefinitionV1 } from '../contracts/module-definition';
import type { FeatureCreditRelationships, FeatureMaintainerRelationship } from '../governance/types';
import { resolveQualification, type CompatibilityEvidenceV1, type QualificationBrowser, type TestedBuild } from './evidence';

const EXTENSION_SURFACES_PAGE_PROFILE = 'extension-surfaces';
const REQUIRED_DOM_SCENARIOS = ['page-operation', 'cleanup', 'coexistence'] as const;

export function stableModuleReadiness(definition: ModuleDefinitionV1, credits: FeatureCreditRelationships, options: {
  documented: boolean;
  build?: TestedBuild;
  evidence?: readonly CompatibilityEvidenceV1[];
  domainMaintainers?: readonly FeatureMaintainerRelationship[];
}): string[] {
  const issues: string[] = [];
  if (credits.attributionStatus !== 'verified') issues.push('Attribution requires review.');
  if (!credits.implementationAuthors.some((author) => author.attributionStatus === 'verified' && author.evidence?.trim())) {
    issues.push('A reviewed implementation author with evidence is required.');
  }
  const maintainers = [...credits.maintainers, ...(options.domainMaintainers ?? [])]
    .filter((person) => person.attributionStatus === 'verified' && person.profileId && person.evidence?.trim());
  const primary = maintainers.filter((person) => person.scope === 'primary');
  const backup = maintainers.filter((person) => person.scope === 'backup');
  if (!primary.length) issues.push('An accepted primary maintainer is required.');
  if (!backup.some((person) => primary.some((owner) => owner.profileId !== person.profileId))) issues.push('A distinct accepted backup maintainer is required.');
  if (!options.documented) issues.push('Module documentation is required.');
  const validation = definition.validation;
  if (!validation?.pageProfiles.length || !validation.scenarios.length) {
    issues.push('Explicit page profiles and validation scenarios are required.');
    return issues;
  }
  if (definition.manifest.netSuiteApis.includes('dom')) {
    if (!validation.pageProfiles.some((pageProfile) => pageProfile !== EXTENSION_SURFACES_PAGE_PROFILE && pageProfile.trim())) {
      issues.push('DOM features must declare at least one NetSuite business page profile.');
    }
    const missingScenarios = REQUIRED_DOM_SCENARIOS.filter((scenario) => !validation.scenarios.includes(scenario));
    if (missingScenarios.length) {
      issues.push(`DOM features must qualify ${REQUIRED_DOM_SCENARIOS.join(', ')}.`);
    }
  }
  if (!options.build) { issues.push('A tested source and browser bundle identity is required.'); return issues; }
  const browsers: QualificationBrowser[] = [
    ...(definition.manifest.browserSupport.chromium ? ['chrome' as const] : []),
    ...(definition.manifest.browserSupport.firefox ? ['firefox' as const] : []),
  ];
  if (!browsers.length) issues.push('At least one supported release browser is required.');
  for (const browser of browsers) {
    for (const pageProfile of validation.pageProfiles) {
      for (const scenario of validation.scenarios) {
        const check = resolveQualification({ featureId: definition.manifest.id, browser, pageProfile, scenario,
          environment: pageProfile === EXTENSION_SURFACES_PAGE_PROFILE ? 'browser-fixture' : 'netsuite-uat' }, options.build, options.evidence ?? []);
        if (check.status !== 'verified') issues.push(`${browser}/${pageProfile}/${scenario}: ${check.reason}`);
      }
    }
  }
  return issues;
}
