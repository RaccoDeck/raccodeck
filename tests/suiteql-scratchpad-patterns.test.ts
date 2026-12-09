import { describe, expect, it } from 'vitest';
import { BUILT_IN_SUITEQL_PATTERNS } from '../src/modules/suiteql-scratchpad-readonly/module.entry';
import { moduleInspirations as scratchpadInspirations } from '../src/modules/suiteql-scratchpad-readonly/module.inspirations';
import { moduleInspirations as schemaExplorerInspirations } from '../src/modules/suiteql-schema-explorer-lite/module.inspirations';

describe('suiteql scratchpad patterns and inspirations', () => {
  it('includes high-value built-in SuiteQL patterns inspired by Tim Dietrich', () => {
    const ids = BUILT_IN_SUITEQL_PATTERNS.map((p) => p.id);
    expect(ids).toContain('customer-identifiers');
    expect(ids).toContain('recent-transactions');
    expect(ids).toContain('script-deployments');
    expect(ids).toContain('accounting-periods');
    expect(ids).toContain('account-subsidiary-map');
    expect(ids).toContain('ar-aging-summary');
    expect(ids).toContain('transaction-lines-df');
    expect(ids).toContain('system-notes-audit');
  });

  it('verifies pattern queries are non-empty and specify limit variables', () => {
    for (const pattern of BUILT_IN_SUITEQL_PATTERNS) {
      expect(pattern.query).toBeTruthy();
      expect(pattern.title).toBeTruthy();
      expect(pattern.description).toBeTruthy();
      expect(pattern.category).toBeTruthy();
      expect(pattern.defaultVariables).toHaveProperty('limit');
    }
  });

  it('credits Tim Dietrich in scratchpad and schema explorer inspirations', () => {
    const scratchpadSourceIds = scratchpadInspirations.map((i) => i.sourceId);
    expect(scratchpadSourceIds).toContain('suiteql-query-tool');

    const schemaExplorerSourceIds = schemaExplorerInspirations.map((i) => i.sourceId);
    expect(schemaExplorerSourceIds).toContain('suiteql-query-tool');
  });
});
