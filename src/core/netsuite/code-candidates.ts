import { parseJsonSafely, stringifyJsonPretty, type JsonTreeValue } from '../ui-kit/json-tree';

export type CodeBlockKind = 'csv' | 'freemarker' | 'json' | 'plaintext' | 'sql' | 'suitescript' | 'tsv' | 'xml';
export type CodeBlockSource = 'body' | 'code' | 'debugging' | 'input' | 'pre' | 'table-cell' | 'textarea';

export interface DelimitedPreview {
  delimiter: ',' | '\t';
  headers: string[];
  rows: string[][];
}

export interface CodeBlockCandidate {
  element?: HTMLElement;
  formatted: string;
  id: string;
  kind: CodeBlockKind;
  label: string;
  lineCount: number;
  path: string;
  preview?: DelimitedPreview;
  rootType?: 'array' | 'object' | 'primitive';
  size: number;
  source: CodeBlockSource;
  text: string;
}

export type SerializableCodeBlockCandidate = Omit<CodeBlockCandidate, 'element'>;

const MAX_CANDIDATE_CHARS = 200_000;
const MIN_CANDIDATE_CHARS = 2;

function cleanText(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\r\n/g, '\n');
}

function compactText(value: string | null | undefined): string {
  return cleanText(value).replace(/\s+/g, ' ');
}

function isHidden(element: HTMLElement): boolean {
  if (element.hidden || element.getAttribute('aria-hidden') === 'true') return true;
  const style = element.getAttribute('style')?.toLowerCase() ?? '';
  if (/\bdisplay\s*:\s*none\b/.test(style) || /\bvisibility\s*:\s*hidden\b/.test(style)) return true;
  return Boolean(element.closest('[hidden], [aria-hidden="true"]'));
}

function elementText(element: HTMLElement): string {
  if (element instanceof HTMLTextAreaElement) return element.value;
  if (element instanceof HTMLInputElement) return element.value;
  return cleanText(element.textContent);
}

function candidateSource(element: HTMLElement): CodeBlockSource {
  if (element instanceof HTMLTextAreaElement) return 'textarea';
  if (element instanceof HTMLInputElement) return 'input';
  if (element.classList.contains('debuggingText')) return 'debugging';
  if (element.tagName === 'PRE') return 'pre';
  if (element.tagName === 'CODE') return 'code';
  if (element.tagName === 'TD' || element.tagName === 'TH') return 'table-cell';
  return 'body';
}

function isSafeInput(element: HTMLElement): boolean {
  if (!(element instanceof HTMLInputElement)) return true;
  const type = (element.getAttribute('type') ?? 'text').toLowerCase();
  return ['text', 'search', 'url', ''].includes(type);
}

function labelForElement(element: HTMLElement, fallback: string): string {
  const aria = element.getAttribute('aria-label') ?? element.getAttribute('title');
  if (aria?.trim()) return aria.trim();

  const labelledBy = element.getAttribute('aria-labelledby');
  const labelledByText = labelledBy
    ?.split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent?.trim())
    .filter(Boolean)
    .join(' ');
  if (labelledByText) return labelledByText;

  const wrapper = element.closest<HTMLElement>('.uir-field-wrapper, tr, td, th, [data-label], [data-nsps-label]');
  const explicit = wrapper?.getAttribute('data-label') ?? wrapper?.getAttribute('data-nsps-label');
  if (explicit?.trim()) return explicit.trim();

  const label = wrapper?.querySelector<HTMLElement>('label, .uir-label, [id$="_fs_lbl"]');
  const labelText = compactText(label?.textContent);
  return labelText || fallback;
}

function elementPath(element: HTMLElement): string {
  if (element.id) return `#${element.id}`;
  const name = element.getAttribute('name');
  if (name) return `${element.tagName.toLowerCase()}[name="${name}"]`;
  return element.tagName.toLowerCase();
}

function rootType(value: JsonTreeValue): CodeBlockCandidate['rootType'] {
  if (Array.isArray(value)) return 'array';
  if (value !== null && typeof value === 'object') return 'object';
  return 'primitive';
}

function parseXmlSafely(rawText: string): string | undefined {
  const text = rawText.trim();
  if (!text.startsWith('<') || !text.endsWith('>')) return undefined;

  const parsed = new DOMParser().parseFromString(text, 'application/xml');
  if (parsed.querySelector('parsererror')) return undefined;

  const serialized = new XMLSerializer().serializeToString(parsed);
  const lines = serialized.replace(/>\s*</g, '>\n<').split('\n');
  let depth = 0;
  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (/^<\//.test(trimmed)) depth = Math.max(0, depth - 1);
      const output = `${'  '.repeat(depth)}${trimmed}`;
      if (/^<[^!?/][^>]*[^/]>\s*$/.test(trimmed) && !/^<[^>]+>[^<]+<\/[^>]+>$/.test(trimmed)) depth += 1;
      return output;
    })
    .join('\n');
}

function parseDelimitedLine(line: string, delimiter: ',' | '\t'): string[] {
  if (delimiter === '\t') return line.split('\t').map((cell) => cell.trim());

  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (char === '"' && quoted && next === '"') {
      current += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      cells.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseDelimitedText(text: string): DelimitedPreview | undefined {
  const lines = cleanText(text).split('\n').map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return undefined;

  for (const delimiter of ['\t', ','] as const) {
    const parsed = lines.map((line) => parseDelimitedLine(line, delimiter));
    const columnCount = parsed[0]?.length ?? 0;
    if (columnCount < 2) continue;
    if (parsed.slice(1).filter((row) => row.length === columnCount).length < Math.max(1, parsed.length - 2)) continue;
    return {
      delimiter,
      headers: parsed[0],
      rows: parsed.slice(1),
    };
  }

  return undefined;
}

function formatDelimited(preview: DelimitedPreview, maxRows = 20): string {
  const widths = preview.headers.map((header, index) =>
    Math.min(
      48,
      Math.max(header.length, ...preview.rows.slice(0, maxRows).map((row) => (row[index] ?? '').length)),
    ),
  );
  const formatRow = (row: string[]) => row.map((cell, index) => (cell ?? '').padEnd(widths[index] ?? 0)).join(' | ');
  return [
    formatRow(preview.headers),
    widths.map((width) => '-'.repeat(Math.max(3, width))).join('-|-'),
    ...preview.rows.slice(0, maxRows).map(formatRow),
  ].join('\n');
}

export function classifyCodeText(rawText: string): Pick<
  CodeBlockCandidate,
  'formatted' | 'kind' | 'preview' | 'rootType'
> | undefined {
  const text = cleanText(rawText);
  if (text.length < MIN_CANDIDATE_CHARS || text.length > MAX_CANDIDATE_CHARS) return undefined;

  if (/^[\[{]/.test(text)) {
    const parsed = parseJsonSafely(text);
    if (parsed.ok) {
      return {
        formatted: stringifyJsonPretty(parsed.data),
        kind: 'json',
        rootType: rootType(parsed.data),
      };
    }
  }

  const xml = parseXmlSafely(text);
  if (xml) return { formatted: xml, kind: 'xml' };

  const delimited = parseDelimitedText(text);
  if (delimited) {
    return {
      formatted: formatDelimited(delimited),
      kind: delimited.delimiter === '\t' ? 'tsv' : 'csv',
      preview: delimited,
    };
  }

  if (/^\s*(?:select|with)\b[\s\S]*\b(?:from|join|where|group\s+by|order\s+by)\b/i.test(text)) {
    return { formatted: text, kind: 'sql' };
  }

  if (/@NApiVersion\b|(?:define|require)\s*\(\s*\[|['"]N\/[a-z]/i.test(text)) {
    return { formatted: text, kind: 'suitescript' };
  }

  if (/<#(?:list|if|assign|macro)\b|\$\{[^}]+\}/.test(text)) {
    return { formatted: text, kind: 'freemarker' };
  }

  if (/[\n;{}<>]/.test(text) && text.length >= 24) return { formatted: text, kind: 'plaintext' };
  return undefined;
}

function candidateFromElement(element: HTMLElement, index: number): CodeBlockCandidate | undefined {
  if (isHidden(element) || !isSafeInput(element)) return undefined;
  if (element.closest('[data-nsp-code-field-viewer], [data-nsp-json-pretty-viewer="1"], [data-nsp-script-notes-json="1"], [data-nsp-script-notes], [data-nsp-json-tree], .nsp-script-notes-console, .nsp-script-notes-container')) return undefined;
  if (element.closest('table[id*="scriptnote"], table[id*="executionlog"]')) return undefined;
  if (element.closest('.cm-editor, .cm-scroller, .cm-content, .CodeMirror, [data-widget="Code"]')) return undefined;
  if (element.parentElement?.querySelector('.cm-editor, .cm-scroller, .cm-content, .CodeMirror, [data-widget="Code"]')) return undefined;
  const text = cleanText(elementText(element));
  const classification = classifyCodeText(text);
  if (!classification) return undefined;
  const source = candidateSource(element);
  if (classification.kind === 'plaintext' && (source === 'input' || source === 'table-cell')) return undefined;

  const id = element.getAttribute('data-field-name') ?? element.getAttribute('name') ?? element.id ?? `code-block-${index + 1}`;
  return {
    ...classification,
    element,
    id,
    label: labelForElement(element, id),
    lineCount: text.split('\n').length,
    path: elementPath(element),
    size: text.length,
    source,
    text,
  };
}

function rawBodyCandidate(root: ParentNode): CodeBlockCandidate | undefined {
  if (!(root instanceof Document)) return undefined;
  const body = root.body;
  if (!body || body.querySelector('form, table, input, textarea, button, nav, header, footer')) return undefined;
  if (body.querySelector('pre, code, .debuggingText')) return undefined;
  const childElements = Array.from(body.children).filter((child) => child instanceof HTMLElement);
  if (childElements.length > 2) return undefined;
  const text = cleanText(body.textContent);
  const classification = classifyCodeText(text);
  if (!classification) return undefined;
  return {
    ...classification,
    element: body,
    id: 'raw-response-body',
    label: 'Raw response body',
    lineCount: text.split('\n').length,
    path: 'body',
    size: text.length,
    source: 'body',
    text,
  };
}

export function collectCodeBlockCandidates(root: ParentNode = document): CodeBlockCandidate[] {
  const selectors = [
    'textarea',
    'input[type="text"]',
    'input[type="search"]',
    'input[type="url"]',
    'input:not([type])',
    'pre',
    'code',
    '.debuggingText',
    'td',
    'th',
  ].join(',');
  const seen = new Set<HTMLElement>();
  const candidates: CodeBlockCandidate[] = [];

  const body = rawBodyCandidate(root);
  if (body) candidates.push(body);

  for (const element of Array.from(root.querySelectorAll<HTMLElement>(selectors))) {
    if (seen.has(element)) continue;
    seen.add(element);
    const candidate = candidateFromElement(element, candidates.length);
    if (candidate) candidates.push(candidate);
  }

  return candidates.sort((a, b) => `${a.kind}:${a.label}`.localeCompare(`${b.kind}:${b.label}`));
}

export function toSerializableCodeCandidate(candidate: CodeBlockCandidate): SerializableCodeBlockCandidate {
  const { element: _element, ...serializable } = candidate;
  return serializable;
}

function escapeMarkdown(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function serializeCodeCandidatesToMarkdown(candidates: readonly CodeBlockCandidate[]): string {
  if (!candidates.length) return '# Code Field Viewer\n\nNo visible code-like fields were detected.';
  return [
    '# Code Field Viewer',
    '',
    '| Label | Kind | Source | Lines | Size |',
    '| --- | --- | --- | ---: | ---: |',
    ...candidates.map((candidate) =>
      `| ${escapeMarkdown(candidate.label)} | ${candidate.kind} | ${candidate.source} | ${candidate.lineCount} | ${candidate.size} |`,
    ),
    '',
    ...candidates.map((candidate) =>
      [`## ${candidate.label}`, '', '```', candidate.formatted.slice(0, 20_000), '```'].join('\n'),
    ),
  ].join('\n');
}

export function serializeCodeCandidatesToText(candidates: readonly CodeBlockCandidate[]): string {
  return candidates
    .map((candidate) => [`${candidate.label} (${candidate.kind}, ${candidate.source})`, candidate.formatted].join('\n'))
    .join('\n\n---\n\n');
}
