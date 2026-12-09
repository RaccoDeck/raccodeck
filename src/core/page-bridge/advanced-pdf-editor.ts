import { sha256Hex16 } from '../security/hash';

export const ADVANCED_PDF_TEMPLATE_PATH = '/app/common/custom/advancedprint/pdftemplate.nl';
export const ADVANCED_PDF_EDITOR_MAX_COUNT = 8;
export const ADVANCED_PDF_EDITOR_MAX_VALUE_LENGTH = 1_000_000;
export const ADVANCED_PDF_EDITOR_MAX_TOKEN_LENGTH = 256;
export const ADVANCED_PDF_SAVE_EDIT_CONTROL_ID = 'spn_multibutton_pdfsubmit';

export const ADVANCED_PDF_FIXED_SNIPPETS = Object.freeze({
  'freemarker-assign': '<#assign name = value>',
  'freemarker-comment': '<#-- TODO -->',
  'freemarker-if': '<#if condition>\n</#if>',
  'freemarker-if-close': '</#if>',
  'freemarker-if-open': '<#if condition>',
  'freemarker-list': '<#list items as item>\n</#list>',
  'freemarker-list-close': '</#list>',
  'freemarker-list-open': '<#list collection as item>',
  'freemarker-macro-close': '</#macro>',
  'freemarker-macro-open': '<#macro name>',
} as const);

export type AdvancedPdfEditorAdapter = 'ace' | 'codemirror' | 'codemirror6';
export type AdvancedPdfFixedSnippetId = keyof typeof ADVANCED_PDF_FIXED_SNIPPETS;

export type AdvancedPdfEditorSuggestion =
  | { type: 'snippet'; snippetId: AdvancedPdfFixedSnippetId }
  | {
      sourceEditorInstanceId: string;
      sourceEditorKey: string;
      sourceHash: string;
      token: string;
      type: 'existingToken';
    };

export interface AdvancedPdfEditorSnapshot {
  adapter: AdvancedPdfEditorAdapter;
  editorInstanceId: string;
  editorKey: string;
  value: string;
}

export interface AdvancedPdfEditorSnapshotResult {
  snapshots: AdvancedPdfEditorSnapshot[];
  templateId: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, required: readonly string[]): boolean {
  const keys = Object.keys(value);
  return keys.length === required.length
    && required.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

export function isAdvancedPdfTemplateId(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);
}

export function advancedPdfEditorAdapterForKey(
  editorKey: unknown,
): AdvancedPdfEditorAdapter | undefined {
  if (typeof editorKey !== 'string') return undefined;
  const match = /^(ace|codemirror|codemirror6):([0-7])$/.exec(editorKey);
  return match?.[1] as AdvancedPdfEditorAdapter | undefined;
}

export function isAdvancedPdfEditorKey(value: unknown): value is string {
  return advancedPdfEditorAdapterForKey(value) !== undefined;
}

export function isAdvancedPdfEditorInstanceId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
}

export function isAdvancedPdfExistingToken(value: unknown): value is string {
  return typeof value === 'string'
    && value.length <= ADVANCED_PDF_EDITOR_MAX_TOKEN_LENGTH
    && /^\$\{[^{}\r\n\u0000-\u001f\u007f]{1,252}\}$/.test(value);
}

export function advancedPdfSuggestionText(
  suggestion: AdvancedPdfEditorSuggestion,
): string | undefined {
  if (suggestion.type === 'snippet') {
    return ADVANCED_PDF_FIXED_SNIPPETS[suggestion.snippetId];
  }
  return isAdvancedPdfExistingToken(suggestion.token) ? suggestion.token : undefined;
}

export function isAdvancedPdfEditorSuggestion(
  value: unknown,
): value is AdvancedPdfEditorSuggestion {
  if (!isRecord(value) || typeof value.type !== 'string') return false;
  if (value.type === 'snippet') {
    return hasOnlyKeys(value, ['snippetId', 'type'])
      && typeof value.snippetId === 'string'
      && Object.prototype.hasOwnProperty.call(ADVANCED_PDF_FIXED_SNIPPETS, value.snippetId);
  }
  return value.type === 'existingToken'
    && hasOnlyKeys(
      value,
      ['sourceEditorInstanceId', 'sourceEditorKey', 'sourceHash', 'token', 'type'],
    )
    && isAdvancedPdfEditorInstanceId(value.sourceEditorInstanceId)
    && isAdvancedPdfEditorKey(value.sourceEditorKey)
    && typeof value.sourceHash === 'string'
    && /^[a-f0-9]{16}$/.test(value.sourceHash)
    && isAdvancedPdfExistingToken(value.token);
}

export function advancedPdfEditorContentHash(value: string): string {
  return sha256Hex16(value);
}

export function advancedPdfTemplateUrlMatches(value: string, templateId: string): boolean {
  if (!isAdvancedPdfTemplateId(templateId)) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:'
      && !parsed.username
      && !parsed.password
      && !parsed.port
      && /(^|\.)netsuite(?:-staging)?\.com$/i.test(parsed.hostname)
      && parsed.pathname === ADVANCED_PDF_TEMPLATE_PATH
      && parsed.searchParams.getAll('id').length === 1
      && parsed.searchParams.get('id') === templateId;
  } catch {
    return false;
  }
}

export function isAdvancedPdfEditorSnapshotResult(
  value: unknown,
  expectedTemplateId?: string,
): value is AdvancedPdfEditorSnapshotResult {
  if (
    !isRecord(value)
    || !hasOnlyKeys(value, ['snapshots', 'templateId'])
    || !isAdvancedPdfTemplateId(value.templateId)
    || (expectedTemplateId !== undefined && value.templateId !== expectedTemplateId)
    || !Array.isArray(value.snapshots)
    || value.snapshots.length > ADVANCED_PDF_EDITOR_MAX_COUNT * 3
  ) {
    return false;
  }
  const keys = new Set<string>();
  const instanceIds = new Set<string>();
  return value.snapshots.every((snapshot) => {
    if (
      !isRecord(snapshot)
      || !hasOnlyKeys(snapshot, ['adapter', 'editorInstanceId', 'editorKey', 'value'])
      || (snapshot.adapter !== 'ace'
        && snapshot.adapter !== 'codemirror'
        && snapshot.adapter !== 'codemirror6')
      || !isAdvancedPdfEditorInstanceId(snapshot.editorInstanceId)
      || !isAdvancedPdfEditorKey(snapshot.editorKey)
      || advancedPdfEditorAdapterForKey(snapshot.editorKey) !== snapshot.adapter
      || typeof snapshot.value !== 'string'
      || snapshot.value.length > ADVANCED_PDF_EDITOR_MAX_VALUE_LENGTH
      || keys.has(snapshot.editorKey)
      || instanceIds.has(snapshot.editorInstanceId)
    ) {
      return false;
    }
    keys.add(snapshot.editorKey);
    instanceIds.add(snapshot.editorInstanceId);
    return true;
  });
}

function boundedFingerprintPart(value: string | null): string | undefined {
  const normalized = value ?? '';
  return normalized.length <= 1_024 && !/[\u0000-\u001f\u007f]/.test(normalized)
    ? normalized
    : undefined;
}

export function advancedPdfSaveEditControlFingerprint(
  control: Element | null,
  templateId: string,
): string | undefined {
  const tagName = control?.tagName.toLowerCase();
  if (
    !control
    || !isAdvancedPdfTemplateId(templateId)
    || control.id !== ADVANCED_PDF_SAVE_EDIT_CONTROL_ID
    || (tagName !== 'span' && tagName !== 'div')
  ) {
    return undefined;
  }
  const redwoodMain = tagName === 'div'
    ? control.querySelector('#btn_multibutton_pdfsubmit')
    : null;
  const redwoodArrow = tagName === 'div'
    ? control.querySelector('#child_multibutton_pdfsubmit')
    : null;
  if (tagName === 'div' && (
    !control.classList.contains('uir-multibutton')
    || redwoodMain?.tagName.toLowerCase() !== 'button'
    || redwoodArrow?.tagName.toLowerCase() !== 'div'
    || !/^getNLMultiButtonByName\((['"])(multibutton_pdfsubmit)\1\)\.onMainButtonClick\(this\);return false;$/.test(
      redwoodMain.getAttribute('onclick') ?? '',
    )
    || !/^getNLMultiButtonByName\((['"])(multibutton_pdfsubmit)\1\)\.onDropDownClick\(this, event\);$/.test(
      redwoodArrow.getAttribute('onclick') ?? '',
    )
  )) return undefined;
  const parts = [
    'advanced-pdf-save-edit-control-v2',
    templateId,
    control.tagName.toLowerCase(),
    control.id,
    control.getAttribute('class'),
    control.getAttribute('data-widget'),
    control.getAttribute('role'),
    control.getAttribute('aria-label'),
    control.getAttribute('title'),
    control.getAttribute('onclick'),
    redwoodMain?.tagName.toLowerCase() ?? '',
    redwoodMain?.getAttribute('class') ?? '',
    redwoodMain?.getAttribute('onclick') ?? '',
    redwoodArrow?.tagName.toLowerCase() ?? '',
    redwoodArrow?.getAttribute('class') ?? '',
    redwoodArrow?.getAttribute('onclick') ?? '',
  ].map(boundedFingerprintPart);
  if (parts.some((part) => part === undefined)) return undefined;
  return sha256Hex16((parts as string[]).join('\n'));
}
