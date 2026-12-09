// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { advancedPdfFormatterDiffManifest } from '../src/modules/advanced-pdf-formatter-diff/module.manifest';
import {
  cleanupPdfFormatterDiff,
  closePdfDiffModal,
  computeUnifiedDiff,
  formatAdvancedPdfTemplate,
  isAdvancedPdfEditorPage,
  mountPdfFormatterButton,
  renderPdfDiffModal,
} from '../src/modules/advanced-pdf-formatter-diff/module.entry';

describe('advanced-pdf-formatter-diff', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanupPdfFormatterDiff(document);
    document.documentElement.innerHTML = '';
  });

  it('declares expected manifest configuration', () => {
    expect(advancedPdfFormatterDiffManifest).toMatchObject({
      categoryKey: 'categoryDeveloper',
      defaultEnabled: false,
      id: 'advanced-pdf-formatter-diff',
      pack: 'admin-developer',
      riskLevel: 'write',
      runtime: 'content',
      surface: 'inline',
      type: 'manual',
      version: '0.1.0',
    });
    expect(advancedPdfFormatterDiffManifest.settings?.length).toBe(2);
  });

  it('detects NetSuite advanced PDF/HTML template editor pages', () => {
    expect(isAdvancedPdfEditorPage('https://td3050000.app.netsuite.com/app/common/custom/custtmpl.nl?id=12')).toBe(true);
    expect(isAdvancedPdfEditorPage('https://td3050000.app.netsuite.com/app/common/custom/advpdfeditor.nl?id=45')).toBe(true);
    expect(isAdvancedPdfEditorPage('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl')).toBe(false);
  });

  it('preserves unverified FreeMarker source byte-for-byte', () => {
    const raw = '<pdf><head><style></style></head><body><#if record.entity??><table><tr><td>${record.entity}</td></tr></table></#if></body></pdf>';
    const result = formatAdvancedPdfTemplate(raw, 2);

    expect(result.formatted).toBe(raw);
    expect(result.original).toBe(raw);
    expect(result.isValidXml).toBe(false);
    expect(result.syntaxWarnings.join(' ')).toContain('FreeMarker');
    expect(result.linesChanged).toBe(0);
  });

  it('indents only structural XML gaps and keeps original and diff contracts', () => {
    const raw = '<pdf><head><style>p { color: red; }</style></head><body><h1>Hello</h1><table><tr><td>  Value  </td></tr></table></body></pdf>';
    const result = formatAdvancedPdfTemplate(raw, 2);
    expect(result.formatted).toBe('<pdf>\n  <head>\n    <style>p { color: red; }</style>\n  </head>\n  <body>\n    <h1>Hello</h1>\n    <table>\n      <tr>\n        <td>  Value  </td>\n      </tr>\n    </table>\n  </body>\n</pdf>');
    expect(result.original).toBe(raw);
    expect(result.linesChanged).toBeGreaterThan(0);
    expect(computeUnifiedDiff(raw, result.formatted)).toContain(`-${raw}`);
    expect(formatAdvancedPdfTemplate(result.formatted, 2).formatted).toBe(result.formatted);
  });

  it.each([
    '<pdf><body><p>Hello <b>world</b> !</p></body></pdf>',
    '<pdf><body><p><b>One</b> <i>Two</i></p></body></pdf>',
    '<pdf><body><pre>  first\r\n second\t </pre></body></pdf>',
    '<pdf><body xml:space="preserve"><p>Keep</p><p>gaps</p></body></pdf>',
    '<pdf>\r\n\t<head></head> \n<body><p>Keep</p></body>\r\n</pdf>',
  ])('does not alter significant text or existing whitespace: %s', (raw) => {
    const result = formatAdvancedPdfTemplate(raw);
    const body = raw.slice(raw.indexOf('<body'), raw.indexOf('</body>') + '</body>'.length);
    if (raw.includes('<body ')) expect(result.formatted).toContain(body);
    for (const fragment of ['<p>Hello <b>world</b> !</p>', '<p><b>One</b> <i>Two</i></p>', '<pre>  first\r\n second\t </pre>']) {
      if (raw.includes(fragment)) expect(result.formatted).toContain(fragment);
    }
    if (raw.includes('<pdf>\r\n')) expect(result.formatted).toBe(raw);
    expect(result.original).toBe(raw);
  });

  it('preserves quoted delimiters, entities and outer whitespace', () => {
    const raw = ' \r\n<pdf><head></head><body title="a > b &amp; c" other=\'x > y\'><p>FR été &amp; EN &lt;text&gt;</p></body></pdf>\n\t';
    const result = formatAdvancedPdfTemplate(raw);
    expect(result.formatted.startsWith(' \r\n<pdf>')).toBe(true);
    expect(result.formatted.endsWith('</pdf>\n\t')).toBe(true);
    expect(result.formatted).toContain('<body title="a > b &amp; c" other=\'x > y\'>');
    expect(result.formatted).toContain('<p>FR été &amp; EN &lt;text&gt;</p>');
  });

  it.each([
    ['comment', '<pdf><!-- a > b\n  <x> --><body><p>x</p></body></pdf>'],
    ['CDATA', '<pdf><body><![CDATA[  a > b < c\r\n  ]]></body></pdf>'],
    ['FreeMarker', '<pdf><body><#if value == "a > b"> keep </#if></body></pdf>'],
    ['FreeMarker', '<pdf><body>${value?replace(" > ", " < ")}</body></pdf>'],
    ['FreeMarker', '<pdf><body><@render text="a > b" /></body></pdf>'],
    ['FreeMarker', '<pdf><body>[#if value == "a > b"]<p> x </p>[/#if]</body></pdf>'],
    ['FreeMarker', '<pdf><body><p>[=record.entity]</p></body></pdf>'],
    ['declaration', '<!DOCTYPE pdf SYSTEM "report-1.1.dtd"><pdf><body /></pdf>'],
  ])('preserves unsupported %s source and reports it unverified', (kind, raw) => {
    const result = formatAdvancedPdfTemplate(raw);
    expect(result.formatted).toBe(raw);
    expect(result.original).toBe(raw);
    expect(result.linesChanged).toBe(0);
    expect(result.isValidXml).toBe(false);
    expect(result.syntaxWarnings.join(' ').toLowerCase()).toContain(kind.toLowerCase());
  });

  it.each([
    '', ' \r\n\t', '<pdf><head></body></pdf>', '<pdf><body>',
    '<pdf title="unfinished></pdf>', '<pdf a=unquoted/>',
    '<pdf a="x" a="y"/>', '<pdf>&missing;</pdf>',
    '<pdf>&#0;</pdf>', '<pdf>\u0001</pdf>', '<pdf>\ud800</pdf>',
    '<pdf/><pdf/>', '<pdf><!-- unfinished', '<pdf><![CDATA[unfinished',
    '<pdf><body><p>bad]]>text</p></body></pdf>',
  ])('retains empty, malformed or unverified source without claiming valid XML: %s', (raw) => {
    const result = formatAdvancedPdfTemplate(raw);
    expect(result.formatted).toBe(raw);
    expect(result.isValidXml).toBe(false);
    expect(result.syntaxWarnings.length).toBeGreaterThan(0);
    expect(result.linesChanged).toBe(0);
  });

  it.each([-1, 1.5, NaN, Infinity, 1_000_000_000])('bounds indentation before repeat: %s', (indent) => {
    const raw = '<pdf><body><p>x</p></body></pdf>';
    const result = formatAdvancedPdfTemplate(raw, indent);
    expect(result.formatted).toBe(raw);
    expect(result.isValidXml).toBe(false);
    expect(result.syntaxWarnings.join(' ')).toContain('indentation');
  });

  it('bounds source length and nesting without trimming or throwing', () => {
    for (const raw of ['<pdf>' + 'x'.repeat(500_001) + '</pdf>', '<pdf>' + '<div>'.repeat(129) + 'x' + '</div>'.repeat(129) + '</pdf>']) {
      const result = formatAdvancedPdfTemplate(raw);
      expect(result.formatted === raw).toBe(true);
      expect(result.isValidXml).toBe(false);
      expect(result.syntaxWarnings.join(' ')).toMatch(/limit|nesting/);
    }
  });

  it('bounds element count before independent parsing and preserves unknown XML', () => {
    const raw = '<pdf><body>' + '<p/>'.repeat(20_001) + '</body></pdf>';
    const result = formatAdvancedPdfTemplate(raw);
    expect(result.formatted === raw).toBe(true);
    expect(result.isValidXml).toBe(false);
    expect(result.syntaxWarnings.join(' ')).toContain('element count');
    for (const unknown of ['<root><p>x</p></root>', '<pdf><body><unsupported a="x > y"/></body></pdf>']) {
      const unchanged = formatAdvancedPdfTemplate(unknown);
      expect(unchanged.formatted).toBe(unknown);
      expect(unchanged.isValidXml).toBe(false);
      expect(unchanged.syntaxWarnings.join(' ')).toContain('Unknown XML');
    }
  });

  it('leaves valid source unverified when no independent XML parser exists', () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'DOMParser');
    try {
      Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: undefined });
      const result = formatAdvancedPdfTemplate('<pdf><head></head><body><p>text</p></body></pdf>');
      expect(result.formatted).toContain('  <head>');
      expect(result.isValidXml).toBe(false);
      expect(result.syntaxWarnings.join(' ')).toContain('independent XML validation');
    } finally {
      if (previous) Object.defineProperty(globalThis, 'DOMParser', previous);
      else Reflect.deleteProperty(globalThis, 'DOMParser');
    }
  });

  it('retains actual XML leaf values and quoted attributes through structural indentation', () => {
    const raw = '<pdf><head></head><body title="a > b &amp; c"><p>  FR été 🦁 &#x1F981; &lt;EN&gt;  </p><table><tr><td> exact\r\n value\t </td></tr></table></body></pdf>';
    const result = formatAdvancedPdfTemplate(raw);
    const parser = new DOMParser();
    const original = parser.parseFromString(raw, 'application/xml');
    const formatted = parser.parseFromString(result.formatted, 'application/xml');
    expect(formatted.getElementsByTagName('parsererror').length).toBe(0);
    for (const name of ['p', 'td']) {
      expect(formatted.getElementsByTagName(name)[0]?.textContent).toBe(original.getElementsByTagName(name)[0]?.textContent);
    }
    expect(formatted.getElementsByTagName('body')[0]?.getAttribute('title')).toBe(original.getElementsByTagName('body')[0]?.getAttribute('title'));
    expect(result.formatted).toContain('<p>  FR été 🦁 &#x1F981; &lt;EN&gt;  </p>');
    expect(result.formatted).toContain('<td> exact\r\n value\t </td>');
  });

  it('does not treat a permissive independent parser as positive XML qualification', () => {
    const parser = new DOMParser();
    const invalid = parser.parseFromString('<pdf>&missing;</pdf>', 'application/xml');
    // happy-dom currently accepts this invalid entity; production cannot derive a valid badge from it.
    expect(invalid.getElementsByTagName('parsererror').length).toBe(0);
    const result = formatAdvancedPdfTemplate('<pdf><body><p>x</p></body></pdf>');
    expect(result.isValidXml).toBe(false);
    expect(result.syntaxWarnings.join(' ')).toContain('independent XML validation');
  });

  it('computes unified diffs showing added indentation and modifications', () => {
    const original = 'line1\nline2\nline3';
    const formatted = 'line1\n  line2_modified\nline3';

    const diff = computeUnifiedDiff(original, formatted);
    expect(diff).toContain(' line1');
    expect(diff).toContain('-line2');
    expect(diff).toContain('+  line2_modified');
    expect(diff).toContain(' line3');
  });

  it('mounts launcher and preview styles while refusing an uncorrelated textarea as a native target', () => {
    document.body.innerHTML = `
      <div id="div__title" class="uir-page-title">Advanced PDF Template</div>
      <textarea id="template" name="template"></textarea>
    `;

    const txt = document.getElementById('template') as HTMLTextAreaElement;
    txt.value = '<pdf><head></head><body><h1>Hello</h1></body></pdf>';

    mountPdfFormatterButton(document);
    const btn = document.getElementById('nsp-pdf-formatter-diff-btn');
    expect(btn).toBeTruthy();
    expect(btn?.textContent).toContain('Format Template & Diff');

    const reviewed = formatAdvancedPdfTemplate(txt.value);
    renderPdfDiffModal(document, reviewed);
    const modal = document.getElementById('nsp-pdf-formatter-diff-modal');
    expect(modal).toBeTruthy();
    expect(modal?.textContent).toContain('Advanced PDF Template Formatter');

    const style = document.getElementById('nsp-pdf-formatter-diff-style');
    expect(style).toBeTruthy();
    const css = style?.textContent ?? '';
    expect(css).toContain('1. Base / Common Styles');
    expect(css).toContain('2. Classic NetSuite Theme');
    expect(css).toContain('3. Redwood NetSuite Theme');
    expect(css).toContain('4. NetSuite Next / SuiteExperience');

    const applyBtn = Array.from(modal?.querySelectorAll('button') ?? []).find((b) => b.textContent?.includes('Apply to Template Editor'));
    expect(applyBtn).toBeTruthy();
    applyBtn?.click();

    const textarea = document.getElementById('template') as HTMLTextAreaElement;
    expect((applyBtn as HTMLButtonElement).disabled).toBe(true);
    expect(reviewed.formatted).toContain('  <head>');
    expect(reviewed.formatted).toContain('  <body>');
    expect(textarea.value).toBe(reviewed.original);

    closePdfDiffModal(document);
    expect(document.getElementById('nsp-pdf-formatter-diff-modal')).toBeNull();
  });
});
