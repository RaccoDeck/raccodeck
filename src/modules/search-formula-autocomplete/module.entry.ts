import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';
import { runAuditedFormulaDraftInsertion } from '../../core/write/formula-draft-insertion';
import { findUniqueFormulaDraftTarget } from '../../core/write/formula-draft-replacement';
import { t } from '../../ui/i18n';
import {
  MAX_FORMULA_OPTIONS,
  buildResultsFormulaJoinUrl,
  buildResultsFormulaCatalogueUrlForContext,
  buildResultsFormulaJoinUrlForContext,
  isResultsFormulaContextCurrent,
  parseFormulaJoinCatalogueDocument,
  parseResultsFormulaCatalogueDocument,
  readFormulaCatalogue,
  resolveResultsFormulaContext,
  type FormulaDropdownOption,
  type ResultsFormulaContext,
} from './formula-catalogue';

const MAX_JOIN_REQUESTS = 50;
const MAX_OPTIONS = MAX_FORMULA_OPTIONS;
const MAX_JOIN_RESPONSE_LENGTH = 2_000_000;
const FORMULA_REQUEST_TIMEOUT_MS = 12_000;
const STATUS_ID = 'nsp-formula-autocomplete-status';
const STATUS_TEXT_SELECTOR = '[data-nsp-formula-autocomplete-status-text]';
const DROPDOWN_ID = 'nsp-formula-autocomplete-dropdown';

type DropdownOption = FormulaDropdownOption;
type FormulaField = HTMLTextAreaElement | HTMLInputElement;
type Catalogue = {
  isCurrent: () => boolean;
  loading?: Promise<void>;
  options: DropdownOption[];
  raw: string;
  source?: HTMLElement;
  url: string;
};
type ResultsAcquisition = {
  cell: Element | null;
  context: ResultsFormulaContext;
  controller: AbortController;
  document: Document;
  field: FormulaField;
  form: HTMLFormElement | null;
  generation: number;
  identity: string;
  liveUrl: string;
  promise: Promise<Catalogue | undefined>;
  root: HTMLElement;
  selectionEnd: number | null;
  selectionStart: number | null;
  value: string;
};

function parseEligiblePageUrl(urlLike: string): URL | null {
  try {
    const url = new URL(urlLike);
    const eligiblePath = url.pathname === '/app/common/search/search.nl'
      || url.pathname.endsWith('/entitycustfield.nl');
    if (url.protocol !== 'https:' || !isNetSuiteHostname(url.hostname) || !eligiblePath) return null;
    return url;
  } catch {
    return null;
  }
}

class SearchFormulaAutocompleteEntry implements FeatureEntry {
  private activeDropdown: HTMLDivElement | null = null;
  private activeOverlay: OverlayLease | null = null;
  private activeDocument: Document = document;
  private abortController: AbortController | null = null;
  private generation = 0;
  private insertionInFlight = false;
  private pageUrl: string | undefined;
  private currentField: FormulaField | undefined;
  private insertionLocked = false;
  private renderRevision = 0;
  private removeDropdownListeners: Array<() => void> = [];
  private catalogue: Catalogue | undefined;
  private resultsAcquisition: ResultsAcquisition | undefined;
  private removeListeners: Array<() => void> = [];

  private sortOptions(a: DropdownOption, b: DropdownOption): number {
    return (a.textRaw || a.text || '').localeCompare(b.textRaw || b.text || '');
  }

  private listen(target: EventTarget, type: string, listener: EventListener, dropdown = false): void {
    target.addEventListener(type, listener);
    (dropdown ? this.removeDropdownListeners : this.removeListeners).push(() => target.removeEventListener(type, listener));
  }

  private cleanup(): void {
    this.generation += 1;
    this.abortController?.abort();
    this.resultsAcquisition?.controller.abort();
    this.resultsAcquisition = undefined;
    this.abortController = null;
    this.insertionInFlight = false;
    this.pageUrl = undefined;
    this.currentField = undefined;
    this.catalogue = undefined;
    this.insertionLocked = false;
    for (const removeListener of this.removeListeners.splice(0)) removeListener();
    this.closeDropdown();
    this.activeDocument.getElementById(STATUS_ID)?.remove();
  }

  private createStatusRow(formulaField: HTMLElement): void {
    const doc = formulaField.ownerDocument;
    const resultsMachine = formulaField.id === 'rfformula' ? formulaField.closest('#returnfields_splits') : null;
    const existing = doc.getElementById(STATUS_ID);
    if (existing?.tagName === (resultsMachine ? 'DIV' : 'TR')) {
      if (resultsMachine) resultsMachine.after(existing);
      return;
    }
    existing?.remove();
    const formulaRow = formulaField.closest('tr');
    if (!resultsMachine?.parentNode && !formulaRow?.parentNode) return;
    // Results row order belongs to the native machine. Feedback is its sibling,
    // never an extra machine TR that could alter native row/index semantics.
    const statusRow = doc.createElement(resultsMachine ? 'div' : 'tr');
    statusRow.id = STATUS_ID;
    const cell = doc.createElement(resultsMachine ? 'span' : 'td');
    if (cell.tagName === 'TD') (cell as HTMLTableCellElement).colSpan = 2;
    cell.setAttribute('data-nsp-formula-autocomplete-status-text', '');
    cell.setAttribute('role', 'status');
    cell.setAttribute('aria-live', 'polite');
    cell.setAttribute('aria-atomic', 'true');
    cell.style.fontSize = '11px';
    cell.style.color = '#666';
    cell.style.padding = '2px 5px';
    cell.textContent = t('formulaAutocompleteLoading', 'Loading formula field joins...');
    statusRow.appendChild(cell);
    if (resultsMachine) resultsMachine.after(statusRow);
    else formulaRow!.parentNode!.insertBefore(statusRow, formulaRow);
  }

  private setStatus(
    formulaField: HTMLElement,
    message: string,
    tone: 'error' | 'muted' | 'success' | 'warning' = 'muted',
  ): void {
    this.createStatusRow(formulaField);
    const row = this.activeDocument.getElementById(STATUS_ID);
    const formulaRow = formulaField.closest('tr');
    if (row?.tagName === 'TR' && formulaRow?.parentNode) formulaRow.parentNode.insertBefore(row, formulaRow);
    const cell = row?.querySelector<HTMLElement>(STATUS_TEXT_SELECTOR);
    if (!cell) return;
    cell.textContent = message;
    cell.style.color = tone === 'error'
      ? '#b91c1c'
      : tone === 'success'
        ? '#047857'
        : tone === 'warning'
          ? '#a16207'
          : '#666';
  }

  private async fetchFormulaHtml(url: string, signal: AbortSignal): Promise<Document | undefined> {
    const controller = new AbortController();
    const relay = () => controller.abort();
    signal.addEventListener('abort', relay, { once: true });
    const timer = setTimeout(relay, FORMULA_REQUEST_TIMEOUT_MS);
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      const response = await fetch(url, { method: 'GET', credentials: 'same-origin', redirect: 'error', signal: controller.signal });
      if (controller.signal.aborted || response.redirected || !response.ok || !response.body?.getReader
        || (response.url && response.url !== url) || !/^text\/html(?:;|$)/i.test(response.headers.get('content-type') ?? '')) return undefined;
      const declared = Number(response.headers.get('content-length') ?? '0');
      if (!Number.isFinite(declared) || declared < 0 || declared > MAX_JOIN_RESPONSE_LENGTH) return undefined;
      reader = response.body.getReader();
      const decoder = new TextDecoder(); const chunks: string[] = []; let bytes = 0;
      while (true) {
        const part = await reader.read();
        if (controller.signal.aborted) return undefined;
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > MAX_JOIN_RESPONSE_LENGTH) return undefined;
        chunks.push(decoder.decode(part.value, { stream: true }));
      }
      const Parser = this.activeDocument.defaultView?.DOMParser ?? DOMParser;
      return new Parser().parseFromString(chunks.join('') + decoder.decode(), 'text/html');
    } catch { return undefined; }
    finally {
      clearTimeout(timer); signal.removeEventListener('abort', relay); controller.abort();
      if (reader) void reader.cancel().catch(() => undefined);
    }
  }

  private async loadJoinOptions(
    context: ResultsFormulaContext | URL,
    joins: string[],
    signal: AbortSignal,
  ): Promise<DropdownOption[]> {
    const requests = joins.slice(0, MAX_JOIN_REQUESTS).map(async (join) => {
      const url = context instanceof URL
        ? buildResultsFormulaJoinUrl(context.href, `_${join}`)
        : buildResultsFormulaJoinUrlForContext(context, `_${join}`);
      if (!url) return [];
      const dom = await this.fetchFormulaHtml(url, signal);
      return dom ? parseFormulaJoinCatalogueDocument(dom)?.options ?? [] : [];
    });

    const settled = await Promise.allSettled(requests);
    return settled.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
  }

  private acquisitionCurrent(owner: ResultsAcquisition, includeDraft: boolean): boolean {
    const field = owner.field;
    return owner.generation === this.generation && !owner.controller.signal.aborted && this.currentField === field
      && field.ownerDocument === owner.document && owner.document.documentElement === owner.root && field.form === owner.form
      && field.closest('td') === owner.cell && `${field.id}\u0000${field.name}` === owner.identity
      && this.liveUrl() === owner.liveUrl && this.currentTarget() === field
      && isResultsFormulaContextCurrent(owner.context, owner.liveUrl, owner.document)
      && (!includeDraft || (field.value === owner.value && field.selectionStart === owner.selectionStart && field.selectionEnd === owner.selectionEnd));
  }

  private startResultsAcquisition(field: FormulaField): ResultsAcquisition | undefined {
    const liveUrl = this.liveUrl();
    const context = resolveResultsFormulaContext(liveUrl, this.activeDocument);
    if (!context) return undefined;
    const current = this.resultsAcquisition;
    if (current && this.acquisitionCurrent(current, true)) return current;
    current?.controller.abort();
    const controller = new AbortController();
    const owner = {
      field, controller, context, document: field.ownerDocument, root: field.ownerDocument.documentElement, form: field.form,
      cell: field.closest('td'), generation: this.generation, identity: `${field.id}\u0000${field.name}`,
      liveUrl, value: field.value, selectionStart: field.selectionStart, selectionEnd: field.selectionEnd,
      promise: Promise.resolve(undefined),
    } as ResultsAcquisition;
    owner.promise = this.acquireResultsCatalogue(owner);
    this.resultsAcquisition = owner;
    void owner.promise.finally(() => { if (this.resultsAcquisition === owner) this.resultsAcquisition = undefined; });
    return owner;
  }

  private async acquireResultsCatalogue(owner: ResultsAcquisition): Promise<Catalogue | undefined> {
    const url = buildResultsFormulaCatalogueUrlForContext(owner.context);
    const dom = await this.fetchFormulaHtml(url, owner.controller.signal);
    if (!this.acquisitionCurrent(owner, true) || !dom) return undefined;
    const parsed = parseResultsFormulaCatalogueDocument(dom);
    if (!parsed) return undefined;
    const joins = parsed.groups.map(group => group.value.slice(1));
    const joined = joins.length ? await this.loadJoinOptions(owner.context, joins, owner.controller.signal) : [];
    if (!this.acquisitionCurrent(owner, true)) return undefined;
    return { url: owner.liveUrl, raw: parsed.raw, options: parsed.options.concat(joined).slice(0, MAX_OPTIONS), isCurrent: () => this.acquisitionCurrent(owner, false) };
  }

  private liveUrl(): string {
    return this.activeDocument.location?.href ?? '';
  }

  private currentTarget(): FormulaField | undefined {
    const liveUrl = this.liveUrl();
    if (!this.pageUrl || liveUrl !== this.pageUrl || !parseEligiblePageUrl(liveUrl)) return undefined;
    return findUniqueFormulaDraftTarget(this.activeDocument, liveUrl);
  }

  private async reconcile(field: FormulaField, render = true): Promise<void> {
    const renderRevision = ++this.renderRevision;
    if (this.currentTarget() !== field || this.abortController?.signal.aborted) {
      this.closeDropdown();
      return;
    }
    this.currentField = field;
    if (this.insertionInFlight || this.insertionLocked) { this.closeDropdown(); return; }
    const read = readFormulaCatalogue(field);
    if (!read && field.id === 'rfformula') {
      if (!this.catalogue?.source && this.catalogue?.isCurrent()) {
        // An adopted DTO is safe across new draft/caret values while its structural owner remains exact.
      } else {
        this.createStatusRow(field);
        const owner = this.startResultsAcquisition(field);
        const acquired = owner ? await owner.promise : undefined;
        if (renderRevision !== this.renderRevision || this.currentField !== field || this.currentTarget() !== field) return;
        if (!acquired) {
          this.catalogue = undefined;
          this.closeDropdown();
          this.setStatus(field, t('formulaAutocompleteCatalogueUnavailable', 'Formula catalogue unavailable: no unique attested Formula token source is available.'), 'warning');
          return;
        }
        this.catalogue = acquired;
        this.activeDocument.getElementById(STATUS_ID)?.remove();
      }
    } else if (!read) {
      this.catalogue = undefined;
      this.closeDropdown();
      this.setStatus(field, t('formulaAutocompleteCatalogueUnavailable', 'Formula catalogue unavailable: no unique attested Formula token source is available.'), 'warning');
      return;
    } else {
    const url = this.liveUrl();
    if (!this.catalogue?.loading || this.catalogue.source !== read!.source || this.catalogue.raw !== read!.raw) {
      this.activeDocument.getElementById(STATUS_ID)?.remove();
    }
    if (this.catalogue?.source !== read!.source || this.catalogue.raw !== read!.raw || this.catalogue.url !== url) {
      const options = read!.options.filter(option => !option.value.startsWith('_')).sort(this.sortOptions);
      const catalogue: Catalogue = { source: read!.source, raw: read!.raw, url, options, isCurrent: () => readFormulaCatalogue(field)?.source === read!.source, loading: undefined };
      this.catalogue = catalogue;
      const joins = [...new Set(read!.options.filter(option => option.value.startsWith('_'))
        .map(option => option.value.slice(1)).filter(join => /^[a-zA-Z0-9_]{1,100}$/.test(join)))];
      const pageUrl = new URL(url);
      const searchType = pageUrl.searchParams.get('searchtype');
      const signal = this.abortController!.signal;
      const generation = this.generation;
      if (searchType && /^[a-zA-Z0-9_]{1,100}$/.test(searchType) && joins.length) {
        this.createStatusRow(field);
        catalogue.loading = this.loadJoinOptions(pageUrl, joins, signal).then(joinOptions => {
          if (signal.aborted || generation !== this.generation || this.catalogue !== catalogue || this.liveUrl() !== url) return;
          catalogue.options = options.concat(joinOptions).slice(0, MAX_OPTIONS).sort(this.sortOptions);
        }).finally(() => {
          if (generation === this.generation && this.catalogue === catalogue) {
            catalogue.loading = undefined;
            this.activeDocument.getElementById(STATUS_ID)?.remove();
          }
        });
      }
    }
    }
    const catalogue = this.catalogue;
    if (catalogue.loading) await catalogue.loading;
    if (!render || renderRevision !== this.renderRevision || this.currentField !== field
      || this.currentTarget() !== field || this.catalogue !== catalogue || this.insertionInFlight) return;
    const cursorPosition = field.selectionStart ?? 0;
    const match = field.value.slice(0, cursorPosition).match(/\{([^{}]*)$/);
    if (!match) { this.closeDropdown(); return; }
    const query = match[1].toLowerCase();
    const filtered = catalogue.options.filter(option => option.value.toLowerCase().includes(query)
      || option.textRaw?.toLowerCase().includes(query) || option.text?.toLowerCase().includes(query));
    this.renderDropdown(field, filtered, match[0].length);
  }

  private renderDropdown(
    field: HTMLTextAreaElement | HTMLInputElement,
    items: DropdownOption[],
    tokenLength: number,
  ): void {
    this.closeDropdown();
    if (items.length === 0) return;

    const doc = field.ownerDocument;
    const generation = this.generation;
    const targetUrl = this.liveUrl();
    const value = field.value;
    const selectionStart = field.selectionStart;
    const selectionEnd = field.selectionEnd;
    const formOwner = field.form;
    const cellOwner = field.closest('td');
    const documentRoot = doc.documentElement;
    const catalogue = this.catalogue;
    const source = catalogue?.source;
    const sourceRaw = catalogue?.raw;
    const identity = `${field.id}\u0000${field.name}`;
    const isCurrent = () => generation === this.generation && !this.abortController?.signal.aborted
      && this.currentField === field && this.currentTarget() === field
      && field.ownerDocument === doc && doc.documentElement === documentRoot
      && `${field.id}\u0000${field.name}` === identity
      && field.form === formOwner && field.closest('td') === cellOwner
      && catalogue?.isCurrent() === true
      && (!source || (source.isConnected === true && source.dataset.options === sourceRaw
        && readFormulaCatalogue(field)?.source === source));
    const overlay = claimOverlay({
      document: doc,
      owner: 'search-formula-autocomplete',
      slot: 'dropdown',
      layer: OVERLAY_LAYER.overlay,
      lane: OVERLAY_LANE.free,
    });
    this.activeOverlay = overlay;
    const dropdown = doc.createElement('div');
    dropdown.id = DROPDOWN_ID;
    dropdown.style.cssText = [
      'max-height: 200px', 'overflow-y: auto', 'background: #fff',
      'border: 1px solid #005fcc', 'box-shadow: 0 4px 12px rgba(0,0,0,0.15)',
      'font-family: sans-serif', 'font-size: 12px',
      'border-radius: 4px', 'min-width: 250px',
    ].join(';');
    const rect = field.getBoundingClientRect();
    overlay.host.style.top = `${rect.bottom + 2}px`;
    overlay.host.style.left = `${rect.left}px`;

    for (const item of items.slice(0, 50)) {
      const row = doc.createElement('div');
      row.style.cssText = 'padding: 6px 10px; cursor: pointer; border-bottom: 1px solid #eee;';
      const token = doc.createElement('strong');
      token.textContent = `{${item.value}}`;
      const description = doc.createElement('span');
      description.style.color = '#666';
      description.style.marginLeft = '8px';
      description.textContent = item.textRaw || item.text || '';
      row.append(token, doc.createTextNode(' '), description);

      this.listen(row, 'mouseenter', () => {
        row.style.background = '#f0f7ff';
      }, true);
      this.listen(row, 'mouseleave', () => {
        row.style.background = '#fff';
      }, true);
      this.listen(row, 'mousedown', (event) => {
        event.preventDefault();
        if (this.insertionInFlight || this.insertionLocked || !isCurrent()
          || field.value !== value || field.selectionStart !== selectionStart || field.selectionEnd !== selectionEnd) {
          this.closeDropdown();
          return;
        }
        const position = selectionStart ?? 0;
        const start = Math.max(0, position - tokenLength);
        const signal = this.abortController?.signal;
        this.insertionInFlight = true;
        row.setAttribute('aria-busy', 'true');
        this.setStatus(field, t('formulaAutocompleteInserting', 'Recording audit intent before changing the active Formula draft...'));
        void runAuditedFormulaDraftInsertion({
          actionId: 'formula-autocomplete.insert',
          featureId: 'search-formula-autocomplete',
          getCurrentTargetUrl: () => doc.location?.href ?? '',
          isCurrent,
          replacementRange: { start, end: position },
          pageUrl: targetUrl,
          signal,
          target: field,
          targetUrl,
          text: `{${item.value}}`,
        }).then((result) => {
          if (signal?.aborted || generation !== this.generation) return;
          if (result.auditPending || result.partial || result.resultChanged) this.insertionLocked = true;
          if (!isCurrent()) {
            this.insertionLocked = true;
            // Keep feedback on the existing owned status; never attach a stale
            // operation's result to a newly selected native Formula cell.
            const cell = doc.getElementById(STATUS_ID)?.querySelector<HTMLElement>(STATUS_TEXT_SELECTOR);
            if (cell) {
              cell.textContent = t('formulaAutocompleteReviewRequired', 'Formula insertion requires review: the native draft changed or the update was partial. Further insertions are blocked for this page session.');
              cell.style.color = '#a16207';
            }
            return;
          }
          if (result.ok) {
            this.setStatus(
              field,
              result.auditPending
                ? t('formulaAutocompleteAuditPending', 'Formula token inserted into the unsaved draft, but its terminal audit is pending. Do not repeat the insertion.')
                : t('formulaAutocompleteInserted', 'Formula token inserted into the active unsaved draft and audited. NetSuite Save was not invoked.'),
              result.auditPending ? 'warning' : 'success',
            );
          } else {
            this.setStatus(
              field,
              result.partial || result.resultChanged
                ? t('formulaAutocompleteReviewRequired', 'Formula insertion requires review: the native draft changed or the update was partial. Further insertions are blocked for this page session.')
                : result.error ?? t('formulaAutocompleteBlocked', 'Formula token insertion was blocked.'),
              result.auditPending ? 'warning' : 'error',
            );
          }
        }).finally(() => {
          if (generation === this.generation) this.insertionInFlight = false;
        });
        this.closeDropdown();
      }, true);
      dropdown.appendChild(row);
    }
    overlay.host.appendChild(dropdown);
    this.activeDropdown = dropdown;
  }

  private closeDropdown(): void {
    this.renderRevision += 1;
    for (const remove of this.removeDropdownListeners.splice(0)) remove();
    this.activeDropdown?.remove();
    this.activeDropdown = null;
    this.activeOverlay?.release();
    this.activeOverlay = null;
  }

  async onPageLoad(context: FeatureContext): Promise<void> {
    this.cleanup();
    this.activeDocument = context.uiAdapter?.contentDocument ?? document;
    const pageUrl = parseEligiblePageUrl(context.url);
    if (!pageUrl) return;
    this.pageUrl = pageUrl.href;
    this.abortController = new AbortController();

    const handleTargetEvent: EventListener = event => {
      const field = this.currentTarget();
      if (!field || event.target !== field) {
        this.currentField = undefined;
        this.closeDropdown();
        return;
      }
      void this.reconcile(field);
    };
    this.listen(this.activeDocument, 'focusin', handleTargetEvent);
    this.listen(this.activeDocument, 'input', handleTargetEvent);
    this.listen(this.activeDocument, 'selectionchange', () => {
      const owner = this.resultsAcquisition;
      if (!owner || this.acquisitionCurrent(owner, true)) return;
      owner.controller.abort();
      if (this.resultsAcquisition === owner) this.resultsAcquisition = undefined;
      const field = this.currentTarget();
      if (field?.id === 'rfformula') void this.reconcile(field);
    });
    this.listen(this.activeDocument, 'keydown', event => {
      if ((event as KeyboardEvent).key === 'Escape') this.closeDropdown();
    });
    this.listen(this.activeDocument, 'mousedown', event => {
      if (event.target !== this.currentField && !this.activeDropdown?.contains(event.target as Node)) this.closeDropdown();
    });
    const formulaField = this.currentTarget();
    if (formulaField) await this.reconcile(formulaField, false);
  }

  async onDisable(): Promise<void> {
    this.cleanup();
  }
}

export default new SearchFormulaAutocompleteEntry();
