// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  cleanupSublistPagination,
  classifyNativePaginationCapability,
  createAdHocPaginationPill,
  extractPaginationInfo,
  extractTotalLines,
  isPaginatedSelect,
  mountAdHocPaginationPill,
  selectSublistPageSize,
  SUBLIST_PAGINATION_PILL_ATTR,
} from '../src/modules/sublist-pagination-enhancer/sublist-pagination-dom';
import { sublistPaginationEnhancerManifest } from '../src/modules/sublist-pagination-enhancer/module.manifest';
import { SublistPaginationEnhancerEntry } from '../src/modules/sublist-pagination-enhancer/module.entry';
import type { FeatureContext } from '../src/core/feature-contract';
import { getObserverBusDiagnostics, subscribeDomMutations } from '../src/core/observer/observer-bus';

const fixtureHtml = readFileSync(
  resolve(__dirname, 'fixtures/sublist-pagination-enhancer.html'),
  'utf8',
);

describe('sublist-pagination-enhancer', () => {
  beforeEach(() => {
    document.documentElement.innerHTML = fixtureHtml;
  });

  afterEach(() => {
    cleanupSublistPagination(document);
    document.documentElement.innerHTML = '';
  });

  describe('Manifest and contract', () => {
    it('declares compliant manifest metadata', () => {
      expect(sublistPaginationEnhancerManifest.id).toBe('sublist-pagination-enhancer');
      expect(sublistPaginationEnhancerManifest.type).toBe('auto');
      expect(sublistPaginationEnhancerManifest.runtime).toBe('content');
      expect(sublistPaginationEnhancerManifest.cleanupRequired).toBe(true);
      expect(sublistPaginationEnhancerManifest.iconKey).toBe('unfold');
      expect(sublistPaginationEnhancerManifest.uiSupport?.classic).toBe('supported');
      expect(sublistPaginationEnhancerManifest.uiSupport?.redwood).toBe('supported');
    });

    it('declares configurable settings for auto-expand and ad-hoc controls', () => {
      const keys = sublistPaginationEnhancerManifest.settings?.map((s) => s.key);
      expect(keys).toContain('autoExpand');
      expect(keys).toContain('defaultPageSize');
      expect(keys).toContain('maxSafeLines');
      expect(keys).toContain('showAdHocControl');
    });
  });

  describe('DOM detection and parsing', () => {
    it('does not identify ordinary business selects containing All as pagination', () => {
      const select = document.createElement('select');
      select.id = 'department';
      select.innerHTML = '<option value="one">One</option><option value="all">All</option>';
      document.getElementById('item_tab')!.append(select);
      expect(isPaginatedSelect(select)).toBe(false);
      select.id = 'systemnotes_field';
      expect(isPaginatedSelect(select)).toBe(false);
    });
    it('identifies paginated selects and ignores non-paginated selects', () => {
      const itemRange = document.getElementById('itemrange') as HTMLSelectElement;
      const pager = document.getElementById('custsearch_results_pager') as HTMLSelectElement;
      const sysnotes = document.getElementById('systemnotes_range') as HTMLSelectElement;

      expect(isPaginatedSelect(itemRange)).toBe(true);
      expect(isPaginatedSelect(pager)).toBe(true);
      expect(isPaginatedSelect(sysnotes)).toBe(true);

      const regularSelect = document.createElement('select');
      regularSelect.innerHTML = '<option value="a">A</option><option value="b">B</option>';
      document.body.append(regularSelect);
      expect(isPaginatedSelect(regularSelect)).toBe(false);
    });

    it('extracts total line counts from various formats', () => {
      expect(extractTotalLines('1 - 25 of 142')).toBe(142);
      expect(extractTotalLines('1 to 25 of 37')).toBe(37);
      expect(extractTotalLines('26 to 37 of 37')).toBe(37);
      expect(extractTotalLines('1 à 25 sur 85')).toBe(85);
      expect(extractTotalLines('1 to 25 (37)')).toBe(37);
      expect(extractTotalLines('All (1,250)')).toBe(1250);
      expect(extractTotalLines('76 - 98')).toBeUndefined();
      expect(extractTotalLines('Page 1 of 5')).toBeUndefined();
      expect(extractTotalLines('No count here')).toBeUndefined();
    });

    it('keeps numeric range values and terminal bounds out of page-size and All capability', () => {
      const range = document.createElement('select');
      range.id = 'executionlog_range';
      range.innerHTML = `
        <option value="0">1 - 25</option>
        <option value="25">26 - 50</option>
        <option value="50">51 - 75</option>
        <option value="301">301 - 308</option>`;
      document.getElementById('item_tab')!.append(range);

      const capability = classifyNativePaginationCapability(range);
      const info = extractPaginationInfo(range);

      expect(capability.kind).toBe('range-navigation');
      expect(info.hasAllOption).toBe(false);
      expect(info.pageSizeOptions).toEqual([]);
      expect(info.totalCount).toBeUndefined();
      expect(info.evidencedTotalCount).toBeUndefined();
      expect(info.isCurrentlyAll).toBe(false);
      expect(selectSublistPageSize(range, 'all')).toBe(false);
      expect(selectSublistPageSize(range, '50')).toBe(false);
    });

    it('recognizes explicit native sizes and All by displayed choice, not their values', () => {
      const pageSize = document.createElement('select');
      pageSize.id = 'item_pagesize';
      pageSize.innerHTML = `
        <option value="0">25</option>
        <option value="1">50</option>
        <option value="25">100</option>
        <option value="308">All</option>`;
      document.getElementById('item_tab')!.append(pageSize);

      const capability = classifyNativePaginationCapability(pageSize);
      const info = extractPaginationInfo(pageSize);

      expect(capability.kind).toBe('native-page-size-and-all');
      expect(info.pageSizeOptions.map((option) => option.label)).toEqual(['25', '50', '100']);
      expect(info.allOptionValue).toBe('308');
      expect(selectSublistPageSize(pageSize, '50')).toBe(true);
      expect(pageSize.value).toBe('1');
      expect(selectSublistPageSize(pageSize, 'all')).toBe(true);
      expect(pageSize.value).toBe('308');
    });

    it('classifies an associated native input menu as unsupported without inventing a select transport', () => {
      const wrapper = document.createElement('div');
      wrapper.className = 'uir-list-pagesize nldropdown';
      wrapper.innerHTML = '<input id="scriptlog_range" name="scriptlog_range" value="1 - 25" />';
      document.getElementById('item_tab')!.append(wrapper);

      const input = wrapper.querySelector('input')!;
      expect(classifyNativePaginationCapability(input).kind).toBe('unsupported-input');
    });

    it('extracts pagination info for transaction sublist with All option', () => {
      const itemRange = document.getElementById('itemrange') as HTMLSelectElement;
      const info = extractPaginationInfo(itemRange);

      expect(info.hasAllOption).toBe(true);
      expect(info.allOptionValue).toBe('all');
      expect(info.has25Option).toBe(true);
      expect(info.totalCount).toBe(75);
      expect(info.isCurrentlyAll).toBe(false);
      expect(info.currentValue).toBe('1');
    });

    it('extracts pagination info for saved search sublist without All option', () => {
      const pager = document.getElementById('custsearch_results_pager') as HTMLSelectElement;
      const info = extractPaginationInfo(pager);

      expect(info.hasAllOption).toBe(false);
      expect(info.has25Option).toBe(true);
      expect(info.totalCount).toBe(60);
      expect(info.isCurrentlyAll).toBe(false);
    });

    it('extracts pagination info for System Notes sublist (NetSuite format with "to")', () => {
      const sysnotes = document.getElementById('systemnotes_range') as HTMLSelectElement;
      const info = extractPaginationInfo(sysnotes);

      expect(info.hasAllOption).toBe(false);
      expect(info.has25Option).toBe(true);
      expect(info.totalCount).toBe(37);
      expect(info.isCurrentlyAll).toBe(false);
      expect(info.options.length).toBe(2);
      expect(info.options[0].label).toBe('1 to 25 of 37');
      expect(info.options[1].label).toBe('26 to 37 of 37');
    });

    it('changes sublist page size and emits events', () => {
      const itemRange = document.getElementById('itemrange') as HTMLSelectElement;
      let changeFired = false;
      itemRange.addEventListener('change', () => {
        changeFired = true;
      });

      const changed = selectSublistPageSize(itemRange, 'all');
      expect(changed).toBe(true);
      expect(itemRange.value).toBe('all');
      expect(changeFired).toBe(true);

      // Re-selecting same value returns false without re-firing
      changeFired = false;
      const changedAgain = selectSublistPageSize(itemRange, 'all');
      expect(changedAgain).toBe(false);
      expect(changeFired).toBe(false);
    });

    it('refuses stale or disabled native controls', () => {
      const itemRange = document.getElementById('itemrange') as HTMLSelectElement;
      itemRange.disabled = true;
      expect(selectSublistPageSize(itemRange, 'all')).toBe(false);
      itemRange.disabled = false;
      itemRange.remove();
      expect(selectSublistPageSize(itemRange, 'all')).toBe(false);
    });
  });

  describe('Ad-hoc Redwood Pill UI', () => {
    it('rebinds same-signature controls to a replacement native select', () => {
      const oldSelect = document.getElementById('itemrange') as HTMLSelectElement;
      mountAdHocPaginationPill(oldSelect, createAdHocPaginationPill(oldSelect, extractPaginationInfo(oldSelect)));
      const replacement = oldSelect.cloneNode(true) as HTMLSelectElement;
      oldSelect.replaceWith(replacement);
      mountAdHocPaginationPill(replacement, createAdHocPaginationPill(replacement, extractPaginationInfo(replacement)));
      (replacement.previousElementSibling!.querySelector('button') as HTMLButtonElement).click();
      expect(replacement.value).toBe('all');
      expect(oldSelect.value).toBe('1');
    });

    it('keeps independent controls for two pagers sharing a toolbar', () => {
      const first = document.getElementById('itemrange') as HTMLSelectElement;
      const second = first.cloneNode(true) as HTMLSelectElement;
      second.id = 'otherrange';
      first.after(second);
      mountAdHocPaginationPill(first, createAdHocPaginationPill(first, extractPaginationInfo(first)));
      mountAdHocPaginationPill(second, createAdHocPaginationPill(second, extractPaginationInfo(second)));
      expect(first.previousElementSibling?.hasAttribute(SUBLIST_PAGINATION_PILL_ATTR)).toBe(true);
      expect(second.previousElementSibling?.hasAttribute(SUBLIST_PAGINATION_PILL_ATTR)).toBe(true);
    });
    it('creates and mounts ad-hoc pill with Redwood SVG icons', () => {
      const itemRange = document.getElementById('itemrange') as HTMLSelectElement;
      const info = extractPaginationInfo(itemRange);

      const pill = createAdHocPaginationPill(itemRange, info);
      expect(pill.getAttribute(SUBLIST_PAGINATION_PILL_ATTR)).toBe('1');
      expect(pill.getAttribute('data-nsp-injected')).toBe('true');

      // Verify SVG icon is present (never text/emoji)
      const svg = pill.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(svg?.dataset.nspIcon).toBe('unfold');

      mountAdHocPaginationPill(itemRange, pill);
      expect(itemRange.previousElementSibling).toBe(pill);
    });

    it('shows fold/revert button when currently on All lines', () => {
      const itemRange = document.getElementById('itemrange') as HTMLSelectElement;
      selectSublistPageSize(itemRange, 'all');

      const info = extractPaginationInfo(itemRange);
      expect(info.isCurrentlyAll).toBe(true);

      const pill = createAdHocPaginationPill(itemRange, info);
      mountAdHocPaginationPill(itemRange, pill);
      const svg = pill.querySelector('svg');
      expect(svg?.dataset.nspIcon).toBe('fold');

      // Clicking reverts to 25
      const button = pill.querySelector('button');
      button?.click();
      expect(itemRange.value).toBe('1');
    });

    it('does not offer Show 25 when the current native All choice has no 25 target', () => {
      const nativeAllOnly = document.createElement('select');
      nativeAllOnly.id = 'nativeallonly_range';
      nativeAllOnly.innerHTML = `
        <option value="first">1 - 50 of 75</option>
        <option value="all" selected>All (75)</option>`;
      document.getElementById('item_tab')!.append(nativeAllOnly);

      const pill = createAdHocPaginationPill(nativeAllOnly, extractPaginationInfo(nativeAllOnly));

      expect(pill.querySelector('[aria-label="Show 25"]')).toBeNull();
      expect(pill.querySelectorAll('button')).toHaveLength(0);
    });

    it('provides navigation and workbench button for sublists without All option', () => {
      const pager = document.getElementById('custsearch_results_pager') as HTMLSelectElement;
      const info = extractPaginationInfo(pager);

      let workbenchOpened = false;
      const pill = createAdHocPaginationPill(pager, info, {
        onOpenWorkbench: () => {
          workbenchOpened = true;
        },
      });
      mountAdHocPaginationPill(pager, pill);

      const buttons = pill.querySelectorAll('button');
      // 3 pages <= 5 -> Prev, 1, 2, 3, Next, Workbench = 6 buttons
      expect(buttons.length).toBe(6);

      // Clicking Page 2 jumper
      buttons[2].click();
      expect(pager.value).toBe('26');

      // Clicking Workbench
      const wbBtn = buttons[buttons.length - 1];
      wbBtn.click();
      expect(workbenchOpened).toBe(true);
    });

    it('renders size-only native choices by their offered labels without range navigation', () => {
      const pageSize = document.createElement('select');
      pageSize.id = 'item_pagesize';
      pageSize.innerHTML = `
        <option value="opaque-25" selected>25</option>
        <option value="opaque-50">50</option>
        <option value="opaque-100">100</option>`;
      document.getElementById('item_tab')!.append(pageSize);

      const pill = createAdHocPaginationPill(pageSize, extractPaginationInfo(pageSize));
      mountAdHocPaginationPill(pageSize, pill);

      expect(Array.from(pill.querySelectorAll('button')).map((button) => button.textContent?.trim()))
        .toEqual(['25', '50', '100']);
      expect(pill.querySelector('[aria-label="Previous page"]')).toBeNull();
      expect(pill.querySelector('[aria-label="Next page"]')).toBeNull();
      pill.querySelector<HTMLButtonElement>('[aria-label="50"]')!.click();
      expect(pageSize.value).toBe('opaque-50');
    });

    it('provides page jumpers and workbench for NetSuite System Notes', () => {
      const sysnotes = document.getElementById('systemnotes_range') as HTMLSelectElement;
      const info = extractPaginationInfo(sysnotes);

      let workbenchOpened = false;
      const pill = createAdHocPaginationPill(sysnotes, info, {
        onOpenWorkbench: () => {
          workbenchOpened = true;
        },
      });

      mountAdHocPaginationPill(sysnotes, pill);
      const fsWrapper = document.getElementById('systemnotes_systemnotesrange_fs')!;
      expect(fsWrapper.previousElementSibling).toBe(pill);

      const buttons = pill.querySelectorAll('button');
      // 2 pages -> Prev, 1, 2, Next, Workbench = 5 buttons
      expect(buttons.length).toBe(5);

      // Prev is disabled on page 1
      expect(buttons[0].disabled).toBe(true);

      // Click page 2
      buttons[2].click();
      expect(sysnotes.value).toBe('26');

      // Click workbench
      buttons[4].click();
      expect(workbenchOpened).toBe(true);
    });

    it('cleans up all injected elements cleanly', () => {
      const itemRange = document.getElementById('itemrange') as HTMLSelectElement;
      const info = extractPaginationInfo(itemRange);
      const pill = createAdHocPaginationPill(itemRange, info);
      mountAdHocPaginationPill(itemRange, pill);

      expect(document.querySelectorAll(`[${SUBLIST_PAGINATION_PILL_ATTR}="1"]`).length).toBe(1);

      cleanupSublistPagination(document);
      expect(document.querySelectorAll(`[${SUBLIST_PAGINATION_PILL_ATTR}="1"]`).length).toBe(0);
    });
  });

  describe('Feature Lifecycle', () => {
    it.each(['1 - 25', 'Page 1 of 5'])('does not auto-expand from a display boundary or page count: %s', (label) => {
      const entry = new SublistPaginationEnhancerEntry();
      const select = document.getElementById('itemrange') as HTMLSelectElement;
      select.innerHTML = `<option value="1">${label}</option><option value="all">All</option>`;
      try {
        entry.onEnable({ url: 'https://system.netsuite.com/app/accounting/transactions/salesord.nl' });
        expect(select.value).toBe('1');
      } finally { entry.onDisable(); }
    });
    it('coalesces repeated native interactions into one bounded retry set', async () => {
      const entry = new SublistPaginationEnhancerEntry();
      try {
        entry.onEnable({ url: 'https://system.netsuite.com/app/accounting/transactions/salesord.nl', settings: { autoExpand: false } });
        await new Promise((resolve) => setTimeout(resolve, 0));
        vi.useFakeTimers();
        const toolbar = document.getElementById('item_tab')!;
        toolbar.dispatchEvent(new Event('click', { bubbles: true }));
        toolbar.dispatchEvent(new Event('click', { bubbles: true }));
        expect(vi.getTimerCount()).toBe(5);
        entry.onDisable();
        expect(vi.getTimerCount()).toBe(0);
      } finally { entry.onDisable(); vi.useRealTimers(); }
    });
    it('leaves unrelated and unknown-count selections unchanged and omits unwired Inspect', () => {
      const entry = new SublistPaginationEnhancerEntry();
      const unrelated = document.createElement('select');
      unrelated.innerHTML = '<option value="one">One</option><option value="all">All</option>';
      document.body.append(unrelated);
      const unknown = document.getElementById('itemrange') as HTMLSelectElement;
      unknown.innerHTML = '<option value="25">25</option><option value="all">All</option>';
      try {
        entry.onEnable({ url: 'https://system.netsuite.com/app/accounting/transactions/salesord.nl' });
        expect(unrelated.value).toBe('one');
        expect(unknown.value).toBe('25');
        expect(document.querySelector('[aria-label*="Sublist Workbench"]')).toBeNull();
      } finally { entry.onDisable(); }
    });

    it('refreshes controls after a native keyboard change without a DOM mutation', async () => {
      const entry = new SublistPaginationEnhancerEntry();
      const select = document.getElementById('custsearch_results_pager') as HTMLSelectElement;
      try {
        entry.onEnable({ url: 'https://system.netsuite.com/app/common/search/search.nl', settings: { autoExpand: false } });
        await new Promise((resolve) => setTimeout(resolve, 0));
        select.selectedIndex = 1;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 0));
        const previous = select.previousElementSibling!.querySelector('button')!;
        expect(previous.disabled).toBe(false);
      } finally { entry.onDisable(); }
    });
    it('shares observation with peers and releases only its own subscription on disable', async () => {
      const entry = new SublistPaginationEnhancerEntry();
      const initial = getObserverBusDiagnostics().activeSubscriptions;
      let peerDeliveries = 0;
      const stopPeer = subscribeDomMutations('pagination-test-peer', () => { peerDeliveries += 1; });
      try {
        const context: FeatureContext = {
          url: 'https://system.netsuite.com/app/accounting/transactions/salesord.nl',
          settings: { autoExpand: false, showAdHocControl: true },
        };
        entry.onPageLoad(context);
        entry.onPageLoad(context);
        expect(getObserverBusDiagnostics().activeSubscriptions).toBe(initial + 2);
        entry.onDisable();
        expect(getObserverBusDiagnostics().activeSubscriptions).toBe(initial + 1);
        const range = document.getElementById('itemrange') as HTMLSelectElement;
        const option = document.createElement('option');
        option.textContent = '76 - 100 of 100';
        option.value = '76';
        range.append(option);
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(peerDeliveries).toBeGreaterThan(0);
        expect(document.querySelector(`[${SUBLIST_PAGINATION_PILL_ATTR}]`)).toBeNull();
        expect(range.value).toBe('1');
      } finally {
        entry.onDisable();
        stopPeer();
      }
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(initial);
    });

    it('auto-expands sublists within safe limits on page load', () => {
      const entry = new SublistPaginationEnhancerEntry();
      const itemRange = document.getElementById('itemrange') as HTMLSelectElement;
      const massiveRange = document.getElementById('massiverange') as HTMLSelectElement;

      expect(itemRange.value).toBe('1');
      expect(massiveRange.value).toBe('1');

      const context: FeatureContext = {
        url: 'https://system.netsuite.com/app/accounting/transactions/salesord.nl',
        settings: {
          autoExpand: true,
          defaultPageSize: 'all',
          maxSafeLines: 500,
          showAdHocControl: true,
        },
      };

      entry.onPageLoad(context);

      // itemrange has 75 lines <= 500 safe limit -> automatically expanded to 'all'
      expect(itemRange.value).toBe('all');

      // massiverange has 1200 lines > 500 safe limit -> NOT auto-expanded (safety guard)
      expect(massiveRange.value).toBe('1');

      // Ad-hoc pills mounted
      expect(document.querySelectorAll(`[${SUBLIST_PAGINATION_PILL_ATTR}="1"]`).length).toBeGreaterThan(0);

      // onDisable cleans up everything
      entry.onDisable();
      expect(document.querySelectorAll(`[${SUBLIST_PAGINATION_PILL_ATTR}="1"]`).length).toBe(0);
    });

    it('respects autoExpand: false while still mounting ad-hoc controls', () => {
      const entry = new SublistPaginationEnhancerEntry();
      const itemRange = document.getElementById('itemrange') as HTMLSelectElement;

      expect(itemRange.value).toBe('1');

      const context: FeatureContext = {
        url: 'https://system.netsuite.com/app/accounting/transactions/salesord.nl',
        settings: {
          autoExpand: false,
          showAdHocControl: true,
        },
      };

      entry.onPageLoad(context);

      // Not auto-expanded
      expect(itemRange.value).toBe('1');

      // Ad-hoc pill is mounted
      const pill = itemRange.previousElementSibling as HTMLElement;
      expect(pill?.getAttribute(SUBLIST_PAGINATION_PILL_ATTR)).toBe('1');

      // User clicks All on the ad-hoc pill
      const allBtn = pill.querySelector('button');
      allBtn?.click();
      expect(itemRange.value).toBe('all');

      entry.onDisable();
    });

    it('mounts pills on System Notes even when nested or revealed dynamically', () => {
      const entry = new SublistPaginationEnhancerEntry();
      const sysnotes = document.getElementById('systemnotes_range') as HTMLSelectElement;

      const context: FeatureContext = {
        url: 'https://system.netsuite.com/app/accounting/transactions/itemfulfillment.nl',
        settings: {
          autoExpand: true,
          showAdHocControl: true,
        },
      };

      entry.onPageLoad(context);

      // System notes pill mounted before field wrapper
      const fsWrapper = document.getElementById('systemnotes_systemnotesrange_fs')!;
      const pill = fsWrapper.previousElementSibling as HTMLElement;
      expect(pill).not.toBeNull();
      expect(pill.getAttribute(SUBLIST_PAGINATION_PILL_ATTR)).toBe('1');

      // Contains page jumper 2
      const buttons = pill.querySelectorAll('button');
      // Prev, two pages, Next. No disconnected Workbench action.
      expect(buttons.length).toBe(4);

      entry.onDisable();
    });

    it('observes and mounts pills when options are injected asynchronously via NetSuite AJAX pattern', async () => {
      const entry = new SublistPaginationEnhancerEntry();
      const context: FeatureContext = {
        url: 'https://system.netsuite.com/app/accounting/transactions/itemship.nl?id=3535733&whence=',
        settings: {
          autoExpand: true,
          showAdHocControl: true,
        },
      };

      // Create an initially empty sublist container simulating uninitialized tab
      const dynamicContainer = document.createElement('div');
      dynamicContainer.id = 'async_notes_container';
      document.body.append(dynamicContainer);

      entry.onPageLoad(context);

      // Now simulate NetSuite AJAX response executing:
      dynamicContainer.innerHTML = `
        <div class="uir-list-pagesize">
          <span id="dynamicnotes_range_fs" class="uir-field">
            <select id="dynamicnotes_range" name="dynamicnotes_range">
              <option value="0">1 to 25 of 45</option>
              <option value="25">26 to 45 of 45</option>
            </select>
          </span>
        </div>
      `;

      // Wait for mutation microtask
      await new Promise((r) => setTimeout(r, 50));

      const fsWrapper = document.getElementById('dynamicnotes_range_fs')!;
      const pill = fsWrapper.previousElementSibling as HTMLElement;
      expect(pill).not.toBeNull();
      expect(pill.getAttribute(SUBLIST_PAGINATION_PILL_ATTR)).toBe('1');

      entry.onDisable();
    });
  });
});
