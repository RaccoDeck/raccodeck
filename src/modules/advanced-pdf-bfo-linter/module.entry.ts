import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';

export interface BfoLintIssue {
  code: string;
  column?: number;
  fixSnippet?: string;
  id: string;
  line: number;
  message: string;
  severity: 'error' | 'warning' | 'info';
}

export const SAMPLE_BFO_TEMPLATE = `<?xml version="1.0"?>
<!DOCTYPE pdf PUBLIC "-//big.faceless.org//report" "report-1.1.dtd">
<pdf>
<head>
  <style type="text/css">
    body { font-family: sans-serif; font-size: 9pt; }
    .item-table { width: 100%; border-collapse: collapse; }
    .item-table-header { background-color: #e2e8f0; font-weight: bold; padding: 4px; }
    .item-table-cell { padding: 4px; border-bottom: 1px solid #cbd5e1; }
    /* Unsupported modern CSS that crashes BFO */
    .bad-box { display: flex; transform: scale(1.1); }
  </style>
</head>
<body padding="0.5in 0.5in 0.5in 0.5in" size="Letter">
  <h2>Invoice #\${record.tranid}</h2>
  <p>Bill To: \${record.entity} & Sons</p>
  <p>Memo: \${record.memo}</p>

  <table class="item-table">
    <thead>
      <tr><th class="item-table-header">Item</th><th class="item-table-header">Qty</th><th class="item-table-header">Rate</th><th class="item-table-header">Amount</th></tr>
    </thead>
    <tbody>
      <#list record.item as item>
      <tr>
        <td class="item-table-cell">\${item.item}</td>
        <td class="item-table-cell">\${item.quantity}</td>
        <td class="item-table-cell">\${item.rate}</td>
        <td class="item-table-cell">\${item.amount}</td>
      </tr>
      </#list>
    </tbody>
  </table>
</body>
</pdf>`;

export function lintBfoTemplate(code: string): BfoLintIssue[] {
  const issues: BfoLintIssue[] = [];
  if (!code || !code.trim()) {
    issues.push({
      id: 'empty-template',
      line: 1,
      severity: 'error',
      code: 'BFO-EMPTY',
      message: 'Template is empty. A valid BFO template must have a root <pdf> or <pdfset> tag.',
    });
    return issues;
  }

  const lines = code.split('\n');

  // 1. Root tag check
  const hasPdfRoot = /<pdf[\s>]|<pdfset[\s>]/i.test(code);
  if (!hasPdfRoot) {
    issues.push({
      id: 'missing-root',
      line: 1,
      severity: 'error',
      code: 'BFO-MISSING-ROOT-TAG',
      message: 'Missing root <pdf> or <pdfset> tag required by Big Faceless Report Generator.',
    });
  }

  // 2. Line by line inspections
  let insideStyle = false;
  const openIfs: number[] = [];
  const openLists: number[] = [];

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const line = lines[i];

    if (/<style[\s>]/i.test(line)) insideStyle = true;
    if (/<\/style>/i.test(line)) insideStyle = false;

    // Check raw unescaped & (not followed by amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-f]+;)
    const rawAmpMatch = line.match(/&(?!([a-zA-Z0-9]+|#\d+|#x[0-9a-fA-F]+);)/);
    if (rawAmpMatch && !line.includes('<![CDATA[')) {
      issues.push({
        id: `unescaped-amp-${lineNum}`,
        line: lineNum,
        severity: 'error',
        code: 'BFO-UNESCAPED-AMP',
        message: 'Unescaped "&" found. BFO XML parser will crash with "Unexpected Error". Replace with "&amp;".',
        fixSnippet: '&amp;',
      });
    }

    // Check FreeMarker variables without null safety
    const fmVarRegex = /\$\{([a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)+)\}/g;
    let match: RegExpExecArray | null;
    while ((match = fmVarRegex.exec(line)) !== null) {
      const varName = match[1];
      issues.push({
        id: `unsafe-var-${lineNum}-${match.index}`,
        line: lineNum,
        severity: 'warning',
        code: 'FM-UNSAFE-NULL',
        message: `Unsafe FreeMarker variable "\${${varName}}" lacks null protection. If null, PDF rendering fails.`,
        fixSnippet: `\${(${varName})!}`,
      });
    }

    // Check Unsupported BFO CSS inside <style>
    if (insideStyle) {
      if (/display\s*:\s*(flex|grid|inline-flex|inline-grid)/i.test(line)) {
        issues.push({
          id: `css-flexbox-${lineNum}`,
          line: lineNum,
          severity: 'error',
          code: 'BFO-UNSUPPORTED-CSS',
          message: 'BFO Java engine does not support Flexbox/Grid CSS. Use <table> layouts for PDF styling.',
        });
      }
      if (/transform\s*:/i.test(line)) {
        issues.push({
          id: `css-transform-${lineNum}`,
          line: lineNum,
          severity: 'error',
          code: 'BFO-UNSUPPORTED-CSS',
          message: 'CSS "transform" is unsupported by BFO and will cause layout corruption.',
        });
      }
      if (/var\s*\(--/i.test(line)) {
        issues.push({
          id: `css-vars-${lineNum}`,
          line: lineNum,
          severity: 'warning',
          code: 'BFO-CSS-VARIABLES',
          message: 'CSS Custom Properties (variables) are not parsed by BFO. Use static hex/rgb colors.',
        });
      }
      if (/\b(vw|vh|rem)\b/i.test(line)) {
        issues.push({
          id: `css-units-${lineNum}`,
          line: lineNum,
          severity: 'warning',
          code: 'BFO-CSS-UNITS',
          message: 'Units like "vw", "vh", or "rem" are not supported. Use "pt", "px", "in", "cm", or "%".',
        });
      }
    }

    // FreeMarker Tag Balancing
    if (/<#if\b/i.test(line)) openIfs.push(lineNum);
    if (/<\/#if>/i.test(line)) openIfs.pop();
    if (/<#list\b/i.test(line)) openLists.push(lineNum);
    if (/<\/#list>/i.test(line)) openLists.pop();
  }

  // Tag balancing errors
  if (openIfs.length > 0) {
    issues.push({
      id: 'unclosed-if',
      line: openIfs[openIfs.length - 1],
      severity: 'error',
      code: 'FM-UNCLOSED-IF',
      message: `Unclosed FreeMarker <#if> tag opened on line ${openIfs[openIfs.length - 1]}. Missing </#if>.`,
    });
  }

  if (openLists.length > 0) {
    issues.push({
      id: 'unclosed-list',
      line: openLists[openLists.length - 1],
      severity: 'error',
      code: 'FM-UNCLOSED-LIST',
      message: `Unclosed FreeMarker <#list> tag opened on line ${openLists[openLists.length - 1]}. Missing </#list>.`,
    });
  }

  return issues;
}

export function autoFixBfoTemplate(code: string): { fixedCode: string; fixesApplied: number } {
  let fixes = 0;
  let fixed = code;

  // 1. Fix raw unescaped &
  const ampFixed = fixed.replace(/&(?!([a-zA-Z0-9]+|#\d+|#x[0-9a-fA-F]+);)/g, () => {
    fixes++;
    return '&amp;';
  });
  fixed = ampFixed;

  // 2. Fix simple unsafe FreeMarker variables ${record.field} -> ${(record.field)!}
  const varFixed = fixed.replace(/\$\{([a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)+)\}/g, (_match, p1) => {
    fixes++;
    return `\${(${p1})!}`;
  });
  fixed = varFixed;

  return { fixedCode: fixed, fixesApplied: fixes };
}

export const entry: FeatureEntry = {
  renderPanel(container: HTMLElement, context: FeatureContext, helpers: FeaturePanelHelpers) {
    container.innerHTML = '';
    const ownerDocument = container.ownerDocument;
    const ownerWindow = ownerDocument.defaultView ?? window;

    const wrapper = ownerDocument.createElement('div');
    wrapper.className = 'nsp-bfo-linter-panel';
    wrapper.setAttribute('data-testid', 'advanced-pdf-bfo-linter-panel');
    wrapper.style.cssText = 'display: flex; flex-direction: column; gap: 12px; font-family: sans-serif; font-size: 13px; color: #1e293b; max-height: 80vh; overflow-y: auto;';

    // Header
    const header = ownerDocument.createElement('div');
    header.style.cssText = 'display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e2e8f0; padding-bottom: 8px;';
    header.innerHTML = `
      <div style="font-weight: 700; font-size: 15px;">📄 Advanced PDF / BFO FreeMarker Linter</div>
      <div style="font-size: 11px; color: #64748b;">Big Faceless Report Generator + FreeMarker 2.3</div>
    `;
    wrapper.appendChild(header);

    // Code Editor Container
    const editorBox = ownerDocument.createElement('div');
    editorBox.style.cssText = 'display: flex; flex-direction: column; gap: 6px;';

    const editorLabelRow = ownerDocument.createElement('div');
    editorLabelRow.style.cssText = 'display: flex; justify-content: space-between; align-items: center;';
    editorLabelRow.innerHTML = '<label style="font-weight: 600; font-size: 12px;">BFO XML & FreeMarker Template:</label>';

    const loadSampleBtn = ownerDocument.createElement('button');
    loadSampleBtn.type = 'button';
    loadSampleBtn.className = 'nsp-bfo-linter-btn';
    loadSampleBtn.style.cssText = 'padding: 2px 8px; font-size: 11px; cursor: pointer; border-radius: 4px; border: 1px solid #cbd5e1; background: white;';
    loadSampleBtn.textContent = 'Load Sample Template';
    editorLabelRow.appendChild(loadSampleBtn);
    editorBox.appendChild(editorLabelRow);

    const textarea = ownerDocument.createElement('textarea');
    textarea.setAttribute('data-testid', 'bfo-linter-editor');
    textarea.style.cssText = 'width: 100%; height: 200px; font-family: monospace; font-size: 12px; padding: 8px; border: 1px solid #cbd5e1; border-radius: 6px; background: #fafafa; color: #0f172a; box-sizing: border-box; resize: vertical;';
    textarea.value = SAMPLE_BFO_TEMPLATE;
    editorBox.appendChild(textarea);

    wrapper.appendChild(editorBox);

    // Actions Row
    const actionsRow = ownerDocument.createElement('div');
    actionsRow.style.cssText = 'display: flex; gap: 8px; align-items: center; justify-content: space-between;';

    const leftActions = ownerDocument.createElement('div');
    leftActions.style.cssText = 'display: flex; gap: 8px;';

    const lintBtn = ownerDocument.createElement('button');
    lintBtn.type = 'button';
    lintBtn.setAttribute('data-testid', 'bfo-linter-run-btn');
    lintBtn.className = 'nsp-bfo-linter-btn is-primary';
    lintBtn.style.cssText = 'padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; border-radius: 4px; border: none; background: #2563eb; color: white;';
    lintBtn.textContent = '🔍 Analyze Template';
    leftActions.appendChild(lintBtn);

    const autoFixBtn = ownerDocument.createElement('button');
    autoFixBtn.type = 'button';
    autoFixBtn.setAttribute('data-testid', 'bfo-linter-autofix-btn');
    autoFixBtn.className = 'nsp-bfo-linter-btn';
    autoFixBtn.style.cssText = 'padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; border-radius: 4px; border: 1px solid #059669; background: #ecfdf5; color: #065f46;';
    autoFixBtn.textContent = '⚡ 1-Click Auto-Fix & Protect';
    leftActions.appendChild(autoFixBtn);

    actionsRow.appendChild(leftActions);

    const copyBtn = ownerDocument.createElement('button');
    copyBtn.type = 'button';
    copyBtn.setAttribute('data-testid', 'bfo-linter-copy-btn');
    copyBtn.className = 'nsp-bfo-linter-btn';
    copyBtn.style.cssText = 'padding: 6px 10px; font-size: 11px; cursor: pointer; border-radius: 4px; border: 1px solid #cbd5e1; background: white;';
    copyBtn.textContent = '📋 Copy Clean Code';
    copyBtn.onclick = async () => {
      if (ownerWindow.navigator.clipboard?.writeText) {
        await ownerWindow.navigator.clipboard.writeText(textarea.value);
        helpers.setStatus({ iconKey: 'check', text: 'Template copied to clipboard!', tone: 'success' });
      }
    };
    actionsRow.appendChild(copyBtn);

    wrapper.appendChild(actionsRow);

    // Diagnostics Results Box
    const resultsBox = ownerDocument.createElement('div');
    resultsBox.setAttribute('data-testid', 'bfo-linter-results');
    resultsBox.style.cssText = 'display: flex; flex-direction: column; gap: 8px;';
    wrapper.appendChild(resultsBox);

    function updateDiagnostics() {
      resultsBox.innerHTML = '';
      const issues = lintBfoTemplate(textarea.value);

      const summary = ownerDocument.createElement('div');
      summary.style.cssText = 'display: flex; justify-content: space-between; font-weight: 600; font-size: 12px; padding: 6px 10px; border-radius: 4px; background: #f8fafc; border: 1px solid #e2e8f0;';

      const errorCount = issues.filter((i) => i.severity === 'error').length;
      const warnCount = issues.filter((i) => i.severity === 'warning').length;

      summary.innerHTML = `
        <div>Diagnostics: ${issues.length} Issue(s) Found</div>
        <div>
          <span style="color: #dc2626; margin-right: 8px;">🔴 ${errorCount} Error(s)</span>
          <span style="color: #d97706;">🟡 ${warnCount} Warning(s)</span>
        </div>
      `;
      resultsBox.appendChild(summary);

      if (issues.length === 0) {
        const cleanMsg = ownerDocument.createElement('div');
        cleanMsg.style.cssText = 'padding: 12px; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 6px; color: #065f46; font-weight: 500; text-align: center;';
        cleanMsg.textContent = '✓ Clean BFO Template! Valid XML structure, safe FreeMarker variables, and BFO-compliant CSS.';
        resultsBox.appendChild(cleanMsg);
        return;
      }

      const list = ownerDocument.createElement('div');
      list.style.cssText = 'display: flex; flex-direction: column; gap: 6px;';

      issues.forEach((issue) => {
        const item = ownerDocument.createElement('div');
        item.setAttribute('data-testid', `bfo-issue-${issue.id}`);
        const borderColor = issue.severity === 'error' ? '#f87171' : '#fbbf24';
        const bgColor = issue.severity === 'error' ? '#fef2f2' : '#fffbeb';
        item.style.cssText = `border: 1px solid ${borderColor}; background: ${bgColor}; border-radius: 6px; padding: 8px 10px; font-size: 12px; display: flex; flex-direction: column; gap: 2px;`;

        item.innerHTML = `
          <div style="display: flex; justify-content: space-between; font-weight: 600;">
            <span>${issue.severity === 'error' ? '🔴 Error' : '🟡 Warning'} [Line ${issue.line}] <code>${issue.code}</code></span>
          </div>
          <div style="color: #334155;">${issue.message}</div>
          ${issue.fixSnippet ? `<div style="font-size: 11px; color: #059669; font-family: monospace;">Suggested Fix: ${issue.fixSnippet}</div>` : ''}
        `;
        list.appendChild(item);
      });

      resultsBox.appendChild(list);
    }

    lintBtn.onclick = () => {
      updateDiagnostics();
      helpers.setStatus({ text: 'Template analysis complete', tone: 'neutral' });
    };

    autoFixBtn.onclick = () => {
      const res = autoFixBfoTemplate(textarea.value);
      textarea.value = res.fixedCode;
      updateDiagnostics();
      helpers.setStatus({ iconKey: 'check', text: `Auto-fixed ${res.fixesApplied} issue(s)!`, tone: 'success' });
    };

    loadSampleBtn.onclick = () => {
      textarea.value = SAMPLE_BFO_TEMPLATE;
      updateDiagnostics();
    };

    // Initial run
    updateDiagnostics();

    container.appendChild(wrapper);
  },
};

export default entry;
