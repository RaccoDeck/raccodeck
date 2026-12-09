// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  getObserverBusDiagnostics,
  resetObserverBus,
  subscribeDomMutations,
} from '../src/core/observer/observer-bus';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { resolveNetSuitePageContext } from '../src/platform/netsuite/page-context';
import { createNetSuitePlacementLease } from '../src/platform/netsuite/placement-lease';
import {
  BUILTIN_TAG_RULES,
  entry,
  evaluateMatchingTags,
  mutationMayAffectVisualTags,
  renderTagPills,
  removeTagPills,
} from '../src/modules/record-visual-tagger/module.entry';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({
  browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } },
}));

// Persistence belongs to the locale-service tests. These module tests use the
// real locale service and packaged dictionaries with an isolated storage edge.
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));

const RECORD_URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
const taggerScopes = new Set<LifecycleScope>();

function createTaggerScope(): LifecycleScope {
  const scope = new LifecycleScope();
  taggerScopes.add(scope);
  return scope;
}

function loadTaggerFixture(mode: 'classic' | 'redwood'): void {
  document.documentElement.innerHTML = readFileSync(
    resolve('tests', 'fixtures', `record-visual-tagger-${mode}.html`),
    'utf8',
  );
}

function findTag(doc: Document, testId: string): HTMLElement | null {
  return doc.getElementById('nsp-record-visual-tagger-container')?.shadowRoot?.querySelector(`[data-testid="${testId}"]`) ?? null;
}

describe('record-visual-tagger module', () => {
  beforeEach(async () => {
    entry.onDisable?.({ url: RECORD_URL });
    resetObserverBus();
    disposeLocaleRuntime();
    document.documentElement.innerHTML = '<head></head><body></body>';
    removeTagPills(document);
    await initializeLocale();
  });

  it('filters refresh mutations to record title, status and entity evidence', () => {
    document.body.innerHTML = `
      <main></main>
      <div class="uir-page-title"><span class="title">Invoice</span></div>
      <div id="status_val">Pending Billing</div>
    `;
    const unrelated = document.createElement('div');
    const title = document.querySelector('.title')!;
    const status = document.getElementById('status_val')!;

    expect(mutationMayAffectVisualTags({
      target: document.body,
      addedNodes: [unrelated],
      removedNodes: [],
    } as unknown as MutationRecord)).toBe(false);
    expect(mutationMayAffectVisualTags({
      target: title,
      addedNodes: [document.createTextNode(' #INV-1')],
      removedNodes: [],
    } as unknown as MutationRecord)).toBe(true);
    expect(mutationMayAffectVisualTags({
      target: document.body,
      addedNodes: [status],
      removedNodes: [],
    } as unknown as MutationRecord)).toBe(true);
  });

  afterEach(async () => {
    entry.onDisable?.({ url: RECORD_URL });
    for (const scope of taggerScopes) await scope.dispose();
    taggerScopes.clear();
    resetObserverBus();
    disposeLocaleRuntime();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('evaluates status matching rules for pending and hold', () => {
    document.body.innerHTML = `
      <div class="uir-page-title">
        <span class="title">Sales Order</span>
      </div>
      <div id="status_val">Pending Billing</div>
      <div id="entity_display">Acme VIP Enterprise</div>
    `;

    const matched = evaluateMatchingTags(document, BUILTIN_TAG_RULES);
    expect(matched.map((m) => m.id)).toContain('status-pending');
    expect(matched.map((m) => m.id)).not.toContain('status-approved');
    expect(matched.map((m) => m.id)).toContain('entity-vip');
  });

  it('does not infer missing status or entity values from a matching title', () => {
    document.body.innerHTML = `
      <div class="uir-page-title"><span class="title">Approved VIP Enterprise order</span></div>
      <main>Credit Hold · Strategic Customer</main>`;

    expect(evaluateMatchingTags(document, BUILTIN_TAG_RULES)).toEqual([]);
  });

  it.each(['Not Approved', 'Unapproved', 'Not Closed', 'Not Paid In Full', 'Not On Hold'])(
    'does not assign a positive or blocking classification to the unrecognized status %s',
    (status) => {
      document.body.innerHTML = `
        <div class="uir-page-title"><span class="title">Sales Order</span></div>
        <div id="status_val"></div>`;
      document.getElementById('status_val')!.textContent = status;

      expect(evaluateMatchingTags(document, BUILTIN_TAG_RULES)).toEqual([]);
    },
  );

  it('ignores invalid custom expressions and absent dedicated fields without searching unrelated text', () => {
    document.body.innerHTML = '<div class="uir-page-title"><span class="title">Approved VIP</span></div>';
    const customRules = [
      { color: 'slate' as const, fieldHint: 'status', id: 'missing-status', label: 'Custom status', matchPattern: 'Approved' },
      { color: 'slate' as const, fieldHint: 'entity', id: 'missing-entity', label: 'Custom customer', matchPattern: 'VIP' },
      { color: 'slate' as const, id: 'invalid-regex', label: 'Invalid', matchPattern: '[' },
    ];

    expect(evaluateMatchingTags(document, customRules)).toEqual([]);
  });

  it('renders tag pills into the page title container', () => {
    document.body.innerHTML = `
      <div class="uir-page-title">
        <span class="title">Invoice #INV-2041</span>
      </div>
      <div id="status_val">Paid In Full</div>
    `;

    const matched = evaluateMatchingTags(document, BUILTIN_TAG_RULES);
    expect(matched.map((m) => m.id)).toContain('status-approved');

    const bar = renderTagPills(document, matched, RECORD_URL);
    expect(bar).not.toBeNull();
    expect(document.querySelector('[data-testid="record-visual-tagger-bar"]')).not.toBeNull();
    expect(findTag(document, 'record-tag-status-approved')).not.toBeNull();
    expect(findTag(document, 'record-tag-status-approved')?.textContent).toBe('Paid In Full');
    expect(bar?.shadowRoot?.querySelector('style')?.textContent).not.toContain('!important');
  });

  it('supports onEnable and onDisable lifecycle', () => {
    document.body.innerHTML = `
      <div class="uir-page-title">
        <span class="title">Sales Order</span>
      </div>
      <div id="status_val">Credit Hold</div>
    `;

    entry.onEnable?.({
      url: 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42',
      settings: {},
    });

    expect(findTag(document, 'record-tag-status-rejected-hold')).not.toBeNull();
    expect(findTag(document, 'record-tag-status-rejected-hold')?.textContent).toBe('Credit Hold');

    entry.onDisable?.({
      url: window.location.href,
      settings: {},
    });
    expect(document.querySelector('[data-testid="record-visual-tagger-bar"]')).toBeNull();
  });

  it.each(['classic', 'redwood'] as const)(
    'preserves native status, inputs and handlers while localizing only RaccoDeck labels in %s',
    async (mode) => {
      loadTaggerFixture(mode);
      document.documentElement.lang = 'de';
      const nativeTitle = document.title;
      const nativeInput = document.querySelector<HTMLInputElement>('#memo')!;
      const nativeForm = document.querySelector<HTMLFormElement>('#native-record-form')!;
      const nativeStatus = document.querySelector('#status_val, .uir-record-status')!;
      const statusLabel = nativeStatus.textContent;
      const submit = vi.fn((event: Event) => event.preventDefault());
      const inputChanged = vi.fn();
      nativeForm.addEventListener('submit', submit);
      nativeInput.addEventListener('change', inputChanged);
      nativeInput.value = 'Draft typed before the locale change';
      const scope = createTaggerScope();
      const context = { scope, settings: {}, uiAdapter: resolveNetSuiteUiAdapter(document), url: RECORD_URL };

      entry.onEnable?.(context);
      entry.onPageLoad?.(context);
      const host = document.getElementById('nsp-record-visual-tagger-container')!;
      expect(findTag(document, 'record-tag-entity-vip')?.textContent).toBe('VIP Customer');
      expect(host.shadowRoot?.querySelector('[aria-label="Record highlights"]')).toBeTruthy();
      expect(host.shadowRoot?.querySelector('[role="status"]')?.getAttribute('lang')).toBe('en');

      await setLocalePreference('fr');

      await vi.waitFor(() => {
        expect(findTag(document, 'record-tag-entity-vip')?.textContent).toBe('Client VIP');
        expect(host.shadowRoot?.querySelector('[aria-label="Repères de la fiche"]')).toBeTruthy();
      });
      expect(document.getElementById('nsp-record-visual-tagger-container')).toBe(host);
      expect(host.shadowRoot?.querySelector('[role="status"]')?.getAttribute('lang')).toBe('fr');
      expect(findTag(document, 'record-tag-entity-vip')?.getAttribute('lang')).toBe('fr');
      expect(host.shadowRoot?.querySelector('[data-testid^="record-tag-status-"]')?.textContent).toBe(statusLabel);
      expect(host.shadowRoot?.querySelector('[data-testid^="record-tag-status-"]')?.getAttribute('lang')).toBe('de');
      expect(document.documentElement.lang).toBe('de');
      expect(document.title).toBe(nativeTitle);
      expect(document.querySelector('#memo')).toBe(nativeInput);
      expect(nativeInput.value).toBe('Draft typed before the locale change');
      expect(nativeStatus.textContent).toBe(statusLabel);
      expect(submit).not.toHaveBeenCalled();
      expect(inputChanged).not.toHaveBeenCalled();

      await setLocalePreference('en');
      await vi.waitFor(() => {
        expect(findTag(document, 'record-tag-entity-vip')?.textContent).toBe('VIP Customer');
      });
      entry.onDisable?.({ url: RECORD_URL });

      expect(document.querySelector('[data-nsp-placement-slot]')).toBeNull();
      expect(document.querySelector('#memo')).toBe(nativeInput);
      expect(nativeInput.value).toBe('Draft typed before the locale change');
      // A local synthetic event proves the native handler is retained; it never
      // activates Save or submits the browser form.
      nativeInput.dispatchEvent(new Event('change'));
      expect(inputChanged).toHaveBeenCalledOnce();
      expect(submit).not.toHaveBeenCalled();
    },
  );

  it('renders only catalog SVG icons and preserves user-supplied custom labels', async () => {
    loadTaggerFixture('classic');
    document.documentElement.lang = 'es';
    const inheritedPropertyNames = ['toString', 'constructor', '__proto__'];
    const customRules = [
      { color: 'sky' as const, fieldHint: 'entity', icon: 'star', id: 'known-svg', label: 'Custom label unchanged', matchPattern: 'VIP' },
      { color: 'sky' as const, fieldHint: 'entity', icon: '⚡', id: 'unknown-text-icon', label: 'Unknown icon omitted', matchPattern: 'VIP' },
      { color: 'sky' as const, fieldHint: 'entity', icon: '<img src=x onerror=alert(1)>', id: 'markup-icon', label: '<b>Plain user label</b>', matchPattern: 'VIP' },
      ...inheritedPropertyNames.map((icon) => ({
        color: 'sky' as const, fieldHint: 'entity', icon, id: `unknown-${icon}`, label: `Ignored icon ${icon}`, matchPattern: 'VIP',
      })),
    ];
    await setLocalePreference('fr');
    const host = renderTagPills(document, evaluateMatchingTags(document, customRules), RECORD_URL)!;
    const known = findTag(document, 'record-tag-known-svg')!;
    const unknown = findTag(document, 'record-tag-unknown-text-icon')!;
    const markup = findTag(document, 'record-tag-markup-icon')!;

    expect(known.textContent).toBe('Custom label unchanged');
    expect(known.lang).toBe('es');
    expect(known.querySelector('svg')?.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(known.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(unknown.textContent).toBe('Unknown icon omitted');
    expect(unknown.querySelector('svg, .nsp-record-tag-icon')).toBeNull();
    expect(markup.textContent).toBe('<b>Plain user label</b>');
    expect(host.shadowRoot?.querySelector('img, b, script')).toBeNull();
    expect(host.shadowRoot?.textContent).not.toContain('⚡');
    for (const icon of inheritedPropertyNames) {
      const badge = findTag(document, `record-tag-unknown-${icon}`)!;
      expect(badge.textContent).toBe(`Ignored icon ${icon}`);
      expect(badge.querySelector('svg, .nsp-record-tag-icon')).toBeNull();
    }
  });

  it('does not inject through an arbitrary heading or an unrecognized route', () => {
    document.body.innerHTML = '<h1>Unrelated heading</h1><span id="status_val">Approved</span>';
    const matches = evaluateMatchingTags(document, BUILTIN_TAG_RULES);
    expect(matches).toHaveLength(1);
    expect(renderTagPills(document, matches, RECORD_URL)).toBeNull();

    document.body.innerHTML = '<div class="uir-page-title"><span class="title">Sales Order</span></div>';
    expect(renderTagPills(document, matches, 'https://1234567.app.netsuite.com/next/unknown')).toBeNull();
    expect(document.getElementById('nsp-record-visual-tagger-container')).toBeNull();
  });

  it('does not adopt or remove a foreign node that happens to use its host ID', () => {
    loadTaggerFixture('classic');
    const foreign = document.createElement('span');
    foreign.id = 'nsp-record-visual-tagger-container';
    foreign.dataset.nspInjected = 'other-feature';
    foreign.textContent = 'Another feature owns this node';
    document.querySelector('.uir-page-title')!.append(foreign);

    const matches = evaluateMatchingTags(document, BUILTIN_TAG_RULES);
    expect(renderTagPills(document, matches, RECORD_URL)).toBeNull();
    expect(renderTagPills(document, [], RECORD_URL)).toBeNull();
    removeTagPills(document);

    expect(document.getElementById('nsp-record-visual-tagger-container')).toBe(foreign);
    expect(foreign.textContent).toBe('Another feature owns this node');
    expect(foreign.dataset.nspInjected).toBe('other-feature');
    expect(foreign.shadowRoot).toBeNull();
  });

  it('blocks runtime placement on a foreign host ID collision and leaves its owner intact on disable', async () => {
    loadTaggerFixture('classic');
    const foreign = document.createElement('span');
    foreign.id = 'nsp-record-visual-tagger-container';
    foreign.dataset.nspInjected = 'other-feature';
    foreign.textContent = 'Foreign owner';
    document.querySelector('.uir-page-title')!.append(foreign);
    const reportState = vi.fn();

    entry.onEnable?.({ reportState, settings: {}, url: RECORD_URL });
    await Promise.resolve();

    expect(reportState).toHaveBeenLastCalledWith('blocked', 'anchor-unavailable');
    expect(document.querySelectorAll('#nsp-record-visual-tagger-container')).toHaveLength(1);
    expect(document.querySelector('[data-nsp-injected="record-visual-tagger"]')).toBeNull();
    entry.onDisable?.({ url: RECORD_URL });
    expect(document.getElementById('nsp-record-visual-tagger-container')).toBe(foreign);
    expect(foreign.dataset.nspInjected).toBe('other-feature');
    expect(foreign.shadowRoot).toBeNull();
    expect(foreign.textContent).toBe('Foreign owner');
  });

  it('applies the built-in rule toggle without changing native data or retaining disabled badges', () => {
    loadTaggerFixture('classic');
    const nativeStatus = document.querySelector('#status_val')!;
    const reportState = vi.fn();

    entry.onEnable?.({ reportState, settings: { enableBuiltinRules: false }, url: RECORD_URL });
    expect(document.getElementById('nsp-record-visual-tagger-container')).toBeNull();
    expect(reportState).toHaveBeenLastCalledWith('not-applicable');

    entry.onEnable?.({ reportState, settings: { enableBuiltinRules: true }, url: RECORD_URL });
    expect(findTag(document, 'record-tag-status-approved')?.textContent).toBe('Paid In Full');

    entry.onEnable?.({ reportState, settings: { enableBuiltinRules: false }, url: RECORD_URL });
    expect(document.getElementById('nsp-record-visual-tagger-container')).toBeNull();
    expect(document.querySelector('[data-nsp-placement-slot]')).toBeNull();
    expect(document.querySelector('#status_val')).toBe(nativeStatus);
    expect(nativeStatus.textContent).toBe('Paid In Full');
  });

  it('refuses conflicting native status evidence instead of choosing the first matching node', () => {
    document.body.innerHTML = `
      <div class="uir-page-title"><span class="title">Sales Order</span></div>
      <span id="status_val">Approved</span><span class="uir-record-status">Credit Hold</span>`;

    expect(evaluateMatchingTags(document, BUILTIN_TAG_RULES)).toEqual([]);
  });

  it('accepts duplicate matching native status labels but excludes another feature’s injected evidence', () => {
    document.body.innerHTML = `
      <div class="uir-page-title"><span class="title">Sales Order</span></div>
      <span id="status_val">Credit Hold</span><span class="uir-record-status">Credit Hold</span>
      <aside data-nsp-injected="another-feature">
        <span class="uir-record-status">Approved</span><span class="uir-entity-name">VIP Customer</span>
      </aside>`;

    const matches = evaluateMatchingTags(document, BUILTIN_TAG_RULES);
    expect(matches.map((tag) => tag.id)).toEqual(['status-rejected-hold']);
    expect(matches[0].label).toBe('Credit Hold');
  });

  it('keeps one host across repeated enables and removes tags when native evidence disappears', async () => {
    vi.useFakeTimers();
    loadTaggerFixture('classic');
    const scope = createTaggerScope();
    const context = { scope, settings: {}, uiAdapter: resolveNetSuiteUiAdapter(document), url: RECORD_URL };

    entry.onEnable?.(context);
    entry.onPageLoad?.(context);
    entry.onEnable?.(context);
    entry.onPageLoad?.(context);
    await vi.advanceTimersByTimeAsync(250);
    expect(document.querySelectorAll('[data-testid="record-visual-tagger-bar"]')).toHaveLength(1);

    document.getElementById('status_val')!.remove();
    document.getElementById('entity_display')!.remove();
    await vi.advanceTimersByTimeAsync(250);

    expect(document.querySelector('[data-testid="record-visual-tagger-bar"]')).toBeNull();
    expect(document.querySelector('[data-nsp-placement-slot]')).toBeNull();
    expect(document.querySelector('.uir-page-title .title')?.textContent).toBe('Sales Order #SO-FIXTURE');
  });

  it.each([
    { mode: 'classic' as const, selector: '#status_val', attribute: 'id' },
    { mode: 'redwood' as const, selector: '.uir-record-status', attribute: 'class' },
  ])('removes a stale status when its native $attribute identifier disappears in $mode', async ({ mode, selector, attribute }) => {
    vi.useFakeTimers();
    loadTaggerFixture(mode);
    const nativeStatus = document.querySelector(selector)!;
    const statusText = nativeStatus.textContent;
    const scope = createTaggerScope();
    entry.onEnable?.({ scope, settings: {}, url: RECORD_URL });
    await vi.advanceTimersByTimeAsync(250);
    const host = document.getElementById('nsp-record-visual-tagger-container')!;
    expect(host.shadowRoot?.querySelector('[data-testid^="record-tag-status-"]')).toBeTruthy();

    nativeStatus.removeAttribute(attribute);
    await vi.advanceTimersByTimeAsync(250);

    expect(host.shadowRoot?.querySelector('[data-testid^="record-tag-status-"]')).toBeNull();
    expect(findTag(document, 'record-tag-entity-vip')).toBeTruthy();
    expect(nativeStatus.isConnected).toBe(true);
    expect(nativeStatus.textContent).toBe(statusText);
  });

  it('follows native input value changes through scoped input/change events without editing the record', async () => {
    vi.useFakeTimers();
    loadTaggerFixture('classic');
    const entity = document.createElement('input');
    entity.id = 'entity_display';
    entity.value = 'Ordinary customer';
    document.getElementById('entity_display')!.replaceWith(entity);
    const scope = createTaggerScope();
    entry.onEnable?.({ scope, settings: {}, url: RECORD_URL });
    await vi.advanceTimersByTimeAsync(250);
    expect(findTag(document, 'record-tag-entity-vip')).toBeNull();

    entity.value = 'Acme VIP Enterprise';
    entity.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(250);
    expect(findTag(document, 'record-tag-entity-vip')).toBeTruthy();
    expect(entity.value).toBe('Acme VIP Enterprise');

    entity.value = 'Ordinary customer';
    entity.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(250);
    expect(findTag(document, 'record-tag-entity-vip')).toBeNull();
    expect(entity.value).toBe('Ordinary customer');
    expect(findTag(document, 'record-tag-status-approved')?.textContent).toBe('Paid In Full');

    entry.onDisable?.({ url: RECORD_URL });
    entity.value = 'New VIP after disable';
    entity.dispatchEvent(new Event('input', { bubbles: true }));
    entity.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(250);
    expect(document.getElementById('nsp-record-visual-tagger-container')).toBeNull();
    expect(entity.value).toBe('New VIP after disable');
  });

  it('refreshes character data through shared observers and stops on disable without disposing another subscriber', async () => {
    vi.useFakeTimers();
    loadTaggerFixture('classic');
    const otherSubscriber = vi.fn();
    const baseline = getObserverBusDiagnostics().activeSubscriptions + 1;
    const scope = createTaggerScope();
    const context = { scope, settings: {}, uiAdapter: resolveNetSuiteUiAdapter(document), url: RECORD_URL };

    // happy-dom 20.9.0 does not update its internal mutationListener.options when
    // observe() is called again on a target. Starting the tagger first gives the
    // real observer its full options immediately. The dedicated observer-bus
    // tests cover widening against a standards-faithful observer; the inverse
    // activation order also belongs to real-browser qualification.
    entry.onEnable?.(context);
    entry.onPageLoad?.(context);
    const unsubscribeOther = subscribeDomMutations('tagger-test-other-feature', otherSubscriber, document.documentElement);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBeGreaterThan(baseline);
    // Let initial locale/setup microtasks settle so only the subsequent native
    // characterData notification can cause this status refresh.
    await vi.advanceTimersByTimeAsync(250);
    document.getElementById('status_val')!.firstChild!.textContent = 'Pending Billing';
    await vi.advanceTimersByTimeAsync(250);
    expect(findTag(document, 'record-tag-status-pending')?.textContent).toBe('Pending Billing');
    expect(findTag(document, 'record-tag-status-approved')).toBeNull();

    entry.onDisable?.({ url: RECORD_URL });
    expect(scope.signal.aborted).toBe(false);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(baseline);
    otherSubscriber.mockClear();
    document.getElementById('status_val')!.textContent = 'Approved';
    await setLocalePreference('fr');
    await vi.advanceTimersByTimeAsync(9_000);

    expect(document.querySelector('[data-testid="record-visual-tagger-bar"]')).toBeNull();
    expect(document.querySelector('[data-nsp-placement-slot]')).toBeNull();
    expect(otherSubscriber).toHaveBeenCalled();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(baseline);
    unsubscribeOther();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it('does not reattach after a pending placement and module scope have been aborted', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<span id="status_val">Credit Hold</span>';
    const scope = createTaggerScope();
    const context = { scope, settings: {}, url: RECORD_URL };
    entry.onEnable?.(context);
    entry.onPageLoad?.(context);

    await scope.dispose();
    document.body.insertAdjacentHTML('afterbegin', '<div class="uir-page-title"><span class="title">Sales Order</span></div>');
    await setLocalePreference('fr');
    await vi.advanceTimersByTimeAsync(9_000);

    expect(document.getElementById('nsp-record-visual-tagger-container')).toBeNull();
    expect(document.querySelector('[data-nsp-placement-slot]')).toBeNull();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it('distinguishes unavailable native evidence from a recognized record with no matching rule', () => {
    const reportState = vi.fn();
    document.body.innerHTML = '<div class="uir-page-title"><span class="title">Sales Order</span></div>';

    entry.onEnable?.({ reportState, settings: {}, url: RECORD_URL });
    expect(reportState).toHaveBeenLastCalledWith('blocked', 'ui-unavailable');
    expect(document.getElementById('nsp-record-visual-tagger-container')).toBeNull();
    entry.onDisable?.({ url: RECORD_URL });

    document.body.insertAdjacentHTML('beforeend', '<span id="status_val">Awaiting custom review</span>');
    entry.onEnable?.({ reportState, settings: {}, url: RECORD_URL });
    expect(reportState).toHaveBeenLastCalledWith('not-applicable');
    expect(document.getElementById('nsp-record-visual-tagger-container')).toBeNull();
  });

  it('reattaches to a replaced SPA title without keeping old record badges or duplicate hosts', async () => {
    vi.useFakeTimers();
    loadTaggerFixture('classic');
    const scope = createTaggerScope();
    const context = { scope, settings: {}, uiAdapter: resolveNetSuiteUiAdapter(document), url: RECORD_URL };
    entry.onEnable?.(context);
    entry.onPageLoad?.(context);
    const previousTitle = document.querySelector('.uir-page-title')!;

    previousTitle.outerHTML = '<div class="uir-page-title"><span class="title">Sales Order #SO-NEW</span></div>';
    document.getElementById('status_val')!.textContent = 'Pending Fulfillment';
    document.getElementById('entity_display')!.textContent = 'Ordinary customer';
    await vi.advanceTimersByTimeAsync(250);

    const currentTitle = document.querySelector('.uir-page-title')!;
    expect(currentTitle).not.toBe(previousTitle);
    expect(currentTitle.querySelectorAll('[data-testid="record-visual-tagger-bar"]')).toHaveLength(1);
    expect(findTag(document, 'record-tag-status-pending')?.textContent).toBe('Pending Fulfillment');
    expect(findTag(document, 'record-tag-status-approved')).toBeNull();
    expect(findTag(document, 'record-tag-entity-vip')).toBeNull();
    expect(previousTitle.querySelector('[data-testid="record-visual-tagger-bar"]')).toBeNull();
  });

  it('follows an embedded Classic iframe replacement and ignores later changes in the detached record', async () => {
    vi.useFakeTimers();
    document.documentElement.innerHTML = `<head></head><body data-page-theme="next">
      <h1 data-automation-id="header-title-wrapper"><span data-automation-id="ns-ui-header-title-text">SO-NEXT</span></h1>
      <iframe id="classicIframe"></iframe>
    </body>`;
    const originalFrame = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    const originalDocument = originalFrame.contentDocument!;
    originalDocument.body.innerHTML = `
      <span class="uir-record-status">Pending Billing</span>
      <div data-field-name="entity"><span class="uir-field">Strategic Customer</span></div>`;
    const originalStatus = originalDocument.querySelector('.uir-record-status')!;
    const originalEntity = originalDocument.querySelector('.uir-field')!;
    const scope = createTaggerScope();
    const url = 'https://1234567.app.netsuite.com/next/sales-order/42';
    const context = { scope, uiAdapter: resolveNetSuiteUiAdapter(document), url };
    entry.onEnable?.(context);
    entry.onPageLoad?.(context);
    expect(findTag(document, 'record-tag-status-pending')).toBeTruthy();
    expect(findTag(document, 'record-tag-entity-vip')).toBeTruthy();
    const initialSubscriptionCount = getObserverBusDiagnostics().activeSubscriptions;

    const replacement = document.createElement('iframe');
    replacement.id = 'classicIframe';
    originalFrame.replaceWith(replacement);
    const replacementDocument = replacement.contentDocument!;
    replacementDocument.body.innerHTML = `
      <span class="uir-record-status">Credit Hold</span>
      <div data-field-name="entity"><span class="uir-field">Ordinary customer</span></div>`;
    replacement.dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(250);

    expect(findTag(document, 'record-tag-status-rejected-hold')?.textContent).toBe('Credit Hold');
    expect(findTag(document, 'record-tag-status-pending')).toBeNull();
    expect(findTag(document, 'record-tag-entity-vip')).toBeNull();
    expect(document.querySelectorAll('[data-testid="record-visual-tagger-bar"]')).toHaveLength(1);
    expect(replacementDocument.getElementById('nsp-record-visual-tagger-container')).toBeNull();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(initialSubscriptionCount);

    originalStatus.textContent = 'Approved';
    originalEntity.textContent = 'VIP Customer';
    await vi.advanceTimersByTimeAsync(250);

    expect(findTag(document, 'record-tag-status-rejected-hold')?.textContent).toBe('Credit Hold');
    expect(findTag(document, 'record-tag-status-approved')).toBeNull();
    expect(findTag(document, 'record-tag-entity-vip')).toBeNull();
    await scope.dispose();
    expect(document.querySelector('[data-nsp-placement-slot]')).toBeNull();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it('reports an unavailable anchor, then mounts when the record title arrives asynchronously', async () => {
    document.body.innerHTML = '<div id="status_val">Credit Hold</div>';
    const reportState = vi.fn();
    const url = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';

    entry.onEnable?.({ reportState, settings: {}, url });
    expect(reportState).toHaveBeenCalledWith('blocked', 'anchor-unavailable');
    expect(document.querySelector('[data-testid="record-visual-tagger-bar"]')).toBeNull();

    document.body.insertAdjacentHTML('afterbegin', '<div class="uir-page-title"><span class="title">Sales Order</span></div>');
    await vi.waitFor(() => {
      expect(reportState).toHaveBeenCalledWith('running');
      expect(findTag(document, 'record-tag-status-rejected-hold')).toBeTruthy();
    });

    entry.onDisable?.({ url });
  });

  it.each(['disable', 'scope-abort'] as const)(
    'releases only its own placement on %s while another feature keeps the shared title anchor',
    async (cleanup) => {
      const url = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
      document.body.innerHTML = `
        <div class="uir-page-title"><span class="title">Sales Order</span></div>
        <div id="status_val">Credit Hold</div>
      `;
      const otherLease = createNetSuitePlacementLease({
        anchorId: 'record.title',
        context: () => resolveNetSuitePageContext(document, { hostUrl: url }),
        createElement: (ownerDocument) => {
          const marker = ownerDocument.createElement('span');
          marker.dataset.testOtherTitleConsumer = '1';
          return marker;
        },
        ownerId: 'other-read-only-feature',
        placement: 'append',
        priority: 200,
      });

      const scope = createTaggerScope();
      entry.onEnable?.({ scope, settings: {}, url });
      expect(findTag(document, 'record-tag-status-rejected-hold')).toBeTruthy();
      expect(document.querySelector('[data-test-other-title-consumer="1"]')).toBeTruthy();

      if (cleanup === 'disable') entry.onDisable?.({ url });
      else await scope.dispose();
      expect(document.querySelector('[data-testid="record-visual-tagger-bar"]')).toBeNull();
      expect(document.querySelector('[data-test-other-title-consumer="1"]')).toBeTruthy();

      otherLease.dispose();
      expect(document.querySelector('[data-test-other-title-consumer="1"]')).toBeNull();
      expect(document.querySelector('[data-nsp-placement-slot]')).toBeNull();
    },
  );

  it('renders Next tags in the host while combining status and embedded entity evidence', () => {
    document.documentElement.innerHTML = `
      <head></head><body data-page-theme="next">
        <h1 data-automation-id="header-title-wrapper">
          <span data-automation-id="ns-ui-header-title-text">SO0000333</span>
          <span class="ns-ui-toolkit-header__status"><span class="ns-ui-toolkit-badge__text">Pending Approval</span></span>
        </h1>
        <iframe id="classicIframe"></iframe>
      </body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <span class="uir-record-status">Pending Approval</span>
      <div data-field-name="entity"><span class="uir-field">Strategic Customer</span></div>`;

    entry.onEnable?.({
      uiAdapter: {
        hostDocument: document,
        contentDocument,
        mode: 'next',
      } as never,
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    });

    expect(findTag(document, 'record-tag-status-pending')).toBeTruthy();
    expect(findTag(document, 'record-tag-entity-vip')).toBeTruthy();
    expect(contentDocument.getElementById('nsp-record-visual-tagger-container')).toBeNull();

    entry.onDisable?.({ url: window.location.href });
    expect(document.getElementById('nsp-record-visual-tagger-container')).toBeNull();
  });

  it('waits for the asynchronous Next header and embedded Classic record without duplicating tags', async () => {
    vi.useFakeTimers();
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"></body>';
    const scope = createTaggerScope();
    const url = 'https://td3050000.app.netsuite.com/next/sales-order/6606';

    entry.onPageLoad?.({
      scope,
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url,
    });

    document.body.insertAdjacentHTML('beforeend', `
      <h1 data-automation-id="header-title-wrapper">
        <span data-automation-id="ns-ui-header-title-text">SO0000333</span>
        <span class="ns-ui-toolkit-header__status">
          <span class="ns-ui-toolkit-badge__text">Pending Approval</span>
        </span>
      </h1>
      <iframe id="classicIframe"></iframe>`);
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <span class="uir-record-status">Pending Approval</span>
      <div data-field-name="entity"><span class="uir-field">Strategic Customer</span></div>`;

    await vi.advanceTimersByTimeAsync(200);

    expect(document.querySelectorAll('[data-testid="record-visual-tagger-bar"]')).toHaveLength(1);
    expect(findTag(document, 'record-tag-status-pending')).toBeTruthy();
    expect(findTag(document, 'record-tag-entity-vip')).toBeTruthy();
    expect(contentDocument.querySelector('[data-testid="record-visual-tagger-bar"]')).toBeNull();

    document.querySelector('[data-automation-id="ns-ui-header-title-text"]')!.textContent = 'SO0000333';
    await vi.advanceTimersByTimeAsync(200);

    expect(document.querySelectorAll('[data-testid="record-visual-tagger-bar"]')).toHaveLength(1);
    expect(document.getElementById('nsp-record-visual-tagger-container')?.shadowRoot?.querySelectorAll('style')).toHaveLength(1);

    await scope.dispose();
    entry.onDisable?.({ url });
  });
});
