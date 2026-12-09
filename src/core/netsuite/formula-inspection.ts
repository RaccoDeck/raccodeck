import { getOwnerDocument as getDocument } from '../dom/document';
import { fingerprintText as hashText } from '../security/hash';
import { isComputedVisible } from '../dom/visible';
import { normalizeTextLimited } from '../utils/text';
import { withoutUrlHash as normalizeTargetUrl } from '../utils/url';
import { resolveSameOriginNetSuiteHttpsUrl } from './hosts';
import { sanitizeNetSuiteUrl } from './url-sanitization';

// Stateless, read-only visible Formula evidence. UI ownership, active drafts,
// storage and audited insertion belong to their feature runtime, not this reader.
export const FORMULA_CANDIDATE_LIMIT = 1_000;
export const FORMULA_REFERENCE_LIMIT = 100;
export const FORMULA_TEXT_LIMIT = 20_000;
export const FORMULA_TOTAL_TEXT_LIMIT = 250_000;
export const FORMULA_FIELD_REFERENCE_LIMIT = 500;
export const FORMULA_LABEL_LIMIT = 300;

const FORMULA_CANDIDATE_SELECTOR = [
  'textarea',
  'input[type="text"]',
  'input:not([type])',
  'pre',
  'code',
  'td',
  '[data-formula-expression]',
].join(',');

export const FORMULA_OWNED_SELECTOR = [
  '[data-nsp-formula-helper-documenter]',
  '#nsp-command-center',
  '[data-nsp-command-center]',
  '[data-nsp-command-center-host]',
  '[data-nsp-workbench]',
  '[data-nsp-workbench-host]',
  '[data-nsp-overlay-portal]',
  '[id^="nsp-"]',
].join(', ');

export const FORMULA_SENSITIVE_FIELD_PATTERN = /(?:password|passwd|pwd|secret|token|credential|authorization|auth[_ -]?code|csrf|signature|private[_ -]?key|certificate|cookie|session)/i;
export const FORMULA_FUNCTIONS = [
  'ABS',
  'BUILTIN',
  'CASE',
  'COALESCE',
  'CONCAT',
  'DECODE',
  'NVL',
  'REGEXP_REPLACE',
  'ROUND',
  'TO_CHAR',
  'TO_DATE',
  'TO_NUMBER',
  'TRUNC',
] as const;

export interface FormulaReference {
  fields: string[];
  fieldsObserved: number;
  fieldsTruncated: boolean;
  functions: string[];
  label: string;
  sourceSignature: string;
  text: string;
}

export interface FormulaCapture {
  candidatesExamined: number;
  candidatesTotal: number;
  duplicateCandidatesExcluded: number;
  hiddenOwnedOrNestedExcluded: number;
  invalidCandidatesExcluded: number;
  referencesCaptured: number;
  sensitiveCandidatesExcluded: number;
  sourceCharactersCaptured: number;
  truncated: boolean;
}

export interface FormulaTargetQualification {
  allowed: boolean;
  reason?: string;
  url: string;
}

export interface FormulaDocumentationReport {
  capture: FormulaCapture;
  qualification: FormulaTargetQualification;
  references: FormulaReference[];
  sourceSignature: string;
  url: string;
}

export const normalizeFormulaText = (value: string | null | undefined, limit = FORMULA_TEXT_LIMIT): string => normalizeTextLimited(value, limit);

function isBlockedFormulaHelperDocument(root: ParentNode): boolean {
  const ownerDocument = getDocument(root);
  if (/^(?:notice|netsuite login)$/i.test(ownerDocument.title.trim()) || ownerDocument.querySelector('input[type="password"]')) {
    return true;
  }
  const text = normalizeFormulaText(ownerDocument.body?.innerText || ownerDocument.body?.textContent, 40_000).toLowerCase();
  return /page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(text);
}

export function qualifyFormulaHelperTarget(
  expectedUrl: string,
  root: ParentNode = document,
  liveUrl = location.href,
): FormulaTargetQualification {
  const target = resolveSameOriginNetSuiteHttpsUrl(expectedUrl, expectedUrl);
  const safeUrl = target ? sanitizeNetSuiteUrl(target.href) : '';
  if (!target || !/^\/app\//i.test(target.pathname) || !/\.nl$/i.test(target.pathname)) {
    return {
      allowed: false,
      reason: 'Formula Helper requires an HTTPS NetSuite application page.',
      url: safeUrl,
    };
  }
  const liveTarget = resolveSameOriginNetSuiteHttpsUrl(liveUrl, expectedUrl);
  if (!liveTarget || normalizeTargetUrl(liveTarget) !== normalizeTargetUrl(target)) {
    return {
      allowed: false,
      reason: 'Formula Helper target changed before analysis started.',
      url: safeUrl,
    };
  }
  if (isBlockedFormulaHelperDocument(root)) {
    return {
      allowed: false,
      reason: 'Formula Helper is unavailable on login, Notice, permission, error, or expired-session pages.',
      url: safeUrl,
    };
  }
  return { allowed: true, url: safeUrl };
}

export const isVisibleFormulaElement = (element: HTMLElement): boolean => isComputedVisible(element, FORMULA_OWNED_SELECTOR);

function readValue(element: HTMLElement): string {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) return element.value;
  return element.getAttribute('data-formula-expression') ?? element.textContent ?? '';
}

function fieldIdFor(element: HTMLElement): string {
  return normalizeFormulaText(
    element.getAttribute('data-field-name') ??
      element.getAttribute('name') ??
      element.id ??
      'formula',
    FORMULA_LABEL_LIMIT,
  ).toLowerCase();
}

function labelFor(element: HTMLElement, index: number): string {
  const ownerDocument = element.ownerDocument;
  const labelledBy = element.getAttribute('aria-labelledby')
    ?.split(/\s+/)
    .slice(0, 20)
    .map((id) => ownerDocument.getElementById(id)?.textContent)
    .filter(Boolean)
    .join(' ');
  const explicitLabel = element.id
    ? ownerDocument.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(element.id)}"]`)?.textContent
    : undefined;
  const wrapper = element.closest<HTMLElement>('.uir-field-wrapper, [data-nsps-label], tr, td');
  const label =
    labelledBy ||
    explicitLabel ||
    wrapper?.getAttribute('data-nsps-label') ||
    wrapper?.getAttribute('data-label') ||
    wrapper?.querySelector<HTMLElement>('[id$="_fs_lbl"], th, .uir-label')?.textContent ||
    element.getAttribute('name') ||
    element.id;
  return normalizeFormulaText(label, FORMULA_LABEL_LIMIT) || `formula-${index + 1}`;
}

function sanitizeFormulaText(value: string): string {
  return normalizeFormulaText(value.replace(/https?:\/\/[^\s<>"']+/gi, (candidate) => {
    const trailing = candidate.match(/[),.;:!?]+$/)?.[0] ?? '';
    const url = trailing ? candidate.slice(0, -trailing.length) : candidate;
    return `${sanitizeNetSuiteUrl(url)}${trailing}`;
  }));
}

function collectFormulaFields(text: string): { fields: string[]; observed: number } {
  const seen = new Set<string>();
  for (const match of text.slice(0, FORMULA_TEXT_LIMIT).matchAll(/\{([a-z0-9_.]+)\}/gi)) {
    seen.add(match[1].toLowerCase());
  }
  return { fields: [...seen].sort().slice(0, FORMULA_FIELD_REFERENCE_LIMIT), observed: seen.size };
}

export function extractFormulaFields(text: string): string[] {
  return collectFormulaFields(text).fields;
}

export function extractFormulaFunctions(text: string): string[] {
  const upper = text.slice(0, FORMULA_TEXT_LIMIT).toUpperCase();
  return FORMULA_FUNCTIONS.filter((name) => {
    if (name === 'CASE') return /\bCASE\s+WHEN\b/.test(upper);
    if (name === 'BUILTIN') return /\bBUILTIN\s*[.(]/.test(upper);
    return new RegExp(`\\b${name}\\s*\\(`).test(upper);
  });
}

function looksLikeFormula(text: string): boolean {
  return extractFormulaFields(text).length > 0 || extractFormulaFunctions(text).length > 0 || /\b(?:THEN|ELSE|END)\b/i.test(text);
}

function emptyCapture(): FormulaCapture {
  return {
    candidatesExamined: 0,
    candidatesTotal: 0,
    duplicateCandidatesExcluded: 0,
    hiddenOwnedOrNestedExcluded: 0,
    invalidCandidatesExcluded: 0,
    referencesCaptured: 0,
    sensitiveCandidatesExcluded: 0,
    sourceCharactersCaptured: 0,
    truncated: false,
  };
}

export function buildFormulaDocumentationReport(
  root: ParentNode = document,
  expectedUrl = location.href,
  liveUrl = expectedUrl,
): FormulaDocumentationReport {
  const qualification = qualifyFormulaHelperTarget(expectedUrl, root, liveUrl);
  const capture = emptyCapture();
  if (!qualification.allowed) {
    return {
      capture,
      qualification,
      references: [],
      sourceSignature: hashText(`${qualification.url}\nunsupported`),
      url: qualification.url,
    };
  }

  const candidates = Array.from(root.querySelectorAll<HTMLElement>(FORMULA_CANDIDATE_SELECTOR));
  capture.candidatesTotal = candidates.length;
  capture.candidatesExamined = Math.min(candidates.length, FORMULA_CANDIDATE_LIMIT);
  capture.truncated = candidates.length > FORMULA_CANDIDATE_LIMIT;
  const references: FormulaReference[] = [];
  const seen = new Set<string>();

  for (const element of candidates.slice(0, FORMULA_CANDIDATE_LIMIT)) {
    if (
      !isVisibleFormulaElement(element) ||
      Boolean(element.querySelector(FORMULA_CANDIDATE_SELECTOR))
    ) {
      capture.hiddenOwnedOrNestedExcluded += 1;
      continue;
    }
    const raw = readValue(element).trim();
    if (!raw || raw.length > FORMULA_TEXT_LIMIT) {
      capture.invalidCandidatesExcluded += 1;
      if (raw.length > FORMULA_TEXT_LIMIT) capture.truncated = true;
      continue;
    }
    if (capture.sourceCharactersCaptured + raw.length > FORMULA_TOTAL_TEXT_LIMIT) {
      capture.truncated = true;
      break;
    }
    if (!looksLikeFormula(raw)) {
      capture.invalidCandidatesExcluded += 1;
      continue;
    }
    const fields = collectFormulaFields(raw);
    const label = labelFor(element, references.length);
    const fieldId = fieldIdFor(element);
    if (
      FORMULA_SENSITIVE_FIELD_PATTERN.test(`${fieldId} ${label}`) ||
      fields.fields.some((field) => FORMULA_SENSITIVE_FIELD_PATTERN.test(field))
    ) {
      capture.sensitiveCandidatesExcluded += 1;
      continue;
    }
    const text = sanitizeFormulaText(raw);
    const signature = hashText(`${fieldId}\n${label}\n${text}`);
    if (seen.has(signature)) {
      capture.duplicateCandidatesExcluded += 1;
      continue;
    }
    seen.add(signature);
    capture.sourceCharactersCaptured += raw.length;
    if (references.length >= FORMULA_REFERENCE_LIMIT) {
      capture.truncated = true;
      continue;
    }
    references.push({
      fields: fields.fields,
      fieldsObserved: fields.observed,
      fieldsTruncated: fields.observed > fields.fields.length,
      functions: extractFormulaFunctions(raw),
      label,
      sourceSignature: signature,
      text,
    });
  }

  capture.referencesCaptured = references.length;
  return {
    capture,
    qualification,
    references,
    sourceSignature: hashText(`${qualification.url}\n${references.map((reference) => reference.sourceSignature).join('\n')}`),
    url: qualification.url,
  };
}

export function collectFormulaReferences(root: ParentNode = document): FormulaReference[] {
  const currentUrl = getDocument(root).defaultView?.location.href ?? location.href;
  return buildFormulaDocumentationReport(root, currentUrl, currentUrl).references;
}

function escapeFormulaMarkdownCell(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function serializeFormulaReferencesMarkdown(
  referencesOrReport: FormulaReference[] | FormulaDocumentationReport,
): string {
  const report = Array.isArray(referencesOrReport) ? undefined : referencesOrReport;
  const references = Array.isArray(referencesOrReport) ? referencesOrReport : referencesOrReport.references;
  return [
    '# NetSuite formula references',
    '',
    ...(report ? [
      `Source: ${report.url}`,
      `References captured: ${report.capture.referencesCaptured}`,
      `Candidates examined: ${report.capture.candidatesExamined} of ${report.capture.candidatesTotal}`,
      `Capture truncated: ${report.capture.truncated ? 'yes' : 'no'}`,
      '',
    ] : []),
    '| Label | Fields | Functions | Formula preview |',
    '| --- | --- | --- | --- |',
    ...references.map((reference) =>
      `| ${escapeFormulaMarkdownCell(reference.label)} | ${escapeFormulaMarkdownCell(reference.fields.join(', '))} | ${escapeFormulaMarkdownCell(reference.functions.join(', '))} | ${escapeFormulaMarkdownCell(reference.text.slice(0, 500))} |`,
    ),
  ].join('\n');
}
