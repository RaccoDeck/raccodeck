// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  FORMULA_AUTOCOMPLETE_RESULT_LIMIT,
  FORMULA_CANDIDATE_LIMIT,
  FORMULA_FIELD_REFERENCE_LIMIT,
  FORMULA_LABEL_LIMIT,
  FORMULA_REFERENCE_LIMIT,
  FORMULA_TEXT_LIMIT,
  buildFormulaAutocompleteSuggestions,
  buildFormulaDocumentationReport,
  extractFormulaFields,
  extractFormulaFunctions,
  getActiveFormulaDraft,
  qualifyFormulaHelperTarget,
  rememberActiveFormulaDraft,
  renderFormulaHelperDocumenterPanel,
  serializeFormulaReferencesMarkdown,
} from '../src/modules/formula-helper-documenter/module.entry';
import { formulaHelperDocumenterManifest } from '../src/modules/formula-helper-documenter/module.manifest';
import { normalizeFormulaLibraryEntry } from '../src/modules/formula-helper-documenter/formula-library';

const SEARCH_URL = 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=79&e=T';
const NEXT_SEARCH_URL = 'https://td3050000.app.netsuite.com/next/app/common/search/search.nl?id=79&e=T';

function installFormula(value = "CASE WHEN {amount} > 0 THEN NVL({entity}, 'None') ELSE 'Zero' END"): HTMLTextAreaElement {
  document.body.innerHTML = `
    <div class="uir-field-wrapper" data-nsps-label="Formula (Text)">
      <textarea id="formulatext" name="formulatext"></textarea>
    </div>
  `;
  const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!;
  textarea.value = value;
  return textarea;
}

function panelHelpers() {
  return {
    close: vi.fn(),
    openFeature: vi.fn(),
    setBusy: vi.fn(),
    setStatus: vi.fn(),
  };
}

describe('Formula Helper/Documenter 0.3', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.documentElement.innerHTML = '';
    document.title = '';
  });

  it('publishes the hardened 0.3 audited-write manifest behind explicit activation', () => {
    expect(formulaHelperDocumenterManifest.version).toBe('0.3.0');
    expect(formulaHelperDocumenterManifest.riskLevel).toBe('write');
    expect(formulaHelperDocumenterManifest.defaultEnabled).toBe(false);
  });

  it('documents embedded Classic formulas while rendering only in the Next panel document', () => {
    document.body.dataset.pageTheme = 'next';
    const classicFrame = document.createElement('iframe');
    classicFrame.id = 'classicIframe';
    const panelFrame = document.createElement('iframe');
    document.body.append(classicFrame, panelFrame);
    const contentDocument = classicFrame.contentDocument!;
    Object.defineProperty(contentDocument, 'location', {
      configurable: true,
      value: new URL(SEARCH_URL),
    });
    contentDocument.body.innerHTML = `
      <label id="entity_fs_lbl" for="entity">Customer</label>
      <input id="entity" value="34 Technic">
      <div class="uir-field-wrapper" data-nsps-label="Formula (Text)">
        <textarea id="formulatext">NVL({entity}, 'None')</textarea>
      </div>`;
    const panelDocument = panelFrame.contentDocument!;
    const container = panelDocument.createElement('div');
    panelDocument.body.append(container);

    renderFormulaHelperDocumenterPanel(container, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: NEXT_SEARCH_URL,
    });

    expect(container.textContent).toContain('1 visible formula reference(s) detected.');
    expect(container.textContent).toContain("NVL({entity}, 'None')");
    const autocomplete = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    autocomplete.value = 'customer';
    autocomplete.dispatchEvent(new Event('input', { bubbles: true }));
    expect(container.textContent).toContain('{entity}');
    expect(container.querySelector('[data-nsp-formula-helper-documenter]')?.ownerDocument)
      .toBe(panelDocument);
    expect(contentDocument.querySelector('[data-nsp-formula-helper-documenter]')).toBeNull();
  });

  it('fails closed on external, stale, non-application, login, Notice, permission, error, and expired targets', () => {
    expect(qualifyFormulaHelperTarget('https://example.com/app/search.nl', document, SEARCH_URL).allowed).toBe(false);
    expect(qualifyFormulaHelperTarget(SEARCH_URL, document, `${SEARCH_URL}&whence=stale`).reason).toContain('target changed');
    expect(qualifyFormulaHelperTarget('https://td3050000.app.netsuite.com/', document, 'https://td3050000.app.netsuite.com/').allowed).toBe(false);

    for (const blocked of [
      '<input type="password">',
      '<main>Permission Violation: You do not have permission</main>',
      '<main>Your session has timed out</main>',
      '<main>Unexpected Error</main>',
    ]) {
      document.body.innerHTML = blocked;
      expect(qualifyFormulaHelperTarget(SEARCH_URL, document, SEARCH_URL).allowed).toBe(false);
    }
    document.body.innerHTML = '<main>Normal search editor</main>';
    document.title = 'Notice';
    expect(qualifyFormulaHelperTarget(SEARCH_URL, document, SEARCH_URL).allowed).toBe(false);
  });

  it('detects bounded fields and functions without substring false positives', () => {
    const fields = Array.from({ length: FORMULA_FIELD_REFERENCE_LIMIT + 1 }, (_, index) => `{field_${index}}`).join(' || ');
    expect(extractFormulaFields(fields)).toHaveLength(FORMULA_FIELD_REFERENCE_LIMIT);
    expect(extractFormulaFields('{entity.id} || {amount} || {AMOUNT}')).toEqual(['amount', 'entity.id']);
    expect(extractFormulaFunctions('CASE WHEN {amount} > 0 THEN NVL({amount}, 0) ELSE 0 END')).toEqual(['CASE', 'NVL']);
    expect(extractFormulaFunctions('The absolute value and rounding notes')).toEqual([]);
  });

  it('captures visible formulas, excludes hidden, nested, owned, sensitive, invalid, and duplicate evidence, and sanitizes URLs', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Public formula">
        <textarea id="formula_public">CASE WHEN {amount} > 0 THEN 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=79&amp;token=secret' ELSE 'x' END</textarea>
      </div>
      <textarea hidden>{entity}</textarea>
      <div data-nsp-workbench><textarea>{customer}</textarea></div>
      <textarea name="password_formula">NVL({entity}, 0)</textarea>
      <textarea name="formula_secret">NVL({auth_token}, 0)</textarea>
      <textarea>plain text only</textarea>
      <pre><code>ROUND({quantity})</code></pre>
      <textarea name="duplicate">CASE WHEN {amount} > 0 THEN 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=79&amp;token=secret' ELSE 'x' END</textarea>
    `;
    const report = buildFormulaDocumentationReport(document, SEARCH_URL, SEARCH_URL);

    expect(report.references.map((reference) => reference.fields)).toEqual([
      ['amount'],
      ['quantity'],
      ['amount'],
    ]);
    expect(report.references[0].text).not.toContain('token=secret');
    expect(report.references[0].text).toContain('id=79');
    expect(report.capture.hiddenOwnedOrNestedExcluded).toBe(3);
    expect(report.capture.sensitiveCandidatesExcluded).toBe(2);
    expect(report.capture.invalidCandidatesExcluded).toBe(1);
  });

  it('bounds candidates, references, source length, and labels with explicit completeness', () => {
    document.body.innerHTML = Array.from({ length: FORMULA_CANDIDATE_LIMIT + 1 }, (_, index) =>
      `<textarea aria-label="${'L'.repeat(FORMULA_LABEL_LIMIT + 25)}">NVL({field_${index}}, 0)</textarea>`,
    ).join('');
    const oversized = document.createElement('textarea');
    oversized.value = `NVL({amount}, '${'x'.repeat(FORMULA_TEXT_LIMIT)}')`;
    document.body.prepend(oversized);
    const report = buildFormulaDocumentationReport(document, SEARCH_URL, SEARCH_URL);

    expect(report.capture.candidatesTotal).toBe(FORMULA_CANDIDATE_LIMIT + 2);
    expect(report.capture.candidatesExamined).toBe(FORMULA_CANDIDATE_LIMIT);
    expect(report.references).toHaveLength(FORMULA_REFERENCE_LIMIT);
    expect(report.references[0].label.length).toBeLessThanOrEqual(FORMULA_LABEL_LIMIT);
    expect(report.capture.truncated).toBe(true);
  });

  it('offers only visible non-sensitive bounded field suggestions and supported function snippets', () => {
    document.body.innerHTML = Array.from({ length: FORMULA_AUTOCOMPLETE_RESULT_LIMIT + 10 }, (_, index) => `
      <label id="formula_field_${index}_fs_lbl" for="formula_field_${index}">Formula Field ${index}</label>
      <input id="formula_field_${index}" value="Value ${index}">
    `).join('') + `
      <label id="secret_token_fs_lbl" for="secret_token">Secret Token</label><input id="secret_token">
      <div hidden><label id="hidden_formula_fs_lbl" for="hidden_formula">Hidden Formula</label><input id="hidden_formula"></div>
    `;

    const matches = buildFormulaAutocompleteSuggestions('formula', document, 999);
    expect(matches).toHaveLength(FORMULA_AUTOCOMPLETE_RESULT_LIMIT);
    expect(matches.every((suggestion) => suggestion.kind === 'field')).toBe(true);
    expect(buildFormulaAutocompleteSuggestions('nvl', document)).toContainEqual(
      expect.objectContaining({ insertText: 'NVL()', kind: 'function' }),
    );
    expect(buildFormulaAutocompleteSuggestions('secret', document)).toEqual([]);
    expect(buildFormulaAutocompleteSuggestions('hidden', document)).toEqual([]);
  });

  it('remembers the user-focused Formula draft and never targets a sensitive field', () => {
    document.body.innerHTML = `
      <textarea id="formula_primary" name="formula_primary">NVL({amount}, 0)</textarea>
      <textarea id="formula_secondary" name="formula_secondary">NVL({entity}, 0)</textarea>
      <textarea id="formula_secret" name="formula_secret">NVL({token}, 0)</textarea>
    `;
    const primary = document.getElementById('formula_primary') as HTMLTextAreaElement;
    const secondary = document.getElementById('formula_secondary') as HTMLTextAreaElement;
    primary.focus();
    rememberActiveFormulaDraft({ target: primary } as unknown as FocusEvent);
    // The helper captures the actual page focus event in production; assert the
    // persisted target remains a Formula draft when focus later leaves it.
    expect(getActiveFormulaDraft(document)).toBe(primary);
    secondary.focus();
    Object.defineProperty(document, 'activeElement', { configurable: true, value: document.body });
    expect(getActiveFormulaDraft(document)).toBe(primary);
  });

  it('normalizes only bounded local Formula Library entries', () => {
    expect(normalizeFormulaLibraryEntry({
      id: 'formula:case-when', name: 'Case when', text: 'CASE WHEN {amount} > 0 THEN 1 ELSE 0 END',
    })).toEqual(expect.objectContaining({ id: 'formula:case-when', name: 'Case when' }));
    expect(normalizeFormulaLibraryEntry({ id: '<invalid>', name: 'Unsafe', text: 'NVL({amount}, 0)' })).toBeUndefined();
    expect(normalizeFormulaLibraryEntry({ id: 'formula:long', name: 'x'.repeat(121), text: 'NVL({amount}, 0)' })).toBeUndefined();
    expect(normalizeFormulaLibraryEntry({ id: 'formula:long', name: 'Long', text: 'x'.repeat(20_001) })).toBeUndefined();
  });

  it('serializes completeness-aware sanitized Markdown and renders malicious labels inertly', () => {
    window.location.href = SEARCH_URL;
    document.body.innerHTML = `
      <label id="formulatext_fs_lbl" for="formulatext">&lt;img src=x onerror=alert(1)&gt; | Formula</label>
      <textarea id="formulatext">NVL({amount}, 0)</textarea>
    `;
    const report = buildFormulaDocumentationReport(document, SEARCH_URL, SEARCH_URL);
    const markdown = serializeFormulaReferencesMarkdown(report);
    expect(markdown).toContain(`Source: ${SEARCH_URL}`);
    expect(markdown).toContain('Candidates examined: 1 of 1');
    expect(markdown).toContain('\\| Formula');

    const container = document.createElement('div');
    document.body.append(container);
    renderFormulaHelperDocumenterPanel(container, { url: SEARCH_URL });
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('acknowledges refresh immediately, prevents duplicates, and never changes formula values or the page URL', () => {
    vi.useFakeTimers();
    window.location.href = SEARCH_URL;
    const formula = installFormula();
    const initialValue = formula.value;
    const initialUrl = window.location.href;
    const container = document.createElement('div');
    document.body.append(container);
    const helpers = panelHelpers();
    renderFormulaHelperDocumenterPanel(container, { url: SEARCH_URL }, helpers);
    const refresh = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Refresh visible formulas')!;
    refresh.click();
    refresh.click();
    expect(refresh.disabled).toBe(true);
    expect(refresh.textContent).toBe('Refreshing...');
    expect(container.querySelector('[role="status"]')?.getAttribute('aria-busy')).toBe('true');
    vi.runAllTimers();
    expect(container.textContent).toContain('Refresh complete: 1 visible formula reference(s).');
    expect(formula.value).toBe(initialValue);
    expect(window.location.href).toBe(initialUrl);
    expect(helpers.setBusy.mock.calls.filter(([busy]) => busy)).toHaveLength(1);
  });

  it('provides accessible duplicate-safe copy, blocks stale evidence, and disposes pending work', async () => {
    window.location.href = SEARCH_URL;
    const formula = installFormula();
    let resolveCopy!: () => void;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { resolveCopy = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const scope = new LifecycleScope();
    const container = document.createElement('div');
    document.body.append(container);
    const helpers = panelHelpers();
    renderFormulaHelperDocumenterPanel(container, { url: SEARCH_URL, scope }, helpers);

    const markdown = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Copy Markdown')!;
    const json = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Copy report JSON')!;
    markdown.click();
    json.click();
    expect(markdown.textContent).toBe('Copying...');
    expect(json.disabled).toBe(true);
    expect(writeText).toHaveBeenCalledTimes(1);
    resolveCopy();
    await vi.waitFor(() => expect(container.textContent).toContain('Markdown copied'));

    formula.value = 'ROUND({amount})';
    json.click();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Visible formula evidence changed');

    formula.value = 'NVL({amount}, 0)';
    const refresh = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Refresh visible formulas')!;
    vi.useFakeTimers();
    refresh.click();
    await scope.dispose();
    vi.runAllTimers();
    expect(container.childElementCount).toBe(0);
  });
});
