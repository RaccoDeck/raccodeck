// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  autoFixBfoTemplate,
  entry,
  lintBfoTemplate,
  SAMPLE_BFO_TEMPLATE,
} from '../src/modules/advanced-pdf-bfo-linter/module.entry';
import { advancedPdfBfoLinterManifest } from '../src/modules/advanced-pdf-bfo-linter/module.manifest';

describe('advanced-pdf-bfo-linter module', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('ships default-off', () => {
    expect(advancedPdfBfoLinterManifest.defaultEnabled).toBe(false);
  });

  it('detects unescaped ampersands, unsafe FreeMarker variables, and unsupported BFO CSS', () => {
    const issues = lintBfoTemplate(SAMPLE_BFO_TEMPLATE);
    expect(issues.length).toBeGreaterThan(0);

    const ampError = issues.find((i) => i.code === 'BFO-UNESCAPED-AMP');
    expect(ampError).toBeDefined();

    const fmVarWarn = issues.find((i) => i.code === 'FM-UNSAFE-NULL');
    expect(fmVarWarn).toBeDefined();

    const cssError = issues.find((i) => i.code === 'BFO-UNSUPPORTED-CSS');
    expect(cssError).toBeDefined();
  });

  it('flags unclosed FreeMarker tags', () => {
    const unclosedIfTemplate = '<pdf><body><#if record.isperson>Hello Person</body></pdf>';
    const issues = lintBfoTemplate(unclosedIfTemplate);
    const unclosed = issues.find((i) => i.code === 'FM-UNCLOSED-IF');
    expect(unclosed).toBeDefined();
  });

  it('auto-fixes unescaped ampersands and protects FreeMarker null variables', () => {
    const brokenCode = '<pdf><body><p>Acme & Sons - ${record.tranid}</p></body></pdf>';
    const { fixedCode, fixesApplied } = autoFixBfoTemplate(brokenCode);

    expect(fixesApplied).toBe(2);
    expect(fixedCode).toContain('Acme &amp; Sons');
    expect(fixedCode).toContain('${(record.tranid)!}');
  });

  it('renders interactive panel with code editor, diagnostics, and auto-fix', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const helpers = {
      close: vi.fn(),
      openFeature: vi.fn().mockResolvedValue(undefined),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    };

    entry.renderPanel?.(container, {
      url: window.location.href,
      settings: {},
    }, helpers);

    const panel = container.querySelector('[data-testid="advanced-pdf-bfo-linter-panel"]');
    expect(panel).not.toBeNull();

    const editor = container.querySelector('[data-testid="bfo-linter-editor"]') as HTMLTextAreaElement;
    expect(editor).not.toBeNull();

    const autoFixBtn = container.querySelector('[data-testid="bfo-linter-autofix-btn"]') as HTMLButtonElement;
    expect(autoFixBtn).not.toBeNull();

    autoFixBtn.click();
    expect(helpers.setStatus).toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
  });

  it('creates every panel node in the Workbench owner document', () => {
    document.body.innerHTML = '<iframe title="RaccoDeck Workbench"></iframe>';
    const panelDocument = document.querySelector('iframe')?.contentDocument;
    if (!panelDocument) throw new Error('Missing Workbench document');
    const container = panelDocument.createElement('div');
    panelDocument.body.append(container);

    entry.renderPanel?.(container, { url: window.location.href }, {
      close: vi.fn(),
      openFeature: vi.fn().mockResolvedValue(undefined),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    const panel = container.querySelector('[data-testid="advanced-pdf-bfo-linter-panel"]');
    expect(panel?.ownerDocument).toBe(panelDocument);
    expect(
      Array.from(container.querySelectorAll('*'))
        .every((node) => node.ownerDocument === panelDocument),
    ).toBe(true);
    expect(document.querySelector('[data-testid="advanced-pdf-bfo-linter-panel"]')).toBeNull();
  });
});
