// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/platform/contracts';
import definition from '../src/modules/bundle-folder-names/module.definition';
import { bundleFolderNamesManifest } from '../src/modules/bundle-folder-names/module.manifest';
import {
  APPLIED_ATTR,
  BADGE_CLASS,
  cleanupBundleFolderNames,
  createBundleBadge,
  enrichBundleFolders,
  extractBundleId,
  fetchInstalledBundlesFromBridge,
  initializeBundleFolderNames,
  isFileCabinetPage,
  parseInstalledBundlesResponse,
  readBundleCache,
  writeBundleCache,
} from '../src/modules/bundle-folder-names/module.entry';

describe('bundle-folder-names', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
  });

  afterEach(() => {
    cleanupBundleFolderNames(document);
  });

  it('declares a safe experimental manifest matching platform standards', () => {
    expect(bundleFolderNamesManifest.id).toBe('bundle-folder-names');
    expect(bundleFolderNamesManifest.defaultEnabled).toBe(false);
    expect(bundleFolderNamesManifest.riskLevel).toBe('read');
    expect(bundleFolderNamesManifest.iconKey).toBe('folder');
    expect(bundleFolderNamesManifest.categoryKey).toBe('categoryProductivity');
    expect(bundleFolderNamesManifest.cleanupRequired).toBe(true);
    expect(bundleFolderNamesManifest.requiredUiCapabilities).toEqual(['content-document']);
    expect(bundleFolderNamesManifest.uiSupport).toEqual({
      classic: 'needs-uat',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
  });

  it('identifies NetSuite File Cabinet URLs correctly', () => {
    expect(isFileCabinetPage('https://123456.app.netsuite.com/app/common/media/mediaitemfolders.nl')).toBe(true);
    expect(isFileCabinetPage('https://123456.app.netsuite.com/app/common/media/mediaitemfolder.nl?id=45')).toBe(true);
    expect(isFileCabinetPage('https://123456.app.netsuite.com/app/common/media/filecabinet.nl')).toBe(true);
    expect(isFileCabinetPage('https://123456.app.netsuite.com/app/common/entity/custjob.nl')).toBe(false);
    expect(isFileCabinetPage('invalid-url')).toBe(false);
  });

  it('extracts bundle IDs across multiple NetSuite languages and patterns', () => {
    const known = new Set(['47138', '12345']);

    // Standard English
    expect(extractBundleId('Bundle 47138')).toBe('47138');
    expect(extractBundleId('Bundle 47138 (Electronic Payments)')).toBe('47138');
    expect(extractBundleId('Bundle 47138 - Bank')).toBe('47138');

    // French
    expect(extractBundleId('Paquet 47138')).toBe('47138');

    // Spanish
    expect(extractBundleId('Paquete 47138')).toBe('47138');

    // Portuguese
    expect(extractBundleId('Pacote 47138')).toBe('47138');

    // German
    expect(extractBundleId('Pakete 47138')).toBe('47138');

    // Pure number with knownIds
    expect(extractBundleId('47138', known)).toBe('47138');
    expect(extractBundleId('99999', known)).toBeNull();

    // Irrelevant text
    expect(extractBundleId('SuiteScripts')).toBeNull();
    expect(extractBundleId('Templates')).toBeNull();
  });

  it('parses installed bundles responses across NetSuite RPC envelope variants', () => {
    // 1. Direct array
    const directArray = [
      { id: '47138', name: 'Electronic Bank Payments' },
      { bundleId: '263544', displayName: 'SuiteApprovals' },
    ];
    expect(parseInstalledBundlesResponse(directArray)).toEqual({
      '47138': 'Electronic Bank Payments',
      '263544': 'SuiteApprovals',
    });

    // 2. Wrapped in result
    const wrappedResult = {
      result: [
        { id: '5001', bundleName: 'Advanced PDF Generator' },
      ],
    };
    expect(parseInstalledBundlesResponse(wrappedResult)).toEqual({
      '5001': 'Advanced PDF Generator',
    });

    // 3. Nested bridge envelope: result.result
    const nestedResult = {
      result: {
        result: [
          { id: '6002', name: 'Localization SuiteApp' },
        ],
      },
    };
    expect(parseInstalledBundlesResponse(nestedResult)).toEqual({
      '6002': 'Localization SuiteApp',
    });

    // 4. Error response
    expect(parseInstalledBundlesResponse({ result: 'error' })).toEqual({});
    expect(parseInstalledBundlesResponse(null)).toEqual({});
  });

  it('reads and writes bundle cache with 24-hour expiration in storage', () => {
    expect(readBundleCache()).toEqual({});

    writeBundleCache({ '47138': 'Electronic Bank Payments' });
    expect(readBundleCache()).toEqual({ '47138': 'Electronic Bank Payments' });

    // Expired cache entry (> 24 hours)
    const expiredPayload = {
      '47138': {
        name: 'Electronic Bank Payments',
        timestamp: Date.now() - (25 * 60 * 60 * 1000),
      },
    };
    localStorage.setItem('nsp_bundle_name_cache', JSON.stringify(expiredPayload));
    expect(readBundleCache()).toEqual({});
  });

  it('fetches installed bundles via NetSuite RPC bridge', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        result: [
          { id: '47138', name: 'Electronic Bank Payments' },
        ],
      }),
    });

    const bundles = await fetchInstalledBundlesFromBridge(mockFetch as unknown as typeof fetch);
    expect(bundles).toEqual({ '47138': 'Electronic Bank Payments' });
    expect(mockFetch).toHaveBeenCalledWith(
      '/app/common/scripting/PlatformClientScriptHandler.nl',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('handles bridge fetch network failure gracefully', async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error('Network error'));
    const bundles = await fetchInstalledBundlesFromBridge(mockFetch as unknown as typeof fetch);
    expect(bundles).toEqual({});
  });

  it('creates Redwood-styled bundle badge with SVG package icon', () => {
    const badge = createBundleBadge(document, '47138', 'Electronic Bank Payments');
    expect(badge.className).toBe(BADGE_CLASS);
    expect(badge.getAttribute(APPLIED_ATTR)).toBe('true');
    expect(badge.textContent).toContain('Electronic Bank Payments');

    const svg = badge.querySelector('svg[data-nsp-icon]');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('data-nsp-icon')).toBe('package');
  });

  it('enriches folder elements in DOM and avoids double-enrichment', () => {
    document.body.innerHTML = `
      <div id="folder_tree">
        <span class="uir-tree-node-label">Bundle 47138</span>
        <span class="uir-tree-node-label">Templates</span>
        <a class="uir-tree-node" href="/app/common/media/mediaitemfolder.nl?id=100">Paquet 263544</a>
      </div>
    `;

    const map = {
      '47138': 'Electronic Bank Payments',
      '263544': 'SuiteApprovals',
    };

    const count = enrichBundleFolders(document, map);
    expect(count).toBe(2);

    const badges = document.querySelectorAll(`.${BADGE_CLASS}`);
    expect(badges).toHaveLength(2);
    expect(badges[0].textContent).toContain('Electronic Bank Payments');
    expect(badges[1].textContent).toContain('SuiteApprovals');

    // Subsequent run should not add duplicate badges
    const secondCount = enrichBundleFolders(document, map);
    expect(secondCount).toBe(0);
    expect(document.querySelectorAll(`.${BADGE_CLASS}`)).toHaveLength(2);
  });

  it('cleans up all injected badges and applied attributes on teardown', () => {
    document.body.innerHTML = `
      <div id="folder_tree">
        <span class="uir-tree-node-label">Bundle 47138</span>
      </div>
    `;

    enrichBundleFolders(document, { '47138': 'Electronic Bank Payments' });
    expect(document.querySelectorAll(`.${BADGE_CLASS}`)).toHaveLength(1);

    cleanupBundleFolderNames(document);
    expect(document.querySelectorAll(`.${BADGE_CLASS}`)).toHaveLength(0);
    expect(document.querySelector(`[${APPLIED_ATTR}]`)).toBeNull();
  });

  it('integrates with feature lifecycle and disposes safely', async () => {
    document.body.innerHTML = `
      <div id="folder_tree">
        <span class="uir-tree-node-label">Bundle 47138</span>
      </div>
    `;

    writeBundleCache({ '47138': 'Electronic Bank Payments' });

    const entry = await definition.loaders.content!();
    const scope = new LifecycleScope();

    await entry.onPageLoad?.({
      url: 'https://123456.app.netsuite.com/app/common/media/mediaitemfolders.nl',
      scope,
    });

    expect(document.querySelectorAll(`.${BADGE_CLASS}`)).toHaveLength(1);

    await scope.dispose();
    await scope.dispose();

    expect(document.querySelectorAll(`.${BADGE_CLASS}`)).toHaveLength(0);
    expect(scope.disposed).toBe(true);
  });
});
