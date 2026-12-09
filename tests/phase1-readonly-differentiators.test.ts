// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';

const browserMock = vi.hoisted(() => ({
  storage: {
    onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import { presentWorkbench as openWorkbench } from '../src/core/ui-kit/workbench';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  buildFileCabinetAssociationReport,
  buildFileCabinetCopyPayload,
  collectFileCabinetLinks,
  inspectCurrentFileCabinetLocation,
  renderFileCabinetNavigatorPanel,
} from '../src/modules/file-cabinet-navigator/module.entry';
import {
  buildMultiselectToolkitReport,
  renderMultiselectToolkitPanel,
} from '../src/modules/multiselect-resizer/module.entry';
import multiselectResizerEntry, { attachMultiselectResizers } from '../src/modules/multiselect-resizer/module.entry';
import {
  getCommandPaletteDescriptors,
  getCommandShortcutRows,
} from '../src/modules/command-palette/module.entry';
import {
  buildSublistWorkbenchReport,
  serializeSublistWorkbenchMarkdown,
} from '../src/modules/sublist-workbench/module.entry';
import { sublistWorkbenchManifest } from '../src/modules/sublist-workbench/module.manifest';
import environmentContextBannerEntry, {
  buildEnvironmentContextBannerModel,
  cleanupEnvironmentContextBanner,
  detectEnvironmentPageState,
  detectReleasePreviewSignal,
  renderEnvironmentContextBanner,
  renderEnvironmentContextPanel,
} from '../src/modules/environment-context-banner/module.entry';
import { environmentContextBannerManifest } from '../src/modules/environment-context-banner/module.manifest';

const RECORD_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606';

describe('phase 1 read-only differentiators', () => {
  afterEach(() => {
    multiselectResizerEntry.onDisable?.({ url: RECORD_URL });
    cleanupEnvironmentContextBanner(document);
    document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
    document.documentElement.innerHTML = '';
  });

  it('builds File Cabinet copy payloads from visible links and current context', () => {
    window.history.replaceState(null, '', '/app/common/media/mediaitem.nl?id=9418&e=T&h=secret');
    document.title = 'script.js - NetSuite';
    document.body.innerHTML = `
      <div class="uir-breadcrumb"><a>SuiteScripts</a><span>Client</span></div>
      <h1>script.js</h1>
      <a href="/app/common/media/mediaitem.nl?id=9418&e=T&_csrf=secret">script.js</a>
      <a href="/core/media/media.nl?id=9418&h=signed-media-hash&_xt=.js&e=T">Download script.js</a>
      <a href="/app/common/media/folder.nl?id=10">SuiteScripts / Client</a>
      <a href="/app/common/scripting/script.nl?id=123&e=T&_csrf=secret">Script record</a>
      <a href="/app/common/scripting/scriptdeployment.nl?id=44&h=secret">Deployment record</a>
      <a href="https://example.com/app/common/scripting/script.nl?id=999">External script</a>
    `;

    const links = collectFileCabinetLinks(document, 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=9418');
    const current = inspectCurrentFileCabinetLocation(
      'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=9418&e=T&h=secret',
      document,
    );
    const associations = buildFileCabinetAssociationReport(
      document,
      'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=9418&e=T&h=secret',
    );
    const panel = document.createElement('section');
    renderFileCabinetNavigatorPanel(panel);

    expect(links).toHaveLength(3);
    expect(buildFileCabinetCopyPayload(links[0])).toMatchObject({
      markdown: expect.stringContaining(']('),
      url: expect.stringContaining('/app/common/media/'),
    });
    expect(JSON.stringify(links)).not.toMatch(/csrf|signed-media-hash|h=|e=T/i);
    expect(current).toMatchObject({
      id: '9418',
      isFileCabinetPage: true,
      kind: 'file',
      path: 'SuiteScripts / Client',
      title: 'script.js',
    });
    expect(current.url).toBe('https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=9418');
    expect(associations.relatedScripts.map((link) => [link.kind, link.id, link.label])).toEqual([
      ['script-deployment', '44', 'Deployment record'],
      ['script-record', '123', 'Script record'],
    ]);
    expect(associations.relatedFiles.map((link) => [link.kind, link.id, link.label])).toEqual([
      ['media', '9418', 'Download script.js'],
    ]);
    expect(associations.treeNavigation.map((link) => [link.kind, link.id, link.label])).toEqual([
      ['folder', '10', 'SuiteScripts / Client'],
    ]);
    expect(JSON.stringify(associations)).not.toMatch(/csrf|signed-media-hash|h=|e=T|example\.com/i);
    expect(panel.textContent).toContain('Related scripts');
    expect(panel.textContent).toContain('Tree navigation');
    expect(panel.textContent).toContain('Copy Markdown');
  });

  it('summarizes multiselect selected counts and removes injected badges on disable', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Subsidiaries" data-field-name="subsidiary">
        <span id="subsidiary_fs" class="uir-field-input uir-multiselect">
          <div
            class="ns-multi-dropdown"
            data-name="subsidiary"
            data-options='[{"value":"1","text":"Parent"},{"value":"2","text":"  Child"},{"value":"3","text":"Other"}]'
            data-selected="[0,1]">
          </div>
          <div tabindex="0" role="listbox" class="dropdownDiv" nlmultidropdown="subsidiary_3"></div>
        </span>
      </div>
    `;

    const report = buildMultiselectToolkitReport(document, RECORD_URL);
    expect(report.fields[0]).toMatchObject({
      fieldId: 'subsidiary',
      hierarchyDepth: 1,
      optionCount: 3,
      selectedCount: 2,
    });

    expect(attachMultiselectResizers(document, 220, 100)).toBe(1);
    expect(document.querySelector('[data-nsp-multiselect-toolkit-badge="1"]')?.textContent).toBe('2/3 selected');

    const panel = document.createElement('section');
    renderMultiselectToolkitPanel(panel);
    expect(panel.textContent).toContain('1 NetSuite multiselect field');
    expect(panel.textContent).toContain('depth 1');

    multiselectResizerEntry.onDisable?.({ url: RECORD_URL });
    expect(document.querySelector('[data-nsp-multiselect-toolkit-badge="1"]')).toBeNull();
  });

  it('opens the multiselect toolkit panel from an inline feature action', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Subsidiaries" data-field-name="subsidiary">
        <span id="subsidiary_fs" class="uir-field-input uir-multiselect">
          <div
            class="ns-multi-dropdown"
            data-name="subsidiary"
            data-options='[{"value":"1","text":"Parent"}]'
            data-selected="[0]">
          </div>
          <div tabindex="0" role="listbox" class="dropdownDiv" nlmultidropdown="subsidiary_1"></div>
        </span>
      </div>
    `;
    expect(buildMultiselectToolkitReport(document, RECORD_URL).fields).toHaveLength(1);

    openWorkbench({ context: { url: RECORD_URL }, initialFeatureId: 'multiselect-resizer' });
    await new Promise((resolve) => window.setTimeout(resolve, 20));

    const host = document.getElementById('nsp-command-center');
    expect(host?.shadowRoot?.querySelector('.feature-title h2')?.textContent).toBe('multiselect-resizer');
    expect(host?.shadowRoot?.querySelector('.feature-stage')?.textContent).toContain('1 NetSuite multiselect field');
  });

  it('generates shortcut rows from command descriptors', () => {
    const descriptors = getCommandPaletteDescriptors(RECORD_URL, document);
    const rows = getCommandShortcutRows(RECORD_URL, document);

    expect(descriptors.map((descriptor) => descriptor.id)).toContain('open-power-toys-shortcuts');
    expect(descriptors.map((descriptor) => descriptor.id)).toContain('open-multiselect-toolkit');
    expect(descriptors.map((descriptor) => descriptor.id)).toContain('open-sublist-workbench');
    expect(descriptors.map((descriptor) => descriptor.id)).toContain('open-environment-context-banner');
    expect(descriptors.map((descriptor) => descriptor.id)).toContain('open-global-shortcuts-manager');
    expect(rows.find((row) => row.id === 'open-command-palette')).toMatchObject({
      shortcut: 'Ctrl/Cmd+Shift+K',
    });
    expect(rows.find((row) => row.id === 'copy-record-id')?.shortcut).toBe('Command Center');
  });

  it('builds a line-numbered sublist workbench report without mutating the source table', () => {
    document.body.innerHTML = `
      <table id="item_splits" class="uir-machine-table">
        <thead><tr><th id="item_col">Item</th><th id="qty_col">Qty</th></tr></thead>
        <tbody>
          <tr><td>Widget</td><td>2</td></tr>
          <tr><td><script>unsafe()</script>Service</td><td>1</td></tr>
        </tbody>
      </table>
    `;
    const before = document.querySelector<HTMLTableElement>('#item_splits')!.outerHTML;

    const report = buildSublistWorkbenchReport(document, RECORD_URL);
    const markdown = serializeSublistWorkbenchMarkdown(report);

    expect(report.sublists).toHaveLength(1);
    expect(report.sublists[0]).toMatchObject({
      id: 'item',
      rowCount: 2,
      columnCount: 2,
    });
    expect(report.sublists[0].previewRows.map((row) => row.line)).toEqual([1, 2]);
    expect(report.sublists[0].previewRows[1].values[0]).toBe('Service');
    expect(markdown).toContain('| 1 | Widget | 2 |');
    expect(document.querySelector<HTMLTableElement>('#item_splits')!.outerHTML).toBe(before);
  });

  it('detects safe environment context and cleans up the banner', () => {
    document.title = 'Permission Violation - NetSuite';
    document.body.innerHTML = `
      <main>
        <h1>Permission Violation</h1>
        <p>You need the Workflow permission to access this page.</p>
        <span data-role-name>Example Services - Chef de projet</span>
      </main>
    `;
    const url = 'https://td3050000.app.netsuite.com/app/common/workflow/setup/workflow.nl';

    expect(detectEnvironmentPageState(document, url)).toBe('permission');
    expect(buildEnvironmentContextBannerModel(document, url)).toMatchObject({
      pageState: 'permission',
      role: 'Example Services - Chef de projet',
    });
    expect(renderEnvironmentContextBanner(document, url)).toBe(true);
    expect(document.querySelector('[data-nsp-environment-context-banner="1"]')?.textContent).toContain('Permission page');
    expect(document.querySelector('[data-nsp-environment-context-banner="1"]')?.textContent).toContain('Account TD3050000');

    cleanupEnvironmentContextBanner(document);
    expect(document.querySelector('[data-nsp-environment-context-banner="1"]')).toBeNull();
  });

  it('replaces a stale legacy banner with a managed bottom-start claim', () => {
    document.body.innerHTML = `
      <aside data-nsp-environment-context-banner="1">Legacy banner</aside>
      <main>Home</main>
    `;
    const legacyBanner = document.querySelector<HTMLElement>(
      '[data-nsp-environment-context-banner="1"]',
    )!;
    const url = 'https://td3050000.app.netsuite.com/app/center/card.nl';

    expect(renderEnvironmentContextBanner(document, url)).toBe(true);

    const managedBanner = document.querySelector<HTMLElement>(
      '[data-nsp-environment-context-banner="1"]',
    )!;
    const host = managedBanner.closest<HTMLElement>(
      '[data-nsp-overlay-owner="environment-context-banner"]',
    );
    expect(legacyBanner.isConnected).toBe(false);
    expect(managedBanner).not.toBe(legacyBanner);
    expect(host?.dataset.nspOverlaySlot).toBe('banner');
    expect(host?.dataset.nspOverlayLayer).toBe('panel');
    expect(host?.dataset.nspOverlayLane).toBe('bottom-start');
    expect(renderEnvironmentContextBanner(document, url)).toBe(true);
    expect(document.querySelectorAll('[data-nsp-overlay-owner="environment-context-banner"]')).toHaveLength(1);
    expect(document.querySelector('[data-nsp-environment-context-banner="1"]')).toBe(managedBanner);

    cleanupEnvironmentContextBanner(document);
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
  });
  it('classifies My Roles deep-link permission pages before login pages', () => {
    document.title = 'NetSuite';
    document.body.innerHTML = `
      <script type="application/json">
        {"message":{"header":"Permission Violation","body":"Permission Violation: You need a higher permission."},"allRoles":[{"roleName":"Example Services - Chef de projet"}]}
      </script>
      <main>
        <h1>Permission Violation</h1>
        <p>Select a different role from the list below.</p>
      </main>
    `;
    const url = 'https://td3050000.app.netsuite.com/app/login/secure/myroles/myrolesdeeplinks.nl?deepLink=%2Fapp%2Fcommon%2Fcustom%2Fcustrecordentry.nl';

    const model = buildEnvironmentContextBannerModel(document, url);

    expect(detectEnvironmentPageState(document, url)).toBe('permission');
    expect(model.pageState).toBe('permission');
    expect(model.role).toBe('Example Services - Chef de projet');
  });

  it('extracts an explicit visible role inside longer header clusters', () => {
    document.body.innerHTML = `
      <header id="spn_cRR_d1">RaccoDeck UAT Bot Example Company - <span data-role-name="Example Services - Chef de projet">Example Services - Chef de projet</span></header>
      <main>Permission Violation: You need a higher permission.</main>
    `;
    const url = 'https://td3050000.app.netsuite.com/app/login/secure/myroles/myrolesdeeplinks.nl';

    expect(buildEnvironmentContextBannerModel(document, url).role).toBe('Example Services - Chef de projet');
  });

  it('surfaces Release Preview context without navigation or mutation', () => {
    document.title = 'Home - NetSuite';
    document.body.innerHTML = `
      <main>
        <h1>Home</h1>
        <a href="https://12345-rp.app.netsuite.com/app/center/card.nl">Acme Release Preview</a>
        <span data-account="12345_RP">12345_RP</span>
      </main>
    `;
    const productionUrl = 'https://12345.app.netsuite.com/app/center/card.nl';
    const releasePreviewUrl = 'https://12345-rp.app.netsuite.com/app/center/card.nl';

    expect(detectReleasePreviewSignal(document, buildEnvironmentContextBannerModel(document, productionUrl).context)).toMatchObject({
      source: 'visible-page',
      state: 'available',
    });
    expect(buildEnvironmentContextBannerModel(document, releasePreviewUrl).releasePreview).toMatchObject({
      source: 'environment',
      state: 'current',
    });

    expect(renderEnvironmentContextBanner(document, productionUrl)).toBe(true);
    expect(document.querySelector('[data-nsp-environment-context-banner="1"]')?.textContent).toContain('Release Preview available');

    const panel = document.createElement('section');
    renderEnvironmentContextPanel(panel);
    expect(panel.textContent).toContain('Release Preview available');
    expect(document.querySelectorAll('input[type="password"]')).toHaveLength(0);

    const siblingPanel = document.createElement('section');
    renderEnvironmentContextPanel(siblingPanel, document, productionUrl);
    expect(siblingPanel.textContent).toContain('Sibling Environments');
    const siblingLinks = siblingPanel.querySelectorAll<HTMLAnchorElement>('.nsp-sibling-env-link');
    expect(siblingLinks.length).toBe(4);
    expect(siblingLinks[0].href).toBe('https://12345-sb1.app.netsuite.com/app/center/card.nl');
    expect(siblingLinks[0].target).toBe('_blank');
  });

  it('keeps environment context as progressive disclosure and renders panels in their owner document', async () => {
    document.documentElement.innerHTML = `
      <head><title>NetSuite Next</title></head>
      <body data-page-theme="next">
        <header data-widget="ApplicationHeader"><span data-role-name>Administrator</span></header>
        <iframe id="classicIframe"></iframe>
      </body>
    `;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = '<main>Embedded Classic record</main>';
    const url = 'https://td3050000.app.netsuite.com/next/sales-order/6606';
    const context = { uiAdapter: resolveNetSuiteUiAdapter(document), url };

    await environmentContextBannerEntry.onEnable?.(context);

    expect(document.querySelector('[data-nsp-environment-context-banner="1"]')).toBeNull();
    expect(contentDocument.querySelector('[data-nsp-environment-context-banner="1"]')).toBeNull();

    const panel = contentDocument.createElement('section');
    contentDocument.body.append(panel);
    renderEnvironmentContextPanel(panel, document, url);
    expect(panel.firstElementChild?.ownerDocument).toBe(contentDocument);
    expect(panel.textContent).toContain('TD3050000');

    await environmentContextBannerEntry.onDisable?.(context);
    expect(document.querySelector('[data-nsp-overlay-owner="environment-context-banner"]')).toBeNull();
  });

  it('keeps new modules default-off and non-write', () => {
    expect([sublistWorkbenchManifest.defaultEnabled, environmentContextBannerManifest.defaultEnabled]).toEqual([
      false,
      false,
    ]);
    expect([sublistWorkbenchManifest.riskLevel, environmentContextBannerManifest.riskLevel]).toEqual(['export', 'read']);
    expect(environmentContextBannerManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(environmentContextBannerManifest.requiredUiCapabilities).toEqual([
      'host-document',
      'overlay-host',
    ]);
  });
});
