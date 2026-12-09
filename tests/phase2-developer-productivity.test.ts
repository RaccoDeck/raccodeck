// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  classifyCodeText,
  collectCodeBlockCandidates,
  serializeCodeCandidatesToMarkdown,
} from '../src/core/netsuite/code-candidates';
import { featureRegistry } from '../src/core/feature-registry';
import { buildScriptWorkspaceContext } from '../src/composition/script-workspace-service';
import {
  sanitizeNetSuiteUrl,
  serializeScriptWorkspaceMarkdown,
} from '../src/core/netsuite/script-workspace';
import { buildResponsePreview, findResponsePreviewTargets } from '../src/core/netsuite/response-preview';
import { getCommandPaletteDescriptors } from '../src/modules/command-palette/module.entry';
import { renderCodeFieldViewerPanel } from '../src/modules/code-field-viewer/module.entry';
import { codeFieldViewerManifest } from '../src/modules/code-field-viewer/module.manifest';
import { beautifyDebuggingJson, buildResponsePreviewDownload } from '../src/modules/json-pretty-viewer/module.entry';
import {
  buildScriptLogExport,
  serializeScriptLogRowsToMarkdown,
} from '../src/modules/script-log-exporter/module.entry';
import { renderScriptWorkspaceHelperPanel } from '../src/modules/script-workspace-helper/module.entry';
import { scriptWorkspaceHelperManifest } from '../src/modules/script-workspace-helper/module.manifest';
import {
  buildSuiteletContextReport,
  renderSuiteletContextPanel,
} from '../src/modules/suitelet-context-panel/module.entry';
import { suiteletContextPanelManifest } from '../src/modules/suitelet-context-panel/module.manifest';

describe('Phase 2 developer productivity clean-room features', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('loads Script Workspace analyzers only when its rich context is requested', () => {
    const coreSource = readFileSync(join('src', 'core', 'netsuite', 'script-workspace.ts'), 'utf8');
    const compositionSource = readFileSync(join('src', 'composition', 'script-workspace-service.ts'), 'utf8');

    expect(coreSource).not.toContain('/modules/');
    expect(compositionSource).not.toMatch(/^import(?!\s+type)\s+.+from\s+['"].+\/module\.entry['"];?$/m);
    expect(compositionSource.match(/import\('\.\.\/modules\/[^']+\/module\.entry'\)/g)).toHaveLength(4);
  });

  it('classifies visible code candidates without mutating field values', () => {
    document.body.innerHTML = `
      <textarea id="json">{"alpha":true}</textarea>
      <pre id="xml">&lt;root&gt;&lt;item&gt;A&lt;/item&gt;&lt;/root&gt;</pre>
      <code id="csv">name,amount\nAlpha,1\nBeta,2</code>
      <pre id="tsv">name\tamount\nAlpha\t1\nBeta\t2</pre>
      <pre id="sql">SELECT id, name FROM customer WHERE isinactive = 'F'</pre>
      <textarea id="script">define(['N/record'], function(record) { function execute() { return record.load({ type: 'customer', id: 1 }); } });</textarea>
      <textarea id="ftl"><#list record.item as item>\${item.item}</#list></textarea>
      <textarea id="invalid">plain words only</textarea>
    `;

    const candidates = collectCodeBlockCandidates(document);

    expect(candidates.map((candidate) => candidate.kind).sort()).toEqual([
      'csv',
      'freemarker',
      'json',
      'sql',
      'suitescript',
      'tsv',
      'xml',
    ]);
    expect(classifyCodeText('{bad')).toBeUndefined();
    expect(classifyCodeText('x'.repeat(210_000))).toBeUndefined();
    expect((document.getElementById('json') as HTMLTextAreaElement).value).toBe('{"alpha":true}');
    expect(serializeCodeCandidatesToMarkdown(candidates)).toContain('| json | textarea |');
  });

  it('renders code field viewer previews and reversible highlight controls', () => {
    document.body.innerHTML = '<textarea id="json" aria-label="Payload">{"alpha":true}</textarea>';
    const container = document.createElement('section');

    renderCodeFieldViewerPanel(container);

    expect(container.textContent).toContain('1 visible code/response candidate');
    expect(container.textContent).toContain('Payload (json)');
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toEqual([
      'Copy JSON',
      'Copy Markdown',
      'Copy text',
      'Copy formatted',
      'Copy original',
      'Highlight on page',
    ]);
    expect((document.getElementById('json') as HTMLTextAreaElement).value).toBe('{"alpha":true}');
  });

  it('does not treat ordinary multi-line table cells as plain code candidates', () => {
    document.body.innerHTML = `
      <table>
        <tr><th>Actions</th></tr>
        <tr><td>Print\nEmail\nShow Activity\nGL Impact</td></tr>
        <tr><td>{"valid":true}</td></tr>
      </table>
    `;

    const candidates = collectCodeBlockCandidates(document);

    expect(candidates.map((candidate) => `${candidate.source}:${candidate.kind}`)).toEqual(['table-cell:json']);
  });

  it('builds script workspace context from visible DOM and sanitized current URL only', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper"><span id="scriptid_fs_lbl">Script ID</span><span id="scriptid_fs">customscript_demo</span></div>
      <div class="uir-field-wrapper"><span id="deployid_fs_lbl">Deployment ID</span><span id="deployid_fs">customdeploy_demo</span></div>
      <textarea id="source" aria-label="Source">/**
       * @NApiVersion 2.1
       */
      define(['N/record'], function(record) {
        function execute() { return record.load({ type: 'customer', id: 1 }); }
        return { execute: execute };
      });</textarea>
      <a href="/app/common/scripting/script.nl?id=123&_csrf=secret&Token=secret">Script record</a>
      <span>https://td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl?script=customscript_demo&deploy=customdeploy_demo&Signature=secret</span>
    `;

    const context = await buildScriptWorkspaceContext(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptdeployment.nl?id=44&_csrf=secret&OAuth_Token=secret&Signature=secret',
    );
    const contextJson = JSON.stringify(context, null, 2);
    const markdown = serializeScriptWorkspaceMarkdown(context);

    expect(context.pageKind).toBe('script-deployment');
    expect(context.safeCurrentUrl).not.toContain('_csrf');
    expect(context.url).toBe(context.safeCurrentUrl);
    expect(context.scriptId).toBe('customscript_demo');
    expect(context.deployId).toBe('customdeploy_demo');
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0].modules).toEqual(['N/record']);
    expect(context.visibleLinks[0].href).not.toContain('_csrf');
    expect(context.visibleOrCopyOnlyHostingUrls.map((item) => item.url).join('\n')).not.toMatch(/signature|token|csrf/i);
    expect(contextJson).not.toMatch(/secret|OAuth_Token|Signature|Token|_csrf/);
    expect(markdown).not.toMatch(/secret|OAuth_Token|Signature|Token|_csrf/);
    expect(context.visibleOrCopyOnlyHostingUrls.filter((item) => item.source === 'generated')).toHaveLength(2);
  });

  it('sanitizes mixed-case sensitive NetSuite URL params', () => {
    const safeUrl = sanitizeNetSuiteUrl(
      'https://td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl?script=1&deploy=1&CSRF=secret&OAuth_Token=secret&Signature=secret&customer=312',
    );

    expect(safeUrl).toBe(
      'https://td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl?script=1&deploy=1&customer=312',
    );
  });

  it('redacts signed File Cabinet media hash params from workspace links and labels', async () => {
    const safeUrl = sanitizeNetSuiteUrl(
      'https://td3050000.app.netsuite.com/core/media/media.nl?id=7203&c=TD3050000&h=signed-media-hash&_xt=.txt',
    );
    document.body.innerHTML = `
      <div class="uir-field-wrapper">
        <span id="url_fs_lbl">URL</span>
        <span id="url_fs">https://td3050000.app.netsuite.com/core/media/media.nl?id=7203&c=TD3050000&h=signed-media-hash&_xt=.txt</span>
      </div>
      <a href="https://td3050000.app.netsuite.com/core/media/media.nl?id=7203&c=TD3050000&h=signed-media-hash&_xt=.txt">
        https://td3050000.app.netsuite.com/core/media/media.nl?id=7203&c=TD3050000&h=signed-media-hash&_xt=.txt
      </a>
    `;
    const context = await buildScriptWorkspaceContext(
      document,
      'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=7203&e=T',
    );
    const contextJson = JSON.stringify(context, null, 2);
    const markdown = serializeScriptWorkspaceMarkdown(context);

    expect(safeUrl).toBe('https://td3050000.app.netsuite.com/core/media/media.nl?id=7203&c=TD3050000&_xt=.txt');
    expect(context.visibleFields.url).toBe(safeUrl);
    expect(context.visibleLinks[0].href).toBe(safeUrl);
    expect(context.visibleLinks[0].label).toBe(safeUrl);
    expect(contextJson).not.toMatch(/h=|signed-media-hash/);
    expect(markdown).not.toMatch(/h=|signed-media-hash/);
  });

  it('renders script workspace helper with copy actions and no hidden fetch', async () => {
    vi.stubGlobal('location', {
      href: 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=7203&_csrf=secret',
    });
    document.body.innerHTML = '<textarea id="source">define(["N/search"], function(search) { return {}; });</textarea>';
    const container = document.createElement('section');

    await renderScriptWorkspaceHelperPanel(container);

    expect(container.textContent).toContain('No File Cabinet crawl, hidden source fetch, upload, save, or script execution');
    expect(container.textContent).toContain('Visible source summaries');
    expect(container.textContent).toContain('N/search');
    expect(Array.from(container.querySelectorAll('.toolbar button')).map((button) => button.textContent)).toEqual([
      'Copy context JSON',
      'Copy Markdown',
      'Copy safe URL',
    ]);
    expect(container.querySelector('[data-sdf-state="unavailable"]')).not.toBeNull();
    expect(container.querySelector('[data-sdf-download]')).toBeNull();
  });

  it('reads the active content document while rendering in the panel owner document', async () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="content"></iframe><iframe id="panel"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#content')!.contentDocument!;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panel')!.contentDocument!;
    contentDocument.body.innerHTML = '<textarea>define(["N/record"], function(record) { return {}; });</textarea>';
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);

    await renderScriptWorkspaceHelperPanel(container, {
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
      uiAdapter: {
        contentDocument,
      } as never,
    });

    expect(container.textContent).toContain('N/record');
    expect(panelDocument.querySelector('button')).toBeTruthy();
    expect(document.querySelector('button')).toBeNull();
  });

  it('declares explicit Classic, Redwood, and pending Next support', () => {
    expect(scriptWorkspaceHelperManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(scriptWorkspaceHelperManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'overlay-host',
      'route-lifecycle',
    ]);
  });

  it('previews script log JSON/XML/SQL details and extracts same-origin script links only', () => {
    document.body.innerHTML = `
      <a href="/app/common/scripting/script.nl?id=123&_csrf=secret">Script</a>
      <a href="https://example.com/app/common/scripting/script.nl?id=999">Other origin</a>
      <table aria-label="Execution Log">
        <tr><th>Date</th><th>Level</th><th>Details</th></tr>
        <tr><td>2026-05-22</td><td>Debug</td><td>{"ok":true}</td></tr>
        <tr><td>2026-05-22</td><td>Audit</td><td>SELECT id FROM customer</td></tr>
      </table>
    `;

    const report = buildScriptLogExport(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptnotearchive.nl?CSRF=secret&Token=secret',
    );
    const markdown = serializeScriptLogRowsToMarkdown(report);

    expect(report.links).toEqual([
      {
        href: 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=123',
        label: 'Script',
      },
    ]);
    expect(report.url).not.toMatch(/csrf|token|secret/i);
    expect(JSON.stringify(report)).not.toMatch(/csrf|token|secret/i);
    expect(markdown).not.toMatch(/csrf|token|secret/i);
    expect(report.rows.map((row) => row.previews.map((preview) => preview.kind))).toEqual([['json'], ['sql']]);
  });

  it('builds Suitelet context from the current URL without opening generated URLs', () => {
    vi.stubGlobal('location', {
      href: 'https://td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl?script=customscript_demo&deploy=customdeploy_demo&customer=312&_csrf=secret',
    });
    const openSpy = vi.spyOn(window, 'open');
    document.body.innerHTML = '<a href="/app/common/scripting/scriptdeployment.nl?id=44&_csrf=secret">Deployment</a>';
    const report = buildSuiteletContextReport(document, location.href);
    const container = document.createElement('section');

    renderSuiteletContextPanel(container);

    expect(report.isHostingEndpoint).toBe(true);
    expect(report.params).toEqual({
      customer: '312',
      deploy: 'customdeploy_demo',
      script: 'customscript_demo',
    });
    expect(report.safeCurrentUrl).not.toContain('_csrf');
    expect(report.safeWithoutCustomParams).not.toContain('customer=312');
    expect(container.textContent).toContain('Preview can request this current same-origin endpoint');
    expect(container.textContent).not.toContain('separately confirmed');
    expect(openSpy).not.toHaveBeenCalled();
  });

  it('renders raw CSV and TSV responses read-only while preserving cleanup behavior', () => {
    document.body.innerHTML = '<pre class="debuggingText">name,amount\nAlpha,1\nBeta,2</pre>';
    const target = document.querySelector<HTMLElement>('.debuggingText')!;
    const original = target.textContent;

    expect(beautifyDebuggingJson(target)).toBe(true);
    expect(target.getAttribute('data-nsp-json-pretty-viewer')).toBe('1');
    expect(target.textContent).toContain('Copy pretty CSV');
    expect(target.querySelector('[data-nsp-delimited-pretty-viewer]')).not.toBeNull();

    target.textContent = original;
    target.removeAttribute('data-nsp-json-pretty-viewer');
  });

  it('downloads raw response previews with stable filenames and safe content', async () => {
    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    const blobs: Blob[] = [];
    const downloads: string[] = [];
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((blob: Blob) => {
        blobs.push(blob);
        return `blob:nsp-response-${blobs.length}`;
      }),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
    vi.stubGlobal('location', {
      href: 'https://td3050000.app.netsuite.com/app/setup/upload/csvresponse.nl?id=102&h=secret',
    });
    document.body.innerHTML = '<pre class="debuggingText">name,amount\nAlpha,1\nBeta,2</pre>';

    try {
      const target = document.querySelector<HTMLElement>('.debuggingText')!;

      expect(beautifyDebuggingJson(target)).toBe(true);
      expect(target.textContent).toContain('Download .csv');
      Array.from(target.querySelectorAll<HTMLButtonElement>('button'))
        .find((button) => button.textContent === 'Download .csv')!
        .click();

      expect(downloads).toEqual(['netsuite-response-preview-record-csvresponse-id-102-csv.csv']);
      expect(blobs).toHaveLength(1);
      expect(blobs[0].type).toBe('text/csv;charset=utf-8');
      expect(await blobs[0].text()).toBe('\uFEFFname,amount\nAlpha,1\nBeta,2');
    } finally {
      vi.unstubAllGlobals();
      clickSpy.mockRestore();
      if (originalCreateObjectUrl) {
        Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: originalCreateObjectUrl });
      } else {
        delete (URL as unknown as { createObjectURL?: typeof URL.createObjectURL }).createObjectURL;
      }
      if (originalRevokeObjectUrl) {
        Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: originalRevokeObjectUrl });
      } else {
        delete (URL as unknown as { revokeObjectURL?: typeof URL.revokeObjectURL }).revokeObjectURL;
      }
    }
  });

  it('previews JSON Lines, scalar JSON, and base64 encoded raw responses without promoting ordinary table scalars', () => {
    const jsonLines = '{"record":"salesorder","id":6606}\n{"record":"invoice","id":1001}';
    const base64Json = 'eyJzdGF0dXMiOiJvayIsImNvdW50IjoyfQ==';
    const encodedDownload = buildResponsePreviewDownload(
      buildResponsePreview(base64Json),
      'https://td3050000.app.netsuite.com/core/media/media.nl?id=7203&h=secret&_xt=.json',
    );

    expect(buildResponsePreview(jsonLines)).toMatchObject({
      formatted: '{"record":"salesorder","id":6606}\n{"record":"invoice","id":1001}',
      kind: 'jsonl',
      valid: true,
    });
    expect(buildResponsePreview('42')).toMatchObject({
      formatted: '42',
      kind: 'json',
      valid: true,
    });
    expect(buildResponsePreview(base64Json)).toMatchObject({
      decodedText: '{"status":"ok","count":2}',
      encoding: 'base64',
      kind: 'json',
      valid: true,
    });
    expect(encodedDownload).toMatchObject({
      content: '{\n  "status": "ok",\n  "count": 2\n}',
      filename: 'netsuite-response-preview-media-id-7203-decoded-base64-json.json',
      mimeType: 'application/json;charset=utf-8',
    });

    document.body.innerHTML = `
      <pre id="jsonl">${jsonLines}</pre>
      <pre id="scalar">true</pre>
      <pre id="encoded">${base64Json}</pre>
      <table><tr><td id="amount">42</td></tr></table>
    `;

    const targetIds = findResponsePreviewTargets(document).map((target) => target.id);

    expect(targetIds).toEqual(expect.arrayContaining(['jsonl', 'scalar', 'encoded']));
    expect(targetIds).not.toContain('amount');
  });

  it('registers Suitelet context with required default access', () => {
    expect([scriptWorkspaceHelperManifest, codeFieldViewerManifest, suiteletContextPanelManifest].map((manifest) => manifest.id)).toEqual([
      'script-workspace-helper',
      'code-field-viewer',
      'suitelet-context-panel',
    ]);
    expect([scriptWorkspaceHelperManifest, codeFieldViewerManifest, suiteletContextPanelManifest].map((manifest) => manifest.defaultEnabled)).toEqual([
      false,
      false,
      false,
    ]);
    expect([scriptWorkspaceHelperManifest, codeFieldViewerManifest, suiteletContextPanelManifest].map((manifest) => manifest.riskLevel)).toEqual([
      'export',
      'export',
      'destructive',
    ]);

    const registered = featureRegistry.filter((feature) =>
      ['script-workspace-helper', 'code-field-viewer', 'suitelet-context-panel'].includes(feature.id),
    );
    expect(registered.map((feature) => [feature.id, feature.surface, feature.groupKey])).toEqual([
      ['script-workspace-helper', 'launcher', 'developer-tools'],
      ['code-field-viewer', 'launcher', 'developer-tools'],
      ['suitelet-context-panel', 'launcher', 'developer-tools'],
    ]);
  });

  it('exposes Phase 2 script and code launchers through Command Center search', () => {
    const descriptors = getCommandPaletteDescriptors(
      'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=7203&e=T',
      document,
    );
    const ids = descriptors.map((descriptor) => descriptor.id);

    expect(ids).toContain('open-script-workspace-helper');
    expect(ids).toContain('open-code-field-viewer');
    expect(ids).toContain('open-suitelet-context-panel');
    expect(descriptors.find((descriptor) => descriptor.id === 'open-code-field-viewer')?.keywords).toContain('suitescript');
  });
});
