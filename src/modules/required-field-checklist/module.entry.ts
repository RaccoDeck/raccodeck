import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { copyTextToClipboard as copyText } from '../../core/dom/clipboard';
import { isNetSuiteBlockedDocument } from '../../core/netsuite/blocked-document';
import { normalizeTextLimited } from '../../core/utils/text';
import { withoutUrlHash as normalizeTargetUrl } from '../../core/utils/url';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { getNetSuiteFieldIdFromLabel, type NetSuiteFieldReference } from '../../core/netsuite/dom-fields';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { createStatusRegion } from '../../core/ui-kit/status-region';
import { openWorkbench } from '../../core/ui-kit/workbench';

export const REQUIRED_FIELD_CANDIDATE_LIMIT = 1_000;
export const REQUIRED_FIELD_RESULT_LIMIT = 500;
export const REQUIRED_FIELD_TEXT_LIMIT = 2_000;
export const REQUIRED_FIELD_COPY_TIMEOUT_MS = 2_500;

const OWNED_SELECTOR = [
  '#nsp-command-center',
  '[data-nsp-command-center]',
  '[data-nsp-command-center-host]',
  '[data-nsp-workbench]',
  '[data-nsp-workbench-host]',
  '[data-nsp-overlay-portal]',
  '[id^="nsp-"]',
].join(', ');
const SENSITIVE_FIELD_PATTERN = /(?:password|passwd|pwd|secret|token|credential|authorization|auth[_ -]?code|csrf|signature|private[_ -]?key|certificate|cookie|session)/i;

export interface RequiredFieldStatus {
  id: string;
  isEmpty: boolean;
  label: string;
  reason: string;
  redacted: boolean;
  value: string;
}

export interface RequiredFieldChecklist {
  capture: {
    candidatesCaptured: number;
    candidatesTotal: number;
    fieldsCaptured: number;
    hiddenRequiredFieldsExcluded: number;
    sensitiveValuesRedacted: number;
    truncated: boolean;
  };
  emptyCount: number;
  fields: RequiredFieldStatus[];
  requiredCount: number;
  supportedPage: boolean;
  supportReason?: string;
  url: string;
}

export interface RequiredFieldTargetQualification {
  allowed: boolean;
  reason?: string;
  url: string;
}

const cleanText = (value: string | null | undefined, limit = REQUIRED_FIELD_TEXT_LIMIT): string => normalizeTextLimited(value, limit);

function isHidden(element: HTMLElement): boolean {
  if (element instanceof HTMLInputElement && element.type.toLowerCase() === 'hidden') return true;
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true' || current.matches(OWNED_SELECTOR)) return true;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return true;
  }
  return false;
}

function normalizeFieldId(value: string | null | undefined): string | undefined {
  const normalized = (value ?? '')
    .trim()
    .split(/\s+/)[0]
    ?.replace(/_fs_lbl(?:_uir_label)?$/i, '')
    .replace(/_lbl(?:_uir_label)?$/i, '')
    .replace(/_(?:fs|val|display)$/i, '')
    .toLowerCase();
  return normalized && /^[a-z0-9_]+$/i.test(normalized) ? normalized : undefined;
}

function getFieldIdFromInput(element: HTMLElement): string | undefined {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
    return normalizeFieldId(element.name || element.id || element.getAttribute('aria-labelledby'));
  }
  return undefined;
}

function findElementById(root: ParentNode, id: string): HTMLElement | null {
  if ('nodeType' in root && root.nodeType === Node.DOCUMENT_NODE) {
    return (root as Document).getElementById(id);
  }

  return root.ownerDocument?.getElementById(id) ?? null;
}

const isBlockedDocument = (root: ParentNode): boolean => {
  const doc = getDocument(root);
  const text = cleanText(doc.body?.innerText || doc.body?.textContent || '', 40_000).toLowerCase();
  return isNetSuiteBlockedDocument(doc, text);
};

export function qualifyRequiredFieldChecklistTarget(
  expectedUrl: string,
  root: ParentNode = document,
  liveUrl = location.href,
): RequiredFieldTargetQualification {
  const target = resolveSameOriginNetSuiteHttpsUrl(expectedUrl, expectedUrl);
  const safeUrl = target ? sanitizeNetSuiteUrl(target.href) : '';
  if (!target || !/^\/app\//i.test(target.pathname) || !/\.nl$/i.test(target.pathname)) {
    return {
      allowed: false,
      reason: 'Required Field Checklist requires an HTTPS NetSuite application page.',
      url: safeUrl,
    };
  }
  const liveTarget = resolveSameOriginNetSuiteHttpsUrl(liveUrl, expectedUrl);
  if (!liveTarget || normalizeTargetUrl(liveTarget) !== normalizeTargetUrl(target)) {
    return {
      allowed: false,
      reason: 'Required Field Checklist target changed before the operation started.',
      url: safeUrl,
    };
  }
  if (isBlockedDocument(root)) {
    return {
      allowed: false,
      reason: 'Required Field Checklist is unavailable on login, Notice, permission, error, or expired-session pages.',
      url: safeUrl,
    };
  }
  return { allowed: true, url: safeUrl };
}

function collectRequiredHints(root: ParentNode): Map<string, string> {
  const hints = new Map<string, string>();
  const add = (id: string | undefined, reason: string) => {
    if (!id || hints.has(id)) return;
    hints.set(id.toLowerCase(), reason);
  };

  for (const wrapper of Array.from(root.querySelectorAll<HTMLElement>('.uir-field-wrapper, [data-nsps-type="field"]')).slice(0, REQUIRED_FIELD_CANDIDATE_LIMIT)) {
    const required =
      wrapper.getAttribute('data-required') === 'true' ||
      wrapper.getAttribute('data-required') === 'T' ||
      wrapper.querySelector('[data-required="true"], [aria-required="true"], [required]') !== null ||
      /\*\s*$/.test(cleanText(wrapper.querySelector<HTMLElement>('[data-nsps-type="label"], .uir-label-span, label')?.textContent));

    if (!required) continue;
    const label = wrapper.querySelector<HTMLElement>('[data-nsps-type="label"], .uir-label-span, label, [id$="_fs_lbl"]');
    const input = wrapper.querySelector<HTMLElement>('input, textarea, select, [id$="_fs"], [id$="_val"]');
    add(label ? getNetSuiteFieldIdFromLabel(label) : undefined, 'field wrapper marked required');
    add(getFieldIdFromInput(input as HTMLElement), 'field wrapper marked required');
    add(normalizeFieldId(wrapper.getAttribute('data-field-name')), 'field wrapper marked required');
  }

  for (const element of Array.from(root.querySelectorAll<HTMLElement>('[required], [aria-required="true"], [data-required="true"], [data-required="T"]')).slice(0, REQUIRED_FIELD_CANDIDATE_LIMIT)) {
    if (isHidden(element)) continue;
    add(getFieldIdFromInput(element), 'input marked required');
    const labelId = element.getAttribute('aria-labelledby')?.trim().split(/\s+/)[0];
    const label = labelId ? findElementById(root, labelId) : undefined;
    add(label ? getNetSuiteFieldIdFromLabel(label) : undefined, 'input marked required');
  }

  for (const label of Array.from(root.querySelectorAll<HTMLElement>('[id$="_fs_lbl"], .uir-label-span, label')).slice(0, REQUIRED_FIELD_CANDIDATE_LIMIT)) {
    if (isHidden(label) || !/(?:^|\s)\*\s*$/.test(cleanText(label.textContent))) continue;
    add(getNetSuiteFieldIdFromLabel(label), 'label contains required marker');
  }

  return hints;
}

function readChecklistValue(field: NetSuiteFieldReference, root: ParentNode): string {
  const element = field.valueElement;
  if (element instanceof HTMLInputElement) {
    const type = element.type.toLowerCase();
    if (type === 'checkbox') return element.checked ? 'Checked' : '';
    if (type === 'radio') {
      const radios = element.name
        ? Array.from(root.querySelectorAll<HTMLInputElement>('input[type="radio"]')).filter((radio) => radio.name === element.name)
        : [element];
      return radios.some((radio) => radio.checked) ? 'Selected' : '';
    }
  }
  return cleanText(field.value);
}

function emptyChecklist(url: string, reason: string): RequiredFieldChecklist {
  return {
    capture: {
      candidatesCaptured: 0,
      candidatesTotal: 0,
      fieldsCaptured: 0,
      hiddenRequiredFieldsExcluded: 0,
      sensitiveValuesRedacted: 0,
      truncated: false,
    },
    emptyCount: 0,
    fields: [],
    requiredCount: 0,
    supportedPage: false,
    supportReason: reason,
    url,
  };
}

export function buildRequiredFieldChecklist(
  root: ParentNode = document,
  url = location.href,
  liveUrl = url,
): RequiredFieldChecklist {
  const qualification = qualifyRequiredFieldChecklistTarget(url, root, liveUrl);
  if (!qualification.allowed) return emptyChecklist(qualification.url, qualification.reason ?? 'Unsupported page.');

  const requiredHints = collectRequiredHints(root);
  const allCandidates = resolveNetSuiteUiAdapter(root).collectFields(REQUIRED_FIELD_CANDIDATE_LIMIT + 1);
  const candidates = allCandidates.slice(0, REQUIRED_FIELD_CANDIDATE_LIMIT);
  let hiddenRequiredFieldsExcluded = 0;
  let sensitiveValuesRedacted = 0;
  const eligible = candidates
    .filter((field) => {
      if (!requiredHints.has(field.id)) return false;
      const hidden = isHidden(field.labelElement) || Boolean(field.valueElement && isHidden(field.valueElement)) || field.fieldKind === 'hidden';
      if (hidden) hiddenRequiredFieldsExcluded += 1;
      return !hidden;
    })
    .map((field) => {
      const rawValue = readChecklistValue(field, root);
      const redacted = Boolean(rawValue) && SENSITIVE_FIELD_PATTERN.test(`${field.id} ${field.label}`);
      if (redacted) sensitiveValuesRedacted += 1;
      return {
      id: field.id,
      isEmpty: rawValue.length === 0,
      label: cleanText(field.label.replace(/\s*\*+\s*$/, '')),
      reason: requiredHints.get(field.id) ?? 'required',
      redacted,
      value: redacted ? '[redacted]' : rawValue,
      };
    });
  const fields = eligible.slice(0, REQUIRED_FIELD_RESULT_LIMIT);

  return {
    capture: {
      candidatesCaptured: candidates.length,
      candidatesTotal: allCandidates.length,
      fieldsCaptured: fields.length,
      hiddenRequiredFieldsExcluded,
      sensitiveValuesRedacted,
      truncated: allCandidates.length > candidates.length || eligible.length > fields.length,
    },
    emptyCount: fields.filter((field) => field.isEmpty).length,
    fields,
    requiredCount: fields.length,
    supportedPage: true,
    url: qualification.url,
  };
}

function escapeRequiredFieldMarkdownCell(value: string): string {
  return cleanText(value).replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
}

export function serializeRequiredFieldsToMarkdown(report: RequiredFieldChecklist): string {
  const rows = report.fields.map((field) =>
    `| ${field.isEmpty ? '[ ]' : '[x]'} | \`${field.id}\` | ${escapeRequiredFieldMarkdownCell(field.label)} | ${escapeRequiredFieldMarkdownCell(field.value)} | ${escapeRequiredFieldMarkdownCell(field.reason)} |`,
  );
  return [
    '# Required field checklist',
    '',
    `Source: ${report.url}`,
    `Required fields: ${report.requiredCount}`,
    `Empty required fields: ${report.emptyCount}`,
    `Capture truncated: ${report.capture.truncated ? 'yes' : 'no'}`,
    '',
    '| Status | Field ID | Label | Value | Detection |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

const copyRequiredFieldText = (text: string, ownerDocument: Document): Promise<void> =>
  copyText(text, ownerDocument, { timeoutMs: REQUIRED_FIELD_COPY_TIMEOUT_MS });

export function renderRequiredFieldChecklistPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
  helpers?: FeaturePanelHelpers,
): void {
  const ownerDocument = container.ownerDocument;
  const ownerWindow = ownerDocument.defaultView ?? window;
  const target = resolveFeatureContentTarget(
    context,
    ownerDocument,
    (pathname) => /^\/app\//i.test(pathname) && /\.nl$/i.test(pathname),
  );
  const { contentDocument, expectedUrl } = target;
  const abortController = new AbortController();
  let disposed = false;
  let refreshTimeout: number | undefined;
  let copyInFlight = false;
  let report = buildRequiredFieldChecklist(contentDocument, expectedUrl, target.liveUrl());
  const root = ownerDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';
  root.setAttribute('data-nsp-required-field-checklist', '1');

  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';

  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  const refreshButton = ownerDocument.createElement('button');
  refreshButton.type = 'button';
  refreshButton.textContent = 'Refresh checklist';
  const copyJsonButton = ownerDocument.createElement('button');
  copyJsonButton.type = 'button';
  copyJsonButton.textContent = 'Copy JSON';
  const copyMarkdownButton = ownerDocument.createElement('button');
  copyMarkdownButton.type = 'button';
  copyMarkdownButton.textContent = 'Copy Markdown';
  toolbar.append(refreshButton, copyJsonButton, copyMarkdownButton);
  const status = createStatusRegion({ className: 'muted', document: ownerDocument });

  const table = ownerDocument.createElement('table');
  const head = ownerDocument.createElement('thead');
  const headerRow = ownerDocument.createElement('tr');
  for (const heading of ['Status', 'ID', 'Label', 'Value', 'Detection']) {
    const cell = ownerDocument.createElement('th');
    cell.scope = 'col';
    cell.textContent = heading;
    headerRow.append(cell);
  }
  head.append(headerRow);
  const body = ownerDocument.createElement('tbody');
  table.append(head, body);

  const renderReport = () => {
    summary.textContent = report.supportedPage
      ? `${report.emptyCount} empty required field(s) out of ${report.requiredCount} visible required field(s). This module does not fill, validate, save, or change values.${report.capture.truncated ? ' Results were capped; see the copied capture metadata.' : ''}`
      : report.supportReason ?? 'Required Field Checklist is unavailable on this page.';
    copyJsonButton.disabled = !report.supportedPage;
    copyMarkdownButton.disabled = !report.supportedPage;
    body.replaceChildren();
    for (const field of report.fields) {
      const row = ownerDocument.createElement('tr');
      row.dataset.empty = String(field.isEmpty);
      for (const value of [field.isEmpty ? 'Empty' : 'Filled', field.id, field.label, field.value, field.reason]) {
        const cell = ownerDocument.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      body.append(row);
    }
    if (report.supportedPage && report.fields.length === 0) {
      const row = ownerDocument.createElement('tr');
      const cell = ownerDocument.createElement('td');
      cell.colSpan = 5;
      cell.textContent = 'No visible required fields were detected on this page.';
      row.append(cell);
      body.append(row);
    }
  };

  const setCopyBusy = (busy: boolean) => {
    copyJsonButton.disabled = busy || !report.supportedPage;
    copyMarkdownButton.disabled = busy || !report.supportedPage;
    for (const button of [copyJsonButton, copyMarkdownButton]) button.setAttribute('aria-busy', busy ? 'true' : 'false');
  };

  const runCopy = async (button: HTMLButtonElement, format: 'JSON' | 'Markdown') => {
    if (copyInFlight || disposed || abortController.signal.aborted) return;
    const qualification = qualifyRequiredFieldChecklistTarget(expectedUrl, contentDocument, target.liveUrl());
    if (!qualification.allowed) {
      status.setText(qualification.reason ?? 'The page target changed; reopen the checklist.', { busy: false });
      return;
    }
    copyInFlight = true;
    setCopyBusy(true);
    const originalLabel = button.textContent ?? `Copy ${format}`;
    button.textContent = 'Copying...';
    status.setText(`Copying ${format}...`, { busy: true });
    try {
      const text = format === 'JSON' ? JSON.stringify(report, null, 2) : serializeRequiredFieldsToMarkdown(report);
      await copyRequiredFieldText(text, ownerDocument);
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        status.setText(`${format} copied (${text.length.toLocaleString()} characters).`, { busy: false });
      }
    } catch (error) {
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        status.setText(error instanceof Error ? error.message : 'Unable to copy the checklist.', { busy: false });
      }
    } finally {
      copyInFlight = false;
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        button.textContent = originalLabel;
        setCopyBusy(false);
      }
    }
  };

  refreshButton.addEventListener('click', () => {
    if (refreshTimeout !== undefined || disposed || abortController.signal.aborted) return;
    refreshButton.disabled = true;
    refreshButton.setAttribute('aria-busy', 'true');
    refreshButton.textContent = 'Refreshing...';
    status.setText('Refreshing visible required fields...', { busy: true });
    refreshTimeout = ownerWindow.setTimeout(() => {
      refreshTimeout = undefined;
      if (disposed || abortController.signal.aborted) return;
      report = buildRequiredFieldChecklist(contentDocument, expectedUrl, target.liveUrl());
      renderReport();
      refreshButton.disabled = false;
      refreshButton.setAttribute('aria-busy', 'false');
      refreshButton.textContent = 'Refresh checklist';
      status.setText(
        report.supportedPage
          ? `Checklist refreshed: ${report.emptyCount} empty of ${report.requiredCount} visible required fields.`
          : report.supportReason ?? 'Unable to refresh this page.',
        { busy: false },
      );
      helpers?.setStatus({
        text: report.supportedPage ? 'Required Field Checklist refreshed.' : report.supportReason ?? 'Unsupported page.',
        tone: report.supportedPage ? 'success' : 'warning',
      });
    }, 0);
  }, { signal: abortController.signal });
  copyJsonButton.addEventListener('click', () => void runCopy(copyJsonButton, 'JSON'), { signal: abortController.signal });
  copyMarkdownButton.addEventListener('click', () => void runCopy(copyMarkdownButton, 'Markdown'), { signal: abortController.signal });

  root.append(summary, toolbar, status.element, table);
  container.replaceChildren(root);
  renderReport();
  if (!report.supportedPage) helpers?.setStatus({ text: report.supportReason ?? 'Unsupported page.', tone: 'warning' });

  context.scope?.add(() => {
    disposed = true;
    abortController.abort();
    if (refreshTimeout !== undefined) ownerWindow.clearTimeout(refreshTimeout);
    refreshTimeout = undefined;
    copyInFlight = false;
  });
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'required-field-checklist', context });
  },
  renderPanel(container, context, helpers) {
    renderRequiredFieldChecklistPanel(container, context, helpers);
  },
};

export default entry;
