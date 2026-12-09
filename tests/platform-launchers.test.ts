// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { buildCompatibilityRows } from '../src/core/compatibility';
import {
  builtInSnippets,
  filterSnippets,
  runSnippetFixtureTests,
  validateSnippetDefinition,
  type DeclarativeSnippet,
} from '../src/core/snippets';
import type { RegisteredFeatureDefinition } from '../src/core/feature-contract';
import { buildQuickSearchActions } from '../src/modules/quick-search-palette/module.entry';
import {
  buildSplitViewColumns,
  normalizePaneWidth,
  normalizeSplitViewUrl,
  renderSplitViewShellPanel,
} from '../src/modules/split-view-shell/module.entry';

describe('platform launcher utilities', () => {
  it('builds same-account quick search links', () => {
    const actions = buildQuickSearchActions('https://td3050000.app.netsuite.com/app/center/card.nl', 'customer 123');

    expect(actions.find((action) => action.id === 'global-search')?.url).toBe(
      'https://td3050000.app.netsuite.com/app/common/search/ubersearchresults.nl?searchString=customer%20123',
    );
    expect(actions.find((action) => action.id === 'new-saved-search')).toMatchObject({
      label: 'New Saved Search',
      url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl',
    });    expect(actions.find((action) => action.id === 'help-center')?.url).toBe(
      'https://td3050000.app.netsuite.com/app/help/helpcenter.nl',
    );
    expect(actions.map((action) => action.url).every((url) => url.startsWith('https://td3050000.app.netsuite.com/'))).toBe(true);
  });

  it('adds explicit script-record navigation only for numeric internal IDs', () => {
    const numericActions = buildQuickSearchActions('https://td3050000.app.netsuite.com/app/center/card.nl', '1439');
    const textActions = buildQuickSearchActions('https://td3050000.app.netsuite.com/app/center/card.nl', 'customscript_invoice');

    expect(numericActions.find((action) => action.id === 'script-record-by-id')).toMatchObject({
      label: 'Script record #1439',
      url: 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1439',
    });
    expect(textActions.some((action) => action.id === 'script-record-by-id')).toBe(false);
    expect(textActions.find((action) => action.id === 'script-logs-by-id')).toMatchObject({
      label: 'Filter logs: customscript_invoice',
      url: 'https://td3050000.app.netsuite.com/app/common/scripting/scriptrecordlogs.nl?script=customscript_invoice',
    });
    expect(numericActions.some((action) => action.id === 'manage-roles')).toBe(true);
    expect(numericActions.some((action) => action.id === 'enable-features')).toBe(true);
  });

  it('allows only same-origin NetSuite pages in split view', () => {
    expect(
      normalizeSplitViewUrl(
        '/app/common/entity/customer.nl?id=123',
        'https://td3050000.app.netsuite.com/app/center/card.nl',
      ),
    ).toEqual({
      normalizedUrl: 'https://td3050000.app.netsuite.com/app/common/entity/customer.nl?id=123',
      valid: true,
    });
    expect(normalizeSplitViewUrl('https://example.com/', 'https://td3050000.app.netsuite.com/app/center/card.nl')).toEqual({
      normalizedUrl: undefined,
      valid: false,
    });
    expect(normalizeSplitViewUrl('https://system.netsuite.com/app/center/card.nl', 'https://td3050000.app.netsuite.com/app/center/card.nl')).toEqual({
      normalizedUrl: undefined,
      valid: false,
    });
  });

  it('renders split view panes only for same-origin NetSuite pages with bounded width controls', () => {
    const container = document.createElement('div');
    const baseUrl = 'https://td3050000.app.netsuite.com/app/center/card.nl';

    renderSplitViewShellPanel(container, baseUrl);

    const [left, right] = Array.from(container.querySelectorAll('input')) as HTMLInputElement[];
    const width = container.querySelector<HTMLInputElement>('input[type="range"]')!;
    const load = container.querySelector<HTMLButtonElement>('button')!;
    const panes = container.querySelectorAll('div')[2] as HTMLDivElement;

    expect(normalizePaneWidth(10)).toBe(25);
    expect(normalizePaneWidth(90)).toBe(75);
    expect(buildSplitViewColumns(65)).toBe('65fr 35fr');

    left.value = '/app/center/card.nl';
    right.value = 'https://example.com/';
    load.click();
    expect(container.textContent).toContain('Both URLs must be same-origin NetSuite pages.');
    expect(panes.querySelectorAll('iframe')).toHaveLength(0);

    right.value = '/app/common/search/searchresults.nl?searchid=1823';
    width.value = '65';
    width.dispatchEvent(new Event('input', { bubbles: true }));
    load.click();

    expect(container.textContent).toContain('Split view loaded with same-origin NetSuite pages.');
    expect(panes.style.gridTemplateColumns).toBe('65fr 35fr');
    expect(Array.from(panes.querySelectorAll('iframe')).map((iframe) => iframe.src)).toEqual([
      'https://td3050000.app.netsuite.com/app/center/card.nl',
      'https://td3050000.app.netsuite.com/app/common/search/searchresults.nl?searchid=1823',
    ]);
  });

  it('validates safe built-in snippets and rejects write snippets', () => {
    for (const snippet of builtInSnippets) {
      expect(validateSnippetDefinition(snippet), snippet.id).toMatchObject({ ok: true });
      expect(runSnippetFixtureTests(snippet).every((test) => test.ok), snippet.id).toBe(true);
    }

    const baseSnippet = builtInSnippets[0]!;
    const writeSnippet: DeclarativeSnippet = {
      ...baseSnippet,
      id: 'unsafe-write',
      riskLevel: 'write',
    };

    expect(validateSnippetDefinition(writeSnippet)).toMatchObject({
      errors: ['write/destructive snippets require a separate gated package'],
      ok: false,
    });
    expect(filterSnippets(builtInSnippets, 'suiteql')).toHaveLength(1);
  });

  it('builds conservative compatibility rows when a feature has no explicit UI evidence', () => {
    const feature = {
      browserSupport: { chromium: true, firefox: true, safari: false },
      experimental: true,
      id: 'role-finder',
      riskLevel: 'read',
      surface: 'inline',
    } as RegisteredFeatureDefinition;

    expect(buildCompatibilityRows([feature])).toEqual([
      {
        capabilities: [],
        classic: 'needs-uat',
        chromium: true,
        featureId: 'role-finder',
        firefox: true,
        next: 'needs-uat',
        redwood: 'needs-uat',
        riskLevel: 'read',
        safari: false,
        surface: 'inline',
      },
    ]);
  });

  it('uses explicit per-mode UI support evidence in compatibility rows', () => {
    const feature = {
      browserSupport: { chromium: true, firefox: true, safari: false },
      experimental: false,
      id: 'record-inspector',
      riskLevel: 'write',
      surface: 'launcher',
      uiSupport: { classic: 'supported', redwood: 'supported', next: 'limited' },
    } as RegisteredFeatureDefinition;

    expect(buildCompatibilityRows([feature])[0]).toMatchObject({
      capabilities: [],
      classic: 'supported',
      next: 'limited',
      redwood: 'supported',
    });
  });
});
