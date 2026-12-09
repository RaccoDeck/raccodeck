// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { extractMenuPath, readMenuPathEvidence } from '../src/core/netsuite/menu-path';
import { COLOR_THEME_ACTIVE_CLASS, COLOR_THEME_EARLY_CLASS } from '../src/modules/color-theme/early-theme';
import { attachStockLensTriggers, cleanupStockLensHover } from '../src/modules/stock-lens-hover/module.entry';
import { cleanupPerformanceAnalyser, mountPerformanceBadge } from '../src/modules/script-performance-analyser/module.entry';

// Regression cases from MENUPATH-01, 2026-10-21-uat-links-split.md.
// These are synthetic HTML, not captured native markup or browser visibility proof.
// Read via the pure production reader; actual producers only annotate/create
// fixtures below. Do not import/call any copy helper or open producer popovers.
const submenuLabels = ['Customise Form', 'New Body Field', 'New Column Field', 'New Item Option'];
const hiddenAncestors = [
  ['hidden', 'hidden'],
  ['aria-hidden', 'aria-hidden="true"'],
  ['display-none', 'style="display: none"'],
] as const;
const fixture = (name: string) => readFileSync(join('tests', 'fixtures', name), 'utf8');

function mount(html: string) {
  document.body.innerHTML = html;
}

/** Assert purity independently of the expected path, including on RED cases. */
function readPreservingPage(fallback?: string): string {
  const field = document.createElement('input');
  field.value = 'unsaved native value';
  document.body.append(field);
  field.focus();
  field.setSelectionRange(2, 7);
  const before = document.documentElement.outerHTML;
  const elements = Array.from(document.querySelectorAll('*'));
  const observer = new MutationObserver(() => {});
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
  const result = extractMenuPath(document, fallback);
  const mutations = observer.takeRecords();
  observer.disconnect();
  expect(document.documentElement.outerHTML).toBe(before);
  const afterElements = Array.from(document.querySelectorAll('*'));
  expect(afterElements).toHaveLength(elements.length);
  afterElements.forEach((element, index) => expect(element).toBe(elements[index]));
  expect(mutations).toEqual([]);
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe('unsaved native value');
  expect([field.selectionStart, field.selectionEnd]).toEqual([2, 7]);
  return result;
}

describe('MENUPATH-01 production reader: navigation evidence, actions and fallbacks', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('class');
    document.documentElement.innerHTML = '<head><title>Document fallback - NetSuite</title></head><body></body>';
  });
  afterEach(() => {
    cleanupStockLensHover(document);
    cleanupPerformanceAnalyser(document);
    document.documentElement.removeAttribute('class');
  });

  describe('actions are not navigation hierarchy', () => {
    it.each(hiddenAncestors)('rejects observed-shape title actions with a %s submenu ancestor', (_label, attributes) => {
      mount(`
        <div class="uir-page-title-firstline">
          <a href="#list">List</a><a href="#search">Search</a><a href="#customise">Customise</a>
          <div ${attributes}>${submenuLabels.map((label) => `<a href="#action">${label}</a>`).join('')}</div>
        </div>
        <div class="uir-page-title">Sales Order</div>
      `);
      expect(readPreservingPage()).toBe('Sales Order');
    });

    it('rejects visible title actions even when no submenu is hidden', () => {
      mount(`<div class="uir-page-title-firstline">
        <a href="#list">List</a><a href="#search">Search</a><a href="#customise">Customise</a>
      </div><h1 class="title_text">Sales Order</h1>`);
      expect(readPreservingPage()).toBe('Sales Order');
    });

    it('keeps genuine breadcrumb evidence separate from visible title actions', () => {
      mount(`<nav id="ns-breadcrumb"><a href="#transactions">Transactions</a><a href="#sales">Sales</a></nav>
        <div class="uir-page-title-firstline"><a href="#list">List</a><a href="#search">Search</a></div>
        <div class="uir-page-title">Sales Order</div>`);
      expect(readPreservingPage()).toBe('Transactions > Sales > Sales Order');
    });
  });

  describe('hierarchy candidates must be visible and native-owned', () => {
    it.each(hiddenAncestors)('ignores breadcrumb anchors below a %s ancestor', (_label, attributes) => {
      mount(`<nav id="ns-breadcrumb"><a href="#transactions">Transactions</a>
        <span ${attributes}><a href="#hidden">Hidden action</a></span></nav>
        <div class="uir-page-title">Sales Order</div>`);
      expect(readPreservingPage()).toBe('Transactions > Sales Order');
    });

    // Inspection sessions mark created roots; native nsp-* classes alone prove no ownership.
    it.each(['id="nsp-tools"', 'data-nsp-injected="menu-path-copier"'])('ignores a breadcrumb subtree owned through %s', (ownership) => {
      mount(`<nav class="breadcrumb"><a href="#transactions">Transactions</a>
        <span ${ownership}><a href="#owned">Extension action</a></span></nav>
        <div class="uir-page-title">Sales Order</div>`);
      expect(readPreservingPage()).toBe('Transactions > Sales Order');
    });

    it('excludes an owned label decoration inside a native breadcrumb', () => {
      mount(`<nav class="breadcrumb"><a href="#transactions">Transactions<span data-nsp-field-id-badge="1" data-nsp-injected="field-id-overlay">field_id</span></a></nav>
        <div class="uir-page-title">Sales Order</div>`);
      expect(readPreservingPage()).toBe('Transactions > Sales Order');
    });

    it('ignores an owned anchor that itself matches the breadcrumb selector', () => {
      mount(`<nav class="breadcrumb"><a href="#transactions">Transactions</a>
        <a id="nsp-owned-link" href="#owned">Extension action</a></nav>
        <div class="uir-page-title">Sales Order</div>`);
      expect(readPreservingPage()).toBe('Transactions > Sales Order');
    });

    it('does not treat a breadcrumb container within an owned ancestor as native navigation', () => {
      mount(`<section id="nsp-panel"><nav class="breadcrumb"><a href="#owned">Extension action</a></nav></section>
        <div class="uir-page-title">Sales Order</div>`);
      expect(readPreservingPage()).toBe('Sales Order');
    });

    it('filters hidden active-menu evidence before joining visible active navigation', () => {
      mount(`<nav id="ns-header-menu"><span class="active">Transactions</span>
        <div hidden><span class="active">Hidden menu action</span></div></nav>`);
      expect(readPreservingPage()).toBe('Transactions');
    });

    it('filters owned active-menu evidence before joining visible active navigation', () => {
      mount(`<nav id="ns-header-menu"><span class="active">Transactions</span>
        <span id="nsp-action" class="active">Extension action</span></nav>`);
      expect(readPreservingPage()).toBe('Transactions');
    });
  });

  describe('preservation controls: authored evidence and distinct fallback branches', () => {
    it.each([
      // Firstline anchors alone are actions/ambiguous, not breadcrumb proof.
      ['recent-modules-classic.html', 'Company Information'],
      ['recent-modules-redwood.html', 'Transactions > Invoice INV-999'],
    ])('retains the authored %s path (fixture evidence only)', (name, expected) => {
      mount(fixture(name));
      expect(readPreservingPage()).toBe(expected);
    });

    it('retains genuine breadcrumb text and excludes separators and duplicate current title', () => {
      mount(`<nav id="ns-breadcrumb"><a href="#setup">Setup</a><a href="#separator">&gt;</a>
        <a href="#company">Company</a><a href="#separator">/</a><a href="#info">Company Information</a></nav>
        <div class="uir-page-title">Company Information</div>`);
      expect(readPreservingPage()).toBe('Setup > Company > Company Information');
    });

    it('retains visible active-menu text when no breadcrumbs exist', () => {
      mount('<nav id="ns-header-menu"><span class="active">Transactions</span><span class="active">Sales</span></nav>');
      expect(readPreservingPage()).toBe('Transactions > Sales');
    });

    it('retains the DOM-title fallback without a created field badge or copy decoration', () => {
      mount(`<div class="uir-page-title">Sales Order<span data-nsp-field-id-badge="1" data-nsp-injected="field-id-overlay">field_id</span>
        <button id="nsp-menu-copy">Copy path</button></div>`);
      expect(readPreservingPage()).toBe('Sales Order');
    });

    it('retains the document-title fallback as a single label', () => {
      expect(readPreservingPage()).toBe('Document fallback');
    });

    it('retains the caller-provided fallback when DOM and document titles are empty', () => {
      document.title = '';
      expect(readPreservingPage('Page NetSuite')).toBe('Page NetSuite');
    });

    it('uses the authored Next native pilot document title without inventing a hierarchy', () => {
      document.documentElement.innerHTML = fixture('netsuite-next-native-record-pilot.html');
      expect(readPreservingPage()).toBe('Sales Order 6606');
    });

    it('leaves the authored Next fixture with no reader-supported label at the explicit fallback', () => {
      document.documentElement.innerHTML = fixture('netsuite-next-record.html');
      document.title = '';
      expect(readPreservingPage('No observed navigation')).toBe('No observed navigation');
    });
  });

  describe('correction acceptance: qualified labels and source provenance', () => {
    it.each([
      ['breadcrumb', '<nav class="breadcrumb"><a>Sales Order</a></nav>', 'Sales Order'],
      ['active-navigation', '<nav id="ns-header-menu"><span class="active">Sales Order</span></nav>', 'Sales Order'],
      ['page-title', '<div class="uir-page-title">Sales Order</div>', 'Sales Order'],
      ['document-title', '', 'Document fallback'],
    ])('distinguishes the %s source without prefixing the compatible string', (source, html, text) => {
      mount(html);
      expect(readMenuPathEvidence(document)).toEqual({ text, source });
      expect(readPreservingPage()).toBe(text);
    });

    it('reports the supplied default as fallback rather than navigation evidence', () => {
      document.title = '';
      expect(readMenuPathEvidence(document, 'Page NetSuite')).toEqual({ text: 'Page NetSuite', source: 'fallback' });
    });

    it.each(['hidden', 'aria-hidden="true"', 'style="display:none"', 'style="visibility:hidden"', 'style="visibility:collapse"', 'id="nsp-hidden-title"'])('skips an unavailable title root (%s) and reads the next native title', (attributes) => {
      mount(`<div class="uir-page-title" ${attributes}>Unavailable</div><h1 class="title_text">Native title</h1>`);
      expect(readPreservingPage()).toBe('Native title');
      expect(readMenuPathEvidence(document).source).toBe('page-title');
    });

    it('uses CSS ancestor visibility and falls through all-hidden breadcrumbs to active navigation', () => {
      document.head.insertAdjacentHTML('beforeend', '<style>.concealed { display: none; }</style>');
      mount('<section class="concealed"><nav class="breadcrumb"><a>Hidden</a></nav></section><nav id="ns-header-menu"><span class="active">Transactions</span></nav>');
      expect(readPreservingPage()).toBe('Transactions');
      expect(readMenuPathEvidence(document).source).toBe('active-navigation');
    });

    it('falls through owned breadcrumbs and hidden active navigation to the native title', () => {
      mount('<nav id="nsp-tools" class="breadcrumb"><a>Owned</a></nav><nav id="ns-header-menu" hidden><span class="active">Hidden</span></nav><h1 class="title_text">Native title</h1>');
      expect(readPreservingPage()).toBe('Native title');
      expect(readMenuPathEvidence(document).source).toBe('page-title');
    });

    it('purifies hidden, executable and interactive descendants while retaining native title text and benign markers', () => {
      mount(`<div data-nsp-field-id-enabled="true"><h1 class="title_text" data-nsp-inspected="true">Sales <span>Order</span>
        <span hidden>Hidden</span><span style="visibility:hidden">Invisible</span><script>Executable</script><style>.unused{color:red}</style>
        <button>Customise</button><span role="button">Search</span><span data-nsp-injected="field-id-overlay">field_id</span></h1></div>`);
      expect(readPreservingPage()).toBe('Sales Order');
    });

    it('does not let owned title ancestors hide the later genuine title', () => {
      mount('<section data-nsp-injected="menu-path-copier"><h1 class="title_text">Owned title</h1></section><div id="div__title">Native title</div>');
      expect(readPreservingPage()).toBe('Native title');
    });

    it('retains a native title inside the firstline wrapper without treating adjacent actions as hierarchy', () => {
      mount('<div class="uir-page-title-firstline"><h1 class="title_text">Sales Order</h1><a>List</a><a>Search</a></div>');
      expect(readPreservingPage()).toBe('Sales Order');
      expect(readMenuPathEvidence(document).source).toBe('page-title');
    });

    it('does not append breadcrumb labels twice when a native title container also contains breadcrumbs', () => {
      mount('<div class="uir-page-title"><nav class="breadcrumb"><a>Transactions</a></nav><h1 class="title_text">Sales Order</h1></div>');
      expect(readPreservingPage()).toBe('Transactions > Sales Order');
    });

    it('degrades distinct visible breadcrumb containers to a title instead of inventing a joint hierarchy', () => {
      mount('<nav class="breadcrumb"><a>Transactions</a></nav><nav class="breadcrumb"><a>Setup</a></nav><h1 class="title_text">Sales Order</h1>');
      expect(readPreservingPage()).toBe('Sales Order');
      expect(readMenuPathEvidence(document).source).toBe('page-title');
    });

    it('does not join unrelated standalone active candidates into a hierarchy', () => {
      mount('<div class="ns-menu-item ns-active">Transactions</div><div class="ns-menuitem-active">Setup</div><h1 class="title_text">Sales Order</h1>');
      expect(readPreservingPage()).toBe('Sales Order');
    });

    it('does not concatenate nested active navigation labels twice or include submenu actions', () => {
      mount(`<nav id="ns-header-menu"><div class="active"><a>Transactions</a><div class="active"><a>Sales</a>
        <ul><li>Other action</li></ul><button>Customise</button></div></div></nav>`);
      expect(readPreservingPage()).toBe('Transactions > Sales');
    });

    it('ignores menu action descendants even when they match a breadcrumb selector', () => {
      mount(`<nav class="breadcrumb"><a>Transactions</a><div role="menu"><a role="menuitem">Customise Form</a></div></nav>
        <h1 class="title_text">Sales Order</h1>`);
      expect(readPreservingPage()).toBe('Transactions > Sales Order');
    });
  });

  describe('producer-backed native annotations versus created surfaces', () => {
    // Active producer: color-theme/module.entry.ts applyColorThemeToDocument().
    // Early producer: content-runtime.ts early theme class assignment. Use exported
    // producer constants without starting runtime/storage/bootstrap side effects.
    it.each([COLOR_THEME_ACTIVE_CLASS, COLOR_THEME_EARLY_CLASS])('retains breadcrumb provenance beneath native HTML annotation %s with actual badge ON/OFF', (themeClass) => {
      mount('<nav class="breadcrumb"><a>Transactions</a></nav><h1 class="title_text">Sales Order</h1>');
      document.documentElement.classList.add(themeClass);
      expect(readMenuPathEvidence(document)).toEqual({ text: 'Transactions > Sales Order', source: 'breadcrumb' });
      mountPerformanceBadge(document);
      const badge = document.getElementById('nsp-perf-analyser-badge')!;
      expect(badge).not.toBeNull();
      expect(readPreservingPage()).toBe('Transactions > Sales Order');
      expect(document.getElementById('nsp-perf-analyser-badge')).toBe(badge);
      cleanupPerformanceAnalyser(document);
      expect(readMenuPathEvidence(document)).toEqual({ text: 'Transactions > Sales Order', source: 'breadcrumb' });
    });

    it.each([COLOR_THEME_ACTIVE_CLASS, COLOR_THEME_EARLY_CLASS])('retains page-title provenance beneath native HTML annotation %s with actual badge ON/OFF', (themeClass) => {
      mount('<h1 class="title_text">Sales Order</h1>');
      document.documentElement.classList.add(themeClass);
      expect(readPreservingPage()).toBe('Sales Order');
      expect(readMenuPathEvidence(document)).toEqual({ text: 'Sales Order', source: 'page-title' });
      mountPerformanceBadge(document);
      const badge = document.getElementById('nsp-perf-analyser-badge')!;
      expect(badge).not.toBeNull();
      expect(readPreservingPage()).toBe('Sales Order');
      expect(readMenuPathEvidence(document).source).toBe('page-title');
      expect(document.getElementById('nsp-perf-analyser-badge')).toBe(badge);
      cleanupPerformanceAnalyser(document);
      expect(readMenuPathEvidence(document)).toEqual({ text: 'Sales Order', source: 'page-title' });
    });

    it('retains actual StockLens-decorated native breadcrumb and title text without moving or replacing nodes', () => {
      mount('<nav class="breadcrumb"><a href="/app/common/item/item.nl?id=42">Widget</a></nav><h1 class="title_text">Item <a href="/app/common/item/item.nl?id=42">Widget</a></h1>');
      const links = Array.from(document.querySelectorAll('a'));
      expect(attachStockLensTriggers(document)).toBe(2);
      links.forEach((link) => expect(link.classList.contains('nsp-stock-lens-trigger')).toBe(true));
      expect(readPreservingPage()).toBe('Widget > Item Widget');
      expect(readMenuPathEvidence(document)).toEqual({ text: 'Widget > Item Widget', source: 'breadcrumb' });
      links.forEach((link, index) => expect(document.querySelectorAll('a')[index]).toBe(link));
    });

    it('preserves native class-only annotations on candidates, ancestors and descendants', () => {
      mount('<section class="native nsp-tools"><nav class="breadcrumb"><a class="nsp-native-navigation">Transactions</a></nav><h1 class="title_text nsp-native-title">Sales <span class="nsp-native-value">Order</span></h1></section>');
      expect(readPreservingPage()).toBe('Transactions > Sales Order');
      expect(readMenuPathEvidence(document).source).toBe('breadcrumb');
    });

    it.each(['data-nsp-injected="menu-path-copier"', 'data-nsp-shadow-surface="field-id-overlay"', 'data-nsp-placement-slot="append"', 'data-nsp-overlay-owner="stock-lens-hover"', 'data-nsp-overlay-portal="1"', 'data-nsp-field-id-badge="1"'])('excludes positively created candidate, ancestor and descendant through %s', (marker) => {
      mount(`<nav class="breadcrumb"><a ${marker}>Owned candidate</a><section ${marker}><a>Owned ancestor</a></section>
        <a>Transactions<span ${marker}>Owned decoration</span></a></nav><h1 class="title_text">Sales Order</h1>`);
      expect(readPreservingPage()).toBe('Transactions > Sales Order');
      expect(readMenuPathEvidence(document).source).toBe('breadcrumb');
    });
  });
});
