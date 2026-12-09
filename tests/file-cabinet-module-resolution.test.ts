// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildNetSuiteSearchUrls,
  buildSuiteQLForModule,
  escapeSuiteQLLike,
  resolveFileWithSuiteQL,
} from '../src/modules/file-cabinet-editor-layout/module-resolution';
import type { ModuleInfo } from '../src/modules/suitescript-module-navigator/module.entry';

const moduleInfo: ModuleInfo = {
  fileName: "helper's.js",
  isExternalSuiteScript: true,
  path: "SuiteScripts/acme/helper's",
  type: 'SuiteScripts',
};

const helperModuleInfo: ModuleInfo = {
  fileName: 'helper.js',
  isExternalSuiteScript: true,
  path: 'SuiteScripts/acme/helper',
  type: 'SuiteScripts',
};

describe('File Cabinet editor module resolution', () => {
  beforeEach(() => {
    location.href = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=42&e=T';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps SuiteQL construction scoped and escapes string literals', () => {
    const query = buildSuiteQLForModule(moduleInfo);

    expect(query).toContain("name = 'helper''s.js'");
    expect(query).toContain("url LIKE '%SuiteScripts/acme/helper''s%'");
    expect(query).toContain('FROM file');
  });

  it('escapes SuiteQL LIKE wildcards instead of broadening the lookup', () => {
    expect(escapeSuiteQLLike(String.raw`SuiteScripts/100%_coverage\helper`)).toBe(
      String.raw`SuiteScripts/100\%\_coverage\\helper`,
    );
    expect(buildSuiteQLForModule(moduleInfo)).toContain("ESCAPE '\\'");
  });

  it('resolves the exact returned filename through the editor-owned explicit request', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      json: vi.fn().mockResolvedValue({
        items: [
          { id: 12, name: 'fallback.js' },
          { id: 42, name: "helper's.js" },
        ],
      }),
      ok: true,
      status: 200,
      statusText: 'OK',
      text: vi.fn().mockResolvedValue(''),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(resolveFileWithSuiteQL(moduleInfo)).resolves.toEqual({
      id: '42',
      name: "helper's.js",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/services/rest/query/v1/suiteql',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
  });

  it('uses the returned path to disambiguate duplicate filenames', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      json: vi.fn().mockResolvedValue({
        items: [
          { id: 12, name: "helper's.js", url: "/SuiteScripts/other/helper's.js" },
          { id: 42, name: "helper's.js", url: "/SuiteScripts/acme/helper's.js" },
        ],
      }),
      ok: true,
      status: 200,
      statusText: 'OK',
      text: vi.fn().mockResolvedValue(''),
    }));

    await expect(resolveFileWithSuiteQL(moduleInfo)).resolves.toEqual({
      id: '42',
      name: "helper's.js",
    });
  });

  it('returns no direct target when duplicate filenames remain ambiguous', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      json: vi.fn().mockResolvedValue({
        items: [
          { id: 12, name: "helper's.js", url: "/SuiteScripts/one/helper's.js" },
          { id: 42, name: "helper's.js", url: "/SuiteScripts/two/helper's.js" },
        ],
      }),
      ok: true,
      status: 200,
      statusText: 'OK',
      text: vi.fn().mockResolvedValue(''),
    }));

    await expect(resolveFileWithSuiteQL(moduleInfo)).resolves.toBeNull();
  });

  it('does not accept a similarly prefixed helper-old.js result for the helper module path', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      json: vi.fn().mockResolvedValue({
        items: [
          { id: 84, name: 'helper-old.js', url: '/SuiteScripts/acme/helper-old.js' },
        ],
      }),
      ok: true,
      status: 200,
      statusText: 'OK',
      text: vi.fn().mockResolvedValue(''),
    }));

    await expect(resolveFileWithSuiteQL(helperModuleInfo)).resolves.toBeNull();
  });

  it('does not treat a single non-exact SuiteQL result as an unambiguous target', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      json: vi.fn().mockResolvedValue({
        items: [
          { id: 85, name: 'unrelated.js', url: '/SuiteScripts/other/unrelated.js' },
        ],
      }),
      ok: true,
      status: 200,
      statusText: 'OK',
      text: vi.fn().mockResolvedValue(''),
    }));

    await expect(resolveFileWithSuiteQL(helperModuleInfo)).resolves.toBeNull();
  });

  it('builds encoded same-origin fallback search URLs', () => {
    const urls = buildNetSuiteSearchUrls(moduleInfo);

    expect(urls).toHaveLength(3);
    expect(urls.every((url) => new URL(url).origin === location.origin)).toBe(true);
    expect(urls[0]).toContain('File_NAME=helper%27s.js');
    expect(urls[1]).toContain('File_DESCRIPTION=SuiteScripts%2Facme%2Fhelper%27s');
  });
  it.each([
    ['duplicate names', ['SuiteScripts : Other : Helper', 'SuiteScripts : ACS : Lib : Helper'], '12'],
    ['wrong unique name', ['SuiteScripts : Other : Helper'], null],
    ['missing source folder', ['SuiteScripts : ACS : Lib : Helper'], null],
    ['ambiguous exact paths', ['SuiteScripts : ACS : Lib : Helper', 'SuiteScripts : ACS : Lib : Helper'], null],
    ['candidate cap', Array(11).fill('SuiteScripts : ACS : Lib : Helper'), null],
  ])('resolves relative paths using native folders: %s', async (scenario, folders, expected) => {
    const relative = { ...helperModuleInfo, fileName: 'Constants.js', path: './../Helper/Constants', type: 'Relative' as const };
    const sourceUrl = 'https://td3050000.app.netsuite.com/app/common/record/edittextmediaitem.nl?id=42&e=T';
    const candidates = folders.map((folder, i) => ({ id: String(i + 11), name: 'Constants.js', folder }));
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
      if (options.method === 'POST') return { ok: true, json: async () => ({ items: candidates }) };
      const id = new URL(url).searchParams.get('id');
      const folder = id === '42' ? (scenario === 'missing source folder' ? '' : 'SuiteScripts : ACS : Lib : Controller') : candidates.find(item => item.id === id)?.folder;
      return { ok: true, url, text: async () => folder ? `<div data-field-name="folder"><a href="/app/common/media/mediaitemfolders.nl?folder=1">${folder}</a></div>` : '<title>Unavailable</title>' };
    }));
    const result = await resolveFileWithSuiteQL(relative, undefined, sourceUrl);
    expect(result).toEqual(expected ? { id: expected, name: 'Constants.js' } : null);
  });

});
