// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FeaturePanelHelpers } from '../src/core/feature-contract';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  extractPageMetadata,
  entry,
  formatSmartLink,
  type SmartLinkData,
  type SmartLinkFormat,
} from '../src/modules/copy-smart-link/module.entry';
import {
  cleanupPerformanceAnalyser,
  mountPerformanceBadge,
} from '../src/modules/script-performance-analyser/module.entry';
import { COLOR_THEME_ACTIVE_CLASS, COLOR_THEME_EARLY_CLASS } from '../src/modules/color-theme/early-theme';
import { attachStockLensTriggers, cleanupStockLensHover } from '../src/modules/stock-lens-hover/module.entry';

// Authored regression fixtures, not captured native DOM or Next qualification.
// SO shapes: copy-smart-link.test.ts and page-identity-ui-adapters.test.ts.
// Search field: saved-search-related-removal-repro.test.ts:26 and the production
// automated-string-ids/id-generation.ts search.nl -> searchtitle route mapping.
// Native observations: 2026-10-21-uat-links-split.md SMARTLINK-01 and
// 2026-10-21-uat-context-stock.md Search796 (badge + lost native search name).
// Badge DOM/placement is produced by mountPerformanceBadge, not copied markup.
// Only browser navigation timing is controlled; the adapter/readers are real.
const SO_URL = 'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902&whence=';
const SEARCH_URL = 'https://123456.app.netsuite.com/app/common/search/search.nl?id=796&e=T&cu=T&whence=';
const formats: SmartLinkFormat[] = ['markdown', 'jira', 'slack', 'html', 'text'];
const panelHelpers: FeaturePanelHelpers = {
  close() {},
  async openFeature() {},
  setBusy() {},
  setStatus() {},
};

function fixture(kind: 'so' | 'search', nativeType = 'Sales Order') {
  document.documentElement.innerHTML = '<head><title>NetSuite</title></head><body class="uir-classic"></body>';
  document.body.innerHTML = kind === 'so' ? `
    <div class="uir-page-title"><h1 class="title uir-record-type">${nativeType}</h1> <span class="name">#SO10942</span></div>
    <input type="hidden" name="id" value="45902">
    <div class="uir-field-wrapper" data-field-name="tranid"><span id="tranid_fs_lbl_uir_label" class="uir-label">Order #</span><span class="uir-field">SO10942</span></div>
    <div id="entity_display">Acme Corporation</div><div id="total_val">$14,250.00</div><div id="status_val">Pending Fulfillment</div>
    <input id="memo" value="Native 1.2s text stays intact">` : `
    <h1 class="title_text">Saved Transaction Search</h1>
    <form id="main_form" name="main_form"><input type="hidden" id="id" name="id" value="796"><input id="searchtitle" value="Synthetic Account Search"></form>`;
  const url = kind === 'so' ? SO_URL : SEARCH_URL;
  const adapter = resolveNetSuiteUiAdapter(document);
  expect(adapter.mode).toBe('classic');
  expect(adapter.contentDocument).toBe(document);
  if (kind === 'so') expect(adapter.collectFields()).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'tranid', value: 'SO10942' }),
  ]));
  return { url, read: () => extractPageMetadata(document, url, document, adapter) };
}

function mountActualBadge(url: string, milliseconds = 1200): HTMLButtonElement {
  vi.spyOn(window.performance, 'getEntriesByType').mockReturnValue([
    { startTime: 0, requestStart: 1, responseStart: 300, responseEnd: 400, loadEventEnd: milliseconds },
  ] as unknown as PerformanceNavigationTiming[]);
  mountPerformanceBadge(document, {}, url);
  const badge = document.querySelector<HTMLButtonElement>('#nsp-perf-analyser-badge')!;
  expect(badge).not.toBeNull();
  expect(badge.type).toBe('button');
  expect(badge.querySelector('svg[data-nsp-icon="timer"]')).not.toBeNull();
  expect(badge.querySelector('.nsp-perf-badge-text')?.textContent).toBe(`${(milliseconds / 1000).toFixed(1)}s`);
  return badge;
}

function assertReadPreservesPage(read: () => SmartLinkData, badge?: HTMLButtonElement): SmartLinkData {
  const heading = document.querySelector('h1')!;
  const nativeText = heading.firstChild;
  const inputs = [...document.querySelectorAll('input')];
  const inputState = inputs.map((input) => ({ value: input.value, checked: input.checked, disabled: input.disabled }));
  const focus = document.querySelector<HTMLInputElement>('#memo, #searchtitle')!;
  focus.focus();
  focus.setSelectionRange(2, 6);
  const selection = [focus.selectionStart, focus.selectionEnd];
  const html = document.documentElement.outerHTML;
  const badgeHtml = badge?.outerHTML;
  const data = read();
  for (const format of formats) formatSmartLink(data, format);
  expect(document.documentElement.outerHTML).toBe(html);
  expect(document.querySelector('h1')).toBe(heading);
  expect(heading.firstChild).toBe(nativeText);
  [...document.querySelectorAll('input')].forEach((input, index) => expect(input).toBe(inputs[index]));
  expect(inputs.map((input) => ({ value: input.value, checked: input.checked, disabled: input.disabled }))).toEqual(inputState);
  expect(document.activeElement).toBe(focus);
  expect([focus.selectionStart, focus.selectionEnd]).toEqual(selection);
  if (badge) {
    expect(document.getElementById(badge.id)).toBe(badge);
    expect(badge.outerHTML).toBe(badgeHtml);
    expect(badge.parentElement).toBe(heading);
  }
  return data;
}

describe('SMARTLINK-01: production metadata reader with actual owned performance UI', () => {
  afterEach(() => {
    cleanupStockLensHover(document);
    cleanupPerformanceAnalyser(document);
    document.documentElement.classList.remove(COLOR_THEME_ACTIVE_CLASS, COLOR_THEME_EARLY_CLASS);
    vi.restoreAllMocks();
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it('passes the valid undecorated SO metadata and all five exact native labels', () => {
    const { read } = fixture('so');
    const data = assertReadPreservesPage(read);
    expect(data).toEqual({ pageTitle: 'Sales Order #SO10942', recordType: 'Sales Order', documentNumber: 'SO10942', entityName: 'Acme Corporation', totalAmount: '$14,250.00', status: 'Pending Fulfillment', internalId: '45902', url: SO_URL });
    const label = 'Sales Order #SO10942 - Acme Corporation ($14,250.00) [Pending Fulfillment]';
    expect(formats.map((format) => formatSmartLink(data, format))).toEqual([
      `[${label}](${SO_URL})`, `[${label}|${SO_URL}]`, `<${SO_URL}|${label}>`, `<a href="${SO_URL}">${label}</a>`, `${label}: ${SO_URL}`,
    ]);
  });

  it('keeps native nodes, values, identity, focus and the actual producer badge intact during reads', () => {
    const { read, url } = fixture('so');
    const badge = mountActualBadge(url);
    assertReadPreservesPage(read, badge);
  });

  it('excludes owned decoration from SO pageTitle and recordType without changing any metadata', () => {
    const { read, url } = fixture('so');
    const baseline = read();
    const badge = mountActualBadge(url);
    expect(assertReadPreservesPage(read, badge)).toEqual(baseline);
  });

  it.each(formats)('keeps the SO %s label unchanged after mounting actual performance UI', (format) => {
    const { read, url } = fixture('so');
    const expected = formatSmartLink(read(), format);
    const badge = mountActualBadge(url);
    expect(formatSmartLink(assertReadPreservesPage(read, badge), format)).toBe(expected);
  });

  it('preserves legitimate native duration-like title text when no owned decoration exists', () => {
    const { read } = fixture('so', 'Sales Order 1.2s');
    const data = assertReadPreservesPage(read);
    expect(data.pageTitle).toBe('Sales Order 1.2s #SO10942');
    expect(data.recordType).toBe('Sales Order 1.2s');
    for (const format of formats) expect(formatSmartLink(data, format)).toContain('Sales Order 1.2s');
  });

  it('excludes only owned duration text when native title legitimately also contains 1.2s', () => {
    const { read, url } = fixture('so', 'Sales Order 1.2s');
    const baseline = read();
    const badge = mountActualBadge(url);
    expect(assertReadPreservesPage(read, badge)).toEqual(baseline);
  });

  it('keeps Search pageTitle metadata unchanged after mounting the actual 1.4s producer badge', () => {
    const { read, url } = fixture('search');
    const baseline = read();
    const badge = mountActualBadge(url, 1400);
    expect(assertReadPreservesPage(read, badge)).toEqual(baseline);
  });

  it.each(formats)('preserves existing Search %s output without a native name where ID fallback masks heading contamination', (format) => {
    const { read, url } = fixture('search');
    document.querySelector<HTMLInputElement>('#searchtitle')!.value = '';
    const baseline = read();
    expect(baseline.pageTitle).toBe('Saved Transaction Search');
    expect(baseline.recordType).toBeUndefined();
    expect(baseline.internalId).toBe('796');
    const badge = mountActualBadge(url, 1400);
    expect(formatSmartLink(assertReadPreservesPage(read, badge), format)).toBe(formatSmartLink(baseline, format));
  });

  it.each(formats)('retains the evidenced native searchtitle in an undecorated Search label (%s)', (format) => {
    const { read } = fixture('search');
    const nativeName = document.querySelector<HTMLInputElement>('#searchtitle')!.value;
    // Membership asserts lost-name independently of the eventual label design.
    expect(formatSmartLink(assertReadPreservesPage(read), format)).toContain(nativeName);
  });

  it.each(['', '   '])('leaves an empty native Search name unknown (%j)', (value) => {
    const { read } = fixture('search');
    document.querySelector<HTMLInputElement>('#searchtitle')!.value = value;
    expect(read().recordName).toBeUndefined();
  });

  it.each(['duplicate', 'hidden', 'hidden-ancestor', 'aria-hidden', 'owned', 'owned-ancestor', 'wrong-element'])('refuses %s Search name sources', (kind) => {
    const { read } = fixture('search');
    const input = document.getElementById('searchtitle')!;
    if (kind === 'duplicate') input.after(input.cloneNode(true));
    if (kind === 'hidden') input.setAttribute('type', 'hidden');
    if (kind === 'hidden-ancestor') input.parentElement!.hidden = true;
    if (kind === 'aria-hidden') input.parentElement!.setAttribute('aria-hidden', 'true');
    if (kind === 'owned') input.setAttribute('data-nsp-injected', 'search-name');
    if (kind === 'owned-ancestor') input.parentElement!.setAttribute('data-nsp-injected', 'field-id-overlay');
    if (kind === 'wrong-element') input.outerHTML = '<span id="searchtitle">Decorative name</span>';
    expect(read().recordName).toBeUndefined();
  });

  it.each([SO_URL, `${SEARCH_URL.replace('/search.nl', '/search.nl/extra')}`, SEARCH_URL.replace('/search.nl', '/searchresults.nl')])('refuses a Search name on another pathname (%s)', (url) => {
    fixture('search');
    expect(extractPageMetadata(document, url).recordName).toBeUndefined();
  });

  it('reads native annotated Search input values, not stale value attributes or unrelated data-nsp annotations', () => {
    const { read } = fixture('search');
    const input = document.querySelector<HTMLInputElement>('#searchtitle')!;
    input.setAttribute('data-nsp-field-id', 'searchtitle');
    input.setAttribute('data-nsp-theme', 'redwood');
    input.value = 'Current Native 1.2s Name';
    const data = assertReadPreservesPage(read);
    expect(data.recordName).toBe('Current Native 1.2s Name');
    expect(data.documentNumber).toBeUndefined();
    expect(data.recordType).toBeUndefined();
  });

  it.each(formats)('keeps Search names in the %s label before/after actual performance cleanup and in panel previews', (format) => {
    const { read, url } = fixture('search');
    const baseline = formatSmartLink(read(), format);
    expect(baseline).toContain('Synthetic Account Search (ID: 796)');
    mountActualBadge(url, 1400);
    expect(formatSmartLink(read(), format)).toBe(baseline);
    const panel = document.createElement('div');
    document.body.append(panel);
    entry.renderPanel?.(panel, { url, uiAdapter: resolveNetSuiteUiAdapter(document) }, panelHelpers);
    expect([...panel.querySelectorAll('code')].map((node) => node.textContent)).toContain(baseline);
    expect(panel.textContent).not.toContain('1.4s');
    cleanupPerformanceAnalyser(document);
    expect(document.getElementById('nsp-perf-analyser-badge')).toBeNull();
    expect(formatSmartLink(read(), format)).toBe(baseline);
  });

  it('ignores nested and owned-root decoration but preserves native similar names and annotations', () => {
    const { read } = fixture('so');
    const heading = document.querySelector('h1')!;
    heading.setAttribute('data-nsp-theme', 'redwood');
    heading.innerHTML = 'Sales <span class="native-nsp-label nspish" data-nsp-field-id="type">Order 1.2s</span><span hidden data-nsp-injected="field-id-overlay"><b>wrong hidden text</b></span>';
    const owned = document.createElement('div');
    owned.setAttribute('data-nsp-injected', 'other-feature');
    owned.innerHTML = '<h1 class="uir-record-type">Owned fake record type</h1>';
    document.body.prepend(owned);
    expect(read().recordType).toBe('Sales Order 1.2s');
    expect(read().pageTitle).toBe('Sales Order 1.2s #SO10942');
  });

  it('purifies entity, amount and status fallbacks without deleting native contents', () => {
    const { read } = fixture('so');
    for (const id of ['entity_display', 'total_val', 'status_val']) {
      // Field ID overlay creates a marked host (module.entry.ts:260-261), not
      // an unqualified class-only surface. Classes also annotate native nodes.
      document.getElementById(id)!.insertAdjacentHTML('beforeend', '<span class="nsp-field-id-badge" data-nsp-injected="field-id-overlay" data-nsp-shadow-surface="field-id-overlay">Injected decoration</span>');
    }
    const data = assertReadPreservesPage(read);
    expect([data.entityName, data.totalAmount, data.status]).toEqual(['Acme Corporation', '$14,250.00', 'Pending Fulfillment']);
  });

  it('reads the supplied content document for a Search name and mounts previews only in the panel owner', () => {
    document.body.innerHTML = '<iframe id="classicIframe"></iframe><input id="searchtitle" value="Wrong host name">';
    const content = document.querySelector<HTMLIFrameElement>('iframe')!.contentDocument!;
    content.body.innerHTML = '<h1 class="title_text">Saved Transaction Search</h1><input id="searchtitle" value="Embedded Native Search">';
    const adapter = resolveNetSuiteUiAdapter(document);
    const panel = document.createElement('div');
    document.body.append(panel);
    const data = extractPageMetadata(content, SEARCH_URL, document, adapter);
    expect(data.recordName).toBe('Embedded Native Search');
    entry.renderPanel?.(panel, { url: SEARCH_URL, uiAdapter: adapter }, panelHelpers);
    expect(panel.textContent).toContain('Embedded Native Search');
    expect(panel.textContent).not.toContain('Wrong host name');
    expect(content.querySelector('[data-testid="copy-smart-link-panel"]')).toBeNull();
  });

  it('places optional recordName after type and before document number while preserving settings and escaping', () => {
    const data: SmartLinkData = { pageTitle: 'Fallback', recordType: 'Saved Search', recordName: 'Native <A&B>', internalId: '796', documentNumber: 'DOC123', entityName: 'Entity', totalAmount: '10', status: 'Active', url: SEARCH_URL };
    expect(formatSmartLink(data, 'text')).toBe(`Saved Search Native <A&B> #DOC123 - Entity (10) [Active]: ${SEARCH_URL}`);
    expect(formatSmartLink(data, 'html', { includeRecordType: false, includeEntity: false, includeAmount: false })).toBe(`<a href="${SEARCH_URL}">Native &lt;A&amp;B&gt; #DOC123 [Active]</a>`);
    const withoutType = { ...data, recordType: undefined, documentNumber: undefined };
    expect(formatSmartLink(withoutType, 'text')).toBe(`Native <A&B> (ID: 796) - Entity (10) [Active]: ${SEARCH_URL}`);
  });

  it.each(formats)('retains recordName with a known type and include settings in %s', (format) => {
    const data: SmartLinkData = { pageTitle: 'Fallback', recordType: 'Saved Search', recordName: 'Native Search', internalId: '796', entityName: 'Entity', totalAmount: '10', url: SEARCH_URL };
    expect(formatSmartLink(data, format)).toContain('Saved Search Native Search - Entity (10)');
    const minimal = formatSmartLink(data, format, { includeRecordType: false, includeEntity: false, includeAmount: false });
    expect(minimal).toContain('Native Search');
    expect(minimal).not.toContain('Saved Search');
    expect(minimal).not.toContain('Entity');
    expect(minimal).not.toContain('(10)');
    expect(minimal).not.toContain('(ID:');
  });

  it.each([
    ['so', COLOR_THEME_ACTIVE_CLASS], ['so', COLOR_THEME_EARLY_CLASS],
    ['search', COLOR_THEME_ACTIVE_CLASS], ['search', COLOR_THEME_EARLY_CLASS],
  ] as const)('preserves %s metadata and all five labels under actual native %s styling with badge on/off', (kind, themeClass) => {
    const { read, url } = fixture(kind);
    const baseline = read();
    const labels = formats.map((format) => formatSmartLink(baseline, format));
    // Source-backed native root mutation: early-theme.ts:2/4 and color-theme
    // module.entry.ts:2989. Only the class is applied; no full theme runtime.
    document.documentElement.classList.add(themeClass);
    expect(assertReadPreservesPage(read)).toEqual(baseline);
    const badge = mountActualBadge(url);
    expect(assertReadPreservesPage(read, badge)).toEqual(baseline);
    expect(formats.map((format) => formatSmartLink(read(), format))).toEqual(labels);
    cleanupPerformanceAnalyser(document);
    expect(read()).toEqual(baseline);
    expect(formats.map((format) => formatSmartLink(read(), format))).toEqual(labels);
    expect(document.documentElement.classList.contains(themeClass)).toBe(true);
  });

  it('preserves native class-only StockLens link text in selected roots and cloned heading descendants', () => {
    const { read } = fixture('so');
    // Authored reader overlap, not a captured native SO entity layout. Actual
    // StockLens producer attaches its class/listeners to existing item links.
    document.getElementById('entity_display')!.outerHTML = '<a id="entity_display" href="/app/common/item/item.nl?id=3">Native Widget 1.2s</a>';
    const heading = document.querySelector('h1')!;
    heading.insertAdjacentHTML('beforeend', ' <a href="/app/common/item/invtitem.nl?id=4">Native Linked Title</a>');
    const baseline = read();
    const links = [...document.querySelectorAll('a')];
    expect(attachStockLensTriggers(document)).toBe(2);
    expect(links.every((link) => link.classList.contains('nsp-stock-lens-trigger'))).toBe(true);
    const data = assertReadPreservesPage(read);
    expect(data).toEqual(baseline);
    expect(data.entityName).toBe('Native Widget 1.2s');
    expect(data.recordType).toBe('Sales Order Native Linked Title');
    links.forEach((link, index) => expect(document.querySelectorAll('a')[index]).toBe(link));
    cleanupStockLensHover(document);
    expect(read()).toEqual(baseline);
  });
});
