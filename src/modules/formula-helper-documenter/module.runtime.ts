import {
  FORMULA_FUNCTIONS,
  FORMULA_LABEL_LIMIT,
  FORMULA_OWNED_SELECTOR as OWNED_SELECTOR,
  FORMULA_SENSITIVE_FIELD_PATTERN as SENSITIVE_FIELD_PATTERN,
  buildFormulaDocumentationReport,
  isVisibleFormulaElement as isVisible,
  normalizeFormulaText as cleanText,
  qualifyFormulaHelperTarget,
  serializeFormulaReferencesMarkdown,
} from '../../core/netsuite/formula-inspection';
import { getDeepActiveElement } from '../../core/dom/keyboard';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { createDefinitionMetric as metric } from '../../core/ui-kit/content';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { createStatusRegion } from '../../core/ui-kit/status-region';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { runAuditedFormulaDraftInsertion } from '../../core/write/formula-draft-insertion';
import { getFormulaLibrary, normalizeFormulaLibraryEntry, removeFormulaLibraryEntry, saveFormulaLibraryEntry, type FormulaLibraryEntry } from './formula-library';

// Preserve the feature's existing public API while consumers migrate to core.
export {
  FORMULA_CANDIDATE_LIMIT,
  FORMULA_FIELD_REFERENCE_LIMIT,
  FORMULA_FUNCTIONS,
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
  type FormulaCapture,
  type FormulaDocumentationReport,
  type FormulaReference,
  type FormulaTargetQualification,
} from '../../core/netsuite/formula-inspection';

export const FORMULA_AUTOCOMPLETE_FIELD_LIMIT = 1_000;
export const FORMULA_AUTOCOMPLETE_RESULT_LIMIT = 50;
export const FORMULA_COPY_TIMEOUT_MS = 2_500;

const activeFormulaTargets = new WeakMap<Document, HTMLInputElement | HTMLTextAreaElement>();

export interface FormulaAutocompleteSuggestion {
  detail: string;
  insertText: string;
  kind: 'field' | 'function';
  label: string;
}

function isFormulaDraftTarget(element: Element | null): element is HTMLInputElement | HTMLTextAreaElement {
  if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return false;
  if (element.disabled || element.readOnly || element.closest(OWNED_SELECTOR)) return false;
  const hint = `${element.id} ${element.name} ${element.getAttribute('aria-label') ?? ''} ${element.closest<HTMLElement>('.uir-field-wrapper, td, div')?.textContent ?? ''}`;
  return /formula/i.test(hint) && !SENSITIVE_FIELD_PATTERN.test(hint);
}

export function rememberActiveFormulaDraft(event: FocusEvent): void {
  const target = event.target;
  if (target instanceof Element && isFormulaDraftTarget(target)) activeFormulaTargets.set(target.ownerDocument, target);
}

export function getActiveFormulaDraft(ownerDocument: Document): HTMLInputElement | HTMLTextAreaElement | undefined {
  const remembered = activeFormulaTargets.get(ownerDocument);
  if (remembered?.isConnected && isFormulaDraftTarget(remembered)) return remembered;
  const focused = getDeepActiveElement(ownerDocument);
  if (isFormulaDraftTarget(focused)) return focused;
  return Array.from(ownerDocument.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input[type="text"], input:not([type])'))
    .find(isFormulaDraftTarget);
}

function normalizeAutocompleteQuery(value: string): string {
  const token = value.slice(0, 200).trim().split(/\s+/).at(-1) ?? '';
  return token.replace(/^[{(]+/, '').replace(/[})]+$/, '').toLowerCase();
}

export function buildFormulaAutocompleteSuggestions(
  query: string,
  root: ParentNode = document,
  limit = 12,
): FormulaAutocompleteSuggestion[] {
  const normalized = normalizeAutocompleteQuery(query);
  if (!normalized) return [];
  const resultLimit = Math.min(FORMULA_AUTOCOMPLETE_RESULT_LIMIT, Math.max(1, Math.floor(limit) || 1));

  const functionSuggestions = FORMULA_FUNCTIONS
    .filter((name) => name.toLowerCase().includes(normalized))
    .map((name): FormulaAutocompleteSuggestion => ({
      detail: 'SQL/formula function',
      insertText: name === 'CASE' ? 'CASE WHEN  THEN  ELSE  END' : `${name}()`,
      kind: 'function',
      label: name,
    }));

  const seenFields = new Set<string>();
  const fieldSuggestions = resolveNetSuiteUiAdapter(root).collectFields(FORMULA_AUTOCOMPLETE_FIELD_LIMIT + 1)
    .slice(0, FORMULA_AUTOCOMPLETE_FIELD_LIMIT)
    .flatMap((field): FormulaAutocompleteSuggestion[] => {
      const id = field.id.toLowerCase().slice(0, FORMULA_LABEL_LIMIT);
      if (
        !id ||
        seenFields.has(id) ||
        !/^[a-z0-9_.]+$/i.test(id) ||
        SENSITIVE_FIELD_PATTERN.test(`${id} ${field.label}`) ||
        !isVisible(field.labelElement) ||
        Boolean(field.valueElement && !isVisible(field.valueElement))
      ) return [];
      seenFields.add(id);
      const detail = cleanText(
        field.label ? `${field.label} (${field.fieldKind})` : field.fieldKind,
        FORMULA_LABEL_LIMIT,
      );
      return [{ detail, insertText: `{${id}}`, kind: 'field', label: id }];
    })
    .filter((suggestion) =>
      suggestion.label.toLowerCase().includes(normalized) ||
      suggestion.detail.toLowerCase().includes(normalized),
    );

  return [...fieldSuggestions, ...functionSuggestions]
    .sort((left, right) => left.kind.localeCompare(right.kind) || left.label.localeCompare(right.label))
    .slice(0, resultLimit);
}

export function renderFormulaHelperDocumenterPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
  helpers?: FeaturePanelHelpers,
): void {
  if (context.scope?.signal.aborted) return;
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
  let actionInFlight = false;
  let refreshTimeout: number | undefined;
  let libraryActionButtons: HTMLButtonElement[] = [];
  let suggestionButtons: HTMLButtonElement[] = [];
  let report = buildFormulaDocumentationReport(contentDocument, expectedUrl, target.liveUrl());

  const root = ownerDocument.createElement('div');
  root.dataset.nspFormulaHelperDocumenter = '1';
  root.style.display = 'grid';
  root.style.gap = '10px';

  const note = ownerDocument.createElement('p');
  note.className = 'muted';
  note.textContent = 'Documents bounded visible formula evidence and offers local field/function suggestions. Copy actions are read-only. Formula Library insertion is an explicit audited write to the active unsaved draft and never invokes NetSuite Save.';

  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  const refreshButton = ownerDocument.createElement('button');
  refreshButton.type = 'button';
  refreshButton.textContent = 'Refresh visible formulas';
  const copyMarkdownButton = ownerDocument.createElement('button');
  copyMarkdownButton.type = 'button';
  copyMarkdownButton.textContent = 'Copy Markdown';
  const copyJsonButton = ownerDocument.createElement('button');
  copyJsonButton.type = 'button';
  copyJsonButton.textContent = 'Copy report JSON';
  toolbar.append(refreshButton, copyMarkdownButton, copyJsonButton);

  const status = createStatusRegion({ className: 'muted', document: ownerDocument });
  const metrics = ownerDocument.createElement('dl');
  metrics.style.display = 'grid';
  metrics.style.gridTemplateColumns = 'repeat(auto-fit, minmax(110px, 1fr))';
  metrics.style.gap = '8px';

  const autocompleteLabel = ownerDocument.createElement('label');
  autocompleteLabel.textContent = 'Find a visible field ID or formula function';
  const autocompleteInput = ownerDocument.createElement('input');
  autocompleteInput.type = 'search';
  autocompleteInput.maxLength = 200;
  autocompleteInput.placeholder = 'Field ID, label, or SQL function...';
  autocompleteLabel.append(autocompleteInput);
  const suggestions = ownerDocument.createElement('div');
  suggestions.setAttribute('aria-live', 'polite');

  const library = ownerDocument.createElement('section');
  const libraryTitle = ownerDocument.createElement('h3'); libraryTitle.textContent = 'Formula Library';
  const libraryNote = ownerDocument.createElement('p'); libraryNote.className = 'muted'; libraryNote.textContent = 'Local browser library. Insert records an audit intent, revalidates the exact active Formula draft, and changes only that unsaved draft. Saving remains a separate native NetSuite action.';
  const libraryName = ownerDocument.createElement('input'); libraryName.type = 'text'; libraryName.maxLength = 120; libraryName.placeholder = 'Formula name';
  const libraryText = ownerDocument.createElement('textarea'); libraryText.rows = 4; libraryText.maxLength = 20_000; libraryText.placeholder = 'Formula or fragment…';
  const saveLibrary = ownerDocument.createElement('button'); saveLibrary.type = 'button'; saveLibrary.textContent = 'Save to library';
  const libraryQuery = ownerDocument.createElement('input'); libraryQuery.type = 'search'; libraryQuery.placeholder = 'Filter saved formulas…';
  const copyLibrary = ownerDocument.createElement('button'); copyLibrary.type = 'button'; copyLibrary.textContent = 'Copy library JSON';
  const downloadLibrary = ownerDocument.createElement('button'); downloadLibrary.type = 'button'; downloadLibrary.textContent = 'Download library JSON';
  const importLibrary = ownerDocument.createElement('textarea'); importLibrary.rows = 3; importLibrary.maxLength = 500_000; importLibrary.placeholder = 'Paste a Formula Library JSON export…';
  const importLibraryButton = ownerDocument.createElement('button'); importLibraryButton.type = 'button'; importLibraryButton.textContent = 'Import local library JSON';
  const libraryList = ownerDocument.createElement('div');
  const renderLibrary = async (): Promise<void> => {
    const query = libraryQuery.value.trim().toLowerCase(); const entries = await getFormulaLibrary(); libraryList.replaceChildren(); libraryActionButtons = [];
    for (const entry of entries.filter((item) => `${item.name} ${item.text}`.toLowerCase().includes(query))) {
      const row = ownerDocument.createElement('article'); const title = ownerDocument.createElement('strong'); title.textContent = entry.name;
      const preview = ownerDocument.createElement('pre'); preview.textContent = entry.text.slice(0, 500);
      const copy = ownerDocument.createElement('button'); copy.type = 'button'; copy.textContent = 'Copy'; copy.addEventListener('click', () => void copyTextToClipboard(entry.text, ownerDocument, { timeoutMs: FORMULA_COPY_TIMEOUT_MS }));
      const insert = ownerDocument.createElement('button'); insert.type = 'button'; insert.textContent = 'Insert in active Formula'; insert.addEventListener('click', () => void (async () => {
        if (disposed || abortController.signal.aborted || actionInFlight) return;
        const formulaTarget = getActiveFormulaDraft(contentDocument);
        if (!formulaTarget) {
          status.setText('No writable active Formula field is available.', { busy: false });
          return;
        }
        const originalLabel = insert.textContent ?? 'Insert in active Formula';
        setBusy(true);
        insert.textContent = 'Inserting...';
        status.setText('Recording audit intent before changing the active Formula draft...', { busy: true });
        try {
          const result = await runAuditedFormulaDraftInsertion({
            actionId: 'formula-library.insert',
            featureId: 'formula-helper-documenter',
            getCurrentTargetUrl: target.liveUrl,
            pageUrl: context.url || expectedUrl,
            signal: abortController.signal,
            target: formulaTarget,
            targetUrl: expectedUrl,
            text: entry.text,
          });
          if (disposed || abortController.signal.aborted || !root.isConnected) return;
          if (result.ok) {
            const message = result.auditPending
              ? 'Formula inserted into the unsaved draft, but its terminal audit is pending. Do not repeat the insertion.'
              : 'Formula inserted into the active unsaved draft and audited. Save remains a native NetSuite action.';
            status.setText(message, { busy: false });
            helpers?.setStatus({ text: message, tone: result.auditPending ? 'warning' : 'success' });
          } else {
            const message = result.error ?? 'Formula insertion was blocked.';
            status.setText(message, { busy: false });
            helpers?.setStatus({ text: message, tone: result.auditPending ? 'warning' : 'error' });
          }
        } finally {
          if (!disposed && !abortController.signal.aborted && root.isConnected) {
            insert.textContent = originalLabel;
            setBusy(false);
          } else {
            actionInFlight = false;
          }
        }
      })(), { signal: abortController.signal });
      libraryActionButtons.push(copy, insert);
      const remove = ownerDocument.createElement('button'); remove.type = 'button'; remove.textContent = 'Remove'; remove.addEventListener('click', () => void removeFormulaLibraryEntry(entry.id).then(renderLibrary));
      libraryActionButtons.push(remove);
      row.append(title, preview, copy, insert, remove); libraryList.append(row);
    }
    if (!libraryList.childElementCount) { const empty = ownerDocument.createElement('p'); empty.className = 'muted'; empty.textContent = 'No local formulas match.'; libraryList.append(empty); }
  };
  saveLibrary.addEventListener('click', () => void (async () => {
    const name = libraryName.value.trim(); const text = libraryText.value.trim(); if (!name || !text) { status.setText('Provide a formula name and text.', { busy: false }); return; }
    const entry: FormulaLibraryEntry = { createdAt: new Date().toISOString(), id: `formula:${Date.now()}`, name, text };
    await saveFormulaLibraryEntry(entry); libraryName.value = ''; libraryText.value = ''; await renderLibrary(); status.setText('Formula saved locally.', { busy: false });
  })());
  const serializeLibrary = async (): Promise<string> => JSON.stringify(await getFormulaLibrary(), null, 2);
  copyLibrary.addEventListener('click', () => void serializeLibrary().then((value) => copyTextToClipboard(value, ownerDocument, { timeoutMs: FORMULA_COPY_TIMEOUT_MS })));
  downloadLibrary.addEventListener('click', () => void (async () => {
    const url = URL.createObjectURL(new Blob([await serializeLibrary()], { type: 'application/json;charset=utf-8' }));
    const anchor = ownerDocument.createElement('a'); anchor.href = url; anchor.download = 'raccodeck-formula-library.json'; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 0);
  })());
  importLibraryButton.addEventListener('click', () => void (async () => {
    let parsed: unknown;
    try { parsed = JSON.parse(importLibrary.value); } catch { status.setText('Formula Library import must be valid JSON.', { busy: false }); return; }
    if (!Array.isArray(parsed) || parsed.length > 500) { status.setText('Formula Library import must contain at most 500 entries.', { busy: false }); return; }
    let imported = 0;
    for (const candidate of parsed) {
      if (!candidate || typeof candidate !== 'object') continue;
      const item = candidate as Partial<FormulaLibraryEntry>;
      if (typeof item.name !== 'string' || typeof item.text !== 'string') continue;
      const normalized = normalizeFormulaLibraryEntry({
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
        id: typeof item.id === 'string' ? item.id : `formula:${Date.now()}:${imported}`,
        name: item.name,
        text: item.text,
      });
      if (!normalized) continue;
      await saveFormulaLibraryEntry(normalized); imported += 1;
    }
    importLibrary.value = ''; await renderLibrary(); status.setText(`${imported} local formula${imported === 1 ? '' : 's'} imported.`, { busy: false });
  })());
  libraryQuery.addEventListener('input', () => void renderLibrary());
  library.append(libraryTitle, libraryNote, libraryName, libraryText, saveLibrary, libraryQuery, copyLibrary, downloadLibrary, importLibrary, importLibraryButton, libraryList);

  const table = ownerDocument.createElement('table');
  const caption = ownerDocument.createElement('caption');
  caption.textContent = 'Visible formula references';
  const head = ownerDocument.createElement('thead');
  const headerRow = ownerDocument.createElement('tr');
  for (const heading of ['Label', 'Fields', 'Functions', 'Formula preview']) {
    const cell = ownerDocument.createElement('th');
    cell.scope = 'col';
    cell.textContent = heading;
    headerRow.append(cell);
  }
  head.append(headerRow);
  const body = ownerDocument.createElement('tbody');
  table.append(caption, head, body);

  const setBusy = (busy: boolean): void => {
    actionInFlight = busy;
    helpers?.setBusy(busy);
    autocompleteInput.disabled = busy || !report.qualification.allowed;
    refreshButton.disabled = busy || !report.qualification.allowed;
    copyMarkdownButton.disabled = busy || !report.qualification.allowed;
    copyJsonButton.disabled = busy || !report.qualification.allowed;
    for (const button of [refreshButton, copyMarkdownButton, copyJsonButton, ...suggestionButtons, ...libraryActionButtons]) {
      button.disabled = busy || !report.qualification.allowed;
      button.setAttribute('aria-busy', busy ? 'true' : 'false');
    }
  };

  const renderSuggestions = (): void => {
    suggestions.replaceChildren();
    suggestionButtons = [];
    const query = autocompleteInput.value;
    if (!query.trim()) {
      const hint = ownerDocument.createElement('p');
      hint.className = 'muted';
      hint.textContent = 'Suggestions are copied only; formulas are never changed.';
      suggestions.append(hint);
      return;
    }
    const matches = buildFormulaAutocompleteSuggestions(query, contentDocument, 10);
    if (!matches.length) {
      const empty = ownerDocument.createElement('p');
      empty.className = 'muted';
      empty.textContent = 'No visible field or supported formula function matches.';
      suggestions.append(empty);
      return;
    }
    const list = ownerDocument.createElement('ul');
    for (const suggestion of matches) {
      const item = ownerDocument.createElement('li');
      const button = ownerDocument.createElement('button');
      button.type = 'button';
      button.textContent = `${suggestion.insertText} — ${suggestion.detail}`;
      button.addEventListener('click', () => void runCopy(
        button,
        'Suggestion',
        () => {
          const current = buildFormulaAutocompleteSuggestions(autocompleteInput.value, contentDocument, 10);
          if (!current.some((candidate) => candidate.insertText === suggestion.insertText)) {
            throw new Error('Visible field suggestions changed. Search again before copying.');
          }
          return suggestion.insertText;
        },
        false,
      ), { signal: abortController.signal });
      suggestionButtons.push(button);
      item.append(button);
      list.append(item);
    }
    suggestions.append(list);
  };

  const renderReport = (completionMessage?: string): void => {
    metrics.replaceChildren(
      metric(ownerDocument, 'References', String(report.capture.referencesCaptured)),
      metric(ownerDocument, 'Candidates', `${report.capture.candidatesExamined}/${report.capture.candidatesTotal}`),
      metric(ownerDocument, 'Fields', String(new Set(report.references.flatMap((reference) => reference.fields)).size)),
      metric(ownerDocument, 'Functions', String(new Set(report.references.flatMap((reference) => reference.functions)).size)),
    );
    body.replaceChildren();
    for (const reference of report.references) {
      const row = ownerDocument.createElement('tr');
      for (const value of [
        reference.label,
        reference.fields.join(', ') || 'None',
        reference.functions.join(', ') || 'None',
        reference.text.slice(0, 500),
      ]) {
        const cell = ownerDocument.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      body.append(row);
    }
    if (!report.references.length) {
      const row = ownerDocument.createElement('tr');
      const cell = ownerDocument.createElement('td');
      cell.colSpan = 4;
      cell.textContent = report.qualification.allowed
        ? 'No visible supported formula expression was detected on this page.'
        : report.qualification.reason ?? 'Unsupported page.';
      row.append(cell);
      body.append(row);
    }
    if (!report.qualification.allowed) {
      status.setText(report.qualification.reason ?? 'Unsupported page.', { busy: false });
      helpers?.setStatus({ text: report.qualification.reason ?? 'Unsupported page.', tone: 'warning' });
    } else {
      status.setText([
        completionMessage ?? `${report.references.length} visible formula reference(s) detected.`,
        report.capture.sensitiveCandidatesExcluded ? `${report.capture.sensitiveCandidatesExcluded} sensitive candidate(s) excluded` : '',
        report.capture.hiddenOwnedOrNestedExcluded ? `${report.capture.hiddenOwnedOrNestedExcluded} hidden, owned, or nested candidate(s) excluded` : '',
        report.capture.truncated ? 'capture truncated at the documented safety limits' : '',
      ].filter(Boolean).join(' · '), { busy: false });
    }
    renderSuggestions();
    setBusy(false);
  };

  async function runCopy(
    button: HTMLButtonElement,
    label: string,
    value: () => string,
    requireStableReport = true,
  ): Promise<void> {
    if (disposed || abortController.signal.aborted || actionInFlight) return;
    const qualification = qualifyFormulaHelperTarget(expectedUrl, contentDocument, target.liveUrl());
    if (!qualification.allowed) {
      status.setText(qualification.reason ?? 'The page target changed; reopen Formula Helper.', { busy: false });
      return;
    }
    if (requireStableReport) {
      const current = buildFormulaDocumentationReport(contentDocument, expectedUrl, target.liveUrl());
      if (current.sourceSignature !== report.sourceSignature) {
        status.setText('Visible formula evidence changed. Refresh before copying.', { busy: false });
        return;
      }
    }
    const originalLabel = button.textContent ?? `Copy ${label}`;
    setBusy(true);
    button.textContent = 'Copying...';
    status.setText(`Copying ${label}...`, { busy: true });
    try {
      const text = value();
      await copyTextToClipboard(text, ownerDocument, { timeoutMs: FORMULA_COPY_TIMEOUT_MS });
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        status.setText(`${label} copied (${text.length.toLocaleString()} characters).`, { busy: false });
        helpers?.setStatus({ text: `${label} copied.`, tone: 'success' });
      }
    } catch (error) {
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        const message = error instanceof Error ? error.message : `Unable to copy ${label}.`;
        status.setText(message, { busy: false });
        helpers?.setStatus({ text: message, tone: 'error' });
      }
    } finally {
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        button.textContent = originalLabel;
        setBusy(false);
      } else {
        actionInFlight = false;
      }
    }
  }

  const scheduleRefresh = (): void => {
    if (disposed || abortController.signal.aborted || actionInFlight || refreshTimeout !== undefined) return;
    setBusy(true);
    refreshButton.textContent = 'Refreshing...';
    status.setText('Refreshing visible formula evidence...', { busy: true });
    refreshTimeout = ownerWindow.setTimeout(() => {
      refreshTimeout = undefined;
      if (disposed || abortController.signal.aborted) return;
      report = buildFormulaDocumentationReport(contentDocument, expectedUrl, target.liveUrl());
      refreshButton.textContent = 'Refresh visible formulas';
      renderReport(`Refresh complete: ${report.references.length} visible formula reference(s).`);
      if (report.qualification.allowed) helpers?.setStatus({ text: 'Visible formula evidence refreshed.', tone: 'success' });
    }, 0);
  };

  refreshButton.addEventListener('click', scheduleRefresh, { signal: abortController.signal });
  copyMarkdownButton.addEventListener('click', () => void runCopy(
    copyMarkdownButton,
    'Markdown',
    () => serializeFormulaReferencesMarkdown(report),
  ), { signal: abortController.signal });
  copyJsonButton.addEventListener('click', () => void runCopy(
    copyJsonButton,
    'Report JSON',
    () => JSON.stringify(report, null, 2),
  ), { signal: abortController.signal });
  autocompleteInput.addEventListener('input', renderSuggestions, { signal: abortController.signal });

  root.append(note, toolbar, status.element, metrics, autocompleteLabel, suggestions, library, table);
  container.replaceChildren(root);
  renderReport();
  void renderLibrary();
  context.scope?.trackNode(root);
  context.scope?.add(() => {
    disposed = true;
    abortController.abort();
    if (refreshTimeout !== undefined) ownerWindow.clearTimeout(refreshTimeout);
    refreshTimeout = undefined;
    actionInFlight = false;
  });
}

const entry: FeatureEntry = {
  onPageLoad(context) {
    context.scope?.listen(context.uiAdapter?.contentDocument ?? document, 'focusin', (event) => rememberActiveFormulaDraft(event as FocusEvent), true);
  },
  onAction(context) {
    openWorkbench({ initialFeatureId: 'formula-helper-documenter', context });
  },
  renderPanel(container, context, helpers) {
    renderFormulaHelperDocumenterPanel(container, context, helpers);
  },
};

export default entry;
