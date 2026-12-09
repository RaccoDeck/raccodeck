// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applySearchFilterState,
  closeActiveToast,
  copyFilterPermalink,
  decodeFilterPayload,
  encodeFilterPayload,
  entry,
  extractFilterPayloadFromUrl,
  extractSearchFilterState,
  generateFilterPermalink,
  isSavedSearchResultsPage,
  showFilterToast,
  validateFilterPayload,
  type SavedSearchFilterPayload,
} from '../src/modules/saved-search-filter-permalinks/module.entry';
import { OVERLAY_LAYER } from '../src/core/ui-kit/overlay-layer-manager';
import { NETSUITE_MENU_SAFE_Z_INDEX_MAX, Z_INDEX } from '../src/core/ui-kit/z-index';

const SAMPLE_SEARCH_URL = 'https://1234567.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=42';

describe('saved-search-filter-permalinks module', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(SAMPLE_SEARCH_URL);
    document.body.replaceChildren();
    document.head.replaceChildren();
  });

  afterEach(() => {
    entry.onDisable?.({ url: SAMPLE_SEARCH_URL });
    closeActiveToast();
    document.body.replaceChildren();
    document.head.replaceChildren();
    vi.restoreAllMocks();
  });

  describe('isSavedSearchResultsPage', () => {
    it('accepts classic and adhoc saved search results routes', () => {
      expect(isSavedSearchResultsPage('https://1234567.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=42')).toBe(true);
      expect(isSavedSearchResultsPage('https://1234567.app.netsuite.com/app/common/search/adhocsearchresults.nl?searchid=42')).toBe(true);
      expect(isSavedSearchResultsPage('/app/common/search/savedsearchresults.nl?searchid=42')).toBe(true);
      expect(isSavedSearchResultsPage('https://1234567.app.netsuite.com/next/search/42')).toBe(true);
    });

    it('rejects unrelated routes', () => {
      expect(isSavedSearchResultsPage('https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=100')).toBe(false);
      expect(isSavedSearchResultsPage('https://1234567.app.netsuite.com/app/common/search/search.nl')).toBe(false);
      expect(isSavedSearchResultsPage('not-a-valid-url')).toBe(false);
    });
  });

  describe('Serialization & Validation (Base64URL)', () => {
    const validPayload: SavedSearchFilterPayload = {
      v: 1,
      searchId: '42',
      filters: {
        status: 'open',
        subsidiary: '1',
        is_active: true,
        departments: ['10', '20'],
      },
    };

    it('encodes and decodes valid payloads accurately via Base64URL', () => {
      const encoded = encodeFilterPayload(validPayload);
      expect(encoded).not.toContain('+');
      expect(encoded).not.toContain('/');
      expect(encoded).not.toContain('=');

      const decoded = decodeFilterPayload(encoded);
      expect(decoded).toEqual(validPayload);
    });

    it('rejects invalid or tampered payloads', () => {
      expect(decodeFilterPayload('invalid-base64-content')).toBeNull();
      expect(decodeFilterPayload('')).toBeNull();

      // Version mismatch
      expect(validateFilterPayload({ v: 2, filters: {} })).toBe(false);

      // Missing filters object
      expect(validateFilterPayload({ v: 1 })).toBe(false);
      expect(validateFilterPayload({ v: 1, filters: null })).toBe(false);
      expect(validateFilterPayload({ v: 1, filters: [] })).toBe(false);

      // Prototype pollution attempts
      expect(validateFilterPayload({ v: 1, filters: { __proto__: { admin: true } } })).toBe(false);
      expect(validateFilterPayload({ v: 1, filters: { constructor: 'bad' } })).toBe(false);
      expect(validateFilterPayload({ v: 1, filters: { prototype: 'bad' } })).toBe(false);

      // Malformed keys (e.g. script injection in key name)
      expect(validateFilterPayload({ v: 1, filters: { '<script>alert(1)</script>': 'test' } })).toBe(false);
      expect(validateFilterPayload({ v: 1, filters: { 'key with spaces': 'test' } })).toBe(false);

      // Oversized string value (> 4096 chars)
      expect(validateFilterPayload({ v: 1, filters: { safeKey: 'a'.repeat(5000) } })).toBe(false);

      // Oversized array (> 100 items)
      expect(validateFilterPayload({ v: 1, filters: { safeKey: Array(105).fill('item') } })).toBe(false);
    });
  });

  describe('DOM Filter Extraction & Application', () => {
    beforeEach(() => {
      document.body.innerHTML = `
        <form id="searchfilters" action="/app/common/search/savedsearchresults.nl?searchid=42">
          <input type="hidden" name="searchid" value="42" />
          <input type="hidden" name="whence" value="" />
          <input type="hidden" name="_c" value="101" />
          <div class="uir-filters-body">
            <label for="status">Status</label>
            <select id="status" name="status">
              <option value="@NONE@">-- All --</option>
              <option value="open" selected>Open</option>
              <option value="closed">Closed</option>
            </select>

            <label for="entity">Entity</label>
            <input type="text" id="entity" name="entity" value="Acme Corp" />
            <input type="text" id="inpt_status" name="inpt_status" value="Open" />

            <label for="is_approved">Approved</label>
            <input type="checkbox" id="is_approved" name="is_approved" checked />

            <label for="priority">Priority</label>
            <select id="priority" name="priority" multiple>
              <option value="low">Low</option>
              <option value="medium" selected>Medium</option>
              <option value="high" selected>High</option>
            </select>
          </div>
        </form>
      `;
    });

    it('extracts filter state from NetSuite search filter form', () => {
      const state = extractSearchFilterState(document, SAMPLE_SEARCH_URL);

      expect(state.v).toBe(1);
      expect(state.searchId).toBe('42');
      expect(state.filters.status).toBe('open');
      expect(state.filters.entity).toBe('Acme Corp');
      expect(state.filters.is_approved).toBe(true);
      expect(state.filters.priority).toEqual(['medium', 'high']);

      // Ensure excluded internal fields were not captured
      expect(state.filters.whence).toBeUndefined();
      expect(state.filters._c).toBeUndefined();
      expect(state.filters.inpt_status).toBeUndefined();
    });

    it('applies filter values to form elements and dispatches native events', () => {
      const statusSelect = document.getElementById('status') as HTMLSelectElement;
      const entityInput = document.getElementById('entity') as HTMLInputElement;
      const approvedCheckbox = document.getElementById('is_approved') as HTMLInputElement;

      const changeEvents: string[] = [];
      const inputEvents: string[] = [];

      statusSelect.addEventListener('change', () => changeEvents.push('status:change'));
      statusSelect.addEventListener('input', () => inputEvents.push('status:input'));
      entityInput.addEventListener('change', () => changeEvents.push('entity:change'));
      entityInput.addEventListener('input', () => inputEvents.push('entity:input'));
      approvedCheckbox.addEventListener('change', () => changeEvents.push('approved:change'));

      const payloadToApply: SavedSearchFilterPayload = {
        v: 1,
        searchId: '42',
        filters: {
          status: 'closed',
          entity: 'Cyberdyne Systems',
          is_approved: false,
          priority: ['low'],
        },
      };

      const appliedCount = applySearchFilterState(document, payloadToApply);
      expect(appliedCount).toBeGreaterThanOrEqual(4);

      expect(statusSelect.value).toBe('closed');
      expect(entityInput.value).toBe('Cyberdyne Systems');
      expect(approvedCheckbox.checked).toBe(false);

      const prioritySelect = document.getElementById('priority') as HTMLSelectElement;
      expect(Array.from(prioritySelect.selectedOptions).map((o) => o.value)).toEqual(['low']);

      // Verify event dispatch
      expect(changeEvents).toContain('status:change');
      expect(inputEvents).toContain('status:input');
      expect(changeEvents).toContain('entity:change');
      expect(inputEvents).toContain('entity:input');
      expect(changeEvents).toContain('approved:change');
    });
  });

  describe('Permalink URL helpers', () => {
    const payload: SavedSearchFilterPayload = {
      v: 1,
      searchId: '42',
      filters: { status: 'closed', entity: 'Cyberdyne' },
    };

    it('generates permalink with rd_filter query parameter', () => {
      const permalink = generateFilterPermalink(SAMPLE_SEARCH_URL, payload);
      expect(permalink).toContain('searchid=42');
      expect(permalink).toContain('rd_filter=');

      const extracted = extractFilterPayloadFromUrl(permalink);
      expect(extracted).toEqual(payload);
    });

    it('extracts filter payload from URL hash if query param is absent', () => {
      const encoded = encodeFilterPayload(payload);
      const urlWithHash = `https://1234567.app.netsuite.com/app/common/search/savedsearchresults.nl#rd_filter=${encoded}`;

      const extracted = extractFilterPayloadFromUrl(urlWithHash);
      expect(extracted).toEqual(payload);
    });

    it('returns null if no filter parameter exists in URL', () => {
      expect(extractFilterPayloadFromUrl(SAMPLE_SEARCH_URL)).toBeNull();
    });
  });

  describe('copyFilterPermalink', () => {
    it('uses navigator.clipboard.writeText when available', async () => {
      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: writeTextMock },
        configurable: true,
        writable: true,
      });

      const success = await copyFilterPermalink('https://example.com/test', document);
      expect(success).toBe(true);
      expect(writeTextMock).toHaveBeenCalledWith('https://example.com/test');
    });

    it('falls back to document.execCommand when clipboard API fails', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        value: undefined,
        configurable: true,
        writable: true,
      });

      const execCommandMock = vi.fn().mockReturnValue(true);
      document.execCommand = execCommandMock;

      const success = await copyFilterPermalink('https://example.com/test', document);
      expect(success).toBe(true);
      expect(execCommandMock).toHaveBeenCalledWith('copy');
    });
  });

  describe('Placement Lease & Shadow Surface Lifecycle', () => {
    it('injects Share Filtered View button into search.results toolbar and removes cleanly on disable', async () => {
      // Simulate NetSuite saved search results toolbar and filter form
      document.body.innerHTML = `
        <div class="uir-page-title">
          <span class="title">Saved Search: High Priority Cases</span>
        </div>
        <div class="uir-button-bar">
          <button type="button" class="uir-button" id="edit">Edit</button>
        </div>
        <form id="searchfilters" action="/app/common/search/savedsearchresults.nl?searchid=42">
          <div class="uir-filters-body">
            <select id="stage" name="stage">
              <option value="escalated" selected>Escalated</option>
            </select>
          </div>
        </form>
      `;

      await entry.onPageLoad?.({
        url: SAMPLE_SEARCH_URL,
      });

      const container = document.getElementById('nsp-ssfp-container');
      expect(container).not.toBeNull();
      expect(container?.shadowRoot).not.toBeNull();

      const shadowRoot = container?.shadowRoot!;
      const btn = shadowRoot.querySelector<HTMLButtonElement>('[data-testid="share-filter-button"]');
      expect(btn).not.toBeNull();
      expect(btn?.textContent).toContain('Share Filtered View');

      // Verify Redwood vector SVG icon inside shadow DOM
      const svgIcon = btn?.querySelector('svg[data-nsp-icon="share"]');
      expect(svgIcon).not.toBeNull();

      // Mock clipboard writeText
      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: writeTextMock },
        configurable: true,
        writable: true,
      });

      // Click share button
      btn?.click();

      // Await promise resolution
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(writeTextMock).toHaveBeenCalledTimes(1);
      const copiedUrl = writeTextMock.mock.calls[0][0];
      expect(copiedUrl).toContain('rd_filter=');

      // Check toast under ShadowSurface
      const toastHost = document.querySelector<HTMLElement>('[data-nsp-shadow-surface="saved-search-filter-permalinks"]');
      expect(toastHost).not.toBeNull();
      expect(toastHost?.shadowRoot).not.toBeNull();

      // Check z-index safety
      expect(OVERLAY_LAYER.panel).toBe('panel');
      expect(Z_INDEX.panel).toBeLessThanOrEqual(NETSUITE_MENU_SAFE_Z_INDEX_MAX);

      const toastShadow = toastHost?.shadowRoot!;
      const toast = toastShadow.querySelector('[data-testid="share-filter-toast"]');
      expect(toast).not.toBeNull();
      expect(toast?.textContent).toContain('Permalink Copied!');

      // Teardown on disable
      entry.onDisable?.({ url: SAMPLE_SEARCH_URL });

      expect(document.getElementById('nsp-ssfp-container')).toBeNull();
      expect(document.querySelector('[data-nsp-shadow-surface="saved-search-filter-permalinks"]')).toBeNull();
      expect(document.querySelector('[data-nsp-placement-slot]')).toBeNull();
    });

    it('auto-applies filters when rd_filter is present in incoming URL', async () => {
      document.body.innerHTML = `
        <div class="uir-button-bar"></div>
        <form id="searchfilters" action="/app/common/search/savedsearchresults.nl?searchid=42">
          <div class="uir-filters-body">
            <select id="stage" name="stage">
              <option value="open">Open</option>
              <option value="closed">Closed</option>
            </select>
          </div>
        </form>
      `;

      const payload: SavedSearchFilterPayload = {
        v: 1,
        searchId: '42',
        filters: { stage: 'closed' },
      };
      const permalinkUrl = generateFilterPermalink(SAMPLE_SEARCH_URL, payload);

      await entry.onPageLoad?.({
        url: permalinkUrl,
      });

      const stageSelect = document.getElementById('stage') as HTMLSelectElement;
      expect(stageSelect.value).toBe('closed');

      // Toast confirming application
      const toastHost = document.querySelector<HTMLElement>('[data-nsp-shadow-surface="saved-search-filter-permalinks"]');
      expect(toastHost).not.toBeNull();
      expect(toastHost?.shadowRoot?.textContent).toContain('Filtered View Applied');
    });
  });
});
