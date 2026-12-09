// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  entry,
  filterSystemNoteRows,
  parseSystemNoteRows,
  removeSystemNotesFilterToolbar,
  renderSystemNotesFilterToolbar,
} from '../src/modules/system-notes-live-filter/module.entry';
import { systemNotesLiveFilterManifest } from '../src/modules/system-notes-live-filter/module.manifest';

describe('system-notes-live-filter module', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    removeSystemNotesFilterToolbar(document);
  });

  it('ships default-off', () => {
    expect(systemNotesLiveFilterManifest.defaultEnabled).toBe(false);
  });

  it('parses system notes rows correctly', () => {
    document.body.innerHTML = `
      <div id="systemnotes_splits">
        <table class="uir-machine-table">
          <tr class="uir-machine-row" id="systemnotes_row_0">
            <td>2026-08-01 10:00 AM</td>
            <td>John Doe</td>
            <td>UI</td>
            <td>Change</td>
            <td>Terms</td>
            <td>Net 30</td>
            <td>Net 60</td>
          </tr>
          <tr class="uir-machine-row" id="systemnotes_row_1">
            <td>2026-08-02 02:30 PM</td>
            <td>Jane Smith</td>
            <td>WS</td>
            <td>Change</td>
            <td>Credit Limit</td>
            <td>$10,000</td>
            <td>$25,000</td>
          </tr>
        </table>
      </div>
    `;

    const rows = parseSystemNoteRows(document);
    expect(rows).toHaveLength(2);
    expect(rows[0].field).toBe('Terms');
    expect(rows[0].user).toBe('John Doe');
    expect(rows[1].field).toBe('Credit Limit');
    expect(rows[1].newValue).toBe('$25,000');
  });

  it('filters rows by field name, user, or text query', () => {
    document.body.innerHTML = `
      <div id="systemnotes_splits">
        <table class="uir-machine-table">
          <tr class="uir-machine-row">
            <td>2026-08-01</td><td>John Doe</td><td>UI</td><td>Change</td><td>Terms</td><td>Net 30</td><td>Net 60</td>
          </tr>
          <tr class="uir-machine-row">
            <td>2026-08-02</td><td>Jane Smith</td><td>WS</td><td>Change</td><td>Credit Limit</td><td>$10k</td><td>$25k</td>
          </tr>
        </table>
      </div>
    `;

    const rows = parseSystemNoteRows(document);

    // Filter by field
    const countField = filterSystemNoteRows(rows, '', 'Terms', '');
    expect(countField).toBe(1);
    expect(rows[0].rowElem.style.display).toBe('');
    expect(rows[1].rowElem.style.display).toBe('none');

    // Filter by text search
    const countSearch = filterSystemNoteRows(rows, 'Jane', '', '');
    expect(countSearch).toBe(1);
    expect(rows[0].rowElem.style.display).toBe('none');
    expect(rows[1].rowElem.style.display).toBe('');
  });

  it('renders toolbar and provides lifecycle support', () => {
    document.body.innerHTML = `
      <div id="systemnotes_splits">
        <table class="uir-machine-table">
          <tr class="uir-machine-row"><td>2026-08-01</td><td>Admin</td><td>UI</td><td>Change</td><td>Memo</td><td>Old</td><td>New</td></tr>
        </table>
      </div>
    `;

    renderSystemNotesFilterToolbar(document);
    expect(document.querySelector('[data-testid="system-notes-filter-toolbar"]')).not.toBeNull();
    const toolbar = document.querySelector<HTMLElement>('[data-testid="system-notes-filter-toolbar"]');
    expect(toolbar?.shadowRoot?.querySelector('[data-testid="sysnotes-filter-search-input"]')).not.toBeNull();
    expect(toolbar?.shadowRoot?.querySelector('style')?.textContent).not.toContain('!important');

    entry.onDisable?.({
      url: window.location.href,
      settings: {},
    });
    expect(document.querySelector('[data-testid="system-notes-filter-toolbar"]')).toBeNull();
  });

  it('supports lazy tab activation and Escape key resetting', () => {
    document.body.innerHTML = '<div id="main-content"></div>';
    entry.onEnable?.({
      url: window.location.href,
      settings: {},
    });
    expect(document.querySelector('[data-testid="system-notes-filter-toolbar"]')).toBeNull();

    // Lazy load System Notes subtab
    const container = document.createElement('div');
    container.id = 'systemnotes_splits';
    container.innerHTML = `
      <table class="uir-machine-table">
        <tr class="uir-machine-row"><td>2026-08-01</td><td>User</td><td>UI</td><td>Change</td><td>Status</td><td>A</td><td>B</td></tr>
      </table>
    `;
    document.body.append(container);

    renderSystemNotesFilterToolbar(document);
    const toolbar = document.querySelector<HTMLElement>('[data-testid="system-notes-filter-toolbar"]');
    expect(toolbar).not.toBeNull();

    const searchInput = toolbar?.shadowRoot?.querySelector<HTMLInputElement>('[data-testid="sysnotes-filter-search-input"]');
    expect(searchInput).not.toBeNull();
    if (searchInput) {
      searchInput.value = 'query';
      searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(searchInput.value).toBe('');
    }

    entry.onDisable?.({
      url: window.location.href,
      settings: {},
    });
    expect(document.querySelector('[data-testid="system-notes-filter-toolbar"]')).toBeNull();
  });
});
