import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { takeArrayLike as boundedElements } from '../../core/utils/arrays';
import { normalizeTextLimited } from '../../core/utils/text';
import { isComputedVisible as isVisible } from '../../core/dom/visible';
import { withoutUrlHash as normalizeTargetUrl } from '../../core/utils/url';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { createStatusRegion } from '../../core/ui-kit/status-region';
import { openWorkbench } from '../../core/ui-kit/workbench';

export const FORM_SWITCHER_SELECTOR_LIMIT = 100;
export const FORM_SWITCHER_OPTION_SCAN_LIMIT = 2_000;
export const FORM_SWITCHER_OPTION_LIMIT = 500;
export const FORM_SWITCHER_LABEL_LIMIT = 300;

const NATIVE_SELECTORS = [
  'select#customform',
  'select[name="customform"]',
  'select[name="cf"]',
  'select[id*="customform" i]',
  'select[name*="customform" i]',
].join(',');

const NETSUITE_DROPDOWN_SELECTORS = [
  'input[type="hidden"][name="customform"]',
  'input[type="hidden"][name="cf"]',
  'input.nldropdown[name="customform"]',
].join(',');

export interface FormSwitcherOption {
  current: boolean;
  disabled: boolean;
  inactive: boolean;
  label: string;
  previewUrl?: string;
  value: string;
}

export interface FormSwitcherCapture {
  duplicateOptionsExcluded: number;
  hiddenSelectorsExcluded: number;
  invalidOptionsExcluded: number;
  optionsCaptured: number;
  optionsObserved: number;
  optionsScanned: number;
  ownedSelectorsExcluded: number;
  selectorsExamined: number;
  selectorsObserved: number;
  truncated: boolean;
}

export interface FormSwitcherTargetQualification {
  allowed: boolean;
  reason?: string;
  url: string;
}

export interface FormSwitcherReport {
  capture: FormSwitcherCapture;
  options: FormSwitcherOption[];
  qualification: FormSwitcherTargetQualification;
  sourceSignature: string;
}

const cleanText = (value: string | null | undefined): string => normalizeTextLimited(value, FORM_SWITCHER_LABEL_LIMIT);

function isSupportedFormSwitcherPath(pathname: string): boolean {
  return (/^\/app\//i.test(pathname) && /\.nl$/i.test(pathname) && !/^\/app\/(?:login|center)\//i.test(pathname)) ||
    /^\/next\/(?:[a-z0-9][a-z0-9-]*)(?:\/[a-z0-9._~-]+)*\/?$/i.test(pathname);
}

function isRaccoDeckOwned(element: Element): boolean {
  return Boolean(element.closest(
    '[data-nsp-form-switcher-readonly="1"], [data-nsp-workbench], [data-nsp-overlay-portal], [id^="nsp-"]',
  ));
}

function isBlockedFormSwitcherDocument(root: ParentNode): boolean {
  const ownerDocument = getDocument(root);
  if (/^(?:notice|netsuite login)$/i.test(ownerDocument.title.trim()) || ownerDocument.querySelector('input[type="password"]')) {
    return true;
  }
  const text = (ownerDocument.body?.innerText || ownerDocument.body?.textContent || '')
    .slice(0, 40_000)
    .toLowerCase();
  return /page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(text);
}

export function qualifyFormSwitcherTarget(
  expectedUrl: string,
  root: ParentNode = document,
  liveUrl = location.href,
): FormSwitcherTargetQualification {
  const target = resolveSameOriginNetSuiteHttpsUrl(expectedUrl, expectedUrl);
  const safeUrl = target ? sanitizeNetSuiteUrl(target.href) : '';
  if (!target || !isSupportedFormSwitcherPath(target.pathname)) {
    return { allowed: false, reason: 'Form Switcher requires an HTTPS NetSuite application page.', url: safeUrl };
  }
  const liveTarget = resolveSameOriginNetSuiteHttpsUrl(liveUrl, expectedUrl);
  if (!liveTarget || normalizeTargetUrl(liveTarget) !== normalizeTargetUrl(target)) {
    return { allowed: false, reason: 'Form Switcher target changed before the operation started.', url: safeUrl };
  }
  if (isBlockedFormSwitcherDocument(root)) {
    return {
      allowed: false,
      reason: 'Form Switcher is unavailable on login, Notice, permission, error, or expired-session pages.',
      url: safeUrl,
    };
  }
  return { allowed: true, url: safeUrl };
}

function normalizeFormId(value: string): string | undefined {
  const normalized = value.trim();
  return /^[1-9]\d{0,18}$/.test(normalized) ? normalized : undefined;
}

export function buildFormPreviewUrl(currentUrl: string, value: string): string | undefined {
  const formId = normalizeFormId(value);
  const target = resolveSameOriginNetSuiteHttpsUrl(currentUrl, currentUrl);
  if (!formId || !target || !/^\/app\//i.test(target.pathname) || !/\.nl$/i.test(target.pathname)) return undefined;
  const preview = new URL(sanitizeNetSuiteUrl(target.href));
  for (const key of Array.from(preview.searchParams.keys())) {
    if (/^(?:cf|customform)$/i.test(key)) preview.searchParams.delete(key);
  }
  preview.searchParams.set('cf', formId);
  preview.searchParams.set('customform', formId);
  return sanitizeNetSuiteUrl(preview.href);
}

function optionFromValue(
  currentUrl: string,
  value: string,
  label: string,
  current: boolean,
  disabled: boolean,
  inactiveSignal = false,
): FormSwitcherOption | undefined {
  const cleanValue = normalizeFormId(value);
  if (!cleanValue) return undefined;
  const cleanLabel = cleanText(label) || cleanValue;
  const inactive = inactiveSignal || /(?:\(|\[|\b)inactive(?:\)|\]|\b)/i.test(cleanLabel);
  return {
    current,
    disabled,
    inactive,
    label: cleanLabel,
    previewUrl: !disabled && !inactive ? buildFormPreviewUrl(currentUrl, cleanValue) : undefined,
    value: cleanValue,
  };
}

function blankCapture(): FormSwitcherCapture {
  return {
    duplicateOptionsExcluded: 0,
    hiddenSelectorsExcluded: 0,
    invalidOptionsExcluded: 0,
    optionsCaptured: 0,
    optionsObserved: 0,
    optionsScanned: 0,
    ownedSelectorsExcluded: 0,
    selectorsExamined: 0,
    selectorsObserved: 0,
    truncated: false,
  };
}

function mergeOption(
  optionsById: Map<string, FormSwitcherOption>,
  option: FormSwitcherOption,
  capture: FormSwitcherCapture,
): void {
  const existing = optionsById.get(option.value);
  if (existing) {
    capture.duplicateOptionsExcluded += 1;
    existing.current ||= option.current;
    existing.disabled &&= option.disabled;
    existing.inactive &&= option.inactive;
    if (!existing.disabled && !existing.inactive && option.previewUrl) existing.previewUrl = option.previewUrl;
    return;
  }
  if (optionsById.size >= FORM_SWITCHER_OPTION_LIMIT) {
    capture.truncated = true;
    return;
  }
  optionsById.set(option.value, option);
}

function visibleInputForNetSuiteDropdown(root: ParentNode, hidden: HTMLInputElement): HTMLInputElement | undefined {
  const suffix = /^hddn_customform(_\d+)$/i.exec(hidden.id)?.[1];
  const exact = suffix ? root.querySelector<HTMLInputElement>(`input#inpt_customform${suffix}`) : undefined;
  if (exact) return exact;
  const wrapper = hidden.closest<HTMLElement>('#customform_fs, .nldropdown, .uir-field-input');
  return (
    wrapper?.querySelector<HTMLInputElement>('input[name="inpt_customform"], input[id^="inpt_customform"]') ??
    root.querySelector<HTMLInputElement>('input[name="inpt_customform"], input[id^="inpt_customform"]') ??
    undefined
  );
}

function collectFormSwitcherCollection(
  root: ParentNode,
  currentUrl: string,
): { capture: FormSwitcherCapture; options: FormSwitcherOption[] } {
  const capture = blankCapture();
  const optionsById = new Map<string, FormSwitcherOption>();
  const nativeSelectorNodes = root.querySelectorAll<HTMLSelectElement>(NATIVE_SELECTORS);
  const dropdownSelectorNodes = root.querySelectorAll<HTMLInputElement>(NETSUITE_DROPDOWN_SELECTORS);
  const nativeSelectors = boundedElements(nativeSelectorNodes, FORM_SWITCHER_SELECTOR_LIMIT);
  const remainingSelectorBudget = Math.max(0, FORM_SWITCHER_SELECTOR_LIMIT - nativeSelectors.length);
  const dropdownSelectors = boundedElements(dropdownSelectorNodes, remainingSelectorBudget);
  const selectors = [...nativeSelectors, ...dropdownSelectors];
  capture.selectorsObserved = nativeSelectorNodes.length + dropdownSelectorNodes.length;
  capture.selectorsExamined = selectors.length;
  if (capture.selectorsObserved > FORM_SWITCHER_SELECTOR_LIMIT) capture.truncated = true;

  for (const selector of selectors) {
    if (isRaccoDeckOwned(selector)) {
      capture.ownedSelectorsExcluded += 1;
      continue;
    }

    if (selector.tagName === 'SELECT') {
      const nativeSelect = selector as HTMLSelectElement;
      if (!isVisible(nativeSelect)) {
        capture.hiddenSelectorsExcluded += 1;
        continue;
      }
      capture.optionsObserved += nativeSelect.options.length;
      for (let optionIndex = 0; optionIndex < nativeSelect.options.length; optionIndex += 1) {
        if (capture.optionsScanned >= FORM_SWITCHER_OPTION_SCAN_LIMIT) {
          capture.truncated = true;
          break;
        }
        const nativeOption = nativeSelect.options[optionIndex];
        capture.optionsScanned += 1;
        const group = nativeOption.parentElement?.tagName === 'OPTGROUP'
          ? nativeOption.parentElement as HTMLOptGroupElement
          : undefined;
        const disabled =
          nativeSelect.disabled ||
          nativeSelect.getAttribute('aria-disabled') === 'true' ||
          nativeOption.disabled ||
          nativeOption.getAttribute('aria-disabled') === 'true' ||
          group?.disabled === true ||
          group?.getAttribute('aria-disabled') === 'true';
        const option = optionFromValue(
          currentUrl,
          nativeOption.value,
          nativeOption.textContent ?? nativeOption.value,
          nativeOption.selected,
          disabled,
          nativeOption.dataset.inactive === 'true' || group?.dataset.inactive === 'true',
        );
        if (!option) {
          capture.invalidOptionsExcluded += 1;
          continue;
        }
        mergeOption(optionsById, option, capture);
      }
      continue;
    }

    const dropdownSelector = selector as HTMLInputElement;
    capture.optionsObserved += 1;
    if (capture.optionsScanned >= FORM_SWITCHER_OPTION_SCAN_LIMIT) {
      capture.truncated = true;
      continue;
    }
    capture.optionsScanned += 1;
    const visibleInput = visibleInputForNetSuiteDropdown(root, dropdownSelector);
    if (!visibleInput || !isVisible(visibleInput) || isRaccoDeckOwned(visibleInput)) {
      if (visibleInput && isRaccoDeckOwned(visibleInput)) capture.ownedSelectorsExcluded += 1;
      else capture.hiddenSelectorsExcluded += 1;
      continue;
    }
    const disabled =
      dropdownSelector.disabled ||
      dropdownSelector.getAttribute('aria-disabled') === 'true' ||
      visibleInput.disabled ||
      visibleInput.getAttribute('aria-disabled') === 'true';
    const option = optionFromValue(
      currentUrl,
      dropdownSelector.value,
      visibleInput.value || visibleInput.title || dropdownSelector.value,
      true,
      disabled,
      dropdownSelector.dataset.inactive === 'true' || visibleInput.dataset.inactive === 'true',
    );
    if (!option) {
      capture.invalidOptionsExcluded += 1;
      continue;
    }
    mergeOption(optionsById, option, capture);
  }

  const options = [...optionsById.values()];
  capture.optionsCaptured = options.length;
  capture.truncated ||= capture.optionsObserved > capture.optionsScanned;
  return { capture, options };
}

function createSourceSignature(url: string, options: readonly FormSwitcherOption[]): string {
  return JSON.stringify({
    options: options.map(({ current, disabled, inactive, label, value }) => ({
      current,
      disabled,
      inactive,
      label,
      value,
    })),
    url,
  });
}

export function buildFormSwitcherReport(
  expectedUrl: string,
  root: ParentNode = document,
  liveUrl = location.href,
): FormSwitcherReport {
  const qualification = qualifyFormSwitcherTarget(expectedUrl, root, liveUrl);
  if (!qualification.allowed) {
    return {
      capture: blankCapture(),
      options: [],
      qualification,
      sourceSignature: createSourceSignature(qualification.url, []),
    };
  }
  const collection = collectFormSwitcherCollection(root, qualification.url);
  return {
    ...collection,
    qualification,
    sourceSignature: createSourceSignature(qualification.url, collection.options),
  };
}

export function collectFormSwitcherOptions(root: ParentNode = document, currentUrl = location.href): FormSwitcherOption[] {
  return buildFormSwitcherReport(currentUrl, root, currentUrl).options;
}

function createMetric(ownerDocument: Document, label: string, value: string): HTMLElement {
  const item = ownerDocument.createElement('div');
  const term = ownerDocument.createElement('dt');
  term.textContent = label;
  const definition = ownerDocument.createElement('dd');
  definition.textContent = value;
  item.append(term, definition);
  return item;
}

export function renderFormSwitcherReadonlyPanel(
  container: HTMLElement,
  context?: FeatureContext,
  helpers?: FeaturePanelHelpers,
): void {
  const ownerDocument = container.ownerDocument;
  const ownerWindow = ownerDocument.defaultView ?? window;
  const target = resolveFeatureContentTarget(context, ownerDocument, isSupportedFormSwitcherPath);
  const { contentDocument, expectedUrl } = target;
  if (context?.scope?.signal.aborted) return;

  const abortController = new AbortController();
  let disposed = false;
  let refreshTimeout: number | undefined;
  let refreshInFlight = false;
  let report = buildFormSwitcherReport(expectedUrl, contentDocument, target.liveUrl());

  const root = ownerDocument.createElement('div');
  root.dataset.nspFormSwitcherReadonly = '1';
  root.style.display = 'grid';
  root.style.gap = '10px';

  const note = ownerDocument.createElement('p');
  note.className = 'muted';
  note.textContent =
    'Lists visible native custom-form choices and opens active forms in a separate same-origin preview. It never changes the selector, saves the record, or activates inactive forms.';

  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  const refreshButton = ownerDocument.createElement('button');
  refreshButton.type = 'button';
  refreshButton.textContent = 'Refresh visible forms';
  toolbar.append(refreshButton);

  const status = createStatusRegion({ className: 'muted', document: ownerDocument });
  const metrics = ownerDocument.createElement('dl');
  metrics.style.display = 'grid';
  metrics.style.gridTemplateColumns = 'repeat(auto-fit, minmax(110px, 1fr))';
  metrics.style.gap = '8px';

  const table = ownerDocument.createElement('table');
  const caption = ownerDocument.createElement('caption');
  caption.textContent = 'Visible custom forms';
  const head = ownerDocument.createElement('thead');
  const headRow = ownerDocument.createElement('tr');
  for (const label of ['Form', 'ID', 'Status', 'Read-only preview']) {
    const cell = ownerDocument.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    headRow.append(cell);
  }
  head.append(headRow);
  const body = ownerDocument.createElement('tbody');
  table.append(caption, head, body);

  const setBusy = (busy: boolean): void => {
    refreshInFlight = busy;
    refreshButton.disabled = busy || !report.qualification.allowed;
    refreshButton.setAttribute('aria-busy', busy ? 'true' : 'false');
    helpers?.setBusy(busy);
  };

  const renderReport = (completionMessage?: string): void => {
    metrics.replaceChildren(
      createMetric(ownerDocument, 'Forms', String(report.capture.optionsCaptured)),
      createMetric(ownerDocument, 'Active', String(report.options.filter((option) => !option.disabled && !option.inactive).length)),
      createMetric(ownerDocument, 'Inactive', String(report.options.filter((option) => option.inactive).length)),
      createMetric(ownerDocument, 'Disabled', String(report.options.filter((option) => option.disabled).length)),
    );
    body.replaceChildren();

    for (const option of report.options) {
      const row = ownerDocument.createElement('tr');
      const optionStatus = [
        option.current ? 'current' : '',
        option.disabled ? 'disabled' : '',
        option.inactive ? 'inactive' : '',
      ].filter(Boolean).join(', ') || 'active';
      for (const value of [option.label, option.value, optionStatus]) {
        const cell = ownerDocument.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      const linkCell = ownerDocument.createElement('td');
      if (option.previewUrl) {
        const link = ownerDocument.createElement('a');
        link.href = option.previewUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'Open preview';
        link.addEventListener('click', (event) => {
          if (disposed || abortController.signal.aborted) {
            event.preventDefault();
            return;
          }
          const current = buildFormSwitcherReport(expectedUrl, contentDocument, target.liveUrl());
          const currentOption = current.options.find((candidate) => candidate.value === option.value);
          if (
            !current.qualification.allowed ||
            current.sourceSignature !== report.sourceSignature ||
            !currentOption?.previewUrl ||
            currentOption.previewUrl !== option.previewUrl
          ) {
            event.preventDefault();
            status.setText(
              current.qualification.reason ?? 'The native form selector changed. Refresh visible forms before opening a preview.',
              { busy: false },
            );
            helpers?.setStatus({ text: 'Form selector changed; refresh before previewing.', tone: 'warning' });
          }
        }, { signal: abortController.signal });
        linkCell.append(link);
      } else {
        linkCell.textContent = 'Not available';
      }
      row.append(linkCell);
      body.append(row);
    }

    if (!report.options.length) {
      const row = ownerDocument.createElement('tr');
      const cell = ownerDocument.createElement('td');
      cell.colSpan = 4;
      cell.textContent = report.qualification.allowed
        ? 'No visible native custom form selector was found on this page.'
        : report.qualification.reason ?? 'Unsupported page.';
      row.append(cell);
      body.append(row);
    }

    if (!report.qualification.allowed) {
      status.setText(report.qualification.reason ?? 'Unsupported page.', { busy: false });
      helpers?.setStatus({ text: report.qualification.reason ?? 'Unsupported page.', tone: 'warning' });
    } else {
      status.setText([
        completionMessage ?? `${report.options.length} form options found.`,
        report.capture.invalidOptionsExcluded ? `${report.capture.invalidOptionsExcluded} invalid option(s) excluded` : '',
        report.capture.hiddenSelectorsExcluded ? `${report.capture.hiddenSelectorsExcluded} hidden selector(s) excluded` : '',
        report.capture.ownedSelectorsExcluded ? `${report.capture.ownedSelectorsExcluded} RaccoDeck selector(s) excluded` : '',
        report.capture.truncated ? 'capture truncated at the documented safety limits' : '',
      ].filter(Boolean).join(' · '), { busy: false });
    }
    setBusy(false);
  };

  const scheduleRefresh = (): void => {
    if (disposed || abortController.signal.aborted || refreshInFlight || refreshTimeout !== undefined) return;
    setBusy(true);
    refreshButton.textContent = 'Refreshing...';
    status.setText('Refreshing visible custom forms...', { busy: true });
    refreshTimeout = ownerWindow.setTimeout(() => {
      refreshTimeout = undefined;
      if (disposed || abortController.signal.aborted) return;
      report = buildFormSwitcherReport(expectedUrl, contentDocument, target.liveUrl());
      refreshButton.textContent = 'Refresh visible forms';
      renderReport(`Refresh complete: ${report.options.length} form options found.`);
      if (report.qualification.allowed) helpers?.setStatus({ text: 'Visible form list refreshed.', tone: 'success' });
    }, 0);
  };

  refreshButton.addEventListener('click', scheduleRefresh, { signal: abortController.signal });
  root.append(note, toolbar, status.element, metrics, table);
  container.replaceChildren(root);
  renderReport();

  context?.scope?.trackNode(root);
  context?.scope?.add(() => {
    disposed = true;
    abortController.abort();
    if (refreshTimeout !== undefined) ownerWindow.clearTimeout(refreshTimeout);
    refreshTimeout = undefined;
    refreshInFlight = false;
  });
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'form-switcher-readonly', context });
  },
  renderPanel(container, context, helpers) {
    renderFormSwitcherReadonlyPanel(container, context, helpers);
  },
};

export default entry;
