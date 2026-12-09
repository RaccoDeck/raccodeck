import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { isComputedVisible } from '../../core/dom/visible';
import { normalizeTextLimited } from '../../core/utils/text';
import { withoutUrlHash as normalizeTargetUrl } from '../../core/utils/url';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl, sanitizeUrlsInText as sanitizeString } from '../../core/netsuite/url-sanitization';
import type { JsonTreeValue } from '../../core/ui-kit/json-tree';
import { createStatusRegion } from '../../core/ui-kit/status-region';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { downloadTextFile } from '../../core/export/download';

export const SCRIPT_NOTES_CANDIDATE_LIMIT = 1_000;
export const SCRIPT_NOTES_FORMAT_LIMIT = 100;
export const SCRIPT_NOTES_TEXT_LIMIT = 12_000;
export const SCRIPT_NOTES_NODE_LIMIT = 2_000;
export const SCRIPT_NOTES_DEPTH_LIMIT = 20;
export const SCRIPT_NOTES_COPY_TIMEOUT_MS = 2_500;

const DETAIL_SELECTOR = '[data-nsp-script-notes-json="1"]';
const FORMATTED_ATTRIBUTE = 'data-nsp-script-note-formatted';
const STYLE_ID = 'nsp-script-notes-styles';

const CANDIDATE_SELECTOR = [
  '#scriptnote_splits tr:not(.uir-list-headerrow) td',
  'table[id*="scriptnote"] tr:not(.uir-list-headerrow):not(.uir-machine-headerrow) td',
  'table[id*="executionlog"] tr:not(.uir-list-headerrow):not(.uir-machine-headerrow) td',
  '[id*="scriptnote"] [role="gridcell"]',
  '[id*="executionlog"] [role="gridcell"]',
  'table.listtable tr:not(.uir-list-headerrow) td',
  'table.uir-list-table tr:not(.uir-list-headerrow) td',
  '.uir-list-row-cell',
  '.debuggingText',
  '[role="gridcell"]',
  '[role="cell"]',
  'pre',
  'code',
  'td',
].join(', ');

const OWNED_SELECTOR = [
  '#nsp-command-center',
  '[data-nsp-command-center]',
  '[data-nsp-command-center-host]',
  '[data-nsp-workbench]',
  '[data-nsp-workbench-host]',
  '[data-nsp-overlay-portal]',
  '[id^="nsp-"]',
].join(', ');

const LOG_CONTEXT_PATTERN = /(?:script\s*notes?|execution\s*logs?|debug(?:ging)?|details?|message|title|level)/i;
const SENSITIVE_KEY_PATTERN = /(?:password|passwd|pwd|secret|token|credential|authorization|auth[_ -]?code|csrf|signature|private[_ -]?key|certificate|cookie|session)/i;

const TRANSACTION_TYPES = new Set([
  'invoice', 'salesorder', 'purchaseorder', 'itemreceipt', 'itemfulfillment',
  'vendorbill', 'creditmemo', 'estimate', 'opportunity', 'journalentry',
  'cashsale', 'cashrefund', 'returndata', 'transaction', 'check', 'deposit',
  'inventoryadjustment', 'transferorder', 'customsale', 'charge',
]);

const ENTITY_TYPES = new Set([
  'customer', 'vendor', 'employee', 'contact', 'partner', 'entity',
]);

const CSS_STYLES = `
  .nsp-script-notes-container {
    all: initial;
    display: block;
    box-sizing: border-box;
    margin: 4px 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    font-size: 12px;
    color: #1e293b;
    max-width: 100%;
  }
  .nsp-script-notes-toolbar {
    align-items: center;
    background: #f1f5f9;
    border: 1px solid #cbd5e1;
    border-bottom: none;
    border-radius: 6px 6px 0 0;
    box-sizing: border-box;
    cursor: pointer;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: space-between;
    list-style: none;
    padding: 5px 8px;
    user-select: none;
  }
  .nsp-script-notes-toolbar::-webkit-details-marker {
    display: none;
  }
  .nsp-script-notes-toolbar-left,
  .nsp-script-notes-toolbar-right {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .nsp-script-notes-badge {
    align-items: center;
    background: #e2e8f0;
    border-radius: 4px;
    color: #334155;
    display: inline-flex;
    font-size: 10px;
    font-weight: 700;
    gap: 4px;
    padding: 2px 6px;
    text-transform: uppercase;
  }
  .nsp-script-notes-badge-warning {
    background: #fef3c7;
    border: 1px solid #fcd34d;
    color: #92400e;
  }
  .nsp-script-notes-badge-info {
    background: #e0f2fe;
    border: 1px solid #bae6fd;
    color: #0369a1;
  }
  .nsp-script-notes-switch-group {
    align-items: center;
    display: inline-flex;
    gap: 5px;
    cursor: pointer;
  }
  .nsp-script-notes-switch-label {
    color: #64748b;
    font-size: 11px;
    font-weight: 600;
  }
  .nsp-script-notes-switch {
    background: #94a3b8;
    border: none;
    border-radius: 999px;
    box-sizing: border-box;
    cursor: pointer;
    display: inline-block;
    height: 18px;
    padding: 0;
    position: relative;
    transition: background .15s ease;
    vertical-align: middle;
    width: 32px;
  }
  .nsp-script-notes-switch[aria-checked="true"] {
    background: #087994;
  }
  .nsp-script-notes-switch-thumb {
    background: #ffffff;
    border-radius: 50%;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
    content: "";
    display: block;
    height: 14px;
    left: 2px;
    position: absolute;
    top: 2px;
    transition: transform .15s ease;
    width: 14px;
  }
  .nsp-script-notes-switch[aria-checked="true"] .nsp-script-notes-switch-thumb {
    transform: translateX(14px);
  }
  .nsp-script-notes-btn {
    align-items: center;
    background: #ffffff;
    border: 1px solid #cbd5e1;
    border-radius: 4px;
    color: #334155;
    cursor: pointer;
    display: inline-flex;
    font-size: 11px;
    font-weight: 600;
    gap: 4px;
    padding: 2px 7px;
    transition: background .12s ease;
  }
  .nsp-script-notes-btn:hover {
    background: #e2e8f0;
  }
  .nsp-script-notes-btn:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
  .nsp-script-notes-console {
    background: #f8fafc;
    border: 1px solid #cbd5e1;
    border-radius: 0 0 6px 6px;
    box-sizing: border-box;
    color: #0f172a;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
    font-size: 12px;
    line-height: 1.5;
    margin: 0;
    max-height: 380px;
    overflow-x: auto;
    overflow-y: auto;
    padding: 8px 12px;
    tab-size: 2;
    white-space: pre;
  }
  .nsp-script-notes-console.is-expanded {
    max-height: none;
  }
  .nsp-script-notes-raw {
    background: #f8fafc;
    border: 1px solid #cbd5e1;
    border-radius: 0 0 6px 6px;
    box-sizing: border-box;
    color: #0f172a;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 12px;
    line-height: 1.5;
    margin: 0;
    max-height: 380px;
    overflow-y: auto;
    padding: 8px 12px;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .nsp-script-notes-raw.is-expanded {
    max-height: none;
  }
  .nsp-json-key { color: #0284c7; font-weight: 600; }
  .nsp-json-punct { color: #64748b; }
  .nsp-json-string { color: #16a34a; }
  .nsp-json-number { color: #d97706; }
  .nsp-json-boolean { color: #9333ea; font-weight: 600; }
  .nsp-json-null { color: #6b7280; font-style: italic; }
  .nsp-json-truncated { background: rgba(220, 38, 38, 0.1); border-radius: 3px; color: #dc2626; font-weight: 700; padding: 1px 3px; }
  .nsp-record-link { border-bottom: 1px dashed currentColor; color: #2563eb; font-weight: 600; text-decoration: none; }
  .nsp-record-link:hover { border-bottom-style: solid; text-decoration: underline; }

  /* Dark mode */
  body.dark-mode .nsp-script-notes-container,
  [data-theme="dark"] .nsp-script-notes-container,
  [data-color-scheme="dark"] .nsp-script-notes-container {
    color: #f1f5f9;
  }
  body.dark-mode .nsp-script-notes-toolbar,
  [data-theme="dark"] .nsp-script-notes-toolbar,
  [data-color-scheme="dark"] .nsp-script-notes-toolbar {
    background: #1e293b;
    border-color: #334155;
  }
  body.dark-mode .nsp-script-notes-badge,
  [data-theme="dark"] .nsp-script-notes-badge,
  [data-color-scheme="dark"] .nsp-script-notes-badge {
    background: #334155;
    color: #f1f5f9;
  }
  body.dark-mode .nsp-script-notes-badge-warning,
  [data-theme="dark"] .nsp-script-notes-badge-warning,
  [data-color-scheme="dark"] .nsp-script-notes-badge-warning {
    background: #78350f;
    border-color: #b45309;
    color: #fef3c7;
  }
  body.dark-mode .nsp-script-notes-btn,
  [data-theme="dark"] .nsp-script-notes-btn,
  [data-color-scheme="dark"] .nsp-script-notes-btn {
    background: #1e293b;
    border-color: #475569;
    color: #e2e8f0;
  }
  body.dark-mode .nsp-script-notes-btn:hover,
  [data-theme="dark"] .nsp-script-notes-btn:hover,
  [data-color-scheme="dark"] .nsp-script-notes-btn:hover {
    background: #334155;
  }
  body.dark-mode .nsp-script-notes-console,
  [data-theme="dark"] .nsp-script-notes-console,
  [data-color-scheme="dark"] .nsp-script-notes-console,
  body.dark-mode .nsp-script-notes-raw,
  [data-theme="dark"] .nsp-script-notes-raw,
  [data-color-scheme="dark"] .nsp-script-notes-raw {
    background: #0f172a;
    border-color: #334155;
    color: #f8fafc;
  }
  body.dark-mode .nsp-json-key,
  [data-theme="dark"] .nsp-json-key,
  [data-color-scheme="dark"] .nsp-json-key { color: #38bdf8; }
  body.dark-mode .nsp-json-punct,
  [data-theme="dark"] .nsp-json-punct,
  [data-color-scheme="dark"] .nsp-json-punct { color: #94a3b8; }
  body.dark-mode .nsp-json-string,
  [data-theme="dark"] .nsp-json-string,
  [data-color-scheme="dark"] .nsp-json-string { color: #4ade80; }
  body.dark-mode .nsp-json-number,
  [data-theme="dark"] .nsp-json-number,
  [data-color-scheme="dark"] .nsp-json-number { color: #fbbf24; }
  body.dark-mode .nsp-json-boolean,
  [data-theme="dark"] .nsp-json-boolean,
  [data-color-scheme="dark"] .nsp-json-boolean { color: #c084fc; }
  body.dark-mode .nsp-json-null,
  [data-theme="dark"] .nsp-json-null,
  [data-color-scheme="dark"] .nsp-json-null { color: #9ca3af; }
  body.dark-mode .nsp-json-truncated,
  [data-theme="dark"] .nsp-json-truncated,
  [data-color-scheme="dark"] .nsp-json-truncated { color: #f87171; background: rgba(248, 113, 113, 0.15); }
  body.dark-mode .nsp-record-link,
  [data-theme="dark"] .nsp-record-link,
  [data-color-scheme="dark"] .nsp-record-link { color: #60a5fa; }

  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]):not([data-color-scheme="light"]) .nsp-script-notes-container {
      color: #f1f5f9;
    }
    :root:not([data-theme="light"]):not([data-color-scheme="light"]) .nsp-script-notes-toolbar {
      background: #1e293b;
      border-color: #334155;
    }
    :root:not([data-theme="light"]):not([data-color-scheme="light"]) .nsp-script-notes-badge {
      background: #334155;
      color: #f1f5f9;
    }
    :root:not([data-theme="light"]):not([data-color-scheme="light"]) .nsp-script-notes-btn {
      background: #1e293b;
      border-color: #475569;
      color: #e2e8f0;
    }
    :root:not([data-theme="light"]):not([data-color-scheme="light"]) .nsp-script-notes-btn:hover {
      background: #334155;
    }
    :root:not([data-theme="light"]):not([data-color-scheme="light"]) .nsp-script-notes-console,
    :root:not([data-theme="light"]):not([data-color-scheme="light"]) .nsp-script-notes-raw {
      background: #0f172a;
      border-color: #334155;
      color: #f8fafc;
    }
    :root:not([data-theme="light"]):not([data-color-scheme="light"]) .nsp-json-key { color: #38bdf8; }
    :root:not([data-theme="light"]):not([data-color-scheme="light"]) .nsp-json-punct { color: #94a3b8; }
    :root:not([data-theme="light"]):not([data-color-scheme="light"]) .nsp-json-string { color: #4ade80; }
    :root:not([data-theme="light"]):not([data-color-scheme="light"]) .nsp-json-number { color: #fbbf24; }
    :root:not([data-theme="light"]):not([data-color-scheme="light"]) .nsp-json-boolean { color: #c084fc; }
    :root:not([data-theme="light"]):not([data-color-scheme="light"]) .nsp-json-null { color: #9ca3af; }
    :root:not([data-theme="light"]):not([data-color-scheme="light"]) .nsp-json-truncated { color: #f87171; background: rgba(248, 113, 113, 0.15); }
    :root:not([data-theme="light"]):not([data-color-scheme="light"]) .nsp-record-link { color: #60a5fa; }
  }
`;

export interface ScriptNotesTargetQualification {
  allowed: boolean;
  reason?: string;
  url: string;
}

export interface ScriptNotesFormatResult {
  candidateElementsExamined: number;
  candidateElementsTotal: number;
  formatted: number;
  hiddenOrOwnedExcluded: number;
  invalidExcluded: number;
  oversizedOrComplexExcluded: number;
  redactedValues: number;
  supportedPage: boolean;
  supportReason?: string;
  truncated: boolean;
  url: string;
}

export interface RepairedJsonNote {
  isTruncated: boolean;
  repairedText: string;
}

interface ParsedJsonNote {
  isTruncated?: boolean;
  parsedObject: JsonTreeValue;
  prettyJson: string;
  redactedValues: number;
}

export function repairTruncatedJson(raw: string): RepairedJsonNote | undefined {
  const trimmed = raw.trim();
  if (!trimmed || !(/^[\[{]/.test(trimmed))) return undefined;

  try {
    JSON.parse(trimmed);
    return { isTruncated: false, repairedText: trimmed };
  } catch {
    // Attempt repair for truncated JSON (e.g. NetSuite execution log ~4000 char cap)
  }

  let text = trimmed;
  const stack: Array<'{' | '['> = [];
  let inString = false;
  let isEscaped = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (isEscaped) {
        isEscaped = false;
      } else if (char === '\\') {
        isEscaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
    } else if (char === '{') {
      stack.push('{');
    } else if (char === '}') {
      if (stack[stack.length - 1] === '{') stack.pop();
    } else if (char === '[') {
      stack.push('[');
    } else if (char === ']') {
      if (stack[stack.length - 1] === '[') stack.pop();
    }
  }

  if (inString) {
    if (text.endsWith('\\')) {
      text = text.slice(0, -1);
    }
    text += '... [truncated]"';
    inString = false;
  }

  text = text.trimEnd();

  if (text.endsWith(':')) {
    text += ' "[truncated]"';
  } else {
    const colonMatch = text.match(/:(\s*[a-zA-Z_0-9]+)$/);
    if (colonMatch) {
      const partialWord = colonMatch[1].trim();
      if (!['null', 'true', 'false'].includes(partialWord) && !/^-?\d+(\.\d+)?$/.test(partialWord)) {
        text = text.slice(0, -partialWord.length) + '"[truncated]"';
      }
    } else {
      const arrayWordMatch = text.match(/([,\[])(\s*[a-zA-Z_0-9]+)$/);
      if (arrayWordMatch) {
        const partialWord = arrayWordMatch[2].trim();
        if (!['null', 'true', 'false'].includes(partialWord) && !/^-?\d+(\.\d+)?$/.test(partialWord)) {
          text = text.slice(0, -partialWord.length) + '"[truncated]"';
        }
      }
    }
  }

  text = text.trimEnd();

  const lastDelimiterIndex = Math.max(text.lastIndexOf(','), text.lastIndexOf('{'));
  if (lastDelimiterIndex >= 0) {
    const sliceAfter = text.slice(lastDelimiterIndex + 1).trim();
    if (/^"[^"]*"$/.test(sliceAfter)) {
      text += ': "[truncated]"';
    }
  }

  text = text.trimEnd();

  if (text.endsWith(',')) {
    text = text.slice(0, -1).trimEnd();
  }

  const stackCopy = [...stack];
  let closing = '';
  while (stackCopy.length > 0) {
    const open = stackCopy.pop();
    if (open === '{') closing += '}';
    else if (open === '[') closing += ']';
  }
  const candidate = text + closing;

  try {
    JSON.parse(candidate);
    return { isTruncated: true, repairedText: candidate };
  } catch {
    const lastComma = text.lastIndexOf(',');
    if (lastComma > 0) {
      const fallbackText = text.slice(0, lastComma);
      const fallbackStack: Array<'{' | '['> = [];
      let fbInString = false;
      let fbEsc = false;
      for (let i = 0; i < fallbackText.length; i++) {
        const c = fallbackText[i];
        if (fbInString) {
          if (fbEsc) fbEsc = false;
          else if (c === '\\') fbEsc = true;
          else if (c === '"') fbInString = false;
          continue;
        }
        if (c === '"') fbInString = true;
        else if (c === '{') fallbackStack.push('{');
        else if (c === '}') { if (fallbackStack[fallbackStack.length - 1] === '{') fallbackStack.pop(); }
        else if (c === '[') fallbackStack.push('[');
        else if (c === ']') { if (fallbackStack[fallbackStack.length - 1] === '[') fallbackStack.pop(); }
      }
      let fbClosing = '';
      while (fallbackStack.length > 0) {
        const op = fallbackStack.pop();
        if (op === '{') fbClosing += '}';
        else if (op === '[') fbClosing += ']';
      }
      const fbCandidate = fallbackText + fbClosing;
      try {
        JSON.parse(fbCandidate);
        return { isTruncated: true, repairedText: fbCandidate };
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
}

const cleanText = (value: string | null | undefined, limit = SCRIPT_NOTES_TEXT_LIMIT): string => normalizeTextLimited(value, limit);

function isBlockedScriptNotesDocument(root: ParentNode): boolean {
  const ownerDocument = getDocument(root);
  if (/^(?:notice|netsuite login)$/i.test(ownerDocument.title.trim()) || ownerDocument.querySelector('input[type="password"]')) {
    return true;
  }
  const bodyText = cleanText(ownerDocument.body?.innerText || ownerDocument.body?.textContent || '', 40_000).toLowerCase();
  return /page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(bodyText);
}

export function qualifyScriptNotesTarget(
  expectedUrl: string,
  root: ParentNode = document,
  liveUrl = location.href,
): ScriptNotesTargetQualification {
  const target = resolveSameOriginNetSuiteHttpsUrl(expectedUrl, expectedUrl);
  const safeUrl = target ? sanitizeNetSuiteUrl(target.href) : '';
  if (!target || !/^\/app\//i.test(target.pathname) || !/\.nl$/i.test(target.pathname)) {
    return {
      allowed: false,
      reason: 'Script Notes Formatter requires an HTTPS NetSuite application page.',
      url: safeUrl,
    };
  }
  const liveTarget = resolveSameOriginNetSuiteHttpsUrl(liveUrl, expectedUrl);
  if (!liveTarget || normalizeTargetUrl(liveTarget) !== normalizeTargetUrl(target)) {
    return {
      allowed: false,
      reason: 'Script Notes Formatter target changed before formatting started.',
      url: safeUrl,
    };
  }
  if (isBlockedScriptNotesDocument(root)) {
    return {
      allowed: false,
      reason: 'Script Notes Formatter is unavailable on login, Notice, permission, error, or expired-session pages.',
      url: safeUrl,
    };
  }
  return { allowed: true, url: safeUrl };
}

const isVisible = (element: HTMLElement): boolean => isComputedVisible(element, OWNED_SELECTOR);

function inspectJsonComplexity(value: JsonTreeValue): boolean {
  const stack: Array<{ depth: number; value: JsonTreeValue }> = [{ depth: 0, value }];
  let nodes = 0;
  while (stack.length > 0) {
    const current = stack.pop()!;
    nodes += 1;
    if (nodes > SCRIPT_NOTES_NODE_LIMIT || current.depth > SCRIPT_NOTES_DEPTH_LIMIT) return false;
    if (!current.value || typeof current.value !== 'object') continue;
    const children = Array.isArray(current.value) ? current.value : Object.values(current.value);
    for (const child of children) stack.push({ depth: current.depth + 1, value: child });
  }
  return true;
}

function sanitizeJsonValue(value: JsonTreeValue, key: string | undefined, stats: { redactedValues: number }): JsonTreeValue {
  if (key && SENSITIVE_KEY_PATTERN.test(key)) {
    stats.redactedValues += 1;
    return '[redacted]';
  }
  if (typeof value === 'string') return sanitizeString(value);
  if (Array.isArray(value)) return value.map((child) => sanitizeJsonValue(child, undefined, stats));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([childKey, childValue]) => [childKey, sanitizeJsonValue(childValue, childKey, stats)]),
    );
  }
  return value;
}

function parseJsonNote(text: string): ParsedJsonNote | undefined {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > SCRIPT_NOTES_TEXT_LIMIT || !(/^[\[{]/.test(trimmed))) return undefined;

  const repaired = repairTruncatedJson(trimmed);
  if (!repaired) return undefined;

  try {
    const parsed = JSON.parse(repaired.repairedText) as JsonTreeValue;
    if (!parsed || typeof parsed !== 'object' || !inspectJsonComplexity(parsed)) return undefined;
    const stats = { redactedValues: 0 };
    const parsedObject = sanitizeJsonValue(parsed, undefined, stats);
    return {
      isTruncated: repaired.isTruncated,
      parsedObject,
      prettyJson: JSON.stringify(parsedObject, null, 2),
      redactedValues: stats.redactedValues,
    };
  } catch {
    return undefined;
  }
}

function candidateText(element: HTMLElement): string {
  const rawHost = element.querySelector<HTMLElement>('.nsp-script-notes-raw-host');
  if (rawHost) return rawHost.textContent ?? '';
  const clone = element.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(DETAIL_SELECTOR).forEach((detail) => detail.remove());
  return clone.textContent ?? '';
}

function hasLogContext(element: HTMLElement, targetUrl: string): boolean {
  if (element.matches('.debuggingText')) return true;
  if (element.closest('#scriptnote__div, [id*="scriptnote"], [data-tab-name="scriptnote"], #subtab_scriptnote, #scriptnotetxt, [data-tab-name="executionlog"]')) {
    return true;
  }
  try {
    const pathname = new URL(targetUrl).pathname;
    if (
      /\/app\/common\/scripting\/(?:scriptnotearchive|script|scriptrecord|scriptdeployment)\.nl$/i.test(pathname)
    ) {
      if (element.matches('.uir-list-row-cell, .listtext, td, [role="gridcell"], [role="cell"]')) {
        const parentTable = element.closest('table, [role="grid"], [role="table"]');
        if (parentTable && /(?:scriptnote|executionlog|log)/i.test(parentTable.id || parentTable.getAttribute('aria-label') || parentTable.getAttribute('data-label') || '')) {
          return true;
        }
      }
      if (element.matches('.uir-list-row-cell, [role="gridcell"], [role="cell"]') && /\/app\/common\/scripting\/scriptnotearchive\.nl$/i.test(pathname)) {
        return true;
      }
    }
  } catch {
    return false;
  }
  const table = element.closest('table, [role="grid"], [role="table"]');
  if (!table) return element.matches('pre, code') && LOG_CONTEXT_PATTERN.test(cleanText(element.parentElement?.textContent, 2_000));
  const caption = cleanText(table.querySelector('caption')?.textContent, 500);
  const headers = cleanText(
    Array.from(
      table.querySelectorAll(
        'th, td.listheadertd, td.listheadertdleft, td.listheader, tr.uir-list-headerrow td, tr.uir-machine-headerrow td, [role="columnheader"]',
      ),
    )
      .slice(0, 50)
      .map((header) => header.textContent)
      .join(' '),
    2_000,
  );
  const tableIdent = `${table.id || ''} ${table.getAttribute('aria-label') || ''} ${table.getAttribute('data-label') || ''}`;
  return LOG_CONTEXT_PATTERN.test(`${caption} ${headers} ${tableIdent}`);
}

const EXCLUDED_COLUMN_PATTERN = /^(?:date(?:\s*[\/\-]\s*time)?|time|type|log\s*level|level|title|subject|user|script(?:\s*id)?|deployment(?:\s*id)?|action|view|edit|delete|internal\s*id|id)\b/i;
const DETAILS_COLUMN_PATTERN = /(?:detail|message|log\b|note|payload|body|content|description|output|data|result)/i;

export function isLeafCell(element: HTMLElement): boolean {
  if (
    element.querySelector(
      'table, tbody, thead, tfoot, tr, td, th, [role="row"], [role="grid"], [role="gridcell"], [role="table"], [role="rowgroup"]',
    )
  ) {
    return false;
  }
  return true;
}

export function isDetailsColumn(element: HTMLElement): boolean {
  if (element.classList.contains('debuggingText')) {
    return true;
  }

  // HTML Table Cell
  if (element.tagName === 'TD' || element.tagName === 'TH') {
    const cell = element as HTMLTableCellElement;
    const row = cell.closest('tr');
    const table = row?.closest('table');

    if (row && table) {
      // Find header row in table
      let headerRow = table.querySelector(
        'thead tr, tr.uir-list-headerrow, tr.uir-machine-headerrow, tr.listheader, tr:has(th), tr:has(td.listheadertd), tr:has(td.listheadertdleft)',
      ) ?? table.querySelector('tr');

      // Check split header table if table itself does not have a dedicated header row
      if (!headerRow || headerRow === row) {
        const parentContainer = table.closest('#scriptnote__div, #scriptnotetxt, .uir-tab-content, [id*="scriptnote"], [id*="executionlog"], div');
        const externalHeaderRow = parentContainer?.querySelector(
          'table[id*="header"] tr, tr.uir-list-headerrow, tr.uir-machine-headerrow, tr:has(th)',
        );
        if (externalHeaderRow && externalHeaderRow !== row) {
          headerRow = externalHeaderRow as HTMLTableRowElement;
        }
      }

      if (headerRow && headerRow !== row) {
        const headerCells = Array.from(headerRow.children) as HTMLElement[];
        const headerCell = headerCells[cell.cellIndex];
        if (headerCell) {
          const headerText = cleanText(headerCell.textContent, 100).trim();
          if (EXCLUDED_COLUMN_PATTERN.test(headerText)) return false;
          if (DETAILS_COLUMN_PATTERN.test(headerText)) return true;
        }
      }

      // NetSuite execution log position heuristics:
      // Standard: Date (0), Type (1), Title (2), Details (3)
      // Archive: Date (0), Script (1), Deployment (2), Type (3), Title (4), Details (5)
      const totalCells = row.children.length;
      if (totalCells >= 4 && cell.cellIndex < 3) return false;
      if (totalCells >= 6 && cell.cellIndex < 5) return false;
    }
    return true;
  }

  // Redwood ARIA Gridcell
  if (element.getAttribute('role') === 'gridcell' || element.getAttribute('role') === 'cell') {
    const row = element.closest('[role="row"]');
    const grid = row?.closest('[role="grid"], [role="table"]');

    if (row && grid) {
      const cells = Array.from(row.querySelectorAll('[role="gridcell"], [role="cell"]'));
      const cellIndex = cells.indexOf(element);

      const headerRow = grid.querySelector('[role="row"]:has([role="columnheader"])');
      if (headerRow && headerRow !== row) {
        const headers = Array.from(headerRow.querySelectorAll('[role="columnheader"]'));
        if (headers[cellIndex]) {
          const headerText = cleanText(headers[cellIndex].textContent, 100).trim();
          if (EXCLUDED_COLUMN_PATTERN.test(headerText)) return false;
          if (DETAILS_COLUMN_PATTERN.test(headerText)) return true;
        }
      }

      if (cells.length >= 4 && cellIndex < 3) return false;
      if (cells.length >= 6 && cellIndex < 5) return false;
    }
    return true;
  }

  return true;
}

export async function writeScriptNotesClipboardText(value: string, ownerDocument: Document = document): Promise<void> {
  const ownerWindow = ownerDocument.defaultView ?? window;
  const clipboard = ownerWindow.navigator.clipboard;
  if (clipboard?.writeText) {
    let timeoutId: number | undefined;
    try {
      await Promise.race([
        clipboard.writeText(value),
        new Promise<never>((_, reject) => {
          timeoutId = ownerWindow.setTimeout(() => reject(new Error('Clipboard timed out.')), SCRIPT_NOTES_COPY_TIMEOUT_MS);
        }),
      ]);
      return;
    } catch {
      // The selection fallback below remains local to this document.
    } finally {
      if (timeoutId !== undefined) ownerWindow.clearTimeout(timeoutId);
    }
  }
  const textarea = ownerDocument.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'absolute';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  ownerDocument.body.append(textarea);
  textarea.select();
  try {
    if (!ownerDocument.execCommand?.('copy')) throw new Error('Clipboard is unavailable.');
  } finally {
    textarea.remove();
    ownerDocument.getSelection()?.removeAllRanges();
  }
}

export function buildRecordUrl(keyOrType: string, id: string | number): string | undefined {
  const cleanId = String(id).trim();
  if (!cleanId || cleanId === '0' || !/^\d+$/.test(cleanId)) return undefined;

  const lower = keyOrType.toLowerCase().trim();

  if (lower === 'createdfrom' || TRANSACTION_TYPES.has(lower)) {
    return `/app/accounting/transactions/transaction.nl?id=${cleanId}`;
  }
  if (ENTITY_TYPES.has(lower)) {
    return `/app/common/entity/entity.nl?id=${cleanId}`;
  }
  if (lower === 'item') {
    return `/app/common/item/item.nl?id=${cleanId}`;
  }
  if (lower === 'location') {
    return `/app/common/other/location.nl?id=${cleanId}`;
  }
  if (lower === 'subsidiary') {
    return `/app/common/other/subsidiary.nl?id=${cleanId}`;
  }
  if (lower === 'department') {
    return `/app/common/other/department.nl?id=${cleanId}`;
  }
  if (lower === 'class' || lower === 'classification') {
    return `/app/common/other/classification.nl?id=${cleanId}`;
  }
  if (lower === 'script') {
    return `/app/common/scripting/script.nl?id=${cleanId}`;
  }
  if (lower === 'scriptdeployment' || lower === 'deploy') {
    return `/app/common/scripting/scriptdeployment.nl?id=${cleanId}`;
  }
  if (lower.startsWith('customrecord')) {
    return `/app/common/custom/custrecordentry.nl?rectype=${lower}&id=${cleanId}`;
  }
  return undefined;
}

function renderJsonConsole(value: JsonTreeValue, ownerDocument: Document): HTMLElement {
  const pre = ownerDocument.createElement('pre');
  pre.className = 'nsp-script-notes-console';
  pre.setAttribute('data-nsp-script-notes-console', '1');

  function renderValue(val: JsonTreeValue, indent: number, parentKey?: string): DocumentFragment {
    const frag = ownerDocument.createDocumentFragment();
    const pad = '  '.repeat(indent);
    const childPad = '  '.repeat(indent + 1);

    if (val === null) {
      const nullSpan = ownerDocument.createElement('span');
      nullSpan.className = 'nsp-json-null';
      nullSpan.textContent = 'null';
      frag.append(nullSpan);
    } else if (typeof val === 'boolean') {
      const boolSpan = ownerDocument.createElement('span');
      boolSpan.className = 'nsp-json-boolean';
      boolSpan.textContent = String(val);
      frag.append(boolSpan);
    } else if (typeof val === 'number') {
      const recordUrl = parentKey ? buildRecordUrl(parentKey, val) : undefined;
      if (recordUrl) {
        const link = ownerDocument.createElement('a');
        link.className = 'nsp-record-link';
        link.href = recordUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.title = `Open ${parentKey} #${val} in NetSuite`;
        link.textContent = String(val);
        frag.append(link);
      } else {
        const numSpan = ownerDocument.createElement('span');
        numSpan.className = 'nsp-json-number';
        numSpan.textContent = String(val);
        frag.append(numSpan);
      }
    } else if (typeof val === 'string') {
      if (val === '[truncated]') {
        const truncSpan = ownerDocument.createElement('span');
        truncSpan.className = 'nsp-json-truncated';
        truncSpan.textContent = '"[truncated]"';
        truncSpan.title = 'NetSuite log character limit (~4,000 chars) reached';
        frag.append(truncSpan);
      } else {
        const recordMatch = val.match(/^([a-zA-Z0-9_]+):(\d+)$/);
        const recordUrl = recordMatch
          ? buildRecordUrl(recordMatch[1], recordMatch[2])
          : (parentKey ? buildRecordUrl(parentKey, val) : undefined);

        if (recordUrl) {
          const link = ownerDocument.createElement('a');
          link.className = 'nsp-record-link';
          link.href = recordUrl;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.title = 'Open NetSuite record in new tab';
          link.textContent = JSON.stringify(val);
          frag.append(link);
        } else {
          const strSpan = ownerDocument.createElement('span');
          strSpan.className = 'nsp-json-string';
          strSpan.textContent = JSON.stringify(val);
          frag.append(strSpan);
        }
      }
    } else if (Array.isArray(val)) {
      if (val.length === 0) {
        frag.append(ownerDocument.createTextNode('[]'));
      } else {
        frag.append(ownerDocument.createTextNode('[\n'));
        val.forEach((item, idx) => {
          frag.append(ownerDocument.createTextNode(childPad));
          frag.append(renderValue(item, indent + 1));
          if (idx < val.length - 1) frag.append(ownerDocument.createTextNode(','));
          frag.append(ownerDocument.createTextNode('\n'));
        });
        frag.append(ownerDocument.createTextNode(`${pad}]`));
      }
    } else if (typeof val === 'object') {
      const entries = Object.entries(val);
      if (entries.length === 0) {
        frag.append(ownerDocument.createTextNode('{}'));
      } else {
        frag.append(ownerDocument.createTextNode('{\n'));
        const objRecordType = typeof val.recordType === 'string' ? val.recordType : undefined;
        entries.forEach(([k, v], idx) => {
          frag.append(ownerDocument.createTextNode(childPad));
          const keySpan = ownerDocument.createElement('span');
          keySpan.className = 'nsp-json-key';
          keySpan.textContent = JSON.stringify(k);
          frag.append(keySpan);
          const punctSpan = ownerDocument.createElement('span');
          punctSpan.className = 'nsp-json-punct';
          punctSpan.textContent = ': ';
          frag.append(punctSpan);

          if (k === 'id' && objRecordType && (typeof v === 'number' || typeof v === 'string')) {
            const recUrl = buildRecordUrl(objRecordType, v);
            if (recUrl) {
              const link = ownerDocument.createElement('a');
              link.className = 'nsp-record-link';
              link.href = recUrl;
              link.target = '_blank';
              link.rel = 'noopener noreferrer';
              link.title = `Open ${objRecordType} #${v} in NetSuite`;
              link.textContent = String(v);
              frag.append(link);
            } else {
              frag.append(renderValue(v, indent + 1, k));
            }
          } else {
            frag.append(renderValue(v, indent + 1, k));
          }

          if (idx < entries.length - 1) {
            const commaSpan = ownerDocument.createElement('span');
            commaSpan.className = 'nsp-json-punct';
            commaSpan.textContent = ',';
            frag.append(commaSpan);
          }
          frag.append(ownerDocument.createTextNode('\n'));
        });
        frag.append(ownerDocument.createTextNode(`${pad}}`));
      }
    }
    return frag;
  }

  pre.append(renderValue(value, 0));
  return pre;
}

function renderRawText(text: string, ownerDocument: Document): HTMLElement {
  const wrapper = ownerDocument.createElement('div');
  wrapper.className = 'nsp-script-notes-raw';
  wrapper.setAttribute('data-nsp-script-notes-raw', '1');

  // Log values are untrusted data, including in Raw view. Never parse as HTML.
  const pre = ownerDocument.createElement('pre');
  pre.style.margin = '0';
  pre.style.whiteSpace = 'pre-wrap';
  pre.style.wordBreak = 'break-word';
  pre.style.fontFamily = 'inherit';
  pre.textContent = text;
  wrapper.append(pre);
  return wrapper;
}

export function resolveDefaultView(settings?: FeatureContext['settings']): 'pretty' | 'raw' {
  if (settings?.defaultView === 'raw' || settings?.defaultView === 'pretty') {
    return settings.defaultView;
  }
  try {
    const saved = localStorage.getItem('nsp-script-notes-default-view');
    if (saved === 'raw' || saved === 'pretty') return saved;
  } catch {
    // Storage restricted
  }
  return 'pretty';
}

function ensureStylesInjected(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS_STYLES;
  (doc.head || doc.documentElement).append(style);
}

function createPrettyJsonDetail(
  source: HTMLElement,
  sourceText: string,
  parsed: ParsedJsonNote,
  expectedUrl: string,
  defaultView: 'pretty' | 'raw' = 'pretty',
): HTMLElement {
  const ownerDocument = source.ownerDocument;
  ensureStylesInjected(ownerDocument);

  let isPretty = defaultView === 'pretty';

  const details = ownerDocument.createElement('details');
  details.open = true;
  details.className = 'nsp-script-notes-container';
  details.setAttribute('data-nsp-script-notes-json', '1');

  const summary = ownerDocument.createElement('summary');
  summary.className = 'nsp-script-notes-toolbar';

  // Toolbar Left: Badges
  const toolbarLeft = ownerDocument.createElement('div');
  toolbarLeft.className = 'nsp-script-notes-toolbar-left';

  const typeBadge = ownerDocument.createElement('span');
  typeBadge.className = 'nsp-script-notes-badge';
  if (Array.isArray(parsed.parsedObject)) {
    typeBadge.textContent = `JSON Array(${parsed.parsedObject.length})`;
  } else if (parsed.parsedObject && typeof parsed.parsedObject === 'object') {
    typeBadge.textContent = `JSON Object(${Object.keys(parsed.parsedObject).length})`;
  } else {
    typeBadge.textContent = 'Pretty JSON';
  }
  toolbarLeft.append(typeBadge);

  if (parsed.isTruncated) {
    const truncBadge = ownerDocument.createElement('span');
    truncBadge.className = 'nsp-script-notes-badge nsp-script-notes-badge-warning';
    truncBadge.title = 'NetSuite execution log 4,000 character limit reached; truncated structure was automatically recovered.';
    truncBadge.append(createSvgIcon(ownerDocument, 'warning', { size: 12 }));
    const truncText = ownerDocument.createElement('span');
    truncText.textContent = '(truncated by NetSuite)';
    truncBadge.append(truncText);
    toolbarLeft.append(truncBadge);
  }

  if (parsed.redactedValues > 0) {
    const redactedBadge = ownerDocument.createElement('span');
    redactedBadge.className = 'nsp-script-notes-badge nsp-script-notes-badge-info';
    redactedBadge.append(createSvgIcon(ownerDocument, 'lock', { size: 12 }));
    const redText = ownerDocument.createElement('span');
    redText.textContent = `(${parsed.redactedValues} sensitive value(s) redacted)`;
    redactedBadge.append(redText);
    toolbarLeft.append(redactedBadge);
  }

  // Toolbar Right: Switch, Copy, Download, Expand, Status
  const toolbarRight = ownerDocument.createElement('div');
  toolbarRight.className = 'nsp-script-notes-toolbar-right';

  // Redwood View Switch (use span with role="switch" so querySelector('button') targets the primary action)
  const switchGroup = ownerDocument.createElement('div');
  switchGroup.className = 'nsp-script-notes-switch-group';
  const switchLabel = ownerDocument.createElement('span');
  switchLabel.className = 'nsp-script-notes-switch-label';
  switchLabel.textContent = isPretty ? 'Formatted' : 'Raw';

  const switchBtn = ownerDocument.createElement('span');
  switchBtn.className = 'nsp-script-notes-switch';
  switchBtn.setAttribute('role', 'switch');
  switchBtn.setAttribute('tabindex', '0');
  switchBtn.setAttribute('aria-checked', isPretty ? 'true' : 'false');
  switchBtn.setAttribute('aria-label', 'Toggle pretty or raw view');
  const thumb = ownerDocument.createElement('span');
  thumb.className = 'nsp-script-notes-switch-thumb';
  switchBtn.append(thumb);

  switchGroup.append(switchLabel, switchBtn);

  // Copy Button
  const copyBtn = ownerDocument.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'nsp-script-notes-btn nsp-script-notes-copy-btn';
  const copyIconContainer = ownerDocument.createElement('span');
  copyIconContainer.style.display = 'inline-flex';
  copyIconContainer.append(createSvgIcon(ownerDocument, 'copy', { size: 12 }));
  const copyText = ownerDocument.createElement('span');
  copyText.textContent = 'Copy';
  copyBtn.append(copyIconContainer, copyText);

  // Download Button
  const downloadBtn = ownerDocument.createElement('button');
  downloadBtn.type = 'button';
  downloadBtn.className = 'nsp-script-notes-btn nsp-script-notes-download-btn';
  const downloadIcon = createSvgIcon(ownerDocument, 'download', { size: 12 });
  const downloadText = ownerDocument.createElement('span');
  downloadText.textContent = 'Download';
  downloadBtn.append(downloadIcon, downloadText);

  // Expand Button
  const expandBtn = ownerDocument.createElement('button');
  expandBtn.type = 'button';
  expandBtn.className = 'nsp-script-notes-btn nsp-script-notes-expand-btn';
  expandBtn.textContent = 'Expand';

  const status = createStatusRegion({ document: ownerDocument });
  status.element.style.margin = '0';
  if (parsed.isTruncated) {
    status.setText('Note was truncated at NetSuite log limit (~4,000 chars); recovered JSON is displayed.', { busy: false });
  }

  toolbarRight.append(switchGroup, copyBtn, downloadBtn, expandBtn, status.element);
  summary.append(toolbarLeft, toolbarRight);

  // Content views (sanitize URLs in raw text to prevent leaking sensitive url tokens)
  const consoleView = renderJsonConsole(parsed.parsedObject, ownerDocument);
  const sanitizedRawText = sanitizeString(sourceText);
  const rawView = renderRawText(sanitizedRawText, ownerDocument);

  consoleView.style.display = isPretty ? 'block' : 'none';
  rawView.style.display = isPretty ? 'none' : 'block';

  // Toggle switch logic
  const toggleMode = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    isPretty = !isPretty;
    switchBtn.setAttribute('aria-checked', isPretty ? 'true' : 'false');
    switchLabel.textContent = isPretty ? 'Formatted' : 'Raw';
    consoleView.style.display = isPretty ? 'block' : 'none';
    rawView.style.display = isPretty ? 'none' : 'block';
    try {
      localStorage.setItem('nsp-script-notes-default-view', isPretty ? 'pretty' : 'raw');
    } catch {
      // Storage restricted
    }
  };

  switchBtn.addEventListener('click', toggleMode);
  switchBtn.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      toggleMode(event);
    }
  });
  switchLabel.addEventListener('click', toggleMode);

  // Copy button logic
  let copyInFlight = false;
  copyBtn.addEventListener('click', async (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (copyInFlight) return;
    const liveUrl = ownerDocument.defaultView?.location.href ?? location.href;
    const qualification = qualifyScriptNotesTarget(expectedUrl, ownerDocument, liveUrl);
    if (
      !qualification.allowed ||
      !source.isConnected ||
      source.getAttribute(FORMATTED_ATTRIBUTE) !== '1' ||
      candidateText(source) !== sourceText
    ) {
      status.setText(qualification.reason ?? 'The source note changed; refresh the page before copying.', { busy: false });
      return;
    }
    copyInFlight = true;
    copyBtn.disabled = true;
    copyBtn.setAttribute('aria-busy', 'true');
    copyText.textContent = 'Copying...';
    status.setText('Copying formatted JSON...', { busy: true });
    try {
      const textToCopy = isPretty ? parsed.prettyJson : sourceText;
      await writeScriptNotesClipboardText(textToCopy, ownerDocument);
      if (details.isConnected) {
        status.setText(`Copied ${textToCopy.length.toLocaleString()} characters.`, { busy: false });
        copyIconContainer.replaceChildren(createSvgIcon(ownerDocument, 'check', { size: 12 }));
        ownerDocument.defaultView?.setTimeout(() => {
          if (copyBtn.isConnected) {
            copyIconContainer.replaceChildren(createSvgIcon(ownerDocument, 'copy', { size: 12 }));
          }
        }, 2000);
      }
    } catch (error) {
      if (details.isConnected) {
        status.setText(error instanceof Error ? error.message : 'Unable to copy formatted JSON.', { busy: false });
      }
    } finally {
      copyInFlight = false;
      if (details.isConnected) {
        copyBtn.disabled = false;
        copyBtn.setAttribute('aria-busy', 'false');
        copyText.textContent = 'Copy';
      }
    }
  });

  // Download button logic
  downloadBtn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const filename = `script-log-${Date.now()}.json`;
    downloadTextFile(filename, parsed.prettyJson, 'application/json;charset=utf-8', ownerDocument);
  });

  // Expand / Collapse button logic
  expandBtn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const isExpanded = consoleView.classList.toggle('is-expanded');
    rawView.classList.toggle('is-expanded', isExpanded);
    expandBtn.textContent = isExpanded ? 'Collapse' : 'Expand';
  });

  details.append(summary, consoleView, rawView);
  return details;
}

function emptyResult(qualification: ScriptNotesTargetQualification): ScriptNotesFormatResult {
  return {
    candidateElementsExamined: 0,
    candidateElementsTotal: 0,
    formatted: 0,
    hiddenOrOwnedExcluded: 0,
    invalidExcluded: 0,
    oversizedOrComplexExcluded: 0,
    redactedValues: 0,
    supportedPage: false,
    supportReason: qualification.reason,
    truncated: false,
    url: qualification.url,
  };
}

function isEnclosedByCandidate(element: HTMLElement): boolean {
  if (element.tagName === 'CODE' && element.closest('pre')) return true;
  const parentCandidate = element.parentElement?.closest(CANDIDATE_SELECTOR);
  if (!parentCandidate) return false;

  const elementTable = element.closest('table, [role="grid"], [role="table"]');
  const parentTable = parentCandidate.closest('table, [role="grid"], [role="table"]');
  if (elementTable && parentTable && elementTable !== parentTable) {
    return false;
  }

  if (parentCandidate.tagName !== 'PRE' && parentCandidate.tagName !== 'CODE') {
    if (
      element.tagName === 'TD' ||
      element.getAttribute('role') === 'gridcell' ||
      element.getAttribute('role') === 'cell' ||
      element.classList.contains('uir-list-row-cell') ||
      element.classList.contains('debuggingText')
    ) {
      return false;
    }
  }

  return true;
}

export function formatVisibleScriptNotesWithReport(
  root: ParentNode = document,
  expectedUrl = location.href,
  liveUrl = location.href,
  defaultView?: 'pretty' | 'raw',
): ScriptNotesFormatResult {
  const qualification = qualifyScriptNotesTarget(expectedUrl, root, liveUrl);
  if (!qualification.allowed) return emptyResult(qualification);
  const candidatesWithSentinel = Array.from(root.querySelectorAll<HTMLElement>(CANDIDATE_SELECTOR))
    .slice(0, SCRIPT_NOTES_CANDIDATE_LIMIT + 1);
  const candidates = candidatesWithSentinel.slice(0, SCRIPT_NOTES_CANDIDATE_LIMIT);
  let formatted = 0;
  let hiddenOrOwnedExcluded = 0;
  let invalidExcluded = 0;
  let oversizedOrComplexExcluded = 0;
  let redactedValues = 0;
  let truncated = candidatesWithSentinel.length > candidates.length;

  const resolvedView = defaultView ?? activeDefaultView;

  for (const element of candidates) {
    if (formatted >= SCRIPT_NOTES_FORMAT_LIMIT) {
      truncated = true;
      break;
    }
    if (!isLeafCell(element)) {
      hiddenOrOwnedExcluded += 1;
      continue;
    }
    if (!isDetailsColumn(element)) {
      invalidExcluded += 1;
      continue;
    }
    if (
      element.hasAttribute(FORMATTED_ATTRIBUTE) ||
      element.closest(DETAIL_SELECTOR) ||
      element.closest(`[${FORMATTED_ATTRIBUTE}="1"]`) ||
      element.closest('.nsp-script-notes-raw-host') ||
      isEnclosedByCandidate(element) ||
      element.matches('input, textarea, [contenteditable="true"]') ||
      !isVisible(element)
    ) {
      hiddenOrOwnedExcluded += 1;
      continue;
    }
    if (!hasLogContext(element, qualification.url)) {
      invalidExcluded += 1;
      continue;
    }
    const sourceText = candidateText(element);
    const trimmed = sourceText.trim();
    if (trimmed.length > SCRIPT_NOTES_TEXT_LIMIT) {
      oversizedOrComplexExcluded += 1;
      continue;
    }
    const parsed = parseJsonNote(sourceText);
    if (!parsed) {
      if (/^[\[{]/.test(trimmed)) oversizedOrComplexExcluded += 1;
      else invalidExcluded += 1;
      continue;
    }
    element.setAttribute(FORMATTED_ATTRIBUTE, '1');
    element.style.verticalAlign = 'top';
    const parentRow = element.closest('tr, [role="row"]');
    if (parentRow) {
      Array.from(parentRow.children).forEach((sibling) => {
        if ((sibling as HTMLElement).style) (sibling as HTMLElement).style.verticalAlign = 'top';
      });
    }

    const rawHost = element.ownerDocument.createElement('span');
    rawHost.className = 'nsp-script-notes-raw-host';
    rawHost.style.display = 'none';
    while (element.firstChild) {
      rawHost.appendChild(element.firstChild);
    }
    element.appendChild(rawHost);

    element.append(createPrettyJsonDetail(element, sourceText, parsed, expectedUrl, resolvedView));
    formatted += 1;
    redactedValues += parsed.redactedValues;
  }

  return {
    candidateElementsExamined: candidates.length,
    candidateElementsTotal: candidatesWithSentinel.length,
    formatted,
    hiddenOrOwnedExcluded,
    invalidExcluded,
    oversizedOrComplexExcluded,
    redactedValues,
    supportedPage: true,
    truncated,
    url: qualification.url,
  };
}

export function formatVisibleScriptNotes(
  root: ParentNode = document,
  expectedUrl = location.href,
  liveUrl = location.href,
  defaultView?: 'pretty' | 'raw',
): number {
  return formatVisibleScriptNotesWithReport(root, expectedUrl, liveUrl, defaultView).formatted;
}

export function cleanupScriptNotesFormatter(root: ParentNode = document): void {
  root.querySelectorAll(DETAIL_SELECTOR).forEach((node) => node.remove());
  root.querySelectorAll<HTMLElement>('.nsp-script-notes-raw-host').forEach((host) => {
    const parent = host.parentElement;
    if (!parent) return;
    while (host.firstChild) {
      parent.insertBefore(host.firstChild, host);
    }
    host.remove();
  });
  root.querySelectorAll<HTMLElement>(`[${FORMATTED_ATTRIBUTE}="1"]`).forEach((node) => node.removeAttribute(FORMATTED_ATTRIBUTE));
  const doc = getDocument(root);
  doc.getElementById(STYLE_ID)?.remove();
}

const observedScopes = new WeakMap<object, Document>();
let fallbackObserver: MutationObserver | undefined;
let fallbackScheduled = false;
let activeUrl = '';
let activeDocument: Document | undefined;
let activeDefaultView: 'pretty' | 'raw' = 'pretty';

function scheduleFormat(context: FeatureContext): void {
  if (context.scope?.signal.aborted) return;
  queueMicrotask(() => {
    if (context.scope?.signal.aborted) return;
    if (activeDocument) formatVisibleScriptNotes(activeDocument, activeUrl || context.url, context.url, activeDefaultView);
  });
}

function activate(context: FeatureContext): void {
  const targetDocument = context.uiAdapter?.contentDocument ?? document;
  activeDefaultView = resolveDefaultView(context.settings);
  if (activeDocument && (activeDocument !== targetDocument || activeUrl !== context.url)) {
    cleanupScriptNotesFormatter(activeDocument);
  }
  activeDocument = targetDocument;
  activeUrl = context.url;
  formatVisibleScriptNotes(targetDocument, activeUrl, context.url, activeDefaultView);
  if (context.scope) {
    if (observedScopes.get(context.scope) === targetDocument) return;
    observedScopes.set(context.scope, targetDocument);
    const Observer = targetDocument.defaultView?.MutationObserver ?? MutationObserver;
    const observer = new Observer(() => scheduleFormat(context));
    context.scope.observe(observer, targetDocument.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden'],
    });
    const handleTabClick = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('.uir-tab, .uir-subtab, [id*="tab"], [id*="scriptnote"], [role="tab"], button, a')) {
        scheduleFormat(context);
      }
    };
    targetDocument.addEventListener('click', handleTabClick, { capture: true, passive: true });
    context.scope.add(() => {
      targetDocument.removeEventListener('click', handleTabClick, { capture: true });
      cleanupScriptNotesFormatter(targetDocument);
    });
    return;
  }
  fallbackObserver?.disconnect();
  const Observer = targetDocument.defaultView?.MutationObserver ?? MutationObserver;
  fallbackObserver = new Observer(() => {
    if (fallbackScheduled) return;
    fallbackScheduled = true;
    queueMicrotask(() => {
      fallbackScheduled = false;
      formatVisibleScriptNotes(targetDocument, activeUrl, context.url, activeDefaultView);
    });
  });
  fallbackObserver.observe(targetDocument.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['style', 'class', 'hidden'],
  });
}

function cleanup(): void {
  fallbackObserver?.disconnect();
  fallbackObserver = undefined;
  fallbackScheduled = false;
  activeUrl = '';
  if (activeDocument) cleanupScriptNotesFormatter(activeDocument);
  activeDocument = undefined;
}

const entry: FeatureEntry = {
  onEnable(context) {
    activate(context);
  },
  onDisable() {
    cleanup();
  },
  onPageLoad(context) {
    activate(context);
  },
};

export default entry;
