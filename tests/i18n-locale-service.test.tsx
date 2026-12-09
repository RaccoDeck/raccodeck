// @vitest-environment happy-dom

import React, { act, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  type StorageListener = (
    changes: Record<string, { newValue?: unknown; oldValue?: unknown }>,
    areaName: string,
  ) => void;
  const listeners = new Set<StorageListener>();
  const state: {
    browserLocale: string;
    preference?: unknown;
    readError?: Error;
  } = { browserLocale: 'en-US' };

  const browser = {
    i18n: {
      getMessage: vi.fn((key: string) =>
        key === 'browserOnlyKey' ? 'Texte fourni par le navigateur' : '',
      ),
      getUILanguage: vi.fn(() => state.browserLocale),
    },
    runtime: {
      id: 'nsp-i18n-test',
      sendMessage: vi.fn(async (request: {
        correlationId: string;
        mutation?: { type?: string; value?: unknown };
        schemaVersion: number;
        source: string;
      }) => {
        if (request.mutation?.type === 'ui.language-set') {
          const oldValue = state.preference;
          state.preference = request.mutation.value;
          for (const listener of listeners) {
            listener({
              uiLanguagePreference: {
                newValue: request.mutation.value,
                oldValue,
              },
            }, 'local');
          }
        }
        return {
          correlationId: request.correlationId,
          ok: true,
          schemaVersion: request.schemaVersion,
          source: request.source,
        };
      }),
    },
    storage: {
      local: {
        get: vi.fn(async () => {
          if (state.readError) throw state.readError;
          return state.preference === undefined
            ? {}
            : { uiLanguagePreference: state.preference };
        }),
      },
      onChanged: {
        addListener: vi.fn((listener: StorageListener) => listeners.add(listener)),
        removeListener: vi.fn((listener: StorageListener) => listeners.delete(listener)),
      },
    },
  };

  return { browser, listeners, state };
});

vi.mock('wxt/browser', () => ({ browser: mocks.browser }));

import {
  disposeLocaleRuntime,
  formatDate,
  formatNumber,
  getLocaleSnapshot,
  initializeLocale,
  resolveUiLanguage,
  setLocalePreference,
  t,
  translate,
  translatePlural,
} from '../src/ui/i18n';
import { useLocale } from '../src/ui/locale-react';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

async function settleLocaleChange(): Promise<void> {
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
}

describe('UI locale service', () => {
  beforeEach(() => {
    disposeLocaleRuntime();
    mocks.listeners.clear();
    mocks.state.browserLocale = 'en-US';
    mocks.state.preference = undefined;
    mocks.state.readError = undefined;
    mocks.browser.runtime.sendMessage.mockClear();
    mocks.browser.i18n.getMessage.mockClear();
    mocks.browser.i18n.getUILanguage.mockClear();
    document.documentElement.removeAttribute('data-nsp-extension-surface');
    document.documentElement.lang = 'en';
    document.title = '';
  });

  it('resolves explicit preferences independently from the browser and normalizes auto locale', () => {
    expect(resolveUiLanguage('en', 'fr-CA')).toBe('en');
    expect(resolveUiLanguage('fr', 'en-US')).toBe('fr');
    expect(resolveUiLanguage('auto', 'fr_CA')).toBe('fr');
    expect(resolveUiLanguage('auto', 'de-DE')).toBe('en');
  });

  it('loads an explicit locale, interpolates parameters, pluralizes, and falls back to English', async () => {
    mocks.state.preference = 'fr';
    mocks.state.browserLocale = 'en-US';

    await initializeLocale();

    expect(getLocaleSnapshot()).toMatchObject({
      language: 'fr',
      preference: 'fr',
      ready: true,
    });
    expect(translate('optionsNavOverview')).toBe('Vue d’ensemble');
    expect(translate('optionsModuleSearchPlaceholder')).toContain('Rechercher des modules');
    expect(translate('featureGroupRecordEditing')).toBe('Modification des enregistrements');
    expect(translate('featureRiskRead')).toBe('Lecture');
    expect(translate('optionsBulkTitle')).toBe('Activation groupée des modules');
    expect(translate('optionsBulkSupportedSummary', { params: { enabled: 5, total: 8 } }))
      .toBe('Modules pris en charge activés : 5 sur 8.');
    expect(translatePlural({
      one: 'optionsBulkUnavailableExcludedOne',
      other: 'optionsBulkUnavailableExcludedOther',
    }, 2)).toBe('2 modules indisponibles exclus.');
    expect(translate('optionsBulkAllModules')).toBe('Tous les modules');
    expect(translate('optionsBulkGroup')).toBe('Groupe');
    expect(translate('optionsEnabledLabel')).toBe('Activé');
    expect(translate('commonMixed')).toBe('Mixte');
    expect(translate('commonOn')).toBe('Activé');
    expect(translate('commonOff')).toBe('Désactivé');
    expect(translate('popupEnabledModules')).toBe('Fonctionnalités activées');
    expect(translatePlural({
      one: 'popupLauncherCountOne',
      other: 'popupLauncherCountOther',
    }, 2)).toBe('2 outils lançables');
    expect(translate('workbenchOpeningFeature', { params: { name: 'Inspecteur' } }))
      .toBe('Ouverture de Inspecteur…');
    expect(translatePlural({
      one: 'commonItemCountOne',
      other: 'commonItemCountOther',
    }, 1)).toBe('1 élément');
    expect(translatePlural({
      one: 'commonItemCountOne',
      other: 'commonItemCountOther',
    }, 2)).toBe('2 éléments');
    expect(formatNumber(1234.5)).toContain(',');
    const dateOptions: Intl.DateTimeFormatOptions = {
      day: '2-digit',
      month: '2-digit',
      timeZone: 'UTC',
      year: 'numeric',
    };
    expect(formatDate(Date.UTC(2026, 8, 9), dateOptions)).toBe(
      new Intl.DateTimeFormat('fr', dateOptions).format(Date.UTC(2026, 8, 9)),
    );
    expect(t('browserOnlyKey', 'English fallback')).toBe('English fallback');
  });

  it('uses browser auto-detection and reports storage read errors without blocking startup', async () => {
    mocks.state.browserLocale = 'fr-FR';
    mocks.state.readError = new Error('storage unavailable');

    await initializeLocale();

    expect(getLocaleSnapshot()).toMatchObject({
      error: 'storage unavailable',
      language: 'fr',
      preference: 'auto',
      ready: true,
    });
  });

  it('persists through the validated broker and follows cross-context storage changes', async () => {
    await initializeLocale();
    await setLocalePreference('fr');

    expect(mocks.browser.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        mutation: { type: 'ui.language-set', value: 'fr' },
      }),
    );
    expect(getLocaleSnapshot()).toMatchObject({ language: 'fr', preference: 'fr' });

    mocks.state.preference = 'en';
    for (const listener of mocks.listeners) {
      listener({ uiLanguagePreference: { newValue: 'en', oldValue: 'fr' } }, 'local');
    }
    await settleLocaleChange();
    expect(getLocaleSnapshot()).toMatchObject({ language: 'en', preference: 'en' });
  });

  it('keeps persistence failures observable and leaves the active locale intact', async () => {
    await initializeLocale();
    mocks.browser.runtime.sendMessage.mockRejectedValueOnce(new Error('write denied'));

    await expect(setLocalePreference('fr')).rejects.toThrow('write denied');

    expect(getLocaleSnapshot()).toMatchObject({
      error: 'write denied',
      language: 'en',
      preference: 'auto',
      ready: true,
    });
  });

  it('updates only marked extension documents', async () => {
    mocks.state.preference = 'fr';
    document.documentElement.setAttribute('data-nsp-extension-surface', 'options');
    const hostDocument = document.implementation.createHTMLDocument('NetSuite');
    hostDocument.documentElement.lang = 'de';
    const initialHostTitle = hostDocument.title;

    await initializeLocale({ document, surface: 'options' });
    await initializeLocale({ document: hostDocument, surface: 'options' });

    expect(document.documentElement.lang).toBe('fr');
    expect(document.title).toBe('RaccoDeck - Options');
    expect(hostDocument.documentElement.lang).toBe('de');
    expect(hostDocument.title).toBe(initialHostTitle);
  });

  it('rerenders React subscribers without remounting or losing local form state', async () => {
    await initializeLocale();
    let mounts = 0;
    function Probe() {
      const locale = useLocale();
      const [draft, setDraft] = useState('kept');
      useEffect(() => {
        mounts += 1;
      }, []);
      return (
        <div data-language={locale.language}>
          <span>{translate('optionsNavOverview')}</span>
          <button data-testid="change-draft" onClick={() => setDraft('unfinished form')} type="button">
            Change draft
          </button>
          <input onChange={(event) => setDraft(event.currentTarget.value)} value={draft} />
        </div>
      );
    }

    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<Probe />));
    const originalInput = container.querySelector('input')!;
    await act(async () => {
      (container.querySelector('[data-testid="change-draft"]') as HTMLButtonElement).click();
    });

    await act(async () => {
      await setLocalePreference('fr');
      await settleLocaleChange();
    });

    expect(container.dataset.language).toBeUndefined();
    expect(container.firstElementChild?.getAttribute('data-language')).toBe('fr');
    expect(container.querySelector('span')?.textContent).toBe('Vue d’ensemble');
    expect(container.querySelector('input')).toBe(originalInput);
    expect((container.querySelector('input') as HTMLInputElement).value).toBe('unfinished form');
    expect(mounts).toBe(1);
    await act(async () => root.unmount());
    container.remove();
  });
});
