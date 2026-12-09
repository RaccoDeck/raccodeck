// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import * as panelContent from '../src/core/ui-kit/content';
import emailTemplateDocumenterEntry, {
  collectEmailTemplateReport,
  renderEmailTemplateDocumenterPanel,
  serializeEmailTemplateReportToMarkdown,
} from '../src/modules/email-template-documenter/module.entry';
import { emailTemplateDocumenterManifest } from '../src/modules/email-template-documenter/module.manifest';

describe('email template documenter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.innerHTML = '';
  });

  const visibilityModes = ['hidden', 'aria-hidden', 'display-inline', 'visibility-inline', 'collapse-inline', 'display-css', 'visibility-css', 'collapse-css'] as const;
  type VisibilityMode = typeof visibilityModes[number];

  function visibilityFixture(doc: Document, mode: VisibilityMode, ancestor: boolean) {
    const style = doc.createElement('style');
    style.textContent = '.fixture-display-none{display:none}.fixture-visibility-hidden{visibility:hidden}.fixture-collapsed{visibility:collapse}.visible-source{display:block}';
    doc.head.append(style);
    const kinds = ['textarea', 'input', 'pre', 'code', 'editable'] as const;
    const visibleIds: string[] = [];
    const hiddenReads = [];
    for (const [index, kind] of kinds.entries()) {
      for (const hidden of [false, true]) {
        const source = doc.createElement(kind === 'editable' ? 'div' : kind);
        source.id = hidden ? `hidden-template-${index}` : `visible-template-${kind === 'input' ? 'subject' : kind}`;
        if (kind === 'editable') source.setAttribute('contenteditable', 'true');
        if (kind === 'input') source.setAttribute('type', 'text');
        const text = hidden
          ? `Hidden \${hidden.marker${index}} {hidden.merge${index}} <#list hidden.items> https://hidden.example/source${index}`
          : 'Visible ${visible.variable} {visible.merge} <#if visible.condition> https://visible.example/source';
        const isControl = kind === 'textarea' || kind === 'input';
        if (isControl) (source as HTMLInputElement | HTMLTextAreaElement).value = text;
        else source.textContent = text;
        const wrapper = doc.createElement('div');
        wrapper.append(source);
        doc.body.append(wrapper);
        if (!hidden) {
          source.classList.add('visible-source');
          visibleIds.push(source.id);
          continue;
        }
        const target = ancestor ? wrapper : source;
        if (mode === 'hidden') target.hidden = true;
        else if (mode === 'aria-hidden') target.setAttribute('aria-hidden', 'true');
        else if (mode === 'display-inline') target.style.display = 'none';
        else if (mode === 'visibility-inline') target.style.visibility = 'hidden';
        else if (mode === 'collapse-inline') target.style.visibility = 'collapse';
        else target.classList.add(mode === 'display-css' ? 'fixture-display-none' : mode === 'visibility-css' ? 'fixture-visibility-hidden' : 'fixture-collapsed');
        hiddenReads.push(isControl
          ? vi.spyOn(source as HTMLInputElement | HTMLTextAreaElement, 'value', 'get')
          : vi.spyOn(source, 'textContent', 'get'));
      }
    }
    return { visibleIds, hiddenReads };
  }

  it.each(visibilityModes.flatMap(mode => [false, true].map(ancestor => ({ mode, ancestor }))))(
    'excludes $mode sources (ancestor=$ancestor) before reading from collector, panel and its JSON/Markdown producers', ({ mode, ancestor }) => {
      const { visibleIds, hiddenReads } = visibilityFixture(document, mode, ancestor);
      const report = collectEmailTemplateReport(document, 'https://test123.app.netsuite.com/app/crm/common/emailtemplate.nl?id=12');
      expect(report.blocks.map(block => block.label)).toEqual(visibleIds);
      expect(report).toMatchObject({ totalVariables: 1, totalMergeFields: 1, totalDirectives: 1, totalLinks: 1 });
      expect(report.blocks.map(block => block.kind)).toEqual(['body', 'subject', 'body', 'body', 'body']);
      // Observe real copy payload factories without clicking or touching clipboard.
      const copyButtons = vi.spyOn(panelContent, 'appendCopyButton');
      const container = document.createElement('section');
      renderEmailTemplateDocumenterPanel(container, document, report.url);
      expect(container.querySelectorAll('article')).toHaveLength(5);
      expect(container.textContent).toContain('5 visible email template block');
      const jsonFactory = copyButtons.mock.calls.find(([, label]) => label === 'Copy JSON')![2];
      const markdownFactory = copyButtons.mock.calls.find(([, label]) => label === 'Copy Markdown')![2];
      const json = jsonFactory(), markdown = markdownFactory();
      expect(JSON.parse(json)).toEqual(report);
      expect(markdown).toBe(serializeEmailTemplateReportToMarkdown(report));
      expect(markdown).toContain('Blocks: 5');
      for (const output of [JSON.stringify(report), container.textContent ?? '', json, markdown]) {
        expect(output).not.toContain('hidden.marker');
        expect(output).not.toContain('hidden.merge');
        expect(output).not.toContain('hidden.items');
        expect(output).not.toContain('hidden.example');
        expect(output).not.toContain('hidden-template');
      }
      for (const read of hiddenReads) expect(read).not.toHaveBeenCalled();
    },
  );

  it('uses iframe owner-document CSS before reading, while creating panel cards in the actual host document', () => {
    document.head.innerHTML = '<style>.visible-source{display:none}.fixture-display-none{display:block}</style>';
    document.body.dataset.pageTheme = 'next';
    document.body.innerHTML = '<iframe id="classicIframe"></iframe>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('iframe')!.contentDocument!;
    contentDocument.body.className = 'uir-classic';
    const { visibleIds, hiddenReads } = visibilityFixture(contentDocument, 'display-css', true);
    const hostComputedStyle = vi.spyOn(window, 'getComputedStyle');
    const report = collectEmailTemplateReport(contentDocument);
    expect(report.blocks.map(block => block.label)).toEqual(visibleIds);
    const container = document.createElement('section');
    document.body.append(container);
    const copyButtons = vi.spyOn(panelContent, 'appendCopyButton');
    emailTemplateDocumenterEntry.renderPanel?.(container, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://test123.app.netsuite.com/app/crm/common/emailtemplate.nl?id=12',
    }, { close() {}, async openFeature() {}, setBusy() {}, setStatus() {} });
    expect(container.querySelectorAll('article')).toHaveLength(5);
    expect(container.querySelector('article')?.ownerDocument).toBe(document);
    expect(contentDocument.querySelector('article')).toBeNull();
    expect(container.textContent).not.toContain('hidden.marker');
    for (const [, , payload] of copyButtons.mock.calls) expect(payload()).not.toContain('hidden.marker');
    for (const read of hiddenReads) expect(read).not.toHaveBeenCalled();
    expect(hostComputedStyle).not.toHaveBeenCalled();
  });

  it('documents visible email body template variables and directives', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Message">
        <textarea id="content" name="content"></textarea>
      </div>
    `;
    document.querySelector<HTMLTextAreaElement>('#content')!.value = `
      Hello \${entity.companyname}
      <#if transaction.tranid??>Order \${transaction.tranid}</#if>
      Visit https://example.com/account
    `;

    const report = collectEmailTemplateReport(document, 'https://td3050000.app.netsuite.com/app/crm/common/emailtemplate.nl?id=1');

    expect(report.blocks).toHaveLength(1);
    expect(report.blocks[0]).toMatchObject({
      kind: 'body',
      label: 'Message',
      variables: ['entity.companyname', 'transaction.tranid'],
      directives: ['if'],
      links: ['https://example.com/account'],
    });
  });

  it('recognizes subject fields and legacy merge fields', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Subject">
        <input type="text" id="subject" name="subject" value="Invoice {tranid} for {entity.companyname}">
      </div>
    `;

    const report = collectEmailTemplateReport(document);

    expect(report.blocks).toHaveLength(1);
    expect(report.blocks[0].kind).toBe('subject');
    expect(report.blocks[0].mergeFields).toEqual(['entity.companyname', 'tranid']);
  });

  it('does not document unrelated plain text controls', () => {
    document.body.innerHTML = '<input type="text" id="memo" name="memo" value="Plain memo text">';

    expect(collectEmailTemplateReport(document).blocks).toHaveLength(0);
  });

  it('does not document NetSuite notice text as an email template', () => {
    document.title = 'Notice';
    document.body.innerHTML = `
      <div class="uir-page-title">Notice</div>
      <div class="uir-message-box">Page not found</div>
      <a href="javascript:history.back()">Go Back</a>
    `;

    expect(collectEmailTemplateReport(document, 'https://td3050000.app.netsuite.com/app/crm/common/emailtemplatelist.nl').blocks).toHaveLength(0);
  });

  it('renders panel controls and Markdown export', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Email Body">
        <textarea id="template">\${customer.email}</textarea>
      </div>
    `;
    const container = document.createElement('section');

    renderEmailTemplateDocumenterPanel(container);
    const markdown = serializeEmailTemplateReportToMarkdown(collectEmailTemplateReport(document, 'https://example.app.netsuite.com/app/email.nl'));

    expect(container.textContent).toContain('1 visible email template block');
    expect(container.textContent).toContain('customer.email');
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toEqual([
      'Copy JSON',
      'Copy Markdown',
    ]);
    expect(markdown).toContain('# Email template documentation');
    expect(markdown).toContain('customer.email');
  });

  it('stays default-off and export-scoped', () => {
    expect(emailTemplateDocumenterManifest.defaultEnabled).toBe(false);
    expect(emailTemplateDocumenterManifest.riskLevel).toBe('export');
    expect(emailTemplateDocumenterManifest.netSuiteApis).toEqual(['dom']);
    expect(emailTemplateDocumenterManifest.uiSupport).toEqual({
      classic: 'supported', redwood: 'supported', next: 'needs-uat',
    });
    expect(emailTemplateDocumenterManifest.requiredUiCapabilities)
      .toEqual(['content-document', 'route-lifecycle']);
  });

  it('documents embedded Classic template content in a Next host panel', () => {
    document.body.dataset.pageTheme = 'next';
    const frame = document.createElement('iframe');
    frame.id = 'classicIframe';
    document.body.append(frame);
    const contentDocument = frame.contentDocument!;
    contentDocument.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Embedded Email Body">
        <textarea id="template">\${customer.email}</textarea>
      </div>`;
    const container = document.createElement('section');
    document.body.append(container);

    emailTemplateDocumenterEntry.renderPanel?.(container, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://td3050000.app.netsuite.com/app/crm/common/emailtemplate.nl?id=1',
    }, {
      close() {},
      async openFeature() {},
      setBusy() {},
      setStatus() {},
    });

    expect(container.textContent).toContain('Embedded Email Body');
    expect(container.textContent).toContain('customer.email');
    expect(contentDocument.querySelector('article')).toBeNull();
    expect(container.querySelector('article')?.ownerDocument).toBe(document);
  });
});
