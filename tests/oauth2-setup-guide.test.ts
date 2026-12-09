// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OAUTH2_SETUP_GUIDE_HIGHLIGHT_ATTR,
  buildOAuth2SetupGuideReport,
  clearOAuth2SetupHighlights,
  findOAuth2SetupHighlightTargets,
  highlightOAuth2SetupTargets,
  renderOAuth2SetupGuidePanel,
  serializeOAuth2SetupGuideChecklist,
} from '../src/modules/oauth2-setup-guide/module.entry';
import { oauth2SetupGuideManifest } from '../src/modules/oauth2-setup-guide/module.manifest';

const NETSUITE_URL = 'https://td3050000.app.netsuite.com/app/setup/features.nl?whence=&e=T&ns-at=secret';

function writeFixture(): void {
  document.documentElement.innerHTML = `
    <head><title>Enable Features - NetSuite</title></head>
    <body>
      <main>
        <h1>Enable Features</h1>
        <section>
          <label>OAuth 2.0</label>
          <label>REST Web Services</label>
          <span>Client Credentials for integration records</span>
          <label style="display: none">Access Token hidden row</label>
          <div id="nsp-command-center"><span>OAuth 2.0 inside RaccoDeck host</span></div>
          <button type="submit">Save</button>
        </section>
      </main>
    </body>
  `;
}

describe('oauth2 setup guide', () => {
  beforeEach(() => {
    writeFixture();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn(async () => undefined),
      },
    });
  });

  afterEach(() => {
    clearOAuth2SetupHighlights();
    document.documentElement.innerHTML = '';
  });

  it('builds sanitized same-account setup steps from the current URL', () => {
    const report = buildOAuth2SetupGuideReport(document, NETSUITE_URL);

    expect(report.origin).toBe('https://td3050000.app.netsuite.com');
    expect(report.currentPath).toBe('/app/setup/features.nl');
    expect(report.isSetupPage).toBe(true);
    expect(report.highlightCandidates).toBe(3);
    expect(report.steps).toEqual(expect.arrayContaining([
      expect.objectContaining({
        current: true,
        id: 'enable-features',
        url: 'https://td3050000.app.netsuite.com/app/setup/features.nl',
      }),
      expect.objectContaining({
        id: 'integrations',
        url: 'https://td3050000.app.netsuite.com/app/common/integration/integrapplist.nl',
      }),
      expect.objectContaining({
        id: 'access-tokens',
        url: 'https://td3050000.app.netsuite.com/app/setup/accesstokens.nl',
      }),
    ]));
    expect(JSON.stringify(report.steps)).not.toContain('whence');
    expect(JSON.stringify(report.steps)).not.toContain('e=T');
    expect(JSON.stringify(report.steps)).not.toContain('ns-at');
  });

  it('finds visible OAuth targets while excluding hidden and RaccoDeck-host content', () => {
    const targets = findOAuth2SetupHighlightTargets(document);

    expect(targets.map((target) => target.textContent?.trim())).toEqual([
      'OAuth 2.0',
      'REST Web Services',
      'Client Credentials for integration records',
    ]);
  });

  it('highlights targets idempotently and fully cleans up', () => {
    expect(highlightOAuth2SetupTargets(document)).toBe(3);
    expect(highlightOAuth2SetupTargets(document)).toBe(3);
    expect(document.querySelectorAll(`[${OAUTH2_SETUP_GUIDE_HIGHLIGHT_ATTR}="1"]`)).toHaveLength(3);
    expect(document.querySelectorAll('[data-nsp-native-bridge="oauth2-setup-guide"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-nsp-oauth2-setup-guide]')).toHaveLength(3);

    clearOAuth2SetupHighlights(document);

    expect(document.querySelectorAll(`[${OAUTH2_SETUP_GUIDE_HIGHLIGHT_ATTR}]`)).toHaveLength(0);
    expect(document.querySelector('[data-nsp-native-bridge="oauth2-setup-guide"]')).toBeNull();
    expect(document.querySelector('[data-nsp-oauth2-setup-guide]')).toBeNull();
  });

  it('renders an accessible guide panel with explicit copy and open actions', () => {
    const container = document.createElement('section');
    renderOAuth2SetupGuidePanel(container, NETSUITE_URL);

    expect(container.textContent).toContain('OAuth2 Setup Guide');
    expect(container.textContent).toContain('Highlight visible labels');
    expect(container.textContent).toContain('Copy checklist');
    expect(container.querySelector('caption')?.textContent).toBe('OAuth2 setup review steps');
    expect(container.querySelectorAll('a[target="_blank"][rel="noreferrer"]')).toHaveLength(4);

    const highlight = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Highlight visible labels')!;
    highlight.click();
    expect(document.querySelectorAll(`[${OAUTH2_SETUP_GUIDE_HIGHLIGHT_ATTR}="1"]`)).toHaveLength(3);

    const clear = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Clear highlights')!;
    clear.click();
    expect(document.querySelectorAll(`[${OAUTH2_SETUP_GUIDE_HIGHLIGHT_ATTR}]`)).toHaveLength(0);
  });

  it('serializes a safety-scoped checklist and keeps the manifest read-only', () => {
    const checklist = serializeOAuth2SetupGuideChecklist(buildOAuth2SetupGuideReport(document, NETSUITE_URL));

    expect(checklist).toContain('# OAuth2 setup guide');
    expect(checklist).toContain('https://td3050000.app.netsuite.com/app/common/integration/integrapplist.nl');
    expect(checklist).toContain('does not enable NetSuite features');
    expect(oauth2SetupGuideManifest.defaultEnabled).toBe(false);
    expect(oauth2SetupGuideManifest.riskLevel).toBe('read');
    expect(oauth2SetupGuideManifest.netSuiteApis).toEqual(['dom', 'url']);
    expect(oauth2SetupGuideManifest.cleanupRequired).toBe(true);
    expect(oauth2SetupGuideManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(oauth2SetupGuideManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'overlay-host',
      'route-lifecycle',
    ]);
  });

  it('reads and highlights cross-realm active content while keeping the panel isolated', () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="content"></iframe><iframe id="panel"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#content')!.contentDocument!;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panel')!.contentDocument!;
    contentDocument.body.innerHTML = '<main><label>OAuth 2.0</label><span>REST Web Services</span></main>';
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);

    renderOAuth2SetupGuidePanel(container, NETSUITE_URL, undefined, contentDocument);
    const highlight = [...container.querySelectorAll('button')]
      .find((button) => button.textContent === 'Highlight visible labels')!;
    highlight.click();

    expect(container.textContent).toContain('Highlighted visible setup labels: 2');
    expect(contentDocument.querySelectorAll(`[${OAUTH2_SETUP_GUIDE_HIGHLIGHT_ATTR}="1"]`)).toHaveLength(2);
    expect(panelDocument.querySelector(`[${OAUTH2_SETUP_GUIDE_HIGHLIGHT_ATTR}]`)).toBeNull();
    expect(document.querySelector('[data-nsp-oauth2-setup-guide]')).toBeNull();
  });
});
