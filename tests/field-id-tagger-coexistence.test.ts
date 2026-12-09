// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import fieldEntry from '../src/modules/field-id-overlay/module.entry';
import taggerEntry from '../src/modules/record-visual-tagger/module.entry';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({
  browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } },
}));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
vi.mock('../src/core/ui-kit/workbench', () => ({ openWorkbench: vi.fn() }));

const URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
const scopes = new Set<LifecycleScope>();

function scope(): LifecycleScope {
  const created = new LifecycleScope();
  scopes.add(created);
  return created;
}

function tag(id: string): HTMLElement | null {
  return document.getElementById('nsp-record-visual-tagger-container')?.shadowRoot
    ?.querySelector(`[data-testid="record-tag-${id}"]`) ?? null;
}

function badges(): HTMLElement[] {
  return Array.from(document.querySelectorAll('[data-nsp-field-id-badge="1"]'));
}

describe('field ID overlay and record visual tagger coexistence', () => {
  beforeEach(async () => {
    fieldEntry.onDisable?.({ url: URL });
    taggerEntry.onDisable?.({ url: URL });
    resetObserverBus();
    disposeLocaleRuntime();
    document.documentElement.innerHTML = readFileSync(resolve('tests/fixtures/fieldid-classic.html'), 'utf8');
    await initializeLocale();
    vi.useFakeTimers();
  });

  afterEach(async () => {
    fieldEntry.onDisable?.({ url: URL });
    taggerEntry.onDisable?.({ url: URL });
    for (const active of scopes) await active.dispose();
    scopes.clear();
    resetObserverBus();
    disposeLocaleRuntime();
    vi.useRealTimers();
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it.each(['fields-first', 'tagger-first'] as const)(
    'keeps the tagger live when field IDs are disabled after %s activation',
    async (order) => {
      const fieldScope = scope();
      const taggerScope = scope();
      const adapter = resolveNetSuiteUiAdapter(document);
      const startFields = () => fieldEntry.onEnable?.({ scope: fieldScope, settings: { visibility: 'show_all' }, uiAdapter: adapter, url: URL });
      const startTagger = () => taggerEntry.onEnable?.({ scope: taggerScope, settings: {}, uiAdapter: adapter, url: URL });
      const memo = document.querySelector<HTMLInputElement>('#memo')!;
      memo.value = 'Preserved native draft';

      if (order === 'fields-first') { startFields(); startTagger(); }
      else { startTagger(); startFields(); }
      await vi.advanceTimersByTimeAsync(250);
      expect(badges()).toHaveLength(5);
      expect(tag('status-approved')?.textContent).toBe('Paid In Full');
      expect(tag('entity-vip')).toBeTruthy();
      const taggerHost = document.getElementById('nsp-record-visual-tagger-container')!;

      fieldEntry.onDisable?.({ url: URL });
      expect(badges()).toHaveLength(0);
      expect(document.getElementById('nsp-record-visual-tagger-container')).toBe(taggerHost);
      expect(taggerScope.signal.aborted).toBe(false);
      expect(getObserverBusDiagnostics().activeSubscriptions).toBeGreaterThan(0);

      // Child-list replacements exercise both real consumers without relying on
      // happy-dom's broken repeated-observe characterData option update.
      document.getElementById('status_val')!.textContent = 'Pending Billing';
      await vi.advanceTimersByTimeAsync(250);
      expect(tag('status-pending')?.textContent).toBe('Pending Billing');
      await setLocalePreference('fr');
      await vi.advanceTimersByTimeAsync(250);
      expect(tag('status-pending')?.textContent).toBe('Pending Billing');
      expect(tag('entity-vip')?.textContent).toBe('Client VIP');
      expect(badges()).toHaveLength(0);
      expect(document.querySelector('#memo')).toBe(memo);
      expect(memo.value).toBe('Preserved native draft');
      expect(document.querySelector('#native-priority-help')?.textContent).toBe('Priority');

      await taggerScope.dispose();
      expect(document.querySelector('[data-nsp-placement-slot]')).toBeNull();
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    },
  );

  it.each(['fields-first', 'tagger-first'] as const)(
    'keeps field discovery live when the tagger is disabled after %s activation',
    async (order) => {
      const fieldScope = scope();
      const taggerScope = scope();
      const adapter = resolveNetSuiteUiAdapter(document);
      const startFields = () => fieldEntry.onEnable?.({ scope: fieldScope, settings: { visibility: 'show_all' }, uiAdapter: adapter, url: URL });
      const startTagger = () => taggerEntry.onEnable?.({ scope: taggerScope, settings: {}, uiAdapter: adapter, url: URL });
      if (order === 'fields-first') { startFields(); startTagger(); }
      else { startTagger(); startFields(); }
      await vi.advanceTimersByTimeAsync(250);
      expect(badges()).toHaveLength(5);

      taggerEntry.onDisable?.({ url: URL });
      expect(document.getElementById('nsp-record-visual-tagger-container')).toBeNull();
      expect(badges()).toHaveLength(5);
      expect(fieldScope.signal.aborted).toBe(false);
      document.getElementById('native-record-form')!.insertAdjacentHTML('beforeend', `
        <div class="uir-field-wrapper"><label for="custbody_delayed">Delayed native field</label><input id="custbody_delayed" value="Retained"></div>`);
      await vi.advanceTimersByTimeAsync(250);

      expect(badges()).toHaveLength(6);
      expect(document.getElementById('nsp-record-visual-tagger-container')).toBeNull();
      expect(document.querySelector<HTMLIFrameElement>('#classicIframe')).toBeNull();
      await fieldScope.dispose();
      expect(badges()).toHaveLength(0);
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
      expect(document.querySelector<HTMLInputElement>('#custbody_delayed')?.value).toBe('Retained');
    },
  );
});
