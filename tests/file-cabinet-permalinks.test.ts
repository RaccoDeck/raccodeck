// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import entry, {
  extractFileCabinetContext,
  getFileDirectPermalink,
  getFileRecordPermalink,
  getFolderPermalink,
  getFolderRecordPermalink,
  renderFileCabinetPanel,
} from '../src/modules/file-cabinet-permalinks/module.entry';

describe('file-cabinet-permalinks', () => {
  afterEach(() => {
    entry.onDisable?.({ url: 'https://1234567.app.netsuite.com' });
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  describe('canonical URL helpers', () => {
    it('generates direct file download permalink', () => {
      const url = getFileDirectPermalink(12345, 'https://1234567.app.netsuite.com');
      expect(url).toBe('https://1234567.app.netsuite.com/core/media/media.nl?id=12345');
    });

    it('generates file record permalink', () => {
      const url = getFileRecordPermalink('6789', 'https://1234567.app.netsuite.com');
      expect(url).toBe('https://1234567.app.netsuite.com/app/common/media/mediaitem.nl?id=6789');
    });

    it('generates folder listing permalink', () => {
      const url = getFolderPermalink('-10', 'https://1234567.app.netsuite.com');
      expect(url).toBe('https://1234567.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=-10');
    });

    it('generates folder record permalink', () => {
      const url = getFolderRecordPermalink('42', 'https://1234567.app.netsuite.com');
      expect(url).toBe('https://1234567.app.netsuite.com/app/common/media/mediaitemfolder.nl?id=42');
    });
  });

  describe('extractFileCabinetContext', () => {
    it('detects file record page from URL', () => {
      const ctx = extractFileCabinetContext('https://1234567.app.netsuite.com/app/common/media/mediaitem.nl?id=555');
      expect(ctx).toEqual({ type: 'file-record', fileId: '555' });
    });

    it('detects file record page from DOM input', () => {
      document.body.innerHTML = '<input id="id" value="777">';
      const ctx = extractFileCabinetContext('https://1234567.app.netsuite.com/app/common/media/mediaitem.nl', document);
      expect(ctx).toEqual({ type: 'file-record', fileId: '777' });
    });

    it('detects folder record page from URL', () => {
      const ctx = extractFileCabinetContext('https://1234567.app.netsuite.com/app/common/media/mediaitemfolder.nl?id=20');
      expect(ctx).toEqual({ type: 'folder-record', folderId: '20' });
    });

    it('detects folder listing page from URL', () => {
      const ctx = extractFileCabinetContext('https://1234567.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=99');
      expect(ctx).toEqual({ type: 'folder-list', folderId: '99' });
    });

    it('returns unknown for non-cabinet pages', () => {
      const ctx = extractFileCabinetContext('https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1');
      expect(ctx).toEqual({ type: 'unknown' });
    });
  });

  describe('DOM enhancement and lifecycle', () => {
    it('injects permalink button on file record page and tears down cleanly', async () => {
      document.body.innerHTML = `
        <div id="main_form">
          <span id="name_fs">test-file.js</span>
          <div id="fileUrl"><a target="fldUrlWindow" href="/core/media/media.nl?id=123">Download</a></div>
        </div>
      `;

      await entry.onEnable?.({
        url: 'https://1234567.app.netsuite.com/app/common/media/mediaitem.nl?id=123',
      });

      const injected = document.querySelector('[data-nsp-fc-permalink="file-record"]');
      expect(injected).not.toBeNull();
      expect(injected?.getAttribute('data-nsp-injected')).toBe('file-cabinet-permalinks');

      const shadow = (injected as HTMLElement).shadowRoot;
      expect(shadow).not.toBeNull();
      const btn = shadow?.querySelector('button');
      expect(btn).not.toBeNull();

      await entry.onDisable?.({
        url: 'https://1234567.app.netsuite.com/app/common/media/mediaitem.nl?id=123',
      });

      expect(document.querySelector('[data-nsp-fc-permalink]')).toBeNull();
      expect(document.querySelector('[data-nsp-injected="file-cabinet-permalinks"]')).toBeNull();
    });

    it('injects permalink button on folder listing page and table rows', async () => {
      document.body.innerHTML = `
        <div id="medialisthdr_t">Folder: SuiteScripts</div>
        <table id="div__body">
          <tr class="uir-list-row-tr">
            <td><a href="/app/common/media/mediaitemfolders.nl?folder=100">SubFolder</a></td>
          </tr>
          <tr class="uir-list-row-tr">
            <td><a href="/core/media/media.nl?id=200">script.js</a></td>
          </tr>
        </table>
      `;

      await entry.onEnable?.({
        url: 'https://1234567.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=50',
      });

      const hdrBtn = document.querySelector('[data-nsp-fc-permalink="folder-list-hdr"]');
      expect(hdrBtn).not.toBeNull();

      const folderRowBtn = document.querySelector('[data-nsp-fc-permalink="row-folder-100"]');
      expect(folderRowBtn).not.toBeNull();

      const fileRowBtn = document.querySelector('[data-nsp-fc-permalink="row-file-200"]');
      expect(fileRowBtn).not.toBeNull();

      await entry.onDisable?.({
        url: 'https://1234567.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=50',
      });

      expect(document.querySelectorAll('[data-nsp-fc-permalink]').length).toBe(0);
    });
  });

  describe('renderFileCabinetPanel', () => {
    it('renders panel with current page links and lookup section', () => {
      const container = document.createElement('div');
      document.body.append(container);

      renderFileCabinetPanel(container, {
        url: 'https://1234567.app.netsuite.com/app/common/media/mediaitem.nl?id=456',
      });

      const host = container.querySelector('[data-nsp-injected="file-cabinet-permalinks"]');
      expect(host).not.toBeNull();

      const shadow = (host as HTMLElement).shadowRoot;
      expect(shadow).not.toBeNull();

      // Current page section
      const links = shadow?.querySelectorAll('.nsp-fc-link-row');
      expect(links?.length).toBeGreaterThanOrEqual(2);

      // Lookup input
      const input = shadow?.querySelector<HTMLInputElement>('.nsp-fc-lookup-input');
      expect(input).not.toBeNull();
    });
  });
});
