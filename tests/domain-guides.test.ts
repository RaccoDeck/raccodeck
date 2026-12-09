import { describe, expect, it } from 'vitest';
import { domainGuides, getDomainGuidesForFeature } from '../src/core/domain-guides';
import type { FeatureGroupKey } from '../src/core/feature-contract';
import { featureRegistry } from '../src/core/feature-registry';

describe('domain guides', () => {
  it('bundles shareable usage guides inside the extension code path', () => {
    expect(domainGuides).toHaveLength(5);
    expect(domainGuides.some((guide) => guide.id === 'live-redwood-full-uat-2026-05-17')).toBe(false);

    for (const guide of domainGuides) {
      expect(guide.id).toBeTruthy();
      expect(guide.markdown.length, guide.id).toBeGreaterThan(500);
      expect(guide.screenshotFocus, guide.id).toMatch(/screenshot|capture|before|after|panel|Command Center/i);
      expect(guide.summary, guide.id).toBeTruthy();
    }
  });

  it('covers every registered feature group with at least one playbook', () => {
    const registeredGroups = new Set<FeatureGroupKey>(featureRegistry.map((feature) => feature.groupKey));
    const guideGroups = new Set<FeatureGroupKey>(domainGuides.flatMap((guide) => [...guide.groupKeys]));

    for (const groupKey of registeredGroups) {
      expect(guideGroups.has(groupKey), groupKey).toBe(true);
    }
  });

  it('maps every feature to a domain guide', () => {
    for (const feature of featureRegistry) {
      expect(getDomainGuidesForFeature(feature).length, feature.id).toBeGreaterThan(0);
    }
  });

  it('does not expose internal reports through a feature guide', () => {
    for (const id of ['field-id-overlay', 'record-exporter', 'field-highlighter', 'system-notes-exporter', 'file-cabinet-navigator']) {
      const feature = featureRegistry.find((entry) => entry.id === id)!;
      expect(feature, id).toBeDefined();
      for (const guide of getDomainGuidesForFeature(feature)) {
        expect(guide.markdown, id).not.toMatch(/docs\/agent-memory|C:\\Dev\\|Historical Redwood UAT|2026-05-17/);
      }
    }
  });
});
