// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  FORMULA_CANDIDATE_LIMIT,
  FORMULA_FIELD_REFERENCE_LIMIT,
  FORMULA_LABEL_LIMIT,
  FORMULA_REFERENCE_LIMIT,
  FORMULA_TEXT_LIMIT,
  FORMULA_TOTAL_TEXT_LIMIT,
  buildFormulaDocumentationReport,
  collectFormulaReferences,
  extractFormulaFields,
  extractFormulaFunctions,
  qualifyFormulaHelperTarget,
  serializeFormulaReferencesMarkdown,
  type FormulaDocumentationReport,
  type FormulaReference,
} from '../src/core/netsuite/formula-inspection';

const PAGE = 'https://1234567.app.netsuite.com/app/common/search/savedsearch.nl?id=42';

function appendFormula(text: string, name = 'formula_amount', label = 'Amount'): HTMLTextAreaElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'uir-field-wrapper'; wrapper.dataset.nspsLabel = label;
  const input = document.createElement('textarea'); input.name = name; input.value = text;
  wrapper.append(input); document.body.append(wrapper);
  return input;
}

// Independent arithmetic oracle for the documented compact FNV-1a format.
// It deliberately does not import the implementation's shared hash helper.
function expectedFingerprint(payload: string): string {
  let hash = 2166136261n;
  for (let index = 0; index < payload.length; index += 1) {
    hash = ((hash ^ BigInt(payload.charCodeAt(index))) * 16777619n) & 0xffffffffn;
  }
  return `${payload.length}:${hash.toString(16)}`;
}

beforeEach(() => {
  document.body.replaceChildren(); document.title = '';
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(PAGE);
});
afterEach(() => { document.body.replaceChildren(); document.title = ''; });

describe('shared Formula inspection qualification and capture', () => {
  it('keeps the existing literal safety limits', () => {
    expect({ candidates: FORMULA_CANDIDATE_LIMIT, references: FORMULA_REFERENCE_LIMIT,
      text: FORMULA_TEXT_LIMIT, total: FORMULA_TOTAL_TEXT_LIMIT,
      fields: FORMULA_FIELD_REFERENCE_LIMIT, label: FORMULA_LABEL_LIMIT })
      .toEqual({ candidates: 1000, references: 100, text: 20000, total: 250000, fields: 500, label: 300 });
  });

  it('qualifies the root owner document instead of a different global page', () => {
    const frame = document.createElement('iframe'); document.body.append(frame);
    const embedded = frame.contentDocument!;
    embedded.body.innerHTML = '<section><code>{entity}</code></section>';
    document.title = 'Notice'; embedded.title = 'Saved Search';
    expect(qualifyFormulaHelperTarget(PAGE, embedded.querySelector('section')!, PAGE))
      .toEqual({ allowed: true, url: PAGE });
    document.title = 'Saved Search'; embedded.title = 'Notice';
    expect(qualifyFormulaHelperTarget(PAGE, embedded, PAGE)).toEqual({
      allowed: false, url: PAGE,
      reason: 'Formula Helper is unavailable on login, Notice, permission, error, or expired-session pages.',
    });
  });

  it('derives collection URL and labels from an embedded root without reading global formulas', () => {
    appendFormula('{host_only}', 'formula_host', 'Host only');
    const frame = document.createElement('iframe'); document.body.append(frame);
    const embedded = frame.contentDocument!;
    Object.defineProperty(embedded.defaultView!, 'location', { configurable: true, value: new URL(PAGE) });
    embedded.body.innerHTML = '<label id="native_label">Embedded label</label><section><code name="formula_embedded" aria-labelledby="native_label">NVL({entity}, 0)</code></section>';
    document.title = 'Notice';
    const references = collectFormulaReferences(embedded.querySelector('section')!);
    expect(references).toHaveLength(1);
    expect(references[0]).toMatchObject({ label: 'Embedded label', fields: ['entity'], functions: ['NVL'], text: 'NVL({entity}, 0)' });
  });

  it('retains hash-insensitive qualification but rejects changed routes and non-NetSuite origins', () => {
    expect(qualifyFormulaHelperTarget(PAGE + '#first', document, PAGE + '#second')).toEqual({ allowed: true, url: PAGE });
    expect(qualifyFormulaHelperTarget(PAGE, document, PAGE.replace('id=42', 'id=43')).reason)
      .toBe('Formula Helper target changed before analysis started.');
    expect(qualifyFormulaHelperTarget('https://outside.example/app/search.nl', document, PAGE))
      .toEqual({ allowed: false, url: '', reason: 'Formula Helper requires an HTTPS NetSuite application page.' });
  });

  it('keeps an unsupported report distinct from a successful empty capture', () => {
    const empty = buildFormulaDocumentationReport(document, PAGE, PAGE);
    document.title = 'Notice';
    const blocked = buildFormulaDocumentationReport(document, PAGE, PAGE);
    expect(empty.qualification.allowed).toBe(true); expect(blocked.qualification.allowed).toBe(false);
    expect(empty.references).toEqual([]); expect(blocked.references).toEqual([]);
    expect(blocked.capture).toEqual({ candidatesExamined: 0, candidatesTotal: 0, duplicateCandidatesExcluded: 0,
      hiddenOwnedOrNestedExcluded: 0, invalidCandidatesExcluded: 0, referencesCaptured: 0,
      sensitiveCandidatesExcluded: 0, sourceCharactersCaptured: 0, truncated: false });
    expect(empty.sourceSignature).toBe(expectedFingerprint(PAGE + '\n'));
    expect(blocked.sourceSignature).toBe(expectedFingerprint(PAGE + '\nunsupported'));
  });

  it('preserves duplicate identity, normalized text and signature preimages', () => {
    const first = appendFormula('NVL({amount}, 0)');
    appendFormula('  NVL({amount}, 0)  ');
    appendFormula('NVL({amount}, 0)', 'formula_other', 'Amount');
    appendFormula('NVL({amount}, 0)', 'formula_amount', 'Different label');
    const report = buildFormulaDocumentationReport(document, PAGE, PAGE);
    expect(report.capture.duplicateCandidatesExcluded).toBe(1);
    expect(report.references).toHaveLength(3);
    const expected = [
      expectedFingerprint('formula_amount\nAmount\nNVL({amount}, 0)'),
      expectedFingerprint('formula_other\nAmount\nNVL({amount}, 0)'),
      expectedFingerprint('formula_amount\nDifferent label\nNVL({amount}, 0)'),
    ];
    expect(report.references.map(reference => reference.sourceSignature)).toEqual(expected);
    expect(report.sourceSignature).toBe(expectedFingerprint(PAGE + '\n' + expected.join('\n')));
    expect(report.capture.sourceCharactersCaptured).toBe(48);
    expect(first.value).toBe('NVL({amount}, 0)');
  });

  it('changes only the appropriate signatures when evidence or its source URL changes', () => {
    const input = appendFormula('{amount}');
    const first = buildFormulaDocumentationReport(document, PAGE, PAGE);
    const nextUrl = PAGE.replace('id=42', 'id=43');
    const relocated = buildFormulaDocumentationReport(document, nextUrl, nextUrl);
    expect(relocated.references[0].sourceSignature).toBe(first.references[0].sourceSignature);
    expect(relocated.sourceSignature).not.toBe(first.sourceSignature);
    input.value = '{entity}';
    const changed = buildFormulaDocumentationReport(document, PAGE, PAGE);
    expect(changed.references[0].sourceSignature).not.toBe(first.references[0].sourceSignature);
    expect(changed.sourceSignature).not.toBe(first.sourceSignature);
  });

  it('sanitizes formula URLs and source URLs without changing native input or dispatching events', () => {
    const raw = "{entity} || 'https://1234567.app.netsuite.com/app/common/search/savedsearch.nl?id=42&token=private#fragment'";
    const input = appendFormula(raw);
    let nativeEvents = 0; input.addEventListener('input', () => { nativeEvents += 1; }); input.addEventListener('change', () => { nativeEvents += 1; });
    const source = PAGE + '&password=private#tab';
    const before = document.body.innerHTML;
    const report = buildFormulaDocumentationReport(document, source, source);
    expect(report.url).toBe(PAGE);
    expect(report.references[0].text).toBe("{entity} || 'https://1234567.app.netsuite.com/app/common/search/savedsearch.nl?id=42'");
    expect(input.value).toBe(raw); expect(document.body.innerHTML).toBe(before); expect(nativeEvents).toBe(0);
    expect(JSON.stringify(report)).not.toContain('private');
  });

  it('retains exclusion counters for nested, hidden, owned, sensitive and ordinary text candidates', () => {
    document.body.innerHTML = '<pre><code>{amount}</code></pre><div hidden><code>{entity}</code></div>'
      + '<div data-nsp-workbench><code>{quantity}</code></div><textarea name="formula_password">{amount}</textarea>'
      + '<code>{token}</code><code>ordinary text</code>';
    const report = buildFormulaDocumentationReport(document, PAGE, PAGE);
    expect(report.capture).toEqual({ candidatesExamined: 7, candidatesTotal: 7, duplicateCandidatesExcluded: 0,
      hiddenOwnedOrNestedExcluded: 3, invalidCandidatesExcluded: 1, referencesCaptured: 1,
      sensitiveCandidatesExcluded: 2, sourceCharactersCaptured: 8, truncated: false });
    expect(report.references[0].fields).toEqual(['amount']);
  });

  it('retains the 500-field result ceiling while reporting all unique observed fields', () => {
    const fields = Array.from({ length: 501 }, (_, index) => `f${String(index).padStart(3, '0')}`);
    appendFormula(fields.map(field => `{${field}}`).join(' ') + ' {F001}');
    const report = buildFormulaDocumentationReport(document, PAGE, PAGE);
    expect(report.references[0].fields).toEqual(Array.from({ length: 500 }, (_, index) => `f${String(index).padStart(3, '0')}`));
    expect(report.references[0].fieldsObserved).toBe(501); expect(report.references[0].fieldsTruncated).toBe(true);
    // The legacy whole-capture flag is independent of the per-reference field flag.
    expect(report.capture.truncated).toBe(false);
    expect(extractFormulaFields('{entity.id} {AMOUNT} {amount} {not-valid}')).toEqual(['amount', 'entity.id']);
  });

  it('accepts exactly 20000 source characters and excludes an oversized candidate', () => {
    appendFormula('{amount}' + 'x'.repeat(19992), 'formula_exact');
    appendFormula('{entity}' + 'x'.repeat(19993), 'formula_excess');
    const report = buildFormulaDocumentationReport(document, PAGE, PAGE);
    expect(report.references).toHaveLength(1); expect(report.references[0].text).toHaveLength(20000);
    expect(report.capture).toMatchObject({ candidatesTotal: 2, candidatesExamined: 2, invalidCandidatesExcluded: 1,
      referencesCaptured: 1, sourceCharactersCaptured: 20000, truncated: true });
  });

  it('accepts exactly 250000 total source characters then stops without capturing the overflowing candidate', () => {
    for (let index = 0; index < 12; index += 1) appendFormula('{amount}' + 'x'.repeat(19992), `formula_${index}`);
    appendFormula('{amount}' + 'x'.repeat(9992), 'formula_boundary');
    appendFormula('{entity}', 'formula_after_boundary');
    const report = buildFormulaDocumentationReport(document, PAGE, PAGE);
    expect(report.references).toHaveLength(13);
    expect(report.references.at(-1)?.fields).toEqual(['amount']);
    expect(report.capture).toMatchObject({ candidatesTotal: 14, candidatesExamined: 14, referencesCaptured: 13,
      sourceCharactersCaptured: 250000, invalidCandidatesExcluded: 0, truncated: true });
  });

  it('preserves candidate and reference caps and the historical examined-source counter', () => {
    for (let index = 0; index < 1002; index += 1) appendFormula('{amount}', `formula_${index}`);
    const report = buildFormulaDocumentationReport(document, PAGE, PAGE);
    expect(report.references).toHaveLength(100);
    expect(report.capture).toEqual({ candidatesTotal: 1002, candidatesExamined: 1000,
      duplicateCandidatesExcluded: 0, hiddenOwnedOrNestedExcluded: 0, invalidCandidatesExcluded: 0,
      referencesCaptured: 100, sensitiveCandidatesExcluded: 0, sourceCharactersCaptured: 8000, truncated: true });
  });

  it('keeps function token recognition ordered and bounded by the source-text limit', () => {
    expect(extractFormulaFunctions('TRUNC(ABS({amount})) + NVL({quantity}, 0) + BUILTIN.DF({entity}) + CASE WHEN 1=1 THEN 1 END'))
      .toEqual(['ABS', 'BUILTIN', 'CASE', 'NVL', 'TRUNC']);
    expect(extractFormulaFunctions('CASE study; builtins; ABSOLUTE(1); notNVL(1)')).toEqual([]);
    expect(extractFormulaFunctions('x'.repeat(20000) + ' NVL({amount}, 0)')).toEqual([]);
    expect(extractFormulaFields('x'.repeat(20000) + ' {amount}')).toEqual([]);
  });
});

describe('shared Formula Markdown serialization', () => {
  const reference: FormulaReference = {
    label: 'A\\B|C\r\nD', fields: ['amount', 'entity.id'], functions: ['NVL', 'ROUND'],
    text: 'X\\Y|Z\r\nQ', sourceSignature: 'synthetic', fieldsObserved: 2, fieldsTruncated: false,
  };
  const table = [
    '| Label | Fields | Functions | Formula preview |',
    '| --- | --- | --- | --- |',
    String.raw`| A\\B\|C D | amount, entity.id | NVL, ROUND | X\\Y\|Z Q |`,
  ];

  it('preserves the array API, heading, Markdown escaping and no report-only preamble', () => {
    expect(serializeFormulaReferencesMarkdown([reference])).toBe(['# NetSuite formula references', '', ...table].join('\n'));
    expect(serializeFormulaReferencesMarkdown([])).toBe(['# NetSuite formula references', '', ...table.slice(0, 2)].join('\n'));
  });

  it('preserves the report API and exact completeness metadata ordering', () => {
    const report: FormulaDocumentationReport = {
      url: PAGE, sourceSignature: 'report-signature', references: [reference], qualification: { allowed: true, url: PAGE },
      capture: { candidatesExamined: 17, candidatesTotal: 23, duplicateCandidatesExcluded: 0, hiddenOwnedOrNestedExcluded: 0,
        invalidCandidatesExcluded: 0, referencesCaptured: 1, sensitiveCandidatesExcluded: 0, sourceCharactersCaptured: 8, truncated: true },
    };
    expect(serializeFormulaReferencesMarkdown(report)).toBe([
      '# NetSuite formula references', '', `Source: ${PAGE}`, 'References captured: 1',
      'Candidates examined: 17 of 23', 'Capture truncated: yes', '', ...table,
    ].join('\n'));
  });

  it('slices the preview at 500 source characters before escaping, without appending an ellipsis', () => {
    const text = 'a'.repeat(498) + '|\\' + 'DO_NOT_INCLUDE';
    const markdown = serializeFormulaReferencesMarkdown([{ ...reference, text }]);
    expect(markdown.split('\n').at(-1)).toBe(String.raw`| A\\B\|C D | amount, entity.id | NVL, ROUND | ` + 'a'.repeat(498) + String.raw`\|\\ |`);
    expect(markdown).not.toContain('DO_NOT_INCLUDE'); expect(markdown).not.toContain('…');
  });
});
