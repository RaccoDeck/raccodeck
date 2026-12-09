import {
  classifyCodeText,
  collectCodeBlockCandidates,
  parseDelimitedText,
  type CodeBlockKind,
  type DelimitedPreview,
} from './code-candidates';
import { parseJsonSafely, stringifyJsonPretty, type JsonTreeValue } from '../ui-kit/json-tree';

export interface ResponsePreview {
  decodedText?: string;
  encoding?: 'base64';
  formatted: string;
  jsonLines?: JsonTreeValue[];
  jsonValue?: JsonTreeValue;
  kind: Exclude<CodeBlockKind, 'freemarker' | 'plaintext' | 'sql' | 'suitescript'> | 'jsonl' | 'text';
  preview?: DelimitedPreview;
  text: string;
  valid: boolean;
}

function cleanText(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\r\n/g, '\n');
}

function getElementText(target: HTMLElement): string {
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) return target.value;
  return target.textContent ?? '';
}

function normalizeJsonLine(value: JsonTreeValue): string {
  return JSON.stringify(value);
}

function parseJsonLines(text: string): JsonTreeValue[] | undefined {
  const lines = cleanText(text).split('\n').map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return undefined;

  const values: JsonTreeValue[] = [];
  for (const line of lines) {
    const parsed = parseJsonSafely(line);
    if (!parsed.ok) return undefined;
    values.push(parsed.data);
  }
  return values;
}

function decodeBase64Text(text: string): string | undefined {
  const compact = cleanText(text).replace(/\s+/g, '');
  if (compact.length < 12 || compact.length % 4 === 1) return undefined;
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(compact)) return undefined;

  const normalized = compact.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  try {
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const cleaned = cleanText(decoded);
    return cleaned && cleaned !== text ? cleaned : undefined;
  } catch {
    return undefined;
  }
}

function buildResponsePreviewInternal(text: string, allowBase64: boolean): ResponsePreview {
  const raw = cleanText(text);
  const classification = classifyCodeText(raw);
  if (classification?.kind === 'json') {
    const parsed = parseJsonSafely(raw);
    return {
      formatted: classification.formatted,
      jsonValue: parsed.ok ? parsed.data : undefined,
      kind: 'json',
      text: raw,
      valid: true,
    };
  }

  if (classification?.kind === 'xml') {
    return {
      formatted: classification.formatted,
      kind: 'xml',
      text: raw,
      valid: true,
    };
  }

  const jsonLines = parseJsonLines(raw);
  if (jsonLines) {
    return {
      formatted: jsonLines.map(normalizeJsonLine).join('\n'),
      jsonLines,
      kind: 'jsonl',
      text: raw,
      valid: true,
    };
  }

  const scalarJson = parseJsonSafely(raw);
  if (scalarJson.ok) {
    return {
      formatted: stringifyJsonPretty(scalarJson.data),
      jsonValue: scalarJson.data,
      kind: 'json',
      text: raw,
      valid: true,
    };
  }

  if (classification?.kind === 'csv' || classification?.kind === 'tsv') {
    return {
      formatted: classification.formatted,
      kind: classification.kind,
      preview: classification.preview,
      text: raw,
      valid: true,
    };
  }

  const delimited = parseDelimitedText(raw);
  if (delimited) {
    return {
      formatted: raw,
      kind: delimited.delimiter === '\t' ? 'tsv' : 'csv',
      preview: delimited,
      text: raw,
      valid: true,
    };
  }

  if (allowBase64) {
    const decodedText = decodeBase64Text(raw);
    if (decodedText) {
      const decoded = buildResponsePreviewInternal(decodedText, false);
      if (decoded.valid && decoded.kind !== 'text') {
        return {
          ...decoded,
          decodedText,
          encoding: 'base64',
          text: raw,
        };
      }
    }
  }

  return {
    formatted: raw,
    kind: 'text',
    text: raw,
    valid: raw.length > 0,
  };
}

export function buildResponsePreview(text: string): ResponsePreview {
  return buildResponsePreviewInternal(text, true);
}

export function buildResponsePreviewFromElement(target: HTMLElement): ResponsePreview {
  return buildResponsePreview(getElementText(target));
}

function isHiddenRawTarget(element: HTMLElement): boolean {
  if (element.hidden || element.getAttribute('aria-hidden') === 'true') return true;
  const style = element.getAttribute('style')?.toLowerCase() ?? '';
  return (
    /\bdisplay\s*:\s*none\b/.test(style) ||
    /\bvisibility\s*:\s*hidden\b/.test(style) ||
    Boolean(element.closest('[hidden], [aria-hidden="true"]'))
  );
}

function isRawBodyTarget(root: ParentNode): root is Document {
  if (!(root instanceof Document)) return false;
  const body = root.body;
  if (!body || body.querySelector('form, table, input, textarea, button, nav, header, footer')) return false;
  if (body.querySelector('pre, code, .debuggingText')) return false;
  return Array.from(body.children).filter((child) => child instanceof HTMLElement).length <= 2;
}

export function findResponsePreviewTargets(root: ParentNode = document): HTMLElement[] {
  const candidates = collectCodeBlockCandidates(root).filter((candidate) =>
    ['body', 'debugging', 'pre', 'code'].includes(candidate.source),
  );
  const targets = new Set(candidates.map((candidate) => candidate.element).filter((element): element is HTMLElement => Boolean(element)));

  const rawTargets = [
    ...Array.from(root.querySelectorAll<HTMLElement>('pre, code, .debuggingText')),
    ...(isRawBodyTarget(root) ? [root.body] : []),
  ];
  for (const target of rawTargets) {
    if (targets.has(target)) continue;
    if (
      isHiddenRawTarget(target) ||
      target.closest('[data-nsp-json-pretty-viewer="1"]') ||
      target.closest('[data-nsp-script-notes-json="1"], [data-nsp-script-notes], [data-nsp-json-tree], .nsp-script-notes-console, .nsp-script-notes-container') ||
      target.closest('table[id*="scriptnote"], table[id*="executionlog"]')
    ) continue;
    const preview = buildResponsePreviewFromElement(target);
    if (preview.valid && preview.kind !== 'text') targets.add(target);
  }

  return Array.from(targets);
}
