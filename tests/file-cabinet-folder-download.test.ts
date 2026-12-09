// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import {
  collectDownloadableFileCabinetLinks,
  inspectDownloadFolderLocation,
} from '../src/modules/file-cabinet-folder-download/file-cabinet-dom';

const BASE_URL = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';

describe('File Cabinet Folder Download DOM parsing', () => {
  it('correctly filters out Edit and Action links and extracts actual file names and download URLs', () => {
    const container = document.createElement('div');
    container.innerHTML = `
      <table id="tbl_medialist">
        <tbody>
          <tr class="uir-list-row-tr">
            <td><a href="/app/common/media/mediaitem.nl?id=101&e=T">Edit</a></td>
            <td><a href="/app/common/media/mediaitem.nl?id=101">SubscriptionManagement_BulkDaily.html</a></td>
            <td>2,062,995</td>
          </tr>
          <tr class="uir-list-row-tr">
            <td><a href="/app/common/media/mediaitem.nl?id=102&e=T">Edit</a></td>
            <td><a href="/core/media/media.nl?id=102">custom_report.pdf</a></td>
            <td>540,120</td>
          </tr>
          <tr class="uir-list-row-tr">
            <td><a href="/app/common/media/folder.nl?id=205">2026_Archives</a></td>
            <td>Folder</td>
          </tr>
          <tr class="uir-list-row-tr">
            <td><a href="/app/common/media/mediaitemfolders.nl?folder=41">.. Parent Folder</a></td>
            <td>Up</td>
          </tr>
        </tbody>
      </table>
    `;

    const links = collectDownloadableFileCabinetLinks(container, BASE_URL);

    // Should contain 1 folder and 2 files (Parent folder '..' must be ignored)
    expect(links).toHaveLength(3);

    const folder = links.find((l) => l.kind === 'folder');
    expect(folder).toBeDefined();
    expect(folder?.id).toBe('205');
    expect(folder?.text).toBe('2026_Archives');

    const files = links.filter((l) => l.kind === 'file');
    expect(files).toHaveLength(2);

    // File 1
    const file1 = files.find((f) => f.id === '101');
    expect(file1).toBeDefined();
    expect(file1?.text).toBe('SubscriptionManagement_BulkDaily.html');
    expect(file1?.url).toBe('https://td3050000.app.netsuite.com/core/media/media.nl?id=101');
    expect(file1?.text).not.toBe('Edit');

    // File 2
    const file2 = files.find((f) => f.id === '102');
    expect(file2).toBeDefined();
    expect(file2?.text).toBe('custom_report.pdf');
    expect(file2?.url).toBe('https://td3050000.app.netsuite.com/core/media/media.nl?id=102');
    expect(file2?.text).not.toBe('Edit');
  });

  it('prefers descriptive file name over generic download or view links for the same file ID', () => {
    const container = document.createElement('div');
    container.innerHTML = `
      <table id="tbl_medialist">
        <tbody>
          <tr>
            <td><a href="/app/common/media/mediaitem.nl?id=301&e=T">Edit</a></td>
            <td><a href="/core/media/media.nl?id=301">Download</a></td>
            <td><a href="/app/common/media/mediaitem.nl?id=301">monthly_invoice.xlsx</a></td>
          </tr>
        </tbody>
      </table>
    `;

    const links = collectDownloadableFileCabinetLinks(container, BASE_URL);
    expect(links).toHaveLength(1);
    expect(links[0].id).toBe('301');
    expect(links[0].text).toBe('monthly_invoice.xlsx');
    expect(links[0].url).toBe('https://td3050000.app.netsuite.com/core/media/media.nl?id=301');
  });

  it('inspects folder location and breadcrumb title properly', () => {
    const container = document.createElement('div');
    container.innerHTML = `
      <div class="uir-page-title-firstline">Folder Contents5.8s</div>
      <div class="uir-breadcrumb">
        <a>Documents</a>
        <span> / </span>
        <a>SuiteScripts</a>
        <span> / </span>
        <span>Folder Contents5.8s</span>
      </div>
    `;

    const loc = inspectDownloadFolderLocation(container);
    expect(loc.title).toBe('Folder Contents5.8s');
    expect(loc.path).toContain('Documents / SuiteScripts / Folder Contents5.8s');
  });

  it('correctly parses real NetSuite File Cabinet table with Download column and untagged Edit link', () => {
    const container = document.createElement('div');
    container.innerHTML = `
      <table id="tbl_medialist">
        <thead>
          <tr class="uir-list-header-row">
            <td data-label="edit">EDIT</td>
            <td data-label="internal id">INTERNAL ID</td>
            <td data-label="name">NAME</td>
            <td data-label="size">SIZE</td>
            <td data-label="last modified">LAST MODIFIED</td>
            <td data-label="type">TYPE</td>
            <td data-label="download">DOWNLOAD</td>
          </tr>
        </thead>
        <tbody>
          <tr class="uir-list-row-tr">
            <td><a href="/app/common/media/mediaitemfolder.nl?id=200852443">Edit</a></td>
            <td>200852443</td>
            <td><a href="/app/common/media/mediaitemfolders.nl?folder=200852443">Subscription_Dashboard</a></td>
            <td></td>
            <td>7/26/2024 14:03</td>
            <td>Folder</td>
            <td><a href="/app/common/media/mediaitemfolders.nl?folder=200852443">Download</a></td>
          </tr>
          <tr class="uir-list-row-tr">
            <td><a href="/app/common/media/mediaitem.nl?id=200852444">Edit</a></td>
            <td>200852444</td>
            <td>Subscription_Billing_Engine.js</td>
            <td>45 KB</td>
            <td>7/26/2024 14:05</td>
            <td>JavaScript</td>
            <td><a href="/core/media/media.nl?id=200852444&_xd=T">Download</a></td>
          </tr>
          <tr class="uir-list-row-tr">
            <td><a href="/app/common/media/mediaitem.nl?id=200852445">Edit</a></td>
            <td>200852445</td>
            <td>config_manifest.json</td>
            <td>2 KB</td>
            <td>7/26/2024 14:06</td>
            <td>JSON</td>
            <td><a href="/core/media/media.nl?id=200852445&_xd=T">Download</a></td>
          </tr>
        </tbody>
      </table>
    `;

    const links = collectDownloadableFileCabinetLinks(container, BASE_URL);
    expect(links).toHaveLength(3);

    const folder = links.find((l) => l.kind === 'folder');
    expect(folder).toBeDefined();
    expect(folder?.id).toBe('200852443');
    expect(folder?.text).toBe('Subscription_Dashboard');

    const files = links.filter((l) => l.kind === 'file');
    expect(files).toHaveLength(2);

    const file1 = files.find((f) => f.id === '200852444');
    expect(file1).toBeDefined();
    expect(file1?.text).toBe('Subscription_Billing_Engine.js');
    expect(file1?.url).toBe('https://td3050000.app.netsuite.com/core/media/media.nl?id=200852444&_xd=T');

    const file2 = files.find((f) => f.id === '200852445');
    expect(file2).toBeDefined();
    expect(file2?.text).toBe('config_manifest.json');
    expect(file2?.url).toBe('https://td3050000.app.netsuite.com/core/media/media.nl?id=200852445&_xd=T');
  });
});
