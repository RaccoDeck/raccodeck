// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import type { FeaturePanelHelpers } from '../src/core/feature-contract';
import { launchFeature } from '../src/core/content-orchestrator';
import { openUatCompanion } from '../src/core/ui-kit/uat-companion';
import { getSearchAllCommandsAction } from '../src/core/quick-actions';
import paletteEntry, { getCommandPaletteDescriptors, getCommandShortcutRows } from '../src/modules/command-palette/module.entry';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';

const boundary = vi.hoisted(() => ({ launch: vi.fn(), companion: vi.fn(), fetch: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }), setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
// A denied/held launch boundary and an owned companion UI boundary only. No native
// receiver, command registry, role, setter, permission or successful native operation is mocked.
vi.mock('../src/core/content-orchestrator', () => ({ launchFeature: boundary.launch }));
vi.mock('../src/core/ui-kit/uat-companion', () => ({ openUatCompanion: boundary.companion }));

const URL = 'https://1234567.app.netsuite.com/app/crm/support/case.nl?id=42';
const scopes = new Set<LifecycleScope>();

function mount(shortcuts = false) {
  const host = document.createElement('div'); const root = host.attachShadow({ mode: 'open' });
  const container = document.createElement('div'); root.append(container); document.body.append(host);
  const scope = new LifecycleScope(); scopes.add(scope);
  const helpers: FeaturePanelHelpers = { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() };
  paletteEntry.renderPanel!(container, { url: URL, scope, frame: { isTopFrame: true },
    panelInput: shortcuts ? { commandPaletteView: 'shortcuts' } : undefined }, helpers);
  return { container, root, host, scope, helpers };
}

function filter(container: HTMLElement, text: string): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
  input.value = text; input.dispatchEvent(new Event('input', { bubbles: true }));
  return container.querySelector<HTMLInputElement>('input[type="search"]')!;
}

function browse(f: ReturnType<typeof mount>) {
  const button = f.container.querySelector<HTMLButtonElement>(`[data-command-id="${getSearchAllCommandsAction().id}"]`);
  expect(button).toBeTruthy(); button!.click();
}

async function flush() { for (let index = 0; index < 8; index++) await Promise.resolve(); }

beforeEach(async () => {
  disposeLocaleRuntime(); document.documentElement.innerHTML = '<head></head><body></body>';
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(URL);
  boundary.launch.mockReset().mockResolvedValue({ ok: false, error: 'Authored unavailable command transport' });
  boundary.companion.mockReset(); boundary.fetch.mockReset().mockRejectedValue(new Error('Fixture network unavailable'));
  vi.stubGlobal('fetch', boundary.fetch); await initializeLocale();
});

afterEach(async () => {
  try {
    for (const [url] of boundary.fetch.mock.calls) expect(new globalThis.URL(String(url)).pathname).toBe('/app/common/autosuggest.nl');
  } finally {
    for (const scope of scopes) await scope.dispose(); scopes.clear(); disposeLocaleRuntime();
    vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
    document.documentElement.innerHTML = '<head></head><body></body>';
  }
});

describe('Command Palette real owned presentation and locale service', () => {
  it.each([
    ['open-command-palette', 'Opens common RaccoDeck commands, copy actions, and NetSuite navigation shortcuts.', 'Ouvre les commandes RaccoDeck, actions de copie et raccourcis de navigation NetSuite.'],
    ['open-power-toys-shortcuts', 'Review commands and active keyboard shortcuts generated from the command registry.', 'Consultez les commandes et les raccourcis clavier actifs issus du registre de commandes.'],
    ['open-uat-companion', 'Interactive acceptance testing checklist partitioned by UI style (Classic, Redwood, Next).', 'Liste interactive de tests de recette organisée par style d’interface (Classic, Redwood, Next).'],
    ['open-sublist-workbench', 'Summarizes bounded visible sublists and, on explicit request, renders same-record read-only XML grids with completeness warnings.', 'Resume les sous-listes visibles avec des limites et, sur demande explicite, affiche des grilles XML du meme record en lecture seule avec des avertissements de completude.'],
  ])('translates the targeted %s description EN-FR-EN without replacing controls or changing command identity', async (id, english, french) => {
    const f = mount(); browse(f);
    const input = filter(f.container, 'open');
    const button = f.container.querySelector<HTMLButtonElement>(`[data-command-id="${id}"]`)!;
    expect(button).not.toBeNull();
    const description = button.querySelector<HTMLSpanElement>('span.muted')!;
    const descriptor = getCommandPaletteDescriptors(URL).find(candidate => candidate.id === id)!;
    const stable = { id: descriptor.id, group: descriptor.group, keywords: descriptor.keywords, shortcut: descriptor.shortcut };
    const suffix = descriptor.shortcut ? ` (${descriptor.shortcut})` : '';
    input.focus(); input.setSelectionRange(1, 4);
    expect(description.textContent).toBe(english + suffix);
    for (const [locale, expected] of [['fr', french], ['en', english]] as const) {
      await setLocalePreference(locale);
      expect(description.textContent).toBe(expected + suffix);
      expect(f.container.querySelector(`[data-command-id="${id}"]`)).toBe(button);
      expect(button.querySelector('span.muted')).toBe(description);
      expect(f.container.querySelector('input')).toBe(input);
      expect(input.value).toBe('open');
      expect([input.selectionStart, input.selectionEnd]).toEqual([1, 4]);
      expect(f.root.activeElement).toBe(input);
      const current = getCommandPaletteDescriptors(URL).find(candidate => candidate.id === id)!;
      expect({ id: current.id, group: current.group, keywords: current.keywords, shortcut: current.shortcut }).toEqual(stable);
      expect(getCommandShortcutRows(URL).find(row => row.id === id)?.description).toBe(expected);
    }
    expect(launchFeature).not.toHaveBeenCalled();
    expect(openUatCompanion).not.toHaveBeenCalled();
  });

  it('renders the French initial search, recommendations, guidance and controls', async () => {
    await setLocalePreference('fr'); const f = mount(); const input = f.container.querySelector<HTMLInputElement>('input')!;
    expect(input.getAttribute('aria-label')).toBe('Rechercher des commandes'); expect(input.placeholder).toBe('Rechercher des commandes...');
    expect(f.container.textContent).toContain('Recommandé pour cette page'); expect(f.container.textContent).toContain('Parcourir toutes les commandes');
    expect(f.container.textContent).toContain('Afficher les raccourcis');
    expect(f.container.textContent).toContain('Utilisez la recherche pour découvrir les fonctionnalités et le bouton RaccoDeck de la page pour les raccourcis en un clic.');
    expect(launchFeature).not.toHaveBeenCalled(); expect(openUatCompanion).not.toHaveBeenCalled();
  });

  it('updates an open focused search in place without changing draft, selection, commands or native DOM', async () => {
    const native = document.createElement('input'); native.id = 'memo'; native.value = 'Authored native value'; document.body.append(native);
    const f = mount(); browse(f); const input = filter(f.container, 'copy'); input.focus(); input.setSelectionRange(1, 3);
    const nodes = Array.from(f.container.querySelectorAll('button')), ids = nodes.map(node => node.dataset.commandId);
    const descriptors = getCommandPaletteDescriptors(URL).map(({ id, group, keywords, shortcut }) => ({ id, group, keywords, shortcut }));
    const nativeMarkup = native.outerHTML;
    await setLocalePreference('fr'); expect(input.getAttribute('aria-label')).toBe('Rechercher des commandes');
    expect(f.container.querySelector('input')).toBe(input); expect(input.value).toBe('copy'); expect(f.root.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([1, 3]); expect(Array.from(f.container.querySelectorAll('button'))).toEqual(nodes);
    expect(nodes.map(node => node.dataset.commandId)).toEqual(ids);
    expect(getCommandPaletteDescriptors(URL).map(({ id, group, keywords, shortcut }) => ({ id, group, keywords, shortcut }))).toEqual(descriptors);
    expect(native.outerHTML).toBe(nativeMarkup); expect(native.value).toBe('Authored native value');
    await setLocalePreference('en'); expect(input.getAttribute('aria-label')).toBe('Search commands'); expect(f.root.activeElement).toBe(input); expect(input.value).toBe('copy');
    expect(launchFeature).not.toHaveBeenCalled();
  });

  it('localizes visible group names while keeping technical groups/command identities unchanged', async () => {
    await setLocalePreference('fr'); const f = mount(); browse(f);
    const headings = Array.from(f.container.querySelectorAll('strong'), node => node.textContent);
    expect(headings).toContain('Ouvrir'); expect(headings).toContain('Page actuelle'); expect(headings).toContain('Naviguer');
    expect(f.container.querySelector('[data-command-id="copy-current-url"]')).toBeTruthy();
    expect(getCommandPaletteDescriptors(URL).find(node => node.id === 'copy-current-url')?.group).toBe('current-page');
  });

  it('renders French shortcut accessible names, caption, headers and display group through the real shortcut view', async () => {
    await setLocalePreference('fr'); const f = mount(true); const input = filter(f.container, 'copy-current-url');
    expect(input.getAttribute('aria-label')).toBe('Filtrer les raccourcis et les commandes'); expect(input.placeholder).toBe('Filtrer les raccourcis et les commandes...');
    expect(f.container.querySelector('button')?.textContent).toBe('Retour aux commandes');
    expect(f.container.querySelector('caption')?.textContent).toBe('Raccourcis des commandes RaccoDeck');
    expect(Array.from(f.container.querySelectorAll('th'), node => node.textContent)).toEqual(['Commande', 'Raccourci', 'Groupe', 'Description']);
    expect(Array.from(f.container.querySelectorAll('th')).every(node => node.getAttribute('scope') === 'col')).toBe(true);
    const cells = Array.from(f.container.querySelectorAll('tbody td'), node => node.textContent);
    expect(cells[2]).toBe('Page actuelle'); expect(cells[1]).toBe('Command Center');
    expect(getCommandShortcutRows(URL).find(row => row.id === 'copy-current-url')?.group).toBe('current-page');
  });

  it.each([
    ['__no_authored_command_091__', 0, 'No command rows.', 'Aucune ligne de commande.'],
    ['copy-current-url', 1, '1 command row.', '1 ligne de commande.'],
    ['open-role-', 4, '4 command rows.', '4 lignes de commande.'],
  ])('uses query %s with unchanged %i shortcut rows and exact zero/one/many grammar', async (query, count, english, french) => {
    const f = mount(true); const input = filter(f.container, String(query));
    expect(f.container.querySelectorAll('tbody tr')).toHaveLength(Number(count));
    const summary = f.container.querySelector('p.muted')!; expect(summary.textContent).toBe(`${english} This view is generated from the Command Center descriptor registry.`);
    const rows = Array.from(f.container.querySelectorAll('tbody tr')); input.focus(); input.setSelectionRange(0, 2);
    await setLocalePreference('fr'); expect(summary.textContent).toBe(`${french} Cette vue est générée à partir du registre des descripteurs du centre de commandes.`);
    expect(f.container.querySelector('input')).toBe(input); expect(Array.from(f.container.querySelectorAll('tbody tr'))).toEqual(rows); expect(f.root.activeElement).toBe(input);
  });

  it('localizes the owned autosuggest heading in place and preserves every authored native item byte', async () => {
    vi.useFakeTimers(); const title = 'Native record {title} 網', description = 'Native description / é';
    boundary.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ autofill: [{ key: '/app/crm/support/case.nl?id=7', sname: title, descr: description }] }) });
    const f = mount(); const input = filter(f.container, 'Native'); await vi.advanceTimersByTimeAsync(300); await flush();
    const item = f.container.querySelector<HTMLButtonElement>('[data-command-id="autosuggest-0"]')!; expect(item).toBeTruthy();
    const nodes = Array.from(item.childNodes), text = item.textContent; input.focus(); input.setSelectionRange(1, 4);
    await setLocalePreference('fr');
    expect(f.container.querySelector('#nsp-autosuggest-container > strong')?.textContent).toBe('Recherche globale (suggestions)');
    expect(f.container.querySelector('[data-command-id="autosuggest-0"]')).toBe(item); expect(Array.from(item.childNodes)).toEqual(nodes);
    expect(item.textContent).toBe(text); expect(item.querySelector('strong')?.textContent).toBe(title); expect(item.querySelector('span')?.textContent).toBe(description);
    expect(input.value).toBe('Native'); expect(f.root.activeElement).toBe(input); expect(boundary.fetch).toHaveBeenCalledOnce();
    expect(new globalThis.URL(boundary.fetch.mock.calls[0][0]).searchParams.get('cur_val')).toBe('Native'); expect(launchFeature).not.toHaveBeenCalled();
  });

  it('retains real pending command nodes/disabled/busy and refreshes the owned status without repeating dispatch', async () => {
    let finish!: (result: { ok: false; error: string }) => void;
    boundary.launch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const f = mount(); browse(f); const input = filter(f.container, 'page diagnostics');
    const button = f.container.querySelector<HTMLButtonElement>('[data-command-id="open-page-diagnostics"]')!; expect(button).toBeTruthy();
    const title = button.querySelector('strong')!.textContent!; button.click(); await flush(); input.focus(); input.setSelectionRange(1, 3);
    expect(button.disabled).toBe(true); expect(button.getAttribute('aria-busy')).toBe('true');
    await setLocalePreference('fr'); expect(f.helpers.setStatus).toHaveBeenLastCalledWith(`Exécution de ${title}...`);
    expect(f.container.querySelector('[data-command-id="open-page-diagnostics"]')).toBe(button); expect(button.disabled).toBe(true); expect(button.getAttribute('aria-busy')).toBe('true');
    expect(f.container.querySelector('input')).toBe(input); expect(input.value).toBe('page diagnostics'); expect(f.root.activeElement).toBe(input); expect([input.selectionStart, input.selectionEnd]).toEqual([1, 3]);
    expect(launchFeature).toHaveBeenCalledOnce(); expect(boundary.launch.mock.calls[0].slice(0, 3)).toEqual(['page-diagnostics', URL, { isTopFrame: true }]);
    finish({ ok: false, error: 'Authored denied transport detail' }); await flush();
    expect(f.helpers.setStatus).toHaveBeenLastCalledWith({ text: 'Authored denied transport detail', tone: 'error' }); expect(button.disabled).toBe(false); expect(launchFeature).toHaveBeenCalledOnce();
  });

  it('localizes completion and non-Error failure fallback for the existing owned companion UI command only', async () => {
    const f = mount(); browse(f); filter(f.container, 'UAT');
    const button = f.container.querySelector<HTMLButtonElement>('[data-command-id="open-uat-companion"]')!; expect(button).toBeTruthy(); const title = button.querySelector('strong')!.textContent!;
    await setLocalePreference('fr'); button.click(); await flush();
    expect(f.helpers.setStatus).toHaveBeenLastCalledWith({ text: `${title} terminé.`, tone: 'success' });
    boundary.companion.mockImplementationOnce(() => { throw 'Authored non-Error companion UI failure'; }); button.click(); await flush();
    expect(f.helpers.setStatus).toHaveBeenLastCalledWith({ text: `Échec de ${title}.`, tone: 'error' }); expect(launchFeature).not.toHaveBeenCalled();
  });

  it('stops all locale and pending feedback updates after actual owner disposal', async () => {
    let finish!: (result: { ok: false; error: string }) => void;
    boundary.launch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const f = mount(); browse(f); const input = filter(f.container, 'page diagnostics');
    f.container.querySelector<HTMLButtonElement>('[data-command-id="open-page-diagnostics"]')!.click(); await flush();
    await setLocalePreference('fr'); expect(input.getAttribute('aria-label')).toBe('Rechercher des commandes');
    await f.scope.dispose(); const calls = vi.mocked(f.helpers.setStatus).mock.calls.length;
    await setLocalePreference('en'); finish({ ok: false, error: 'Late authored denied transport' }); await flush();
    expect(input.getAttribute('aria-label')).toBe('Rechercher des commandes'); expect(vi.mocked(f.helpers.setStatus).mock.calls).toHaveLength(calls);
  });
});
