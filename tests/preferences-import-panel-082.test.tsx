// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({
  locale: 'en' as 'en' | 'fr',
  // Authored projection labels, not evidence of production dictionary integration.
  french: {
    preferencesImportTitle: 'Vérifier l’import de préférences',
    preferencesRestoreTitle: 'Vérifier la restauration des préférences',
    preferencesImportSearch: 'Rechercher dans les changements à vérifier',
    preferencesImportImported: 'Import explicite',
    preferencesImportMigrated: 'Clé importée migrée',
    preferencesImportDefault: 'Valeur par défaut déduite ; clés absentes seulement',
    preferencesImportRestoreSource: 'Reçu vérifié',
    preferencesImportUnknownOwners: 'Les propriétaires non reconnus n’ont pas été appliqués',
    preferencesImportApply: 'Appliquer l’import vérifié',
    preferencesImportRestore: 'Restaurer les préférences vérifiées',
    preferencesImportReviewRestore: 'Vérifier la restauration',
    preferencesImportUncertain: 'Le résultat final enregistré n’est pas confirmé. Ne relancez pas l’opération et ne restaurez pas automatiquement. Actualisez les préférences avant une nouvelle revue.',
  } as Record<string, string>,
  get: vi.fn(() => { throw new Error('Unexpected storage read in controlled component test.'); }),
  set: vi.fn(() => { throw new Error('Unexpected storage write in controlled component test.'); }),
  sendMessage: vi.fn(() => { throw new Error('No production receiver exists in this controlled component test.'); }),
}));
vi.mock('wxt/browser', () => ({ browser: { storage: { local: { get: fixture.get, set: fixture.set } }, runtime: { sendMessage: fixture.sendMessage } } }));
vi.mock('../src/ui/i18n', () => ({ t: (key: string, fallback: string) => fixture.locale === 'fr' ? fixture.french[key] ?? fallback : fallback }));

import { PreferencesImportPanel, type PreferencesImportPanelProps, type PreferencesImportReview, type PreferencesImportOutcomeStatus, type PreferencesImportPanelState } from '../src/ui/components/PreferencesImportPanel';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let container: HTMLDivElement;
let root: Root;
let props: PreferencesImportPanelProps;

function review(): PreferencesImportReview {
  return {
    mode: 'import', sourceLabel: '<img src=x onerror=alert(1)> configuration.json', expiresAt: Date.now() + 30_000,
    toggleChanges: [{ featureId: 'alpha', before: false, after: true }, { featureId: 'beta', before: null, after: false }],
    settingChanges: [
      { featureId: 'alpha', key: 'enabled', before: { present: false }, after: { present: true, value: false }, source: 'imported' },
      { featureId: 'beta', key: 'text', before: { present: true, value: '' }, after: { present: true, value: '<script>literal</script>' }, source: 'migrated' },
      { featureId: 'beta', key: 'count', before: { present: false }, after: { present: true, value: 0 }, source: 'default' },
    ],
    warnings: ['A foreign owner is unapplied.'], unknownOwnerIds: ['foreign-owner'], consentFeatureIds: ['alpha'], permissionIds: ['contextMenus'],
  };
}

function render(update: Partial<PreferencesImportPanelProps> = {}) {
  props = { ...props, ...update };
  act(() => root.render(<PreferencesImportPanel {...props} />));
}
function node<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = container.querySelector<T>(`[data-testid="preferences-import-${id}"]`);
  if (!element) throw new Error(`Missing controlled component node: ${id}`);
  return element;
}
function click(id: string) { act(() => node<HTMLButtonElement>(id).click()); }

beforeEach(() => {
  fixture.locale = 'en'; vi.clearAllMocks();
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  props = { review: review(), outcome: null, state: 'ready', generation: 1, isCurrent: () => true,
    onApply: vi.fn(), onRestore: vi.fn(), onRefresh: vi.fn(), onDismiss: vi.fn() };
});
afterEach(() => {
  act(() => root.unmount()); container.remove(); vi.restoreAllMocks();
  expect(fixture.get).not.toHaveBeenCalled(); expect(fixture.set).not.toHaveBeenCalled(); expect(fixture.sendMessage).not.toHaveBeenCalled();
});

describe('controlled PreferencesImportPanel', () => {
  it('shows exact toggle/settings presence, false/zero and provenance as text, without applying', () => {
    render();
    expect(container.textContent).toContain('configuration.json');
    expect(container.textContent).toContain('Explicitly imported');
    expect(container.textContent).toContain('Migrated imported key');
    expect(container.textContent).toContain('Inferred default; absent keys only');
    expect(container.textContent).toContain('false'); expect(container.textContent).toContain('0');
    expect(container.textContent).toContain('Not saved; default'); expect(container.textContent).toContain('Off');
    expect(container.textContent).toContain('<script>literal</script>'); expect(container.querySelector('img, script')).toBeNull();
    expect(container.querySelectorAll('table caption')).toHaveLength(2);
    expect([...container.querySelectorAll('thead th')].every(th => th.getAttribute('scope') === 'col')).toBe(true);
    expect(node('apply').querySelector('svg[data-nsp-icon="check"]')).not.toBeNull();
    expect(props.onApply).not.toHaveBeenCalled(); expect(props.onRestore).not.toHaveBeenCalled();
  });

  it('calls Apply synchronously once and never creates an optimistic success', () => {
    let inClickStack = false;
    const apply = vi.fn(() => expect(inClickStack).toBe(true)); render({ onApply: apply });
    act(() => { inClickStack = true; node<HTMLButtonElement>('apply').click(); node<HTMLButtonElement>('apply').click(); inClickStack = false; });
    expect(apply).toHaveBeenCalledOnce(); expect(container.querySelector('[data-testid="preferences-import-outcome"]')).toBeNull();
    render({ state: 'busy' });
    expect(node<HTMLButtonElement>('apply').disabled).toBe(true); expect(node('notice').getAttribute('aria-busy')).toBe('true');
    expect(node('notice').textContent).toContain('cannot cancel'); expect(node<HTMLButtonElement>('dismiss').disabled).toBe(true);
  });

  it('allows only a verified owner receipt to open a restoration review after Apply in the same generation', () => {
    render(); click('apply');
    render({ review: null, state: 'idle', outcome: { status: 'applied-verified', canRestore: true, sourceLabel: 'configuration.json', unknownOwnerIds: ['foreign-owner'], warnings: ['Unapplied owner retained.'] } });
    expect(node('outcome').textContent).toContain('reading them back'); expect(node('restore').textContent).toBe('Review restoration');
    expect(container.textContent).toContain('foreign-owner'); expect(container.textContent).toContain('were not applied');
    click('restore'); click('restore'); expect(props.onRestore).toHaveBeenCalledOnce();
    render({ generation: 2, review: { ...review(), mode: 'restore', settingChanges: [{ featureId: 'alpha', key: 'enabled', before: { present: true, value: false }, after: { present: false }, source: 'restore' }] }, outcome: null, state: 'ready' });
    expect(node('apply').textContent).toBe('Restore reviewed preferences'); expect(container.textContent).toContain('Verified receipt');
    click('apply'); expect(props.onApply).toHaveBeenCalledTimes(2);
  });

  it.each(['loading', 'busy', 'expired', 'conflict', 'error', 'uncertain'] as PreferencesImportPanelState[])('blocks Apply for %s and shows only appropriate refresh controls', state => {
    render({ state }); click('apply'); expect(props.onApply).not.toHaveBeenCalled();
    expect(node('notice').getAttribute('data-state')).toBe(state);
    if (state === 'expired' || state === 'conflict' || state === 'error') { click('refresh'); expect(props.onRefresh).toHaveBeenCalledOnce(); }
    else expect(container.querySelector('[data-testid="preferences-import-refresh"]')).toBeNull();
    if (state === 'uncertain') { expect(node('notice').textContent).toContain('Do not retry'); expect(container.querySelector('[data-testid="preferences-import-restore"]')).toBeNull(); }
  });

  it.each(['applied-verified', 'applied-unknown', 'unchanged', 'cancelled', 'conflict', 'rejected', 'uncertain'] as PreferencesImportOutcomeStatus[])('renders the actual %s projection and refuses unverified Restore', status => {
    render({ review: null, state: 'idle', outcome: { status, canRestore: false, details: '<img>literal owner detail</img>' } });
    expect(node('outcome').getAttribute('data-outcome')).toBe(status); expect(node('outcome').getAttribute('role')).toBe('status');
    expect(node('outcome').getAttribute('aria-live')).toBe('polite'); expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('[data-testid="preferences-import-restore"]')).toBeNull(); expect(props.onRestore).not.toHaveBeenCalled();
    if (status === 'applied-unknown' || status === 'uncertain') { expect(node('outcome').textContent).toContain('unconfirmed'); expect(container.querySelector('[data-testid="preferences-import-refresh"]')).toBeNull(); }
  });

  it('ignores contradictory canRestore on an uncertain outcome', () => {
    render({ review: null, state: 'idle', outcome: { status: 'applied-unknown', canRestore: true } });
    expect(container.querySelector('[data-testid="preferences-import-restore"]')).toBeNull();
  });

  it('rechecks current generation ownership and deadline in the click stack', () => {
    let current = true; render({ isCurrent: () => current }); current = false;
    click('apply'); expect(props.onApply).not.toHaveBeenCalled();
    current = true; const deadline = props.review!.expiresAt; vi.spyOn(Date, 'now').mockReturnValue(deadline + 1);
    click('apply'); expect(props.onApply).not.toHaveBeenCalled();
    render(); expect(node('notice').getAttribute('data-state')).toBe('expired');
  });

  it('refuses an invalid expiry and a render already owned by another preference generation', () => {
    render({ review: { ...review(), expiresAt: Number.NaN } }); expect(node<HTMLButtonElement>('apply').disabled).toBe(true);
    render({ review: review(), isCurrent: () => false }); expect(node('notice').getAttribute('data-state')).toBe('conflict');
    click('apply'); expect(props.onApply).not.toHaveBeenCalled();
  });

  it('retains the same search input, query, focus and caret across generation and fixture locale changes', () => {
    render(); const search = node<HTMLInputElement>('search');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'alpha');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    search.focus(); search.setSelectionRange(1, 3);
    fixture.locale = 'fr'; render({ generation: 2, review: { ...review(), sourceLabel: 'new.json' }, focusOnOpen: true });
    expect(node('search')).toBe(search); expect(search.value).toBe('alpha'); expect(document.activeElement).toBe(search);
    expect(search.selectionStart).toBe(1); expect(search.selectionEnd).toBe(3);
    expect(container.textContent).toContain('Vérifier l’import'); expect(container.textContent).toContain('Import explicite');
    expect(container.textContent).not.toContain('Migrated imported key');
    expect(container.textContent).toContain('foreign-owner'); // Filtering never hides unapplied owners/warnings.
  });

  it('focuses only from its owning trigger/body and never takes focus from an unrelated control', () => {
    const trigger = document.createElement('button'); container.before(trigger); trigger.focus();
    render({ focusOnOpen: true, trigger }); expect(document.activeElement).toBe(node('title'));
    const foreign = document.createElement('input'); container.before(foreign); foreign.value = 'keep'; foreign.focus(); foreign.setSelectionRange(1, 2);
    render({ generation: 2, focusOnOpen: true, trigger });
    expect(document.activeElement).toBe(foreign); expect(foreign.selectionStart).toBe(1);
    trigger.remove(); foreign.remove();
  });

  it('dismisses only through the controlled callback and never handles Escape on a foreign layer', () => {
    render(); const foreign = document.createElement('button'); container.before(foreign);
    act(() => foreign.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(props.onDismiss).not.toHaveBeenCalled(); expect(node('panel')).toBeDefined();
    click('dismiss'); expect(props.onDismiss).toHaveBeenCalledOnce(); foreign.remove();
  });
});
