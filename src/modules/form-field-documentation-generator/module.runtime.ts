import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { fingerprintText as hashText } from '../../core/security/hash';
import { createDefinitionMetric as metric } from '../../core/ui-kit/content';
import { isComputedVisibleElement } from '../../core/dom/visible';
import { normalizeTextLimited as cleanText } from '../../core/utils/text';
import { withoutUrlHash as normalizeTargetUrl } from '../../core/utils/url';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../platform/contracts';
import {
  hasRecognizedNetSuiteFieldStructure,
  NETSUITE_SUBLIST_SELECTORS,
  type NetSuiteFieldReference,
} from '../../core/netsuite/dom-fields';
import { getNetSuiteUrlContext, type NetSuiteUrlContext } from '../../core/netsuite/detector';
import { resolveNetSuiteUiAdapter, type NetSuiteCollectionResult } from '../../core/netsuite/ui-adapter';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { inspectionPanelCss } from '../../core/ui-kit/inspection-panel-styles';
import { createRedwoodButton, createRedwoodField, createRedwoodStatus, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { formatNumber, getLocaleSnapshot, subscribeToLocale, t } from '../../ui/i18n';

export const FORM_DOCUMENTATION_FIELD_CANDIDATE_LIMIT = 1_000;
export const FORM_DOCUMENTATION_FIELD_LIMIT = 500;
export const FORM_DOCUMENTATION_SUBLIST_CANDIDATE_LIMIT = 200;
export const FORM_DOCUMENTATION_SUBLIST_LIMIT = 100;
export const FORM_DOCUMENTATION_COLUMN_LIMIT = 2_000;
export const FORM_DOCUMENTATION_SECTION_LIMIT = 100;
export const FORM_DOCUMENTATION_LABEL_LIMIT = 300;
export const FORM_DOCUMENTATION_VALUE_LIMIT = 1_000;
export const FORM_DOCUMENTATION_HELP_LIMIT = 1_000;
export const FORM_DOCUMENTATION_TOTAL_TEXT_LIMIT = 500_000;
export const FORM_DOCUMENTATION_PREVIEW_LIMIT = 100_000;
export const FORM_DOCUMENTATION_COPY_TIMEOUT_MS = 2_500;

const OWNED_SELECTOR = [
  '[data-nsp-form-field-documentation-generator]',
  '#nsp-command-center',
  '[data-nsp-command-center]',
  '[data-nsp-command-center-host]',
  '[data-nsp-workbench]',
  '[data-nsp-workbench-host]',
  '[data-nsp-overlay-portal]',
  '[data-nsp-injected]',
  '[data-nsp-placement-lease]',
  '[id^="nsp-"]',
].join(', ');
const SENSITIVE_PATTERN = /(?:password|passwd|pwd|secret|token|credential|authorization|auth[_ -]?code|csrf|signature|private[_ -]?key|certificate|cookie|session)/i;
const SECTION_CONTAINER_SELECTOR = [
  'fieldset',
  '[data-field-group]',
  '[data-fieldgroup]',
  '[data-section-title]',
  '.uir-fieldgroup',
  '.uir-field-group',
  '.uir-form-fieldgroup',
  'section[aria-labelledby]',
].join(', ');
const SECTION_HEADING_SELECTOR = [
  ':scope > legend',
  ':scope > [data-section-title]',
  ':scope > .uir-fieldgroup-title',
  ':scope > .uir-group-title',
  ':scope > [role="heading"]',
  ':scope > h1',
  ':scope > h2',
  ':scope > h3',
  ':scope > h4',
  ':scope > h5',
  ':scope > h6',
].join(', ');

export interface FormDocumentationTargetQualification {
  allowed: boolean;
  reason?: string;
  reasonCode?: 'invalid-target' | 'target-changed' | 'blocked-document';
  url: string;
}

export interface FormDocumentationField {
  displayType: 'disabled' | 'inline' | 'normal' | 'readonly';
  helpText: string;
  id: string;
  kind: string;
  label: string;
  mandatory: boolean;
  section: string;
  sourceSignature: string;
  valuePreview: string;
}

export interface FormDocumentationSublistColumn {
  id: string;
  label: string;
}

export interface FormDocumentationSublist {
  columnCount: number;
  columns: FormDocumentationSublistColumn[];
  id: string;
  label: string;
  rowCount: number;
}

export interface FormDocumentationCapture {
  columnsCaptured: number;
  fieldCandidatesExamined: number;
  fieldCandidatesObserved: number;
  fieldsCaptured: number;
  hiddenOrOwnedFieldsExcluded: number;
  hiddenOrOwnedSublistsExcluded: number;
  sectionsCaptured: number;
  sensitiveValuesRedacted: number;
  sourceCharactersCaptured: number;
  sublistCandidatesExamined: number;
  sublistCandidatesObserved: number;
  sublistsCaptured: number;
  truncated: boolean;
}

export interface FormDocumentationReport {
  capture: FormDocumentationCapture;
  fields: FormDocumentationField[];
  page: NetSuiteUrlContext;
  qualification: FormDocumentationTargetQualification;
  sections: string[];
  sourceSignature: string;
  /** Observed DOM coverage, never a claim to the complete record schema. */
  structure: {
    complete: false;
    fields: FormDocumentationStructureState;
    sublists: FormDocumentationStructureState;
  };
  sublists: FormDocumentationSublist[];
  title: string;
  url: string;
}

export type FormDocumentationStructureState = NetSuiteCollectionResult<unknown>['status'] | 'empty';

function sanitizeText(value: string | null | undefined, limit: number): string {
  return cleanText(value, limit).replace(/https?:\/\/[^\s<>"']+/gi, (candidate) => {
    const trailing = candidate.match(/[),.;:!?]+$/)?.[0] ?? '';
    const url = trailing ? candidate.slice(0, -trailing.length) : candidate;
    return `${sanitizeNetSuiteUrl(url)}${trailing}`;
  });
}

function isBlockedFieldDocumentationDocument(root: ParentNode): boolean {
  const ownerDocument = getDocument(root);
  if (/^(?:notice|netsuite login)$/i.test(ownerDocument.title.trim()) || ownerDocument.querySelector('input[type="password"]')) return true;
  const text = cleanText(ownerDocument.body?.innerText || ownerDocument.body?.textContent, 40_000).toLowerCase();
  return /page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(text);
}

export function qualifyFormDocumentationTarget(
  expectedUrl: string,
  root: ParentNode = document,
  liveUrl = expectedUrl,
): FormDocumentationTargetQualification {
  const target = resolveSameOriginNetSuiteHttpsUrl(expectedUrl, expectedUrl);
  const safeUrl = target ? sanitizeNetSuiteUrl(target.href) : '';
  if (!target || !/^\/app\//i.test(target.pathname) || !/\.nl$/i.test(target.pathname)) {
    return { allowed: false, reason: 'Form Documentation Generator requires an HTTPS NetSuite application page.', reasonCode: 'invalid-target', url: safeUrl };
  }
  const liveTarget = resolveSameOriginNetSuiteHttpsUrl(liveUrl, expectedUrl);
  if (!liveTarget || normalizeTargetUrl(liveTarget) !== normalizeTargetUrl(target)) {
    return { allowed: false, reason: 'Form Documentation Generator target changed before capture.', reasonCode: 'target-changed', url: safeUrl };
  }
  if (isBlockedFieldDocumentationDocument(root)) {
    return {
      allowed: false,
      reason: 'Form Documentation Generator is unavailable on login, Notice, permission, error, or expired-session pages.',
      reasonCode: 'blocked-document',
      url: safeUrl,
    };
  }
  return { allowed: true, url: safeUrl };
}

const isVisible = (element: HTMLElement | undefined): boolean => isComputedVisibleElement(element, OWNED_SELECTOR);

function fieldWrapper(field: NetSuiteFieldReference): HTMLElement {
  return field.labelElement.closest<HTMLElement>('.uir-field-wrapper, [data-field-name], [data-field-id], td, tr') ?? field.labelElement;
}

function fieldSection(field: NetSuiteFieldReference): string {
  const ownerDocument = field.labelElement.ownerDocument;
  const container = field.labelElement.closest<HTMLElement>(SECTION_CONTAINER_SELECTOR);
  if (!container) return 'General';
  const labelledBy = container.getAttribute('aria-labelledby')
    ?.split(/\s+/)
    .slice(0, 20)
    .map((id) => ownerDocument.getElementById(id)?.textContent)
    .filter(Boolean)
    .join(' ');
  const explicit = container.getAttribute('data-section-title')
    ?? container.getAttribute('data-label')
    ?? container.getAttribute('aria-label');
  const heading = container.querySelector<HTMLElement>(SECTION_HEADING_SELECTOR)?.textContent;
  return sanitizeText(labelledBy || explicit || heading, FORM_DOCUMENTATION_LABEL_LIMIT) || 'General';
}

function fieldHelp(field: NetSuiteFieldReference): string {
  const ownerDocument = field.labelElement.ownerDocument;
  const nodes = [field.labelElement, field.valueElement].filter((node): node is HTMLElement => Boolean(node));
  const parts: string[] = [];
  const seen = new Set<string>();
  const add = (value: string | null | undefined): void => {
    const text = sanitizeText(value, FORM_DOCUMENTATION_HELP_LIMIT);
    if (!text || seen.has(text)) return;
    seen.add(text);
    parts.push(text);
  };
  for (const node of nodes) {
    add(node.getAttribute('aria-description'));
    add(node.getAttribute('data-help'));
    add(node.getAttribute('data-tooltip'));
    add(node.getAttribute('title'));
    for (const id of (node.getAttribute('aria-describedby') ?? '').split(/\s+/).slice(0, 20)) {
      const description = id ? ownerDocument.getElementById(id) : null;
      if (description && isVisible(description)) add(description.textContent);
    }
  }
  return cleanText(parts.join(' · '), FORM_DOCUMENTATION_HELP_LIMIT);
}

function fieldMandatory(field: NetSuiteFieldReference): boolean {
  const wrapper = fieldWrapper(field);
  const value = field.valueElement;
  return /\*\s*$/.test(field.label)
    || wrapper.getAttribute('data-required') === 'true'
    || wrapper.getAttribute('data-required') === 'T'
    || field.labelElement.getAttribute('aria-required') === 'true'
    || value?.getAttribute('aria-required') === 'true'
    || Boolean(value?.hasAttribute('required'))
    || Boolean(wrapper.querySelector('.uir-required-icon, [data-required="true"], [data-required="T"]'));
}

function fieldDisplayType(field: NetSuiteFieldReference): FormDocumentationField['displayType'] {
  const value = field.valueElement;
  // Native controls can belong to the embedded document's realm.
  if (!value || !['INPUT', 'SELECT', 'TEXTAREA'].includes(value.tagName)) return 'inline';
  const control = value as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  if (control.disabled || control.getAttribute('aria-disabled') === 'true') return 'disabled';
  if ('readOnly' in control && control.readOnly) return 'readonly';
  return 'normal';
}

function emptyCapture(): FormDocumentationCapture {
  return {
    columnsCaptured: 0,
    fieldCandidatesExamined: 0,
    fieldCandidatesObserved: 0,
    fieldsCaptured: 0,
    hiddenOrOwnedFieldsExcluded: 0,
    hiddenOrOwnedSublistsExcluded: 0,
    sectionsCaptured: 0,
    sensitiveValuesRedacted: 0,
    sourceCharactersCaptured: 0,
    sublistCandidatesExamined: 0,
    sublistCandidatesObserved: 0,
    sublistsCaptured: 0,
    truncated: false,
  };
}

export function buildFormDocumentationReport(
  url: string,
  root: ParentNode = document,
  liveUrl = url,
): FormDocumentationReport {
  const qualification = qualifyFormDocumentationTarget(url, root, liveUrl);
  const capture = emptyCapture();
  const page = getNetSuiteUrlContext(qualification.url || url, root);
  const title = sanitizeText(getDocument(root).title, FORM_DOCUMENTATION_LABEL_LIMIT);
  if (!qualification.allowed) {
    return {
      capture,
      fields: [],
      page,
      qualification,
      sections: [],
      sourceSignature: hashText(`${qualification.url}\nunsupported`),
      structure: { complete: false, fields: 'unsupported', sublists: 'unsupported' },
      sublists: [],
      title,
      url: qualification.url,
    };
  }

  const adapter = resolveNetSuiteUiAdapter(root);
  const fieldResult = adapter.collectFieldsResult(FORM_DOCUMENTATION_FIELD_CANDIDATE_LIMIT + 1);
  const sublistResult = adapter.collectSublistsResult(FORM_DOCUMENTATION_SUBLIST_CANDIDATE_LIMIT + 1);
  const collectionState = (result: NetSuiteCollectionResult<unknown>, recognized: boolean): FormDocumentationStructureState => {
    if (result.status !== 'available' && result.status !== 'partial') return result.status;
    // Classic/Redwood advertise collectors, not proof that this document has
    // the corresponding structure. Do not turn missing structure into zero.
    if (!recognized) return 'unknown';
    return result.status;
  };
  const structure: FormDocumentationReport['structure'] = {
    complete: false,
    fields: collectionState(fieldResult, hasRecognizedNetSuiteFieldStructure(root)),
    sublists: collectionState(sublistResult, [...root.querySelectorAll<HTMLElement>(NETSUITE_SUBLIST_SELECTORS.join(','))].some((node) => !node.closest(OWNED_SELECTOR))),
  };
  const fieldsWithSentinel = fieldResult.items;
  capture.fieldCandidatesObserved = fieldsWithSentinel.length;
  capture.fieldCandidatesExamined = Math.min(fieldsWithSentinel.length, FORM_DOCUMENTATION_FIELD_CANDIDATE_LIMIT);
  capture.truncated = fieldsWithSentinel.length > FORM_DOCUMENTATION_FIELD_CANDIDATE_LIMIT;
  const fields: FormDocumentationField[] = [];
  const sections = new Set<string>();
  let textBudget = 0;

  for (const field of fieldsWithSentinel.slice(0, FORM_DOCUMENTATION_FIELD_CANDIDATE_LIMIT)) {
    if (
      !isVisible(field.labelElement)
      || Boolean(field.valueElement && !isVisible(field.valueElement))
      || field.fieldKind === 'hidden'
    ) {
      capture.hiddenOrOwnedFieldsExcluded += 1;
      continue;
    }
    if (fields.length >= FORM_DOCUMENTATION_FIELD_LIMIT) {
      capture.truncated = true;
      break;
    }
    const id = sanitizeText(field.id, FORM_DOCUMENTATION_LABEL_LIMIT);
    const label = sanitizeText(field.label, FORM_DOCUMENTATION_LABEL_LIMIT);
    const section = fieldSection(field);
    const sensitive = SENSITIVE_PATTERN.test(`${id} ${label}`);
    const observedHelp = fieldHelp(field);
    const helpText = sensitive && observedHelp ? '[redacted]' : observedHelp;
    const rawValue = sanitizeText(field.value, FORM_DOCUMENTATION_VALUE_LIMIT);
    const valuePreview = sensitive && rawValue ? '[redacted]' : rawValue;
    if (sensitive && rawValue) capture.sensitiveValuesRedacted += 1;
    const evidenceCharacters = id.length + label.length + section.length + helpText.length + valuePreview.length;
    if (textBudget + evidenceCharacters > FORM_DOCUMENTATION_TOTAL_TEXT_LIMIT) {
      capture.truncated = true;
      break;
    }
    textBudget += evidenceCharacters;
    sections.add(section);
    const displayType = fieldDisplayType(field);
    const mandatory = fieldMandatory(field);
    const signature = hashText([id, label, field.fieldKind, displayType, mandatory ? 'required' : 'optional', section, helpText, valuePreview].join('\n'));
    fields.push({ displayType, helpText, id, kind: field.fieldKind, label, mandatory, section, sourceSignature: signature, valuePreview });
  }

  const sublistsWithSentinel = sublistResult.items;
  capture.sublistCandidatesObserved = sublistsWithSentinel.length;
  capture.sublistCandidatesExamined = Math.min(sublistsWithSentinel.length, FORM_DOCUMENTATION_SUBLIST_CANDIDATE_LIMIT);
  if (sublistsWithSentinel.length > FORM_DOCUMENTATION_SUBLIST_CANDIDATE_LIMIT) capture.truncated = true;
  const sublists: FormDocumentationSublist[] = [];
  let columnsCaptured = 0;

  for (const sublist of sublistsWithSentinel.slice(0, FORM_DOCUMENTATION_SUBLIST_CANDIDATE_LIMIT)) {
    if (!isVisible(sublist.element)) {
      capture.hiddenOrOwnedSublistsExcluded += 1;
      continue;
    }
    if (sublists.length >= FORM_DOCUMENTATION_SUBLIST_LIMIT) {
      capture.truncated = true;
      break;
    }
    const id = sanitizeText(sublist.id, FORM_DOCUMENTATION_LABEL_LIMIT);
    const label = sanitizeText(sublist.label, FORM_DOCUMENTATION_LABEL_LIMIT);
    if (textBudget + id.length + label.length > FORM_DOCUMENTATION_TOTAL_TEXT_LIMIT) {
      capture.truncated = true;
      break;
    }
    textBudget += id.length + label.length;
    const columns: FormDocumentationSublistColumn[] = [];
    for (const column of sublist.columns) {
      if (columnsCaptured >= FORM_DOCUMENTATION_COLUMN_LIMIT) {
        capture.truncated = true;
        break;
      }
      const columnId = sanitizeText(column.id || '', FORM_DOCUMENTATION_LABEL_LIMIT);
      const columnLabel = sanitizeText(column.label, FORM_DOCUMENTATION_LABEL_LIMIT);
      if (textBudget + columnId.length + columnLabel.length > FORM_DOCUMENTATION_TOTAL_TEXT_LIMIT) {
        capture.truncated = true;
        break;
      }
      textBudget += columnId.length + columnLabel.length;
      columns.push({ id: columnId, label: columnLabel });
      columnsCaptured += 1;
    }
    sublists.push({ columnCount: sublist.columnCount, columns, id, label, rowCount: sublist.rowCount });
  }

  const sectionList = [...sections].sort().slice(0, FORM_DOCUMENTATION_SECTION_LIMIT);
  if (sections.size > FORM_DOCUMENTATION_SECTION_LIMIT) capture.truncated = true;
  capture.columnsCaptured = columnsCaptured;
  capture.fieldsCaptured = fields.length;
  capture.sectionsCaptured = sectionList.length;
  capture.sourceCharactersCaptured = textBudget;
  capture.sublistsCaptured = sublists.length;
  if (structure.fields === 'available' && !fields.length) structure.fields = 'empty';
  if (structure.sublists === 'available' && !sublists.length) structure.sublists = 'empty';
  return {
    capture,
    fields,
    page,
    qualification,
    sections: sectionList,
    sourceSignature: hashText(`${qualification.url}\n${JSON.stringify(structure)}\n${fields.map((field) => field.sourceSignature).join('\n')}\n${JSON.stringify(sublists)}`),
    structure,
    sublists,
    title,
    url: qualification.url,
  };
}

function escapeMarkdownCell(value: string | number | boolean): string {
  return String(value).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function serializeFormDocumentationMarkdown(report: FormDocumentationReport): string {
  return [
    '# NetSuite form documentation',
    '',
    `Source: ${report.url}`,
    `Page type: ${report.page.pageType}`,
    `UI mode: ${report.page.uiMode}`,
    `Fields captured: ${report.capture.fieldsCaptured}`,
    `Sublists captured: ${report.capture.sublistsCaptured}`,
    `Capture truncated: ${report.capture.truncated ? 'yes' : 'no'}`,
    `Field structure: ${report.structure.fields}`,
    `Sublist structure: ${report.structure.sublists}`,
    'Coverage: visible and loaded DOM evidence only; not the full record schema.',
    '',
    '## Sections',
    '',
    ...(report.sections.length ? report.sections.map((section) => `- ${escapeMarkdownCell(section)}`) : ['- None detected']),
    '',
    '## Fields',
    '',
    '| Section | Field ID | Label | Kind | Display | Mandatory | Visible help | Visible value preview |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...report.fields.map((field) =>
      `| ${escapeMarkdownCell(field.section)} | ${escapeMarkdownCell(field.id)} | ${escapeMarkdownCell(field.label)} | ${escapeMarkdownCell(field.kind)} | ${field.displayType} | ${field.mandatory ? 'Yes' : 'No'} | ${escapeMarkdownCell(field.helpText)} | ${escapeMarkdownCell(field.valuePreview)} |`,
    ),
    '',
    '## Sublists',
    '',
    '| Sublist ID | Label | Loaded rows | Observed columns | Captured columns |',
    '| --- | --- | ---: | ---: | --- |',
    ...report.sublists.map((sublist) =>
      `| ${escapeMarkdownCell(sublist.id)} | ${escapeMarkdownCell(sublist.label)} | ${sublist.rowCount} | ${sublist.columnCount} | ${escapeMarkdownCell(sublist.columns.map((column) => column.id || column.label).join(', '))} |`,
    ),
  ].join('\n');
}

export function renderFormFieldDocumentationGeneratorPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
  helpers?: FeaturePanelHelpers,
): void {
  if (context.scope?.signal.aborted) return;
  const ownerDocument = container.ownerDocument;
  let invalidated = false;
  let actionInFlight = false;
  let state: 'report' | 'refreshing' | 'refreshed' | 'copying-markdown' | 'copying-json' | 'copied-markdown' | 'copied-json' | 'copy-failed' | 'evidence-changed' = 'report';
  let copiedCharacters = 0;
  const root = ownerDocument.createElement('div');
  root.dataset.nspFormFieldDocumentationGenerator = '1';
  root.className = 'nsp-rds-scope nsp-inspection-panel';
  const style = ownerDocument.createElement('style');
  style.textContent = inspectionPanelCss;
  const note = ownerDocument.createElement('p');
  note.className = 'nsp-inspection-panel__muted';
  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'nsp-inspection-panel__toolbar';
  const refreshButton = createRedwoodButton(ownerDocument, { label: '', icon: 'refresh' });
  refreshButton.dataset.testid = 'form-doc-refresh';
  const copyMarkdownButton = createRedwoodButton(ownerDocument, { label: '', icon: 'copy', variant: 'primary' });
  copyMarkdownButton.dataset.testid = 'form-doc-copy-markdown';
  const copyJsonButton = createRedwoodButton(ownerDocument, { label: '', icon: 'copy' });
  copyJsonButton.dataset.testid = 'form-doc-copy-json';
  toolbar.append(refreshButton, copyMarkdownButton, copyJsonButton);
  const status = createRedwoodStatus(ownerDocument);
  status.element.dataset.testid = 'form-doc-status';
  const metrics = ownerDocument.createElement('dl');
  metrics.className = 'nsp-inspection-panel__metrics';
  const preview = ownerDocument.createElement('textarea');
  preview.rows = 18;
  preview.readOnly = true;
  preview.className = 'nsp-inspection-panel__preview';
  preview.dataset.testid = 'form-doc-preview';
  preview.lang = 'en';
  const previewField = createRedwoodField(ownerDocument, { control: preview, label: '' });
  const previewLabel = previewField.element.querySelector<HTMLElement>('.nsp-rds-field-label')!;
  root.append(style, note, toolbar, status.element, metrics, previewField.element);
  container.replaceChildren(root);

  const session = createInspectionPanelSession(root, context, 'form-field-documentation-generator', () => {
    invalidated = true;
    actionInFlight = false;
    state = 'report';
    helpers?.setBusy(false);
    for (const button of [refreshButton, copyMarkdownButton, copyJsonButton]) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'false');
    }
    setRedwoodButtonLabel(refreshButton, t('formDocRefresh', 'Refresh visible form'));
    setRedwoodButtonLabel(copyMarkdownButton, t('formDocCopyMarkdown', 'Copy Markdown'));
    setRedwoodButtonLabel(copyJsonButton, t('formDocCopyJson', 'Copy report JSON'));
    const text = t('formDocTargetChanged', 'The page target changed. Reopen Form Documentation Generator to capture this page.');
    status.setText(text, { busy: false });
    status.setTone('warning');
    helpers?.setStatus({ text, tone: 'warning' });
  });
  const { target } = session;
  const { contentDocument, expectedUrl } = target;
  let report = buildFormDocumentationReport(expectedUrl, contentDocument, target.liveUrl());
  const readable = (value: FormDocumentationStructureState): boolean => ['available', 'partial', 'empty'].includes(value);
  const hasRecognizedStructure = (): boolean => readable(report.structure.fields) || readable(report.structure.sublists);
  const message = (key: string, fallback: string, values: Record<string, string | number>): string =>
    t(key, fallback).replace(/\{([A-Za-z]+)\}/g, (token, key: string) =>
      Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : token,
    );
  const setBusy = (busy: boolean): void => {
    actionInFlight = busy;
    helpers?.setBusy(busy);
    for (const button of [refreshButton, copyMarkdownButton, copyJsonButton]) {
      button.disabled = invalidated || busy || !report.qualification.allowed
        || (button !== refreshButton && (!hasRecognizedStructure() || state === 'evidence-changed'));
      button.setAttribute('aria-busy', busy ? 'true' : 'false');
    }
  };

  const renderLabels = (): void => {
    root.lang = getLocaleSnapshot().language;
    note.textContent = t('formDocNote', 'Documents only visible form evidence. No hidden metadata is loaded, and no NetSuite field or control is changed. Exports use stable English headings and technical JSON keys.');
    previewLabel.textContent = t('formDocPreview', 'Markdown preview (English export)');
    setRedwoodButtonLabel(refreshButton, state === 'refreshing' ? t('formDocRefreshing', 'Refreshing...') : t('formDocRefresh', 'Refresh visible form'));
    setRedwoodButtonLabel(copyMarkdownButton, state === 'copying-markdown' ? t('formDocCopying', 'Copying...') : t('formDocCopyMarkdown', 'Copy Markdown'));
    setRedwoodButtonLabel(copyJsonButton, state === 'copying-json' ? t('formDocCopying', 'Copying...') : t('formDocCopyJson', 'Copy report JSON'));
    metrics.replaceChildren(
      metric(ownerDocument, t('formDocFields', 'Fields'), formatNumber(report.capture.fieldsCaptured)),
      metric(ownerDocument, t('formDocSections', 'Sections'), formatNumber(report.capture.sectionsCaptured)),
      metric(ownerDocument, t('formDocSublists', 'Sublists'), formatNumber(report.capture.sublistsCaptured)),
      metric(ownerDocument, t('formDocColumns', 'Columns'), formatNumber(report.capture.columnsCaptured)),
    );
    let text: string;
    let tone: 'neutral' | 'warning' | 'danger' | 'success' = 'neutral';
    if (invalidated) {
      text = t('formDocTargetChanged', 'The page target changed. Reopen Form Documentation Generator to capture this page.');
      tone = 'warning';
    } else if (!report.qualification.allowed) {
      text = report.qualification.reasonCode === 'blocked-document'
        ? t('formDocBlocked', 'Documentation is unavailable on login, Notice, permission, error, or expired-session pages.')
        : report.qualification.reasonCode === 'target-changed'
          ? t('formDocTargetChanged', 'The page target changed. Reopen Form Documentation Generator to capture this page.')
          : t('formDocInvalidTarget', 'Open an HTTPS NetSuite application form to use this tool.');
      tone = 'warning';
    } else if (state === 'refreshing') {
      text = t('formDocRefreshingEvidence', 'Refreshing visible form evidence...');
    } else if (state.startsWith('copying-')) {
      text = t('formDocCopying', 'Copying...');
    } else if (state === 'copy-failed') {
      text = t('formDocCopyFailed', 'Copy failed or timed out. Check clipboard access, then try again. No selection fallback was used.');
      tone = 'danger';
    } else if (state === 'evidence-changed') {
      text = t('formDocEvidenceChanged', 'Visible form evidence changed. Refresh before copying.');
      tone = 'warning';
    } else if (!hasRecognizedStructure()) {
      text = report.structure.fields === 'pending' || report.structure.sublists === 'pending'
        ? t('formDocStructurePending', 'The form structure is still loading. Wait, then refresh.')
        : t('formDocStructureUnknown', 'No supported form structure was recognized. This is not a confirmed empty form; nothing can be copied.');
      tone = 'warning';
    } else if (state.startsWith('copied-')) {
      text = message('formDocCopied', '{format} copied ({count} characters).', {
        format: state === 'copied-markdown' ? 'Markdown' : 'JSON', count: formatNumber(copiedCharacters),
      });
      tone = 'success';
    } else {
      const coveragePartial = report.structure.fields !== 'available' || report.structure.sublists !== 'available';
      text = [
        state === 'refreshed'
          ? message('formDocRefreshed', 'Refresh complete: {fields} visible field(s), {sublists} visible sublist(s).', { fields: formatNumber(report.fields.length), sublists: formatNumber(report.sublists.length) })
          : message('formDocCaptured', '{fields} visible field(s) and {sublists} visible sublist(s) documented.', { fields: formatNumber(report.fields.length), sublists: formatNumber(report.sublists.length) }),
        coveragePartial ? t('formDocPartial', 'Partial coverage: only recognized, visible and loaded structures are included.') : t('formDocBounded', 'Visible and loaded evidence only; not the full record schema.'),
        report.structure.fields === 'empty' && report.structure.sublists === 'empty' ? t('formDocEmpty', 'Recognized structures contain no visible items.') : '',
        report.capture.sensitiveValuesRedacted ? message('formDocRedacted', '{count} sensitive value(s) redacted', { count: formatNumber(report.capture.sensitiveValuesRedacted) }) : '',
        report.capture.hiddenOrOwnedFieldsExcluded || report.capture.hiddenOrOwnedSublistsExcluded
          ? message('formDocExcluded', '{count} hidden or owned item(s) excluded', { count: formatNumber(report.capture.hiddenOrOwnedFieldsExcluded + report.capture.hiddenOrOwnedSublistsExcluded) })
          : '',
        report.capture.truncated ? t('formDocTruncated', 'Capture truncated at the documented safety limits.') : '',
        serializeFormDocumentationMarkdown(report).length > FORM_DOCUMENTATION_PREVIEW_LIMIT ? t('formDocPreviewTruncated', 'Preview truncated; copy retains the full bounded report.') : '',
      ].filter(Boolean).join(' · ');
      if (coveragePartial || report.capture.truncated) tone = 'warning';
    }
    status.setText(text, { busy: actionInFlight });
    status.setTone(tone);
  };

  const runCopy = async (format: 'markdown' | 'json'): Promise<void> => {
    if (actionInFlight || state === 'evidence-changed' || !session.isCurrent() || !report.qualification.allowed || !hasRecognizedStructure()) return;
    const qualification = qualifyFormDocumentationTarget(expectedUrl, contentDocument, target.liveUrl());
    if (!qualification.allowed) {
      report = buildFormDocumentationReport(expectedUrl, contentDocument, target.liveUrl());
      renderLabels();
      setBusy(false);
      return;
    }
    const current = buildFormDocumentationReport(expectedUrl, contentDocument, target.liveUrl());
    if (current.sourceSignature !== report.sourceSignature) {
      state = 'evidence-changed';
      setBusy(false);
      renderLabels();
      helpers?.setStatus({ text: status.element.textContent ?? '', tone: 'warning' });
      return;
    }
    const sourceIsCurrent = (): boolean => {
      const live = buildFormDocumentationReport(expectedUrl, contentDocument, target.liveUrl());
      if (!live.qualification.allowed || live.sourceSignature !== report.sourceSignature) {
        state = 'evidence-changed';
        return false;
      }
      return true;
    };
    state = format === 'markdown' ? 'copying-markdown' : 'copying-json';
    setBusy(true);
    renderLabels();
    try {
      const text = format === 'markdown' ? serializeFormDocumentationMarkdown(report) : JSON.stringify(report, null, 2);
      await copyTextToClipboard(text, ownerDocument, { timeoutMs: FORM_DOCUMENTATION_COPY_TIMEOUT_MS, signal: session.signal, allowFallback: false });
      if (!session.isCurrent() || !sourceIsCurrent()) return;
      copiedCharacters = text.length;
      state = format === 'markdown' ? 'copied-markdown' : 'copied-json';
    } catch {
      if (!session.isCurrent() || !sourceIsCurrent()) return;
      state = 'copy-failed';
    } finally {
      if (session.isCurrent()) {
        setBusy(false);
        renderLabels();
        helpers?.setStatus({
          text: status.element.textContent ?? '',
          tone: state === 'copy-failed' ? 'error' : state.startsWith('copied-') ? 'success' : 'warning',
        });
      } else {
        actionInFlight = false;
      }
    }
  };

  const scheduleRefresh = (): void => {
    if (actionInFlight || !session.isCurrent() || !report.qualification.allowed) return;
    state = 'refreshing';
    setBusy(true);
    renderLabels();
    session.scope.timeout(() => {
      if (!session.isCurrent()) return;
      report = buildFormDocumentationReport(expectedUrl, contentDocument, target.liveUrl());
      preview.value = serializeFormDocumentationMarkdown(report).slice(0, FORM_DOCUMENTATION_PREVIEW_LIMIT);
      state = 'refreshed';
      setBusy(false);
      renderLabels();
      helpers?.setStatus({ text: status.element.textContent ?? '', tone: report.qualification.allowed && hasRecognizedStructure() ? 'neutral' : 'warning' });
    }, 0);
  };

  session.scope.listen(refreshButton, 'click', scheduleRefresh);
  session.scope.listen(copyMarkdownButton, 'click', () => void runCopy('markdown'));
  session.scope.listen(copyJsonButton, 'click', () => void runCopy('json'));
  session.scope.add(subscribeToLocale(() => {
    if (!session.scope.signal.aborted && root.isConnected) renderLabels();
  }));
  session.scope.add(() => {
    actionInFlight = false;
    helpers?.setBusy(false);
  });
  preview.value = serializeFormDocumentationMarkdown(report).slice(0, FORM_DOCUMENTATION_PREVIEW_LIMIT);
  session.isCurrent();
  setBusy(false);
  renderLabels();
  helpers?.setStatus({ text: status.element.textContent ?? '', tone: !invalidated && report.qualification.allowed && hasRecognizedStructure() ? 'neutral' : 'warning' });
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'form-field-documentation-generator', context });
  },
  renderPanel(container, context, helpers) {
    renderFormFieldDocumentationGeneratorPanel(container, context, helpers);
  },
};

export default entry;
