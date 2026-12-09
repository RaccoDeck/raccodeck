// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  extractPageMetadata,
  formatSmartLink,
  type SmartLinkFormat,
} from '../src/modules/copy-smart-link/module.entry';
import {
  cleanupPerformanceAnalyser,
  mountPerformanceBadge,
} from '../src/modules/script-performance-analyser/module.entry';

// Authored, sanitized fixture based on an actual native Item Search observation:
// h1.uir-record-type inside the two firstline classes, and input#searchtitle
// of type text. No captured account values or inferred Transaction Search DOM.
// The actual performance producer supplies the owned badge; only timing is
// controlled. This is source regression evidence, not native preview/clipboard UAT.
const SEARCH_URL = 'https://123456.app.netsuite.com/app/common/search/search.nl?id=42';
const labels: Array<[SmartLinkFormat, string]> = [
  ['markdown', `[Saved Item Search Synthetic Item Search](${SEARCH_URL})`],
  ['jira', `[Saved Item Search Synthetic Item Search|${SEARCH_URL}]`],
  ['slack', `<${SEARCH_URL}|Saved Item Search Synthetic Item Search>`],
  ['html', `<a href="${SEARCH_URL}">Saved Item Search Synthetic Item Search</a>`],
  ['text', `Saved Item Search Synthetic Item Search: ${SEARCH_URL}`],
];
const durationNameLabels: Array<[SmartLinkFormat, string]> = [
  ['markdown', `[Saved Item Search Synthetic 1.2s Item Search](${SEARCH_URL})`],
  ['jira', `[Saved Item Search Synthetic 1.2s Item Search|${SEARCH_URL}]`],
  ['slack', `<${SEARCH_URL}|Saved Item Search Synthetic 1.2s Item Search>`],
  ['html', `<a href="${SEARCH_URL}">Saved Item Search Synthetic 1.2s Item Search</a>`],
  ['text', `Saved Item Search Synthetic 1.2s Item Search: ${SEARCH_URL}`],
];

function nativeItemSearch(name = 'Synthetic Item Search') {
  document.documentElement.innerHTML = '<head></head><body></body>';
  document.body.innerHTML = '<div class="uir-page-title-firstline uir-page-title-firstline-record"><h1 class="uir-record-type">Saved Item Search</h1></div><input id="searchtitle" type="text">';
  const input = document.querySelector<HTMLInputElement>('#searchtitle')!;
  input.value = name;
  const adapter = resolveNetSuiteUiAdapter(document);
  return {
    input,
    read: () => extractPageMetadata(document, SEARCH_URL, document, adapter),
  };
}

function mountActualBadge(): HTMLButtonElement {
  vi.spyOn(window.performance, 'getEntriesByType').mockReturnValue([
    { startTime: 0, requestStart: 1, responseStart: 300, responseEnd: 400, loadEventEnd: 10300 },
  ] as unknown as PerformanceNavigationTiming[]);
  mountPerformanceBadge(document, {}, SEARCH_URL);
  const badge = document.querySelector<HTMLButtonElement>('#nsp-perf-analyser-badge')!;
  expect(badge).not.toBeNull();
  expect(badge.type).toBe('button');
  expect(badge.parentElement).toBe(document.querySelector('h1.uir-record-type'));
  expect(badge.querySelector('svg[data-nsp-icon="timer"]')).not.toBeNull();
  expect(badge.textContent).toBe('10.3s');
  expect(document.querySelector('h1')!.textContent).toBe('Saved Item Search10.3s');
  return badge;
}

function expectNativeStatePreserved(read: ReturnType<typeof nativeItemSearch>['read']) {
  const heading = document.querySelector('h1')!;
  const nativeText = heading.firstChild;
  const input = document.querySelector<HTMLInputElement>('#searchtitle')!;
  input.focus();
  input.setSelectionRange(2, 8, 'backward');
  const html = document.documentElement.outerHTML;
  const nodes = [...document.querySelectorAll('*')];
  const inputState = [input.value, input.checked, input.disabled, input.selectionStart, input.selectionEnd, input.selectionDirection];
  const badge = document.getElementById('nsp-perf-analyser-badge');
  const badgeHtml = badge?.outerHTML;

  const data = read();
  for (const [format] of labels) formatSmartLink(data, format);

  expect(document.documentElement.outerHTML).toBe(html);
  expect([...document.querySelectorAll('*')]).toHaveLength(nodes.length);
  nodes.forEach((node, index) => expect(document.querySelectorAll('*')[index]).toBe(node));
  expect(heading.firstChild).toBe(nativeText);
  expect(document.activeElement).toBe(input);
  expect([input.value, input.checked, input.disabled, input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual(inputState);
  if (badge) {
    expect(document.getElementById('nsp-perf-analyser-badge')).toBe(badge);
    expect(badge.outerHTML).toBe(badgeHtml);
    expect(badge.parentElement).toBe(heading);
  }
  return data;
}

describe('native Item Search heading mapping with actual performance UI', () => {
  afterEach(() => {
    cleanupPerformanceAnalyser(document);
    vi.restoreAllMocks();
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it('reads the evidenced native heading type and current Search name without ID fallback', () => {
    const { read } = nativeItemSearch();
    expect(expectNativeStatePreserved(read)).toEqual({
      pageTitle: 'Saved Item Search',
      recordType: 'Saved Item Search',
      recordName: 'Synthetic Item Search',
      internalId: '42',
      documentNumber: undefined,
      entityName: undefined,
      totalAmount: undefined,
      status: undefined,
      url: SEARCH_URL,
    });
  });

  it('excludes the actual owned duration from native heading metadata', () => {
    const { read } = nativeItemSearch();
    mountActualBadge();
    expect(expectNativeStatePreserved(read)).toMatchObject({
      pageTitle: 'Saved Item Search',
      recordType: 'Saved Item Search',
      recordName: 'Synthetic Item Search',
    });
  });

  it.each(labels)('keeps the exact %s native name label with badge mounted, removed and absent', (format, expected) => {
    const { read } = nativeItemSearch();
    mountActualBadge();
    expect(formatSmartLink(expectNativeStatePreserved(read), format)).toBe(expected);
    cleanupPerformanceAnalyser(document);
    expect(document.getElementById('nsp-perf-analyser-badge')).toBeNull();
    expect(formatSmartLink(expectNativeStatePreserved(read), format)).toBe(expected);
    expect(document.querySelector('h1')!.textContent).toBe('Saved Item Search');
  });

  it.each(durationNameLabels)('preserves native duration-like name text in the exact %s label while excluding owned duration', (format, expected) => {
    const { read } = nativeItemSearch('Synthetic 1.2s Item Search');
    mountActualBadge();
    expect(formatSmartLink(expectNativeStatePreserved(read), format)).toBe(expected);
    cleanupPerformanceAnalyser(document);
    expect(formatSmartLink(expectNativeStatePreserved(read), format)).toBe(expected);
  });

  it('leaves the native DOM, nodes, current value, focus, selection and actual badge intact', () => {
    const { read, input } = nativeItemSearch();
    input.defaultValue = 'Stale synthetic attribute';
    input.value = 'Synthetic 1.2s Item Search';
    const badge = mountActualBadge();
    expectNativeStatePreserved(read);
    expect(document.getElementById('nsp-perf-analyser-badge')).toBe(badge);
    expect(input.value).toBe('Synthetic 1.2s Item Search');
    expect(input.getAttribute('value')).toBe('Stale synthetic attribute');
  });
});
