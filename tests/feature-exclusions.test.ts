// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import {
  buildFeatureExclusionContext,
  evaluateFeatureExclusion,
  parseFeatureExclusionPolicyJson,
} from '../src/core/storage/feature-exclusions';

const URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606';

describe('role/account feature exclusions', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '';
  });

  it('parses valid local policy rules and ignores invalid shapes', () => {
    const parsed = parseFeatureExclusionPolicyJson(JSON.stringify({
      rules: [
        {
          id: 'demo-export-quiet',
          featureIds: ['record-exporter'],
          accountIds: ['3050000'],
          environments: ['test-drive'],
        },
        { id: 'missing-feature-target', accountIds: ['3050000'] },
      ],
    }));

    expect(parsed.errors).toEqual([]);
    expect(parsed.policy.rules).toHaveLength(1);
    expect(parsed.policy.rules[0]).toMatchObject({
      accountIds: ['3050000'],
      featureIds: ['record-exporter'],
      id: 'demo-export-quiet',
    });
  });

  it('returns an empty fail-safe policy for invalid JSON', () => {
    const parsed = parseFeatureExclusionPolicyJson('{not-json');

    expect(parsed.errors.length).toBeGreaterThan(0);
    expect(parsed.policy.rules).toEqual([]);
  });

  it('matches feature exclusions by account, environment, role, page type, and URL fragment', () => {
    document.body.innerHTML = `
      <header id="spn_cRR_d1">RaccoDeck UAT Bot - <span data-role-name="Example Services - Chef de projet">Example Services - Chef de projet</span></header>
      <main>Sales Order</main>
    `;
    const context = buildFeatureExclusionContext(URL, document);
    const policy = parseFeatureExclusionPolicyJson(JSON.stringify({
      rules: [
        {
          id: 'demo-sales-order-export-quiet',
          featureIds: ['record-exporter', 'page-snapshot-exporter'],
          accountIds: ['3050000'],
          environments: ['test-drive'],
          pageTypes: ['record'],
          roles: ['Example Services - Chef de projet'],
          urlIncludes: ['salesord.nl'],
          reason: 'Quiet exports for demo UAT role',
        },
      ],
    })).policy;

    expect(context).toMatchObject({
      accountId: 'TD3050000',
      environment: 'test-drive',
      pageType: 'record',
      role: 'Example Services - Chef de projet',
    });
    expect(evaluateFeatureExclusion('record-exporter', policy, context)).toMatchObject({
      excluded: true,
      reason: 'Quiet exports for demo UAT role',
      ruleId: 'demo-sales-order-export-quiet',
    });
    expect(evaluateFeatureExclusion('field-id-overlay', policy, context)).toEqual({ excluded: false });
    expect(evaluateFeatureExclusion('record-exporter', policy, { ...context, role: 'System Administrator' })).toEqual({
      excluded: false,
    });
  });

  it('supports wildcard criteria without matching unrelated features', () => {
    const context = buildFeatureExclusionContext(URL, document);
    const policy = parseFeatureExclusionPolicyJson(JSON.stringify({
      rules: [
        {
          id: 'all-sales-order-exporters',
          featureIds: ['record-exporter'],
          accountIds: ['*'],
          environments: ['*'],
          pageTypes: ['record'],
          urlIncludes: ['salesord.nl'],
        },
      ],
    })).policy;

    expect(evaluateFeatureExclusion('record-exporter', policy, context)).toMatchObject({
      excluded: true,
      ruleId: 'all-sales-order-exporters',
    });
    expect(evaluateFeatureExclusion('page-snapshot-exporter', policy, context)).toEqual({ excluded: false });
  });
});
