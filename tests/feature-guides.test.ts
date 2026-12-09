import { describe, expect, it } from 'vitest';
import { buildFeatureGuide, buildFeatureGuides, featureGroupLabels, getUatStepsForStyle, type FeatureGuide } from '../src/core/feature-guides';
import { featureRegistry } from '../src/core/feature-registry';

describe('feature guides', () => {
  it('keeps explicit planned Next steps out of an empty Classic category', () => {
    const common='Close and verify cleanup.', next='Validate the form in mode Next.';
    const guide:FeatureGuide={featureId:'fixture',everydayUse:[],failSignals:[],passCriteria:[],prerequisites:[],safetyNotes:[],screenshotSlots:[],uatSteps:[common,next],commonUatSteps:[common],classicUatSteps:[],redwoodUatSteps:[],nextUatSteps:[next]};
    expect(getUatStepsForStyle(guide,'classic')).toEqual([common]);expect(getUatStepsForStyle(guide,'redwood')).toEqual([common]);expect(getUatStepsForStyle(guide,'next')).toEqual([common,next]);
  });
  it('builds one everyday/UAT guide for every registered feature', () => {
    const guides = buildFeatureGuides(featureRegistry);

    expect(guides).toHaveLength(featureRegistry.length);
    for (const feature of featureRegistry) {
      const guide = guides.find((candidate) => candidate.featureId === feature.id);
      expect(guide, feature.id).toBeTruthy();
      expect(guide?.everydayUse.length, feature.id).toBeGreaterThan(0);
      expect(guide?.uatSteps.length, feature.id).toBeGreaterThan(0);
      expect(guide?.screenshotSlots.length, feature.id).toBeGreaterThan(0);
      expect(guide?.safetyNotes.join(' '), feature.id).toContain('demo/test-drive');
    }
  });

  it('tailors guide steps by surface and risk', () => {
    const launcher = featureRegistry.find((feature) => feature.id === 'record-exporter')!;
    const inline = featureRegistry.find((feature) => feature.id === 'multiselect-resizer')!;
    const background = featureRegistry.find((feature) => feature.id === 'browser-context-menu')!;

    expect(buildFeatureGuide(launcher).everydayUse.join(' ')).toContain('Command Center');
    expect(buildFeatureGuide(inline).uatSteps.join(' ')).toContain('injected control');
    expect(buildFeatureGuide(background).uatSteps.join(' ')).toContain('browser-level');
    expect(buildFeatureGuide(launcher).safetyNotes.join(' ')).toContain('copied JSON');
  });

  it('has a label for every feature group in the registry', () => {
    for (const feature of featureRegistry) {
      expect(featureGroupLabels[feature.groupKey], feature.id).toBeTruthy();
    }
  });
});
