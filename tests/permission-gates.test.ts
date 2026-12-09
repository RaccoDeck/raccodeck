import { describe, expect, it } from 'vitest';
import type { RegisteredFeatureDefinition } from '../src/core/feature-contract';
import { canAutoRunFeature, canUseHighRiskFeature, isHighRiskLevel } from '../src/core/permissions/permission-gates';

function feature(riskLevel: RegisteredFeatureDefinition['riskLevel'], defaultEnabled: boolean): RegisteredFeatureDefinition {
  return {
    id: `feature-${riskLevel}`,
    version: '0.0.0',
    author: 'test',
    contributors: [{ name: 'test', role: 'Maintainer' }],
    license: 'MIT',
    nameKey: 'name',
    descriptionKey: 'description',
    categoryKey: 'category',
    type: 'auto',
    runtime: 'content',
    defaultEnabled,
    experimental: false,
    groupKey: 'record-editing',
    iconKey: 'database',
    inspirations: [],
    keywords: [],
    riskLevel,
    recommended: false,
    surface: 'inline',
    netSuiteApis: [],
    browserSupport: { chromium: true, firefox: true, safari: false },
    cleanupRequired: true,
    load: async () => ({}),
  };
}

describe('permission gates', () => {
  it('allows read and export features to be default-enabled', () => {
    expect(canAutoRunFeature(feature('read', true)).allowed).toBe(true);
    expect(canAutoRunFeature(feature('export', true)).allowed).toBe(true);
  });

  it('allows high-risk features to be default-enabled while retaining risk metadata', () => {
    expect(canAutoRunFeature(feature('write', true)).allowed).toBe(true);
    expect(canAutoRunFeature(feature('destructive', true)).allowed).toBe(true);
    expect(canAutoRunFeature(feature('debug', true)).allowed).toBe(true);
    expect(canAutoRunFeature(feature('session', true)).allowed).toBe(true);
  });

  it('does not require a privilege mode for high-risk capability availability', () => {
    expect(isHighRiskLevel('write')).toBe(true);
    expect(isHighRiskLevel('destructive')).toBe(true);
    expect(isHighRiskLevel('debug')).toBe(true);
    expect(isHighRiskLevel('session')).toBe(true);
    expect(isHighRiskLevel('export')).toBe(false);
    expect(canUseHighRiskFeature(feature('debug', false), false).allowed).toBe(true);
    expect(canUseHighRiskFeature(feature('session', false), true).allowed).toBe(true);
  });
});
