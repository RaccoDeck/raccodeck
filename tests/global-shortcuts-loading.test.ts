// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import entry from '../src/modules/global-shortcuts-manager/module.entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { disposeLocaleRuntime, setTestLocale } from '../src/ui/i18n';
import type { FeaturePanelHelpers } from '../src/core/feature-contract';

// Configuration is supplied explicitly below; external services must not be used.
vi.mock('wxt/browser', () => ({ browser: {
  i18n: { getMessage: () => '', getUILanguage: () => 'en-US' },
  storage: { local: {
    get: async () => { throw new Error('Unexpected storage read'); },
    set: async () => { throw new Error('Storage writes forbidden'); },
  } },
  runtime: { sendMessage: async () => { throw new Error('Runtime dispatch forbidden'); } },
} }));

const scopes: LifecycleScope[] = [];
afterEach(async () => {
  for (const scope of scopes.splice(0)) await scope.dispose();
  document.body.replaceChildren();
  disposeLocaleRuntime();
});

const configurations = [
  { name: 'empty', json: '{"shortcuts":[]}', rows: 0, warning: false },
  { name: 'valid', json: '{"shortcuts":[{"label":"Search list","url":"/app/common/search/savedsearchlist.nl"}]}', rows: 1, warning: false },
  { name: 'mixed invalid', json: '{"shortcuts":[{"label":"Search list","url":"/app/common/search/savedsearchlist.nl"},{"label":"External","url":"https://example.com/app/center/card.nl"}]}', rows: 1, warning: true },
  { name: 'invalid JSON', json: '{', rows: 0, warning: true },
] as const;

describe.each([
  { locale: 'en', loading: 'Loading shortcut policy...', loaded: 'Shortcut policy loaded.', warning: 'Shortcut policy loaded with configuration errors.' },
  { locale: 'fr', loading: 'Chargement de la politique de raccourcis...', loaded: 'Politique de raccourcis chargée.', warning: 'Politique de raccourcis chargée avec des erreurs de configuration.' },
] as const)('Shortcut policy read status ($locale)', ({ locale, loading, loaded, warning }) => {
  it.each(configurations)('replaces Loading after rendering $name configuration', async configuration => {
    setTestLocale(locale);
    const scope = new LifecycleScope(); scopes.push(scope);
    const container = document.createElement('section');
    const footer = document.createElement('p');
    document.body.append(container, footer);
    const helpers: FeaturePanelHelpers = {
      close: () => { throw new Error('Close not part of render fixture'); },
      openFeature: async () => { throw new Error('Feature launch forbidden'); },
      setBusy: busy => { footer.setAttribute('aria-busy', String(busy)); },
      setStatus: status => {
        footer.textContent = typeof status === 'string' ? status : status.text;
        footer.dataset.tone = typeof status === 'string' ? 'neutral' : status.tone ?? 'neutral';
      },
    };
    const pending = entry.renderPanel!(container, {
      scope, url: 'https://12345.app.netsuite.com/app/center/card.nl',
      settings: { shortcutsJson: configuration.json },
    }, helpers);
    expect(footer.textContent).toBe(loading);
    await pending;
    expect(container.querySelectorAll('tbody tr').length).toBe(configuration.rows);
    expect(container.querySelector('pre') !== null).toBe(configuration.warning);
    expect(footer.textContent).toBe(configuration.warning ? warning : loaded);
    expect(footer.dataset.tone).toBe(configuration.warning ? 'warning' : 'success');
    if (configuration.rows) expect(container.querySelector('tbody')?.textContent).toContain('Search list');
    expect(container.querySelector('tbody')?.textContent ?? '').not.toContain('External');
  });
});
