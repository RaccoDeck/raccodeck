// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildConfigPageSnapshot,
  renderConfigPageExporterPanel,
  serializeConfigPageSnapshotToMarkdown,
} from '../src/modules/config-page-exporter/module.entry';

function writeFixture(): void {
  document.title = 'Company Information - NetSuite';
  document.body.innerHTML = `
    <h1>Company Information</h1>
    <h2>General</h2>
    <div class="uir-field-wrapper">
      <span id="companyname_fs_lbl" class="uir-label">
        Company Name
        <a title="Legal name shown on company forms"></a>
      </span>
      <span class="uir-field"><input id="companyname" value="Wolfe Demo" /></span>
    </div>
    <div class="uir-field-wrapper">
      <span id="timezone_fs_lbl" class="uir-label">
        Time Zone
        <span aria-label="Default time zone for company preferences"></span>
      </span>
      <span class="uir-field">
        <select id="timezone">
          <option value="America/New_York" selected>Eastern Time</option>
        </select>
      </span>
    </div>
    <h2>Features</h2>
    <div class="uir-field-wrapper">
      <span id="advancedtax_fs_lbl" class="uir-label">Advanced Taxes</span>
      <span class="uir-field"><input id="advancedtax" type="checkbox" checked value="T" /></span>
    </div>
    <table aria-label="Enabled features">
      <thead><tr><th>Feature</th><th>Status</th></tr></thead>
      <tbody><tr><td>Multi-Subsidiary Customer</td><td>Enabled</td></tr></tbody>
    </table>
  `;
}

describe('config-page-exporter', () => {
  beforeEach(() => {
    writeFixture();
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: vi.fn(async () => undefined),
      },
    });
  });

  it('collects visible configuration fields with section and help metadata', () => {
    const snapshot = buildConfigPageSnapshot(
      document,
      'https://td3050000.app.netsuite.com/app/setup/companyinformation.nl',
      '2026-06-13T00:00:00.000Z',
    );

    expect(snapshot.isLikelyConfigPage).toBe(true);
    expect(snapshot.fields).toEqual(expect.arrayContaining([
      expect.objectContaining({
        helpText: 'Legal name shown on company forms',
        id: 'companyname',
        label: 'Company Name',
        section: 'General',
        value: 'Wolfe Demo',
      }),
      expect.objectContaining({
        fieldKind: 'select',
        helpText: 'Default time zone for company preferences',
        id: 'timezone',
        section: 'General',
        value: 'America/New_York',
      }),
      expect.objectContaining({
        fieldKind: 'checkbox',
        id: 'advancedtax',
        section: 'Features',
      }),
    ]));
    expect(snapshot.tables).toHaveLength(1);
    expect(snapshot.tables[0]).toEqual(
      expect.objectContaining({
        caption: 'Enabled features',
        headers: ['Feature', 'Status'],
        rows: [['Multi-Subsidiary Customer', 'Enabled']],
      }),
    );
  });

  it('serializes a bounded Markdown export without executable page content', () => {
    const snapshot = buildConfigPageSnapshot(
      document,
      'https://td3050000.app.netsuite.com/app/setup/companyinformation.nl',
      '2026-06-13T00:00:00.000Z',
    );
    const markdown = serializeConfigPageSnapshotToMarkdown(snapshot);

    expect(markdown).toContain('# Company Information');
    expect(markdown).toContain('Likely configuration page: yes');
    expect(markdown).toContain('| General | companyname | Company Name | Wolfe Demo | Legal name shown on company forms |');
    expect(markdown).toContain('### Enabled features');
    expect(markdown).not.toContain('<script');
  });

  it('renders copy and download controls with an accessible fields table', () => {
    const container = document.createElement('div');

    renderConfigPageExporterPanel(container);

    expect(container.textContent).toContain('Export visible configuration fields');
    expect(container.textContent).toContain('Copy JSON');
    expect(container.textContent).toContain('Download Markdown');
    expect(container.querySelector('caption')?.textContent).toBe('Visible configuration fields');
    expect(container.textContent).toContain('Legal name shown on company forms');
  });
});
