// @vitest-environment happy-dom
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPageReadMainWorldSource } from '../src/core/page-bridge/page-read-main-world';
import {
  isPageReadMainWorldResult, PAGE_READ_MAIN_WORLD_SOURCE,
  validatePageReadBridgeResult, validatePageReadData,
  type PageReadMainWorldResult,
} from '../src/core/messaging/page-read-operations';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { getObserverBusDiagnostics } from '../src/core/observer/observer-bus';
import type { SavedSearchDefinitionSnapshot } from '../src/core/page-bridge/page-bridge';
import { renderSavedSearchExporterPanel } from '../src/modules/saved-search-exporter/module.entry';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference, t } from '../src/ui/i18n';

const seams = vi.hoisted(() => ({ read: vi.fn(), fault: '', observe: undefined as (() => void) | undefined }));
vi.mock('../src/core/page-bridge/page-bridge', async original => ({
  ...await original<typeof import('../src/core/page-bridge/page-bridge')>(),
  readSavedSearchDefinition: seams.read,
}));
// Panel fault injection only: production-contract tests below call importActual.
vi.mock('../src/modules/saved-search-exporter/suitescript-export', async original => {
  const actual = await original<typeof import('../src/modules/saved-search-exporter/suitescript-export')>();
  const wrap = <A extends unknown[]>(id: string, generate: (...args: A) => string) => (...args: A): string => {
    seams.observe?.();
    if (seams.fault === id) throw new Error('PRIVATE_GENERATION_ERROR_115');
    return generate(...args);
  };
  return {
    ...actual,
    generateSuiteScript21: wrap('21', actual.generateSuiteScript21),
    generateSuiteScript10: wrap('10', actual.generateSuiteScript10),
    generateMoveAccountScript: wrap('move', actual.generateMoveAccountScript),
  };
});
vi.mock('../src/modules/saved-search-exporter/template-storage', async original => ({
  ...await original<typeof import('../src/modules/saved-search-exporter/template-storage')>(),
  getSavedSearchTemplates: async () => [],
}));
vi.mock('../src/core/ui-kit/workbench', () => ({ openWorkbench: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'en' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));

const actualGenerators = await vi.importActual<typeof import('../src/modules/saved-search-exporter/suitescript-export')>(
  '../src/modules/saved-search-exporter/suitescript-export',
);
const PAGE = 'https://fixture123.app.netsuite.com/app/common/search/search.nl?id=1598&e=T';
const PAYLOAD = { id: '1598', searchType: 'role' };
const options = { includeLabels: true, includeResultLoop: true, variableName: 'mySearch' };
const definition = (columns: unknown[] = [{ name: 'entityid' }]) => ({
  ...PAYLOAD, columns, filterExpression: [], settings: [],
});
const native = (columns: unknown[] = [{ name: 'entityid' }]) => ({
  searchType: 'role', columns, filterExpression: [], settings: [],
});
const generators = [
  ['21', (value: SavedSearchDefinitionSnapshot) => actualGenerators.generateSuiteScript21(value, options)],
  ['10', (value: SavedSearchDefinitionSnapshot) => actualGenerators.generateSuiteScript10(value, options)],
  ['move', (value: SavedSearchDefinitionSnapshot) => actualGenerators.generateMoveAccountScript(value)],
] as const;

// Actual packaged MAIN IIFE, source builder, envelope and result validators.
// Only N/search.load and the exact editor window are authored native seams.
async function read(search: Record<string, unknown>): Promise<PageReadMainWorldResult> {
  const load = vi.fn(() => search);
  const require = vi.fn((names: string[], done: (module: unknown) => void) => {
    expect(names).toEqual(['N/search']); done({ load });
  });
  const source = buildPageReadMainWorldSource({
    command: 'savedSearchDefinition', correlationId: 'identity-115-fixture',
    expiresAt: Date.now() + 5_000, pageUrl: PAGE, payload: PAYLOAD, source: PAGE_READ_MAIN_WORLD_SOURCE,
  });
  const response = await runInNewContext(source, {
    window: { location: new URL(PAGE), require }, URL, TextEncoder, Blob,
  }) as PageReadMainWorldResult;
  expect(load).toHaveBeenCalledExactlyOnceWith({ id: '1598' });
  expect(Object.keys(response).sort()).toEqual(['command', 'correlationId', 'result', 'source']);
  expect(response).toMatchObject({ command: 'savedSearchDefinition', correlationId: 'identity-115-fixture', source: PAGE_READ_MAIN_WORLD_SOURCE });
  expect(isPageReadMainWorldResult(response)).toBe(true);
  expect(validatePageReadBridgeResult('savedSearchDefinition', response.result, PAYLOAD)).toBe(true);
  return response;
}

const invalidColumns: Array<[string, unknown]> = [
  ['empty object', {}], ['missing name', { label: 'Visible label' }],
  ...[undefined, null, '', ' ', '\t\n', '\u00a0', 0, false, {}, [], new String('entityid')]
    .map((name, i): [string, unknown] => [`invalid name ${i}`, { name }]),
];
describe('115 production saved-search identity contracts', () => {
  it.each(invalidColumns)('MAIN rejects %s before a success envelope', async (_label, column) => {
    expect((await read(native([column]))).result.ok).toBe(false);
  });
  it.each(['', ' ', '\t\n'])('MAIN rejects blank native string column %j', async name => {
    expect((await read(native([name]))).result.ok).toBe(false);
  });
  it.each(invalidColumns)('typed data and success-envelope validators reject %s', (_label, column) => {
    const data = definition([column]);
    expect(validatePageReadData('savedSearchDefinition', data, PAYLOAD)).toBe(false);
    expect(validatePageReadBridgeResult('savedSearchDefinition', { ok: true, data }, PAYLOAD)).toBe(false);
    expect(isPageReadMainWorldResult({ command: 'savedSearchDefinition', correlationId: 'identity-115-fixture', source: PAGE_READ_MAIN_WORLD_SOURCE, result: { ok: true, data } })).toBe(false);
  });
  it.each(generators)('actual generator %s rejects every invalid identity before returning code', (_id, generate) => {
    for (const [, column] of invalidColumns) {
      expect(() => generate(definition([column]) as SavedSearchDefinitionSnapshot)).toThrow();
    }
    for (const columns of [null, 'entityid', ['entityid'], [{ name: 'x'.repeat(20_001) }]]) {
      expect(() => generate({ ...definition(), columns } as SavedSearchDefinitionSnapshot)).toThrow();
    }
  });
  it('rejects throwing serialization and name getters through MAIN and actual typed validation', async () => {
    const nativeColumns = [
      { name: 'entityid', toJSON() { throw new Error('PRIVATE_SERIALIZER'); } },
      Object.defineProperty({}, 'name', { enumerable: true, get() { throw new Error('PRIVATE_GETTER'); } }),
      { name: 'entityid', toJSON: () => ({ name: ' ' }) },
      Object.defineProperty({ name: 'entityid' }, 'toJSON', { get() { throw new Error('PRIVATE_SERIALIZER_GETTER'); } }),
    ];
    for (const column of nativeColumns) expect((await read(native([column]))).result.ok).toBe(false);
    const bad = [
      Object.defineProperty(definition(), 'toJSON', { value() { throw new Error('PRIVATE_SERIALIZER'); } }),
      definition([nativeColumns[1]]),
    ];
    for (const data of bad) {
      expect(validatePageReadData('savedSearchDefinition', data, PAYLOAD)).toBe(false);
      for (const [, generate] of generators) expect(() => generate(data as SavedSearchDefinitionSnapshot)).toThrow();
    }
  });
  it('preserves exact names, explicit joins, formulas, optional strings and simple string names', async () => {
    const exact = { name: '  formulatext  ', join: 'customer', formula: '{entityid}', function: '', label: '', summary: 'GROUP', sort: 'ASC', whenOrderedBy: 'entityid', whenOrderedByJoin: 'customer', whenOrderedByAlias: '' };
    const response = await read(native(['entityid', exact, { name: 'x'.repeat(20_000) }]));
    expect(response.result).toEqual({ ok: true, data: definition([{ name: 'entityid' }, exact, { name: 'x'.repeat(20_000) }]) });
    if (!response.result.ok) throw new Error('Expected exact declared projection');
    for (const [, generate] of generators) expect(generate(response.result.data as SavedSearchDefinitionSnapshot)).toContain('  formulatext  ');
    expect(actualGenerators.generateSuiteScript21(response.result.data as SavedSearchDefinitionSnapshot, options)).toContain('join: "customer"');
    expect(actualGenerators.generateSuiteScript21(response.result.data as SavedSearchDefinitionSnapshot, options)).toContain('formula: "{entityid}"');
  });
  it('retains optional null/undefined absence and serializer property fallback', async () => {
    const column = { name: 'entityid', join: 'customer', formula: null, label: undefined, toJSON() { return { name: 'serialized_name', label: '' }; } };
    expect((await read(native([column]))).result).toEqual({ ok: true, data: definition([{ name: 'serialized_name', join: 'customer', label: '' }]) });
  });
  it('preserves genuine empty arrays, exact five keys, existing limits and target correlation', async () => {
    const response = await read(native([]));
    expect(response.result).toEqual({ ok: true, data: definition([]) });
    for (const [, generate] of generators) expect(generate(definition([]) as SavedSearchDefinitionSnapshot)).toBeTypeOf('string');
    const boundary = definition(Array.from({ length: 500 }, () => ({ name: 'x'.repeat(20_000) })));
    expect(validatePageReadData('savedSearchDefinition', boundary, PAYLOAD)).toBe(false); // existing UTF-8 result limit
    for (const data of [
      { ...definition(), id: '1599' }, { ...definition(), extra: true },
      definition([{ name: 'x'.repeat(20_001) }]), definition(Array.from({ length: 501 }, () => ({ name: 'x' }))),
    ]) expect(validatePageReadData('savedSearchDefinition', data, PAYLOAD)).toBe(false);
  });
});

const scopes: LifecycleScope[] = [];
function mount() {
  const scope = new LifecycleScope(); scopes.push(scope);
  const host = document.createElement('div'); document.body.append(host);
  const container = document.createElement('div'); host.attachShadow({ mode: 'open' }).append(container);
  renderSavedSearchExporterPanel(container, { url: PAGE, scope });
  const element = <T extends HTMLElement = HTMLElement>(id: string): T => {
    const node = container.querySelector<T>(`[data-testid="saved-search-${id}"]`);
    expect(node).not.toBeNull(); return node!;
  };
  const code = (version: string) => element<HTMLTextAreaElement>(`code-${version}`);
  const button = (id: string) => element<HTMLButtonElement>(id);
  return { container, element, code, button };
}
const versions = ['21', '10', 'move'];
async function idle(panel: ReturnType<typeof mount>) {
  await vi.waitFor(() => expect(panel.button('load-definition').disabled).toBe(false));
}
function failed(panel: ReturnType<typeof mount>) {
  for (const version of versions) expect(panel.code(version).value).toBe('');
  expect(panel.button('copy-code').disabled).toBe(true);
  expect(panel.button('download-code').disabled).toBe(true);
  expect(panel.element('definition-status').textContent).toBe(t('savedSearchDefinitionFailed'));
  expect(panel.element('definition-status').getAttribute('aria-live')).toBe('polite');
  expect(panel.container.textContent).not.toContain('PRIVATE_');
}
describe('115 panel atomic generation (authored read seam and generator faults)', () => {
  beforeEach(async () => {
    seams.read.mockReset(); seams.fault = ''; seams.observe = undefined;
    document.body.replaceChildren(); document.title = '';
    (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(PAGE);
    disposeLocaleRuntime(); await initializeLocale();
    // The transport seam returns a definition read/validated by production MAIN.
    seams.read.mockImplementation(async () => (await read(native())).result);
  });
  afterEach(async () => {
    seams.observe = undefined; seams.fault = '';
    for (const scope of scopes.splice(0)) await scope.dispose();
    await vi.waitFor(() => expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0));
    disposeLocaleRuntime(); document.body.replaceChildren();
  });
  it('commits none of the three textareas while any format is still generating', async () => {
    const panel = mount();
    seams.observe = () => { for (const version of versions) expect(panel.code(version).value).toBe(''); };
    await idle(panel);
    expect(panel.button('copy-code').disabled).toBe(false);
    for (const version of versions) expect(panel.code(version).value).not.toBe('');
  });
  it.each(versions)('clears code and readiness when initial generator %s fails', async fault => {
    seams.fault = fault; const panel = mount(); await idle(panel); failed(panel);
    seams.fault = ''; panel.button('load-definition').click(); await idle(panel);
    expect(panel.button('copy-code').disabled).toBe(false);
  });
  it.each(versions)('clears all formats after refresh generator %s fails, retaining drafts', async fault => {
    const panel = mount(); await idle(panel);
    const variable = panel.element<HTMLInputElement>('variable-name'); variable.value = 'keptSearch';
    const labels = panel.element<HTMLInputElement>('include-labels'); labels.checked = false;
    const loop = panel.element<HTMLInputElement>('include-loop'); loop.checked = true;
    seams.fault = fault; panel.button('load-definition').click(); await idle(panel); failed(panel);
    expect(variable.value).toBe('keptSearch'); expect(labels.checked).toBe(false); expect(loop.checked).toBe(true);
  });
  it.each(versions.flatMap(fault => ['variable-name', 'include-labels', 'include-loop'].map(control => [fault, control])))('catches generator %s failure from %s input without retaining a snapshot', async (fault, control) => {
    const panel = mount(); await idle(panel);
    const variable = panel.element<HTMLInputElement>('variable-name'); variable.value = 'keptSearch';
    const labels = panel.element<HTMLInputElement>('include-labels'); labels.checked = false;
    const loop = panel.element<HTMLInputElement>('include-loop'); loop.checked = true;
    seams.fault = fault;
    expect(() => panel.element(control).dispatchEvent(new Event('input', { bubbles: true }))).not.toThrow();
    failed(panel); expect(variable.value).toBe('keptSearch'); expect(labels.checked).toBe(false); expect(loop.checked).toBe(true);
    seams.fault = '';
    variable.dispatchEvent(new Event('input', { bubbles: true })); failed(panel); // failed snapshot cannot silently regenerate
    panel.button('load-definition').click(); await idle(panel);
    expect(panel.code('21').value).toContain('const keptSearch');
  });
  it.each(['en', 'fr'] as const)('invalid success data during initial/refresh uses existing localized %s failure', async locale => {
    await setLocalePreference(locale);
    seams.read.mockResolvedValue({ ok: true, data: definition([{}]) });
    const panel = mount(); await idle(panel); failed(panel);
    seams.read.mockImplementation(async () => (await read(native())).result);
    panel.button('load-definition').click(); await idle(panel);
    expect(panel.button('copy-code').disabled).toBe(false);
    seams.read.mockResolvedValue({ ok: true, data: definition([{ name: ' ' }]) });
    panel.button('load-definition').click(); await idle(panel); failed(panel);
  });
  it.each([null, undefined])('rejects null or absent success data %j without a ready status', async data => {
    seams.read.mockResolvedValue({ ok: true, data });
    const panel = mount(); await idle(panel); failed(panel);
    seams.read.mockImplementation(async () => (await read(native())).result);
    panel.button('load-definition').click(); await idle(panel);
    expect(panel.button('copy-code').disabled).toBe(false);
    seams.read.mockResolvedValue({ ok: true, data });
    panel.button('load-definition').click(); await idle(panel); failed(panel);
  });
  it('clears prior outputs after a rejected read and preserves variable/checkbox input', async () => {
    const panel = mount(); await idle(panel);
    const variable = panel.element<HTMLInputElement>('variable-name'); variable.value = 'keptSearch';
    seams.read.mockRejectedValue(new Error('PRIVATE_READ_ERROR_115'));
    panel.button('load-definition').click(); await idle(panel); failed(panel);
    expect(variable.value).toBe('keptSearch');
  });
});
