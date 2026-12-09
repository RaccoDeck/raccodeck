import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import type { NetSuiteFieldReference } from '../../core/netsuite/dom-fields';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { createFieldOptionHighlights } from './owned-highlights';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { prefersReducedMotion } from '../../core/ui-kit/motion';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { t } from '../../ui/i18n';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { zIndex } from '../../core/ui-kit/z-index';
import { createShadowSurface } from '../../core/ui-kit/shadow-surface';
import { claimOverlay, OVERLAY_LAYER, type OverlayLease } from '../../core/ui-kit/overlay-layer-manager';
import { createNativeStyleBridge } from '../../core/ui-kit/native-style-bridge';
import type { SavedSearchDraftRequest } from '../../core/page-bridge/saved-search-draft-contract';
import { runAuditedSavedSearchDraft, savedSearchDraftDiagnosticReadout, savedSearchDraftOutcomeMessage, type SavedSearchDraftExecution, type SavedSearchResultOccurrence, type SavedSearchRemovalDiagnostic } from '../../core/write/saved-search-draft';
import { createSvgIcon } from '../../core/icons/svg-icon';
import type { IconName } from '../../core/icons/icon-registry';
import { getDeepActiveElement } from '../../core/dom/keyboard';
import { sha256Hex } from '../../core/security/hash';
import { registerOwnedAppearance, type OwnedAppearanceParticipant } from '../../core/ui-kit/owned-appearance-coordination';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';

import {
  FIELD_OPTION_FIELD_LIMIT,
  cleanFieldOptionText as cleanText,
  inspectFieldOptions,
  parseFieldOptionJsonArray as parseJsonArray,
  serializeFieldOptionsToMarkdown,
  type FieldOptionGroup,
  type FieldOptionItem,
  type NetSuiteMultiOption,
} from '../../core/netsuite/field-options';

// Compatibility exports; production readers import the canonical core boundary.
export {
  FIELD_OPTION_FIELD_LIMIT,
  FIELD_OPTION_PER_FIELD_LIMIT,
  FIELD_OPTION_SERIALIZED_LENGTH_LIMIT,
  FIELD_OPTION_VALUE_LENGTH_LIMIT,
  inspectFieldOptions,
  serializeFieldOptionsToMarkdown,
  type FieldOptionGroup,
  type FieldOptionInspection,
  type FieldOptionItem,
} from '../../core/netsuite/field-options';

type SavedSearchFieldCategory = 'custom' | 'formula' | 'related' | 'standard';

export interface SavedSearchFieldCatalogItem {
  category: SavedSearchFieldCategory;
  dataType: string;
  id: string;
  /** Parent native join for a child loaded from a Results join. */
  joinId?: string;
  label: string;
}

function classifySavedSearchField(field: NetSuiteFieldReference): SavedSearchFieldCategory {
  const fieldId = field.id.toLowerCase();
  const candidate = `${fieldId} ${field.label}`.toLowerCase();
  if (/\bformula\b|^formulatext|^formulanumeric|^formuladate|^formulapercent|^formulacurrency/.test(candidate)) return 'formula';
  if (/^cust(?:body|col|entity|event|item|record|itemnumber|recordentry|page)_/.test(fieldId)) return 'custom';
  if (/\bfields?\.\.\.$/i.test(field.label.trim())) return 'related';
  if (/\bjoin\b|\brelated\b|\bvia\b/.test(candidate) || field.id.includes('.')) return 'related';
  return 'standard';
}

function scrollToField(field: NetSuiteFieldReference): void {
  (field.valueElement ?? field.labelElement).scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
}

const FIELD_FINDER_PALETTE_ATTRIBUTE = 'data-nsp-field-finder-palette';
const FIELD_FINDER_LAUNCHER_ATTRIBUTE = 'data-nsp-field-finder-launcher';
const FIELD_FINDER_STYLE_ID = 'nsp-field-finder-style';
// Avoid a stale injected copy (including another unpacked build) holding the
// old UI in place merely because it used the same owned DOM identifiers.
const FIELD_FINDER_UI_VERSION = '2026.10.23.19';
const RELATED_FIELD_CACHE_PREFIX = 'nsp:field-finder-related:v2:';
const RELATED_FIELD_LIMIT = 250;
const relatedFieldMemoryCache = new Map<string, SavedSearchFieldCatalogItem[]>();
const fieldFinderPositionCleanups = new WeakMap<HTMLElement, () => void>();
const fieldFinderLauncherCleanups = new WeakMap<HTMLButtonElement, () => void>();
const removeBelowCleanups = new Map<HTMLElement, () => void>();
const finderTargets = new WeakMap<HTMLElement, HTMLInputElement>();
const finderPaletteScopes = new WeakMap<LifecycleScope, Set<LifecycleScope>>();
// Negative Related ownership outlives a palette replacement only while the
// exact document root and route identity remain current. It can suppress ambiguous
// fallback mapping, never create removal authority.
const retiredReceiptOwnedLines = new WeakMap<Document, { root: Element; routeHash: string; lines: WeakMap<HTMLElement, Set<number>> }>();
const panelCleanups = new Set<() => void>();
const goHighlightCleanups = new Set<() => void>();
let finderScope: LifecycleScope | undefined;
let finderObservedScope: LifecycleScope | undefined;
let finderParentScope: FeatureContext['scope'];
let finderUrl: string | undefined;
let finderDocumentRoot: Element | undefined;
let finderLocation: string | undefined;
let finderMutationBusy = false;
interface FinderAppearanceOwner {
  scope: LifecycleScope;
  participant: OwnedAppearanceParticipant;
  current(): boolean;
  retire(): void;
  observe(records: MutationRecord[]): void;
  observationOptions?: { attributeFilter: readonly string[]; characterData?: true };
  dirty: boolean;
  writing: number;
  action?: { dispatched: boolean; pending: boolean };
  reconcile?: (allowAutoOpen?: boolean) => boolean;
}
let finderAppearanceOwner: FinderAppearanceOwner | undefined;

function invalidateFinderAppearance(scope = finderScope): void {
  if (finderAppearanceOwner && finderAppearanceOwner.scope === scope) finderAppearanceOwner.participant.invalidate();
}
function deferFinderAppearance(scope: LifecycleScope): boolean {
  const owner = finderAppearanceOwner;
  if (!owner || owner.scope !== scope) return false;
  if (!owner.current()) {
    owner.retire();
    return true;
  }
  if (!owner.participant.suspended()) return false;
  owner.dirty = true; return true;
}
function writeFinderAppearance(scope: LifecycleScope, action: () => void): void {
  if (deferFinderAppearance(scope)) return;
  const owner = finderAppearanceOwner?.scope === scope ? finderAppearanceOwner : undefined;
  if (owner) owner.writing++;
  try { action(); }
  catch (error) { owner?.participant.invalidate(); if (!scope.signal.aborted) void scope.dispose(); throw error; }
  finally { if (owner) owner.writing--; }
}
function registerFinderAppearance(scope: LifecycleScope): void {
  const doc = document, root = doc.documentElement, body = doc.body, url = location.href, parent = finderParentScope;
  const forms = Array.from(doc.querySelectorAll<HTMLFormElement>('form[id="returnfields_form"]'));
  const tables = Array.from(doc.querySelectorAll<HTMLTableElement>('table[id="returnfields_splits"]'));
  // Criteria can initialize before native Results exists. This owner has not
  // sealed a Results cohort and cannot prepare a quiescence lease yet.
  const awaitingResults = forms.length <= 1 && tables.length === 0;
  const table = tables.length === 1 ? tables[0] : undefined;
  // A stable legacy layout may keep Results outside the selector's form. That
  // geometry can own Finder UI, but cannot prepare Results quiescence.
  const tableForm = table?.closest('form') ?? undefined;
  const form = forms.length === 1 ? forms[0] : forms.length === 0 ? tableForm : undefined;
  const role = buildFeatureExclusionContext(url, doc).role;
  const roleNodes = ['[data-role-name]', '[data-ns-role]', '[aria-label*="role" i]', '[title*="role" i]', '#spn_cRR_d1']
    .map(selector => doc.querySelector(selector)).filter((node): node is Element => Boolean(node));
  const roleTextNodes = roleNodes.filter(node => !node.matches('html,body') && !node.hasAttribute('data-role-name') && !node.hasAttribute('data-ns-role'));
  const protectedNodes = [root, body, form, tableForm, table, ...roleNodes].filter((node): node is Element => Boolean(node));
  // Partial Results owners can outlive a discovery callback. Keep their exact
  // references: a later rename must not hide a removed owner from history.
  const bootstrapForms = new Set(forms);
  const bootstrapTables = new Set(tables);
  let retired = false;
  let terminalHistoryAllowed = true;
  const current = () => {
    try { return !retired && scope === finderScope && !scope.signal.aborted && !parent?.signal.aborted && finderParentScope === parent
      && document === doc && doc.documentElement === root && doc.body === body && location.href === url
      && buildFeatureExclusionContext(url, doc).role === role
      && (!awaitingResults || ([...bootstrapForms].every(node => node.isConnected && node.id === 'returnfields_form'
        && doc.querySelector('form[id="returnfields_form"]') === node)
        && [...bootstrapTables].every(node => node.isConnected && node.id === 'returnfields_splits'
          && doc.querySelector('table[id="returnfields_splits"]') === node)))
      && ((awaitingResults && forms.length === 0) || doc.querySelectorAll('form[id="returnfields_form"]').length === forms.length)
      && (awaitingResults || doc.querySelectorAll('table[id="returnfields_splits"]').length === tables.length)
      && (!form || (form.isConnected && (forms.length !== 1 || doc.querySelector('form[id="returnfields_form"]') === form)))
      && (!table || (doc.querySelector('table[id="returnfields_splits"]') === table
        && (table.closest('form') ?? undefined) === tableForm && (!tableForm || tableForm.isConnected))); }
    catch { return false; }
  };
  const owner: FinderAppearanceOwner = { scope, current, dirty: false, writing: 0, participant: undefined!,
    observationOptions: awaitingResults || (form && table)
      ? { attributeFilter: ['data-role-name', 'data-ns-role', 'aria-label', 'title', ...(awaitingResults ? ['id'] : []), 'disabled', 'readonly'], characterData: true }
      : { attributeFilter: ['disabled', 'readonly'] },
    retire() {
      const first = !retired; retired = true; owner.participant.invalidate();
      const visible = Array.from(doc.querySelectorAll<HTMLElement>(`[${FIELD_FINDER_PALETTE_ATTRIBUTE}="1"]`)).filter(node => !node.hidden);
      // An already dispatched Finder operation retains its existing diagnostic
      // route. It cannot rejoin appearance admission or retarget this owner.
      const replacementTable = doc.querySelector('table[id="returnfields_splits"]');
      const terminalTableReadout = table && replacementTable && replacementTable !== table
        && (replacementTable.closest('form') ?? undefined) === tableForm
        && document === doc && doc.documentElement === root && doc.body === body && location.href === url
        && !scope.signal.aborted && !parent?.signal.aborted && form?.isConnected
        && (forms.length !== 1 || doc.querySelector('form[id="returnfields_form"]') === form)
        && buildFeatureExclusionContext(url, doc).role === role;
      if (!terminalTableReadout) terminalHistoryAllowed = false;
      if (terminalHistoryAllowed && owner.action?.dispatched && (visible.length || owner.action.pending)) {
        if (first) visible.forEach(node => node.dispatchEvent(new CustomEvent('nsp-field-finder-resync')));
      } else if (!scope.signal.aborted) void scope.dispose();
    },
    observe(records) {
      const outerChanged = records.some(record => (record.type === 'childList' && [...record.removedNodes].some(removed =>
        protectedNodes.some(node => node !== table && (removed === node || removed.contains(node)))
        || (removed !== table && Boolean(table && removed.contains(table)))))
        || (record.type === 'attributes' && (['data-role-name', 'data-ns-role'].includes(record.attributeName ?? '')
          || (roleNodes.includes(record.target as Element) && ['aria-label', 'title'].includes(record.attributeName ?? ''))))
        || (record.type !== 'attributes' && roleTextNodes.some(node => node === record.target || node.contains(record.target))));
      if (outerChanged) terminalHistoryAllowed = false;
      const ownerChanged = records.some(record => (record.type === 'childList' && [...record.removedNodes].some(removed =>
        protectedNodes.some(node => removed === node || removed.contains(node))))
        || (record.type === 'attributes' && (['data-role-name', 'data-ns-role'].includes(record.attributeName ?? '')
          || (roleNodes.includes(record.target as Element) && ['aria-label', 'title'].includes(record.attributeName ?? ''))))
        || (record.type !== 'attributes' && roleTextNodes.some(node => node === record.target || node.contains(record.target))));
      const bootstrapOwnerRemoved = awaitingResults && records.some(record => (record.type === 'childList'
        && [...record.removedNodes].some(node => [...bootstrapForms, ...bootstrapTables].some(owner => node === owner || node.contains(owner))
          || (node instanceof Element && (node.matches('form[id="returnfields_form"],table[id="returnfields_splits"]')
            || Boolean(node.querySelector('form[id="returnfields_form"],table[id="returnfields_splits"]'))))))
        // The bus does not retain old attribute values. An ID mutation on a
        // form/table during unsealed discovery may conceal a same-turn owner;
        // refuse that ambiguous history even if its ID has already reverted.
        || (record.type === 'attributes' && record.attributeName === 'id'
          && record.target instanceof Element && record.target.matches('form,table')));
      if (ownerChanged || bootstrapOwnerRemoved) { owner.retire(); return; }
      if (awaitingResults && current()) {
        const readyForms = doc.querySelectorAll<HTMLFormElement>('form[id="returnfields_form"]');
        const readyTables = doc.querySelectorAll<HTMLTableElement>('table[id="returnfields_splits"]');
        if (readyForms.length > 1 || readyTables.length > 1) { owner.retire(); return; }
        readyForms.forEach(node => bootstrapForms.add(node));
        readyTables.forEach(node => bootstrapTables.add(node));
        if (readyForms.length !== 1 || readyTables.length !== 1) return;
        if (readyTables[0].closest('form') !== readyForms[0] || owner.writing || owner.action || finderMutationBusy) { owner.retire(); return; }
        // One initial admission, not re-adoption of an established Results
        // owner. Replace the unprepared participant before any reconciliation;
        // registration invalidates outstanding holds rather than joining one.
        retired = true; owner.participant.dispose();
        registerFinderAppearance(scope);
        finderAppearanceOwner!.reconcile = owner.reconcile;
      }
    },
  };
  owner.participant = registerOwnedAppearance(doc, {
    kind: 'finder',
    prepare: report => {
      if (!form || !table || tableForm !== form) { report?.('results-not-ready'); return false; }
      if (!current()) { report?.('local-not-current'); return false; }
      if (owner.writing) { report?.('finder-writing'); return false; }
      if (finderMutationBusy) { report?.('finder-mutation'); return false; }
      if (Array.from(doc.querySelectorAll<HTMLElement>(`[${FIELD_FINDER_PALETTE_ATTRIBUTE}="1"]`)).some(node => !node.hidden)) { report?.('finder-visible'); return false; }
      return true;
    },
    isCurrent: current,
    resume: () => {
      if (owner.dirty && current()) { owner.dirty = false; owner.reconcile?.(false); }
    },
  });
  finderAppearanceOwner = owner;
  // Invalidate synchronously before abort listeners touch UI; unregister last,
  // so reentrant admission cannot treat in-progress cleanup as ready.
  scope.signal.addEventListener('abort', () => owner.participant.invalidate(), { once: true });
  scope.add(() => { owner.participant.dispose(); if (finderAppearanceOwner === owner) finderAppearanceOwner = undefined; });
}

/** Go keeps a brief, separately owned locator after its inspection panel closes. */
function showLocatedField(field: NetSuiteFieldReference, doc: Document): void {
  for (const cleanup of [...goHighlightCleanups]) cleanup();
  const highlights = createFieldOptionHighlights(doc);
  const scope = new LifecycleScope();
  const documentRoot = doc.documentElement;
  const sourceUrl = doc.location.href;
  const frame = doc.defaultView?.frameElement;
  const target = field.valueElement ?? field.labelElement;
  const cleanup = (): void => { highlights.dispose(); void scope.dispose(); goHighlightCleanups.delete(cleanup); };
  goHighlightCleanups.add(cleanup);
  highlights.apply([field]);
  const checkTarget = (): void => {
    if (!target.isConnected || doc.documentElement !== documentRoot || doc.location.href !== sourceUrl || (frame && !frame.isConnected)) cleanup();
  };
  scope.add(subscribeDomMutations('field-option-inspector:located-field', checkTarget, documentRoot));
  if (frame) scope.add(subscribeDomMutations('field-option-inspector:located-frame', checkTarget, frame.ownerDocument.documentElement));
  scope.timeout(cleanup, 3000);
}

function isFinderCurrent(scope: LifecycleScope | undefined, filter?: HTMLInputElement): boolean {
  return Boolean(scope && scope === finderScope && !scope.signal.aborted
    && document.documentElement === finderDocumentRoot && location.href === finderLocation
    && (!filter || (filter.isConnected && filter.ownerDocument === document && document.getElementById(filter.id) === filter)));
}

/** One in-flight native gesture; disposal cannot undo an already dispatched write. */
async function runFinderMutation(current: () => boolean, action: () => Promise<void>): Promise<void> {
  const owner = finderAppearanceOwner;
  if (finderMutationBusy || !current() || (owner && !owner.current())) return;
  const token = { dispatched: false, pending: true };
  if (owner) owner.action = token;
  invalidateFinderAppearance();
  finderMutationBusy = true;
  // A previous result must not describe the newly accepted native gesture.
  document.getElementById('nsp-field-finder-toast')?.remove();
  try { await action(); }
  catch { if (current()) showFieldFinderToast(t('fieldOptionNativeActionFailed', 'The native action could not be completed.')); }
  finally {
    finderMutationBusy = false;
    token.pending = false;
    if (owner) {
      if (!owner.current()) owner.retire();
      else if (owner.action === token) owner.action = undefined;
    }
  }
}

function showFieldFinderToast(message: string, scope = finderScope): void {
  if (!isFinderCurrent(scope)) return;
  const existing = document.getElementById('nsp-field-finder-toast');
  existing?.remove();
  const toast = document.createElement('div');
  toast.id = 'nsp-field-finder-toast'; toast.setAttribute('role', 'status'); toast.setAttribute('aria-live', 'polite'); toast.textContent = message;
  Object.assign(toast.style, { background: '#17324d', borderRadius: '4px', bottom: '18px', color: '#fff', padding: '8px 12px', position: 'fixed', right: '18px', zIndex: String(zIndex('critical')) });
  document.body.append(toast);
  scope!.trackNode(toast);
  scope!.timeout(() => toast.remove(), 3_500);
}

function isSavedSearchPage(url: string): boolean {
  try {
    const parsed = new URL(url, location.href);
    return /^\/app\/common\/search\//i.test(parsed.pathname)
      || /\/app\/common\/custom\/scriptsearch\.nl$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function findSavedSearchFieldFilter(root: ParentNode = document): HTMLInputElement | undefined {
  return findSavedSearchFieldFilters(root)[0];
}

function findSavedSearchFieldFilters(root: ParentNode = document): HTMLInputElement[] {
  return Array.from(root.querySelectorAll<HTMLInputElement>('input[type="search"], input[type="text"]')).filter((input) => {
    if (input.disabled || input.readOnly) return false;
    if (input.closest(`[${FIELD_FINDER_PALETTE_ATTRIBUTE}="1"]`)) return false;
    const hint = `${input.placeholder} ${input.getAttribute('aria-label') ?? ''} ${input.name} ${input.id}`.toLowerCase();
    // Controls are often present in inactive tabs before the tab is opened.
    // Mount their launcher now so a tab switch never depends on a later DOM rebuild.
    const selectorName = savedSearchFieldSelectorName(input);
    if (selectorName === 'rffield' || selectorName === 'dffield' || selectorName === 'filterfilter' || selectorName === 'field' || selectorName === 'fffilter') return true;
    if (input.offsetParent === null) return false;
    return hint.includes('filter search types') ||
      hint.includes('filter by name or id') ||
      hint.includes('search field') ||
      hint.includes('filterfilter') ||
      (hint.includes('filter') && (hint.includes('field') || hint.includes('name')));
  });
}

function removeSavedSearchFieldFinderLaunchers(): void {
  invalidateFinderAppearance();
  for (const cleanup of [...removeBelowCleanups.values()]) cleanup();
  document.querySelectorAll<HTMLElement>(`[${FIELD_FINDER_PALETTE_ATTRIBUTE}="1"]`).forEach((palette) => {
    fieldFinderPositionCleanups.get(palette)?.();
    palette.remove();
  });
  document.querySelectorAll<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"]').forEach((launcher) => {
    fieldFinderLauncherCleanups.get(launcher)?.();
    launcher.remove();
  });
}

function nativeSavedSearchFieldSelector(root: ParentNode = document, preferredSelectorName?: string): HTMLSelectElement | undefined {
  if (root.querySelector('.ns-dropdown[data-name*="filterfilter"][data-options]')) return undefined;
  return Array.from(root.querySelectorAll<HTMLSelectElement>('select[name], select[id]')).find((select) => {
    const name = `${select.name || select.id}`.replace(/^inpt_/i, '').replace(/_\d+$/i, '');
    if (select.disabled || select.options.length <= 8) return false;
    if (preferredSelectorName) return isSavedSearchFieldSelectorName(name, preferredSelectorName);
    const hint = `${select.name} ${select.id} ${select.closest<HTMLElement>('.uir-field-wrapper, td, div')?.textContent ?? ''}`.toLowerCase();
    return /(?:search|filter).*field|field.*(?:search|filter)|criteriafield|resultsfield|summaryfield/.test(hint);
  });
}

function categoryForField(id: string, label: string): SavedSearchFieldCategory {
  return classifySavedSearchField({ id, label } as NetSuiteFieldReference);
}

function inferSavedSearchFieldDataType(id: string, label: string): string {
  const candidate = `${id} ${label}`.toLowerCase();
  if (/formula\s*\(date\)|formuladate/.test(candidate)) return 'Date';
  if (/formula\s*\((numeric|currency|percent)\)|formula(numeric|currency|percent)/.test(candidate)) return 'Number';
  if (/formula\s*\(text\)|formulatext/.test(candidate)) return 'Text';
  if (/(?:^|_)is[a-z_]+$/i.test(id) || /\b(is |allow viewing|restrictions?|active)\b/.test(candidate)) return 'Checkbox';
  if (/internal id \(number\)|internalidnumber/.test(candidate)) return 'Number';
  if (/date|time/.test(candidate)) return 'Date';
  return 'Unknown';
}

function savedSearchFieldSelectorName(filter: HTMLInputElement | HTMLSelectElement): string | undefined {
  const name = (filter.name || filter.id).replace(/^inpt_/i, '').replace(/_\d+$/i, '').toLowerCase();
  return /^(?:filterfilter|fffilter|field|rffield|dffield|sort\d+|rforderedbyfield)$/.test(name) ? name : undefined;
}

function isSavedSearchFieldSelectorName(name: string, preferredName?: string): boolean {
  const normalized = name.toLowerCase();
  if (preferredName) return normalized === preferredName;
  return /^(?:filterfilter|fffilter|field|rffield|dffield|sort\d+|rforderedbyfield)$/.test(normalized);
}

function isSavedSearchFieldFinderControl(element: Element): boolean {
  if (element.matches(`[${FIELD_FINDER_LAUNCHER_ATTRIBUTE}="1"]`)) {
    return true;
  }
  if (element.tagName === 'INPUT') {
    const input = element as HTMLInputElement;
    if (input.type !== 'search' && input.type !== 'text') return false;
    if (input.disabled || input.readOnly) return false;
    const selectorName = savedSearchFieldSelectorName(input);
    if (selectorName) return true;
    const hint = `${input.placeholder} ${input.getAttribute('aria-label') ?? ''} ${input.name} ${input.id}`.toLowerCase();
    return hint.includes('filter search types')
      || hint.includes('filter by name or id')
      || hint.includes('search field')
      || hint.includes('filterfilter')
      || (hint.includes('filter') && (hint.includes('field') || hint.includes('name')));
  }
  if (element.tagName === 'SELECT') {
    const select = element as HTMLSelectElement;
    const name = `${select.name || select.id}`.replace(/^inpt_/i, '').replace(/_\d+$/i, '').toLowerCase();
    return isSavedSearchFieldSelectorName(name);
  }
  return false;
}

function nodeMayAffectSavedSearchFieldFinder(node: Node): boolean {
  if (node.nodeType !== 1) return false;
  const element = node as Element;
  if (isSavedSearchFieldFinderControl(element)) return true;
  return Array.from(element.querySelectorAll('input[type="search"], input[type="text"], select[name], select[id], [data-nsp-field-finder-launcher="1"]'))
    .some(isSavedSearchFieldFinderControl);
}

export function mutationMayAffectSavedSearchFieldFinder(record: MutationRecord): boolean {
  const target = record.target.nodeType === 1
    ? record.target as Element
    : record.target.parentElement;
  if (target?.closest(`[${FIELD_FINDER_PALETTE_ATTRIBUTE}="1"]`)) return false;
  if (record.type === 'attributes') {
    return (record.attributeName === 'disabled' || record.attributeName === 'readonly')
      && Boolean(target?.matches('input[type="search"], input[type="text"]')
        && isSavedSearchFieldFinderControl(target));
  }
  return Array.from(record.addedNodes).some(nodeMayAffectSavedSearchFieldFinder)
    || Array.from(record.removedNodes).some(nodeMayAffectSavedSearchFieldFinder);
}

export function collectSavedSearchFieldCatalog(root: ParentNode = document, preferredSelectorName?: string): SavedSearchFieldCatalogItem[] {
  const catalog = new Map<string, SavedSearchFieldCatalogItem>();
  const add = (id: string, label: string, dataType?: string): void => {
    const normalizedId = cleanText(id);
    const normalizedLabel = cleanText(label);
    if (!normalizedId || !normalizedLabel || /^[-–—]+$/.test(normalizedLabel)) return;
    const key = normalizedId.toLowerCase();
    if (!catalog.has(key)) catalog.set(key, {
      id: normalizedId,
      label: normalizedLabel,
      dataType: dataType ?? inferSavedSearchFieldDataType(normalizedId, normalizedLabel),
      category: categoryForField(normalizedId, normalizedLabel),
    });
  };
  for (const dropdown of Array.from(root.querySelectorAll<HTMLElement>('.ns-dropdown[data-name][data-options]'))) {
    const hint = `${dropdown.getAttribute('data-name') ?? ''} ${dropdown.closest<HTMLElement>('td, .uir-field-wrapper')?.getAttribute('data-ns-tooltip') ?? ''}`.toLowerCase();
    const name = dropdown.getAttribute('data-name') ?? '';
    if (!isSavedSearchFieldSelectorName(name, preferredSelectorName)) continue;
    for (const option of parseJsonArray(dropdown.getAttribute('data-options')) as NetSuiteMultiOption[]) {
      add(String(option.value ?? ''), String(option.text ?? option.value ?? ''));
    }
  }
  const selector = nativeSavedSearchFieldSelector(root, preferredSelectorName);
  if (selector) {
    for (const option of Array.from(selector.options)) add(option.value, option.textContent ?? '');
  }
  if (catalog.size === 0) {
    for (const group of inspectFieldOptions(root).fields) {
      if (!/(?:search|filter).*field|field.*(?:search|filter)/i.test(`${group.fieldId} ${group.label}`)) continue;
      for (const option of group.options) add(option.value, option.text, group.kind);
    }
  }
  return [...catalog.values()].sort((left, right) => left.label.localeCompare(right.label) || left.id.localeCompare(right.id));
}

/** Builds the bounded, same-origin Results-machine request for one related join. */
export function buildSavedSearchRelatedFieldsUrl(
  currentUrl: string,
  dropdownName: 'dffield' | 'rffield',
  joinId: string,
  searchType = '',
): string | undefined {
  if (!/^[A-Za-z0-9_]{1,80}$/.test(joinId)) return undefined;
  let current: URL;
  try { current = new URL(currentUrl, location.href); } catch { return undefined; }
  if (!isSavedSearchPage(current.href)) return undefined;
  const target = new URL('/app/common/search/search.nl', current.origin);
  target.searchParams.set('resultjoin', joinId);
  target.searchParams.set('sel', dropdownName);
  target.searchParams.set('mach', dropdownName === 'rffield' ? 'returnfields' : 'detailfields');
  target.searchParams.set('ifrmcntnr', 'T');
  const normalizedType = searchType.trim();
  if (/^[A-Za-z][A-Za-z0-9_]{0,127}$/.test(normalizedType)) target.searchParams.set('searchtype', normalizedType);
  return target.href;
}

export function parseSavedSearchRelatedFieldOptions(
  source: string,
  dropdownName: 'dffield' | 'rffield',
  joinLabel: string,
  joinId = '',
): SavedSearchFieldCatalogItem[] {
  if (source.length > 1_500_000) return [];
  const parsed = new DOMParser().parseFromString(source, 'text/html');
  const dropdown = parsed.querySelector<HTMLElement>(`.ns-dropdown[data-name="${dropdownName}"][data-options]`);
  if (!dropdown) return [];
  const seen = new Set<string>();
  const prefix = cleanText(joinLabel).replace(/\s+fields?\.\.\.$/i, '') || 'Related';
  const fields: SavedSearchFieldCatalogItem[] = [];
  for (const option of parseJsonArray(dropdown.getAttribute('data-options')) as NetSuiteMultiOption[]) {
    if (fields.length >= RELATED_FIELD_LIMIT) break;
    const id = cleanText(String(option.value ?? ''));
    const label = cleanText(String(option.text ?? option.value ?? ''));
    if (!id || !label || seen.has(id.toLowerCase()) || !/^[A-Za-z0-9_.:-]{1,256}$/.test(id)) continue;
    seen.add(id.toLowerCase());
    fields.push({
      category: 'related',
      dataType: inferSavedSearchFieldDataType(id, label),
      id,
      joinId: /^[A-Za-z0-9_]{1,80}$/.test(joinId) ? joinId : undefined,
      label: `${prefix}: ${label}`,
    });
  }
  return fields;
}

function relatedCacheKey(dropdownName: 'dffield' | 'rffield', joinId: string): string {
  return `${RELATED_FIELD_CACHE_PREFIX}${dropdownName}:${joinId}`;
}

function getCachedRelatedFields(dropdownName: 'dffield' | 'rffield', joinId: string): SavedSearchFieldCatalogItem[] | undefined {
  const key = relatedCacheKey(dropdownName, joinId);
  const memory = relatedFieldMemoryCache.get(key);
  if (memory) return memory;
  try {
    const raw = sessionStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : undefined;
    if (!Array.isArray(parsed) || parsed.length > RELATED_FIELD_LIMIT) return undefined;
    const normalized = parsed.filter((field): field is SavedSearchFieldCatalogItem => Boolean(field)
      && typeof field.id === 'string' && /^[A-Za-z0-9_.:-]{1,256}$/.test(field.id)
      && typeof field.label === 'string' && field.label.length <= 300
      && typeof field.dataType === 'string' && field.dataType.length <= 64
      && field.category === 'related');
    if (!normalized.length) return undefined;
    relatedFieldMemoryCache.set(key, normalized);
    return normalized;
  } catch { return undefined; }
}

function cacheRelatedFields(dropdownName: 'dffield' | 'rffield', joinId: string, fields: SavedSearchFieldCatalogItem[]): void {
  const bounded = fields.slice(0, RELATED_FIELD_LIMIT);
  const key = relatedCacheKey(dropdownName, joinId);
  relatedFieldMemoryCache.set(key, bounded);
  try { sessionStorage.setItem(key, JSON.stringify(bounded)); } catch { /* Session cache is optional. */ }
}

function fieldFinderShadowCss(): string {
  return `
    /* NetSuite's Redwood reset hides generic <section> elements.  The Finder
       is deliberately a section for accessibility, so re-establish its shown
       state while keeping the native hidden attribute authoritative. */
    .nsp-field-finder-palette:not([hidden]){display:block}
    .nsp-field-finder-palette{background:#fff;border:1px solid #6b8ebf;border-radius:4px;box-shadow:0 8px 22px rgba(15,35,65,.18);box-sizing:border-box;color:#172b4d;font:13px Arial,sans-serif;margin:0;max-width:calc(100vw - 24px);position:fixed;z-index:${zIndex('overlay')}}
    .nsp-field-finder-native-suppressed,.nsp-field-finder-dropdown-suppressed,.nsp-field-finder-dropdown-parent-suppressed,.nsp-field-finder-dropdown-wrapper-suppressed{visibility:hidden!important}
    .nsp-field-finder-launcher{align-items:center;background:#fff;border:1px solid #7195bb;border-radius:3px;color:#1f5f94;cursor:pointer;display:inline-flex;font-size:15px;height:24px;justify-content:center;margin:0 5px 0 0;padding:0;position:relative;vertical-align:middle;width:26px;z-index:2}
    .nsp-field-finder-launcher[data-nsp-ui-mode="classic"],
    body:not([data-page-theme="redwood"]):not([data-page-theme="next"]) .nsp-field-finder-launcher{top:2px}
    .nsp-field-finder-launcher[data-nsp-ui-mode="redwood"],
    .nsp-field-finder-launcher[data-nsp-ui-mode="next"],
    body[data-page-theme="redwood"] .nsp-field-finder-launcher,
    body[data-page-theme="next"] .nsp-field-finder-launcher{top:0}
    .nsp-field-finder-launcher:hover,.nsp-field-finder-launcher:focus-visible{background:#e4f0fb;outline:2px solid #77a9d6;outline-offset:1px}
    .nsp-field-finder-palette *{box-sizing:border-box}.nsp-field-finder-toolbar{background:#eef4fb;border-bottom:1px solid #c8d7e8;padding:7px 8px}.nsp-field-finder-toolbar-row{align-items:center;display:flex;gap:6px;min-width:0}.nsp-field-finder-toolbar-row+.nsp-field-finder-toolbar-row{margin-top:6px}.nsp-field-finder-toolbar-primary{min-height:24px}.nsp-field-finder-toolbar-secondary{padding-right:2px}.nsp-field-finder-toolbar-title{font-weight:700;margin-right:4px;white-space:nowrap}.nsp-field-finder-query{background:#fff;border:1px solid #7195bb;border-radius:3px;flex:1 1 170px;min-width:170px;padding:5px 8px}.nsp-field-finder-filter{background:#fff;border:1px solid #aebfd1;border-radius:3px;cursor:pointer;padding:4px 8px;white-space:nowrap}.nsp-field-finder-filter[aria-pressed="true"]{background:#2563a7;border-color:#2563a7;color:#fff}.nsp-field-finder-toolbar-action{cursor:pointer;flex:0 0 auto}.nsp-field-finder-toolbar-actions{display:flex;gap:2px;margin-left:auto}.nsp-field-finder-pin[aria-pressed="true"]{background:#dbeafe;color:#111827;outline:1px solid #1f2937}.nsp-field-finder-grid{height:270px;overflow:auto}.nsp-field-finder-row{align-items:center;border-bottom:1px solid #edf1f5;cursor:pointer;display:grid;gap:8px;grid-template-columns:22px 24px minmax(210px,2fr) minmax(100px,.9fr) minmax(64px,.35fr) 28px;padding:8px 10px}.nsp-field-finder-palette[data-nsp-field-finder-multiselect="false"] .nsp-field-finder-row{grid-template-columns:24px minmax(210px,2fr) minmax(100px,.9fr) minmax(64px,.35fr) 28px}.nsp-field-finder-row>*{min-width:0}.nsp-field-finder-row:hover,.nsp-field-finder-row[data-active="true"]{background:#dfefff;outline:1px solid #9fcaef}.nsp-field-finder-related-join{background:#f2f8f7}.nsp-field-finder-related-child{background:#fbfdfd;padding-left:28px}.nsp-field-finder-related-child strong{font-weight:500}.nsp-field-finder-row strong{align-items:center;display:flex;flex-wrap:wrap;font-weight:600;gap:3px;min-width:0}.nsp-field-finder-label-text{flex:1 1 150px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.nsp-field-finder-id{font-family:Consolas,monospace;font-size:12px;overflow-wrap:anywhere}.nsp-field-finder-type{color:#5f6b7a;font-size:11px;line-height:1.2}.nsp-field-finder-icon{align-items:center;background:transparent;border:0;border-radius:3px;color:#38658f;cursor:help;display:inline-flex;font-size:15px;height:24px;justify-content:center;padding:0;width:24px}.nsp-field-finder-icon svg{display:block}.nsp-field-finder-category{border-radius:50%;cursor:help;font-size:10px;font-weight:700;height:18px;letter-spacing:.1px;width:18px}.nsp-field-finder-related-join .nsp-field-finder-category{cursor:pointer}.nsp-field-finder-category-standard{background:#e1efff;color:#135d9d}.nsp-field-finder-category-custom{background:#f0e7ff;color:#7044a6}.nsp-field-finder-category-related{background:#dff6f0;color:#087560}.nsp-field-finder-category-formula{background:#fff0d9;color:#a14c0b}.nsp-field-finder-copy{cursor:pointer;font-size:16px;justify-self:end}.nsp-field-finder-copy:hover{background:#d4e6f7;color:#123b63}.nsp-field-finder-occurrence{align-items:center;background:#e6eff9;border:0;border-radius:3px;color:#29577d;display:inline-flex;flex:0 0 auto;font:11px Arial;padding:1px 3px}.nsp-field-finder-remove{align-items:center;background:transparent;border:0;color:#8a3c3c;cursor:pointer;display:inline-flex;padding:0 1px}.nsp-field-finder-status{color:#40566f;margin:0;padding:7px 10px}.nsp-field-finder-empty{color:#64748b;margin:0;padding:16px}@media(max-width:760px){.nsp-field-finder-toolbar-row{flex-wrap:wrap}.nsp-field-finder-query{min-width:0;width:100%}.nsp-field-finder-toolbar-secondary{align-items:stretch}.nsp-field-finder-row{grid-template-columns:22px 24px 1fr 1fr 28px}.nsp-field-finder-palette[data-nsp-field-finder-multiselect="false"] .nsp-field-finder-row{grid-template-columns:24px 1fr 1fr 28px}.nsp-field-finder-type{display:none}}
    .nsp-field-finder-palette[data-nsp-ui-mode="classic"],
    body:not([data-page-theme="redwood"]):not([data-page-theme="next"]) .nsp-field-finder-palette{border-radius:3px;font-family:Arial,sans-serif}
    .nsp-field-finder-palette[data-nsp-ui-mode="redwood"]{border-radius:4px;font-family:"Oracle Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
    .nsp-field-finder-palette[data-nsp-ui-mode="next"]{border-radius:4px;font-family:"Oracle Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
    body[data-page-theme="redwood"] .nsp-field-finder-palette{border-radius:4px}
    body[data-page-theme="next"] .nsp-field-finder-palette{border-radius:4px}
    /* Separate mode rules avoid coupling Classic, Redwood, and future Next UI. */
    body:not([data-page-theme="redwood"]):not([data-page-theme="next"]) .nsp-remove-results-below{color:#333!important;margin-left:0}
    /* Redwood keeps machine actions as compact uir-buttons.  The native class
       supplies its button skin; these declarations only size our custom SVG
       and preserve the same rhythm as the preceding native action. */
    body[data-page-theme="redwood"] .nsp-remove-results-below{margin-left:0}
    body[data-page-theme="redwood"] .nsp-remove-results-below .uir-button-icon{display:block;flex:0 0 16px;height:16px;width:16px}
    body[data-page-theme="redwood"] .nsp-remove-results-below .uir-button-label{line-height:20px;white-space:nowrap}
    /* Next has its own explicitly scoped contract, even while it currently
       shares Redwood's action spacing. */
    body[data-page-theme="next"] .nsp-remove-results-below{margin-left:0}
    body[data-page-theme="next"] .nsp-remove-results-below .uir-button-icon{display:block;flex:0 0 16px;height:16px;width:16px}
    body[data-page-theme="next"] .nsp-remove-results-below .uir-button-label{line-height:20px;white-space:nowrap}
    .nsp-remove-results-below[aria-busy="true"]{cursor:progress;opacity:.72}
  `;
}

/** All draft writes cross the separately activated, audited writer boundary. */
async function runFieldFinderDraft(
  target: HTMLInputElement | HTMLSelectElement,
  action: SavedSearchDraftRequest['action'],
  details: Pick<SavedSearchDraftRequest, 'fieldValues' | 'joinId' | 'fieldLabel' | 'line' | 'expectedOccurrence'>,
  isCurrent: () => boolean,
  signal?: AbortSignal,
  occurrence?: SavedSearchResultOccurrence,
  onDiagnostic?: (value: Readonly<SavedSearchRemovalDiagnostic>) => void,
): Promise<SavedSearchDraftExecution> {
  const dropdownName = savedSearchFieldSelectorName(target);
  if (!dropdownName || !['dffield', 'fffilter', 'field', 'filterfilter', 'rffield', 'sort1', 'sort2', 'sort3'].includes(dropdownName)) {
    return { outcome: 'blocked', affectedCount: 0, auditPending: false };
  }
  const owner = finderAppearanceOwner, token = owner?.action;
  if (owner && !owner.current()) return { outcome: 'blocked', affectedCount: 0, auditPending: false };
  return runAuditedSavedSearchDraft({
    request: { action, dropdownName: dropdownName as SavedSearchDraftRequest['dropdownName'], inputId: target.id, ...details },
    target, isCurrent, signal, occurrence, onDiagnostic: value => {
      // A correlated internal service callback records dispatch for terminal
      // readout only; neither page events nor this token authorize a write.
      if (value.stage === 'apply-call' && token && owner?.action === token && owner.current()) token.dispatched = true;
      onDiagnostic?.(value);
    },
  });
}

function isConfirmedDraftChange(result: SavedSearchDraftExecution): boolean {
  return result.outcome === 'applied' && !result.auditPending;
}

function isClassicSavedSearchResultsMachine(
  selector: HTMLSelectElement | undefined,
  selectorName: string | undefined,
): selectorName is 'dffield' | 'rffield' {
  return !selector && (selectorName === 'dffield' || selectorName === 'rffield');
}

async function addClassicSavedSearchResultField(
  filter: HTMLInputElement,
  field: SavedSearchFieldCatalogItem,
  isCurrent: () => boolean,
  signal: AbortSignal,
): Promise<SavedSearchDraftExecution> {
  const dropdownName = savedSearchFieldSelectorName(filter);
  return runFieldFinderDraft(filter, 'add', {
    fieldValues: [field.id],
    ...(field.joinId && dropdownName === 'rffield' ? { joinId: field.joinId, fieldLabel: field.label } : {}),
  }, isCurrent, signal);
}

function fieldCategoryLabel(field: SavedSearchFieldCatalogItem): string {
  return field.category === 'custom' ? 'Custom field' : field.category === 'related' ? 'Related fields' : field.category === 'formula' ? 'Formula field' : 'Standard field';
}

function fieldCategoryIcon(field: SavedSearchFieldCatalogItem): string {
  return field.category === 'custom' ? 'C' : field.category === 'related' ? 'R' : field.category === 'formula' ? 'ƒ' : 'S';
}

type FieldFinderActionIcon = Extract<IconName, 'check' | 'chevron-down' | 'chevron-right' | 'close' | 'copy' | 'pin' | 'trash'>;

function setFieldFinderActionIcon(button: HTMLButtonElement, icon: FieldFinderActionIcon): void {
  button.replaceChildren(createSvgIcon(document, icon, { size: 16 }));
}

function mountFieldFinderPalette(filter: HTMLInputElement, selector: HTMLSelectElement | undefined, open = false): HTMLElement {
  const ownerScope = finderScope!;
  const existing = document.querySelector<HTMLElement>(`[${FIELD_FINDER_PALETTE_ATTRIBUTE}="1"]`);
  if (
    existing?.dataset.nspFieldFinderTarget === filter.id
    && existing.dataset.nspFieldFinderVersion === FIELD_FINDER_UI_VERSION
    && existing.isConnected
    && finderTargets.get(existing) === filter
  ) return existing;
  if (existing) fieldFinderPositionCleanups.get(existing)?.();
  existing?.remove();
  const scope = new LifecycleScope();
  const paletteScopes = finderPaletteScopes.get(ownerScope)!;
  paletteScopes.add(scope);
  scope.add(() => { paletteScopes.delete(scope); });
  let renderScope = new LifecycleScope();
  const renderedFocusKeys = new WeakMap<Element, { fieldId: string; control: string }>();
  scope.add(() => renderScope.dispose());
  const nativeControl = filter.closest<HTMLElement>('.nldropdown');
  const shadowCss = fieldFinderShadowCss()
    // A shadow host cannot be matched by a naked attribute selector outside
    // :host(). Keep the Criteria/Results and UI-mode conditions in its argument.
    .replace(/\.nsp-field-finder-palette(\[[^\]]+\]|:not\(\[hidden\]\))/g, ':host($1)')
    .replace(/\.nsp-field-finder-palette/g, ':host')
    .replace(/body(?:[^,{]+)?\s+:host/g, ':host')
    .replace(/\.nsp-field-finder-native-suppressed,[^{]+\{visibility:hidden!important\}/, '');
  const surface = createShadowSurface({
    document,
    owner: 'field-option-inspector',
    slot: `field-finder-${filter.id}`,
    css: shadowCss,
    // Classic Results wrappers create their own raised stacking context. The
    // floating Finder must overlay that content while native menus stay above it.
    layer: OVERLAY_LAYER.overlay,
  });
  // Construction rollback exists before setters/listeners can fail. The normal
  // owner cleanup below also destroys the surface; destruction is idempotent.
  scope.add(() => surface.destroy());
  const doc = filter.ownerDocument ?? document;
  const uiMode = resolveNetSuiteUiAdapter(doc).contentMode;
  const palette = surface.host;
  finderTargets.set(palette, filter);
  palette.setAttribute(FIELD_FINDER_PALETTE_ATTRIBUTE, '1');
  palette.dataset.nspFieldFinderTarget = filter.id;
  palette.dataset.nspFieldFinderVersion = FIELD_FINDER_UI_VERSION;
  palette.dataset.nspUiMode = uiMode;
  const content = document.createElement('section');
  content.className = 'nsp-field-finder-palette';
  content.dataset.nspUiMode = uiMode;
  palette.setAttribute('aria-label', 'Saved Search Field Finder');
  surface.root.append(content);
  const toolbar = document.createElement('div'); toolbar.className = 'nsp-field-finder-toolbar';
  const toolbarPrimary = document.createElement('div'); toolbarPrimary.className = 'nsp-field-finder-toolbar-row nsp-field-finder-toolbar-primary';
  const toolbarSecondary = document.createElement('div'); toolbarSecondary.className = 'nsp-field-finder-toolbar-row nsp-field-finder-toolbar-secondary';
  const query = document.createElement('input'); query.type = 'search'; query.className = 'nsp-field-finder-query'; query.maxLength = 200; query.placeholder = 'Search name or ID'; query.setAttribute('aria-label', 'Search Saved Search fields by name or ID');
  const categories: Array<'all' | SavedSearchFieldCategory> = ['all', 'standard', 'custom', 'related', 'formula'];
  const categoryButtons = new Map<string, HTMLButtonElement>();
  let activeCategory: 'all' | SavedSearchFieldCategory = 'all';
  const dataType = document.createElement('select');
  dataType.className = 'nsp-field-finder-filter';
  dataType.setAttribute('aria-label', 'Filter fields by data type');
  let activeIndex = 0;
  let currentMatches: SavedSearchFieldCatalogItem[] = [];
  const selectedFieldIds = new Set<string>();
  const resultOccurrences = new Map<string, number[]>();
  const confirmedOccurrences = new Set<SavedSearchResultOccurrence>();
  let latestFinderDiagnostic: { occurrence: SavedSearchResultOccurrence; revocation: NonNullable<ReturnType<SavedSearchResultOccurrence['getRevocationReason']>>; finder: 'pruned-stale' | 'pruned-table-owner' } | undefined;
  const receiptOwnedLines = new WeakMap<HTMLElement, Set<number>>();
  let retainedState = retiredReceiptOwnedLines.get(document);
  const routeHash = sha256Hex(document.location.href);
  if (!retainedState || retainedState.root !== document.documentElement || retainedState.routeHash !== routeHash) {
    retainedState = { root: document.documentElement, routeHash, lines: new WeakMap<HTMLElement, Set<number>>() };
    retiredReceiptOwnedLines.set(document, retainedState);
  }
  const retainedReceiptLines = retainedState.lines;
  const rememberReceiptOwnedLine = (table: HTMLElement, line: number): void => {
    const lines = receiptOwnedLines.get(table) ?? new Set<number>();
    lines.add(line); receiptOwnedLines.set(table, lines);
    const retained = retainedReceiptLines.get(table) ?? new Set<number>();
    retained.add(line); retainedReceiptLines.set(table, retained);
  };
  const forgetReceiptOwnedLine = (table: HTMLElement, line: number): void => {
    receiptOwnedLines.get(table)?.delete(line);
    retainedReceiptLines.get(table)?.delete(line);
  };
  scope.add(() => { for (const occurrence of confirmedOccurrences) occurrence.dispose(); confirmedOccurrences.clear(); });
  let resultOccurrenceTable: HTMLElement | undefined;
  const loadedRelatedFields = new Map<string, SavedSearchFieldCatalogItem[]>();
  const expandedRelatedJoinIds = new Set<string>();
  let activity = new AbortController();
  const current = (): boolean => isFinderCurrent(ownerScope, filter) && !scope.signal.aborted && palette.isConnected;
  const gestureCurrent = (): (() => boolean) => {
    const signal = activity.signal;
    return () => current() && !signal.aborted;
  };
  // Local UAT tokens on the owned Finder host only; no values, IDs, URLs or
  // private/native state. A validated-unknown receiver differs from no return.
  // No attributes participate in authority. Preserve until the next accepted
  // gesture or owner cleanup; closing the host rejects subsequent callbacks.
  let lastRemovalDiagnostic: Readonly<SavedSearchRemovalDiagnostic> | undefined;
  const renderRemovalDiagnostic = (value: Readonly<SavedSearchRemovalDiagnostic>) => {
    try {
      if (!current()) return;
      lastRemovalDiagnostic = value;
      for (const key of ['stage', 'phase', 'finish', 'refusal', 'receiver', 'audit'] as const) {
        const name = `data-nsp-related-remove-${key}`;
        if (palette.getAttribute(name) !== value[key]) palette.setAttribute(name, value[key]);
      }
      const intentCheck = value.intentCheck ?? 'not-observed';
      if (palette.getAttribute('data-nsp-related-remove-intent-check') !== intentCheck) {
        palette.setAttribute('data-nsp-related-remove-intent-check', intentCheck);
      }
      const rawReason = value.transitionReason ?? 'not-observed';
      const reason = ['not-observed', 'none', 'history', 'lifecycle', 'control-state', 'entry', 'consumed', 'limits', 'unknown'].includes(rawReason) ? rawReason : 'unknown';
      if (palette.getAttribute('data-nsp-related-remove-transition-reason') !== reason) palette.setAttribute('data-nsp-related-remove-transition-reason', reason);
    } catch { /* A diagnostic setter must not affect action or cleanup. */ }
  };
  const resetRemovalDiagnostic = () => renderRemovalDiagnostic({ stage: 'unknown', phase: 'unknown', finish: 'unknown', refusal: 'unknown', receiver: 'unknown', audit: 'unknown' });
  const runMutation = (action: (isCurrent: () => boolean, signal: AbortSignal) => Promise<void>): void => {
    if (palette.hidden) return;
    const isCurrent = gestureCurrent();
    const signal = activity.signal;
    void runFinderMutation(isCurrent, async () => {
      resetRemovalDiagnostic();
      try { await action(isCurrent, signal); }
      finally {
        if (!current()) fieldFinderPositionCleanups.get(palette)?.();
      }
    });
  };
  const addSelected = document.createElement('button'); addSelected.type = 'button'; addSelected.className = 'nsp-field-finder-filter';
  const pin = document.createElement('button'); pin.type = 'button'; pin.className = 'nsp-field-finder-icon nsp-field-finder-toolbar-action nsp-field-finder-pin'; setFieldFinderActionIcon(pin, 'pin'); pin.title = 'Keep Finder open'; pin.setAttribute('aria-label', 'Keep Finder open'); pin.setAttribute('aria-pressed', 'false');
  const close = document.createElement('button'); close.type = 'button'; close.className = 'nsp-field-finder-icon nsp-field-finder-toolbar-action'; setFieldFinderActionIcon(close, 'close'); close.title = 'Close Field Finder'; close.setAttribute('aria-label', 'Close Field Finder');
  const grid = document.createElement('div'); grid.className = 'nsp-field-finder-grid'; grid.setAttribute('role', 'list');
  const status = document.createElement('p'); status.className = 'nsp-field-finder-status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  status.textContent = t('fieldOptionDraftActivationRequired', 'Draft changes require Saved Search Draft Editing and a supported editable search.');
  const selectorName = savedSearchFieldSelectorName(filter);
  // Criteria fields immediately launch NetSuite's operator/value dialog, so a
  // batch there would create competing native dialogs. Results columns are the
  // only Finder context that supports checkboxes; Related join launchers remain
  // drill-in actions and are deliberately never batch-selectable.
  const supportsMultiSelection = isClassicSavedSearchResultsMachine(selector, selectorName);
  palette.dataset.nspFieldFinderMultiselect = String(supportsMultiSelection);
  let nativeBridge: ReturnType<typeof createNativeStyleBridge> | undefined;
  const ensureNativeBridge = (): NonNullable<typeof nativeBridge> => nativeBridge ??= createNativeStyleBridge({
    document,
    moduleId: 'field-option-inspector-native',
    // NetSuite opens these surfaces outside our shadow root; visibility must
    // therefore be the one tightly-scoped native exception.
    css: '[data-nsp-field-option-inspector-native]{visibility:hidden!important}',
  });
  let nativeDropdownObserverActive = false;
  let pinned = false;
  let palettePlacement: 'above' | 'below' | undefined;
  let machineTableObserver: (() => void) | undefined;
  let machineTableSyncTimeout: number | undefined;
  let machineTableElement: HTMLElement | undefined;
  let machineTableInputListener: (() => void) | undefined;
  const stopMachineTableObserver = (): void => {
    if (machineTableSyncTimeout) {
      window.clearTimeout(machineTableSyncTimeout);
      machineTableSyncTimeout = undefined;
    }
    machineTableObserver?.();
    machineTableObserver = undefined;
    if (machineTableElement && machineTableInputListener) {
      machineTableElement.removeEventListener('input', machineTableInputListener);
      machineTableElement.removeEventListener('change', machineTableInputListener);
      machineTableElement = undefined;
      machineTableInputListener = undefined;
    }
  };
  const suppressNativeDropdownSurface = (): void => {
    for (const surface of Array.from(document.querySelectorAll<HTMLElement>('.dropdownDiv'))) {
      if (getComputedStyle(surface).visibility !== 'hidden' && !surface.classList.contains('nsp-field-finder-dropdown-suppressed')) {
        ensureNativeBridge().mark(surface);
      }
      const tooltip = surface.closest<HTMLElement>('.uir-tooltip-content');
      if (tooltip && !tooltip.classList.contains('nsp-field-finder-dropdown-parent-suppressed')) {
        ensureNativeBridge().mark(tooltip);
      }
      const tooltipWrapper = surface.closest<HTMLElement>('.uir-tooltip-dropdown');
      if (tooltipWrapper && !tooltipWrapper.classList.contains('nsp-field-finder-dropdown-wrapper-suppressed')) {
        ensureNativeBridge().mark(tooltipWrapper);
      }
    }
  };
  const restoreNativeDropdownSurface = (): void => {
    nativeBridge?.destroy();
    nativeBridge = undefined;
  };
  let stopNativeDropdownObservation: (() => void) | undefined;
  const observeNativeDropdownSurface = (): void => {
    if (nativeDropdownObserverActive) return;
    nativeDropdownObserverActive = true;
    stopNativeDropdownObservation = subscribeDomMutations('field-option-inspector:native-dropdown', () => {
      if (current() && !palette.hidden) suppressNativeDropdownSurface();
    }, document.body, { attributes: true, attributeFilter: ['class', 'style'] });
  };
  const stopObservingNativeDropdownSurface = (): void => {
    stopNativeDropdownObservation?.();
    stopNativeDropdownObservation = undefined;
    nativeDropdownObserverActive = false;
  };
  // The retained (hidden) surface must not participate in Escape arbitration.
  // A visibility-scoped wrapper owns both paint order and keyboard dismissal
  // without rebuilding the palette or discarding its operation outcome.
  const paletteMount = palette.parentNode!;
  let dismissalLease: OverlayLease | undefined;
  const releaseDismissal = (): void => {
    if (dismissalLease?.host.contains(palette)) paletteMount.appendChild(palette);
    dismissalLease?.release();
    dismissalLease = undefined;
  };
  const requestDismissal = (): void => { dismissFinder(true); };
  const setFinderOpen = (open: boolean): void => {
    const retiring = finderAppearanceOwner?.scope === ownerScope && !finderAppearanceOwner.current();
    if (open || !retiring) { if (deferFinderAppearance(ownerScope)) return; }
    else {
      invalidateFinderAppearance(ownerScope);
      // Preserve the existing negative occurrence readout before retiring the
      // surface; this never renders controls or adopts the replacement owner.
      snapshotVisibleResultOccurrences();
    }
    if (open && !current()) return;
    if (open && activity.signal.aborted) activity = new AbortController();
    if (!open) activity.abort();
    palette.hidden = !open;
    if (open && !dismissalLease) {
      dismissalLease = claimOverlay({
        document: doc, owner: 'field-option-inspector', slot: `field-finder-dismiss-${filter.id}`,
        layer: OVERLAY_LAYER.overlay, onRequestClose: requestDismissal,
      });
      dismissalLease.host.appendChild(palette);
    } else if (!open) releaseDismissal();
    // Inspection must retain the inline selector and its current value. Only
    // the native-selection handoff masks it; returning here releases that
    // exact target without withdrawing suppression of floating native menus.
    if (open && nativeControl) nativeBridge?.release(nativeControl);
    if (open) {
      snapshotVisibleResultOccurrences();
      observeNativeDropdownSurface();
      suppressNativeDropdownSurface();
      observeMachineTable();
    } else {
      content.querySelectorAll('[aria-busy="true"]').forEach((element) => element.removeAttribute('aria-busy'));
      stopMachineTableObserver();
      stopObservingNativeDropdownSurface();
      restoreNativeDropdownSurface();
      palettePlacement = undefined;
      pinned = false;
      pin.setAttribute('aria-pressed', 'false');
      pin.title = 'Keep Finder open';
      if (retiring) void ownerScope.dispose();
    }
  };
  const dismissFinder = (returnToNative: boolean): void => {
    invalidateFinderAppearance(ownerScope);
    const active = getDeepActiveElement(doc);
    const returnFocus = returnToNative && current() && !palette.hidden
      && Boolean(active && (active === filter || surface.root.contains(active)));
    setFinderOpen(false);
    if (returnFocus && current() && !filter.disabled && !filter.hidden) {
      filter.focus({ preventScroll: true });
    }
  };
  // NetSuite can synchronously open its operator/value dialog while the field
  // controller is selecting a Criteria field.  Keep its source dropdown
  // hidden until that controller has completed; otherwise it steals the focus
  // and the native dialog never opens.
  const hideFinderForNativeSelection = (): void => {
    palette.hidden = true;
    releaseDismissal();
    if (nativeControl) ensureNativeBridge().mark(nativeControl);
  };
  const finishNativeSelection = (): void => {
    setFinderOpen(false);
  };
  const isRelatedJoin = (field: SavedSearchFieldCatalogItem): boolean =>
    !field.joinId && field.category === 'related' && /\bfields?\.\.\.$/i.test(field.label.trim());
  const isRelatedChild = (field: SavedSearchFieldCatalogItem): boolean => Boolean(field.joinId);
  const rememberResultOccurrence = (fieldId: string, line: number): void => {
    const existing = resultOccurrences.get(fieldId) ?? [];
    if (!existing.includes(line)) {
      resultOccurrences.set(fieldId, [...existing, line].sort((left, right) => left - right));
    }
  };
  const finishResultAdd = (field: SavedSearchFieldCatalogItem, line: number, occurrence?: SavedSearchResultOccurrence, result?: SavedSearchDraftExecution): void => {
    // A newer operation supersedes an earlier stale summary in this owner.
    latestFinderDiagnostic = undefined;
    // Even an uncorrelated confirmed Related insertion is negative evidence
    // against assigning its bare display label to a standard field. Re-read the
    // unique current machine only to suppress that fallback, never to authorize
    // a stale occurrence/remover from the returned numeric slot.
    if (field.joinId && !occurrence) {
      snapshotVisibleResultOccurrences();
      if (resultOccurrenceTable) {
        rememberReceiptOwnedLine(resultOccurrenceTable, line);
      }
    }
    if (occurrence) {
      confirmedOccurrences.add(occurrence);
      if (field.joinId) rememberReceiptOwnedLine(occurrence.table, occurrence.receipt.line);
      // Only a fresh, still-current own receipt may replace the retained
      // Related negative at this exact table/line. A dispatch result, label,
      // numeric slot, or stale occurrence is never enough to restore mapping.
      else if (occurrence.isCurrent()) forgetReceiptOwnedLine(occurrence.table, occurrence.receipt.line);
    }
    rememberResultOccurrence(field.id, line);
    const readout = result && savedSearchDraftDiagnosticReadout(result);
    status.textContent = `${field.label} added to NetSuite Results row ${line + 1}.${readout ? ` ${readout}` : ''}`;
    if (!pinned) showFieldFinderToast(`${field.label} added to Results row ${line + 1}.`);
  };
  const currentCatalog = (): SavedSearchFieldCatalogItem[] => {
    return collectSavedSearchFieldCatalog(document, selectorName);
  };
  const allKnownCatalog = (): SavedSearchFieldCatalogItem[] => {
    const unique = new Map<string, SavedSearchFieldCatalogItem>();
    for (const field of collectSavedSearchFieldCatalog(document, selectorName)) unique.set(field.id.toLowerCase(), field);
    for (const fields of loadedRelatedFields.values()) {
      for (const field of fields) unique.set(`${field.id.toLowerCase()}:${field.label.toLowerCase()}`, field);
    }
    return [...unique.values()];
  };
  const snapshotVisibleResultOccurrences = (): void => {
    if (!isClassicSavedSearchResultsMachine(selector, selectorName)) return;
    const machineName = selectorName === 'rffield' ? 'returnfields' : 'detailfields';
    resultOccurrences.clear();
    resultOccurrenceTable = undefined;

    const catalog = allKnownCatalog();
    const labelToIds = new Map<string, Set<string>>();
    const normalizedIds = new Map<string, Set<string>>();
    const addIdentity = (map: Map<string, Set<string>>, key: string, id: string): void => {
      const ids = map.get(key) ?? new Set<string>();
      ids.add(id); map.set(key, ids);
    };
    const uniqueIdentity = (ids: Set<string> | undefined): string | undefined =>
      ids?.size === 1 ? ids.values().next().value : undefined;

    for (const field of catalog) {
      const normLabel = cleanText(field.label).toLowerCase().replace(/\s*:\s*/g, ':');
      if (normLabel) addIdentity(labelToIds, normLabel, field.id);
      addIdentity(normalizedIds, field.id.toLowerCase(), field.id);
    }

    const exactTables = Array.from(document.querySelectorAll<HTMLElement>(`[id="${machineName}_splits"]`));
    let tables = exactTables.length ? exactTables
      : Array.from(document.querySelectorAll<HTMLElement>(`table[id*="${machineName}" i]`));
    // Retain Classic's anonymous-table shape when its native row IDs identify
    // one table. Never merge those rows into a separate identified machine.
    if (!tables.length) tables = [...new Set(Array.from(document.querySelectorAll<HTMLElement>(`tr[id^="${machineName}_row_"]`))
      .map((row) => row.closest('table:not([id])')).filter((table): table is HTMLTableElement => Boolean(table)))];
    if (tables.length !== 1) return;
    const table = tables[0];
    const nativeTables = table.tagName === 'TABLE' ? [table]
      : Array.from(table.querySelectorAll<HTMLTableElement>('table')).filter((candidate) => {
        const parentTable = candidate.parentElement?.closest('table');
        return !parentTable || !table.contains(parentTable);
      });
    if (nativeTables.length !== 1) return;
    const nativeTable = nativeTables[0];
    const tableForm = nativeTable.closest('form');
    if (tableForm && tableForm !== filter.form) return;
    resultOccurrenceTable = nativeTable;
    const confirmedLines = new Map<number, SavedSearchResultOccurrence>();
    for (const occurrence of confirmedOccurrences) {
      if (!occurrence.isCurrent() || occurrence.table !== nativeTable) {
        latestFinderDiagnostic = {
          occurrence,
          revocation: occurrence.getRevocationReason() ?? 'scope-stale',
          finder: occurrence.table === nativeTable ? 'pruned-stale' : 'pruned-table-owner',
        };
        occurrence.dispose(); confirmedOccurrences.delete(occurrence);
      } else confirmedLines.set(occurrence.receipt.line, occurrence);
    }
    if (latestFinderDiagnostic) {
      status.textContent = `${t('fieldOptionDraftDiagnosticStage', 'Verification stage, not a confirmed cause:')} [revocation=${latestFinderDiagnostic.revocation};finder=${latestFinderDiagnostic.finder}]`;
    }
    const ownsRow = (row: HTMLElement): boolean => row.closest('table') === nativeTable;
    const rows = Array.from(nativeTable.querySelectorAll<HTMLElement>(`tr[id^="${machineName}_row_"], tr.uir-machine-row`)).filter(ownsRow);

    const lineOwners = new Map<number, HTMLElement | null>();
    for (const row of rows) {
      const match = row.id.match(new RegExp(`^${machineName}_row_(\\d+)$`, 'i'));
      const lineAttr = row.getAttribute('data-line-number');
      let lineIndex: number | undefined;
      if (lineAttr !== null) {
        if (!/^[1-9]\d{0,2}$/.test(lineAttr) || (match && Number(match[1]) !== Number(lineAttr))) continue;
        lineIndex = Number(lineAttr) - 1;
      } else if (match) {
        const parsed = parseInt(match[1], 10);
        if (!isNaN(parsed) && parsed >= 1) lineIndex = parsed - 1;
      } else {
        lineIndex = rows.indexOf(row);
      }
      if (typeof lineIndex !== 'number' || lineIndex < 0 || lineIndex >= 500) continue;
      // Establish exclusive native-row ownership before reading field identity.
      // A duplicate line cannot publish controls for either competing row.
      lineOwners.set(lineIndex, lineOwners.has(lineIndex) ? null : row);
    }

    for (const [lineIndex, row] of lineOwners) {
      if (!row) continue;
      const confirmed = confirmedLines.get(lineIndex);
      if (confirmed) { rememberResultOccurrence(confirmed.receipt.fieldId, lineIndex); continue; }
      const ownsCellElement = (element: HTMLElement): boolean =>
        element.closest('tr') === row && element.closest('table') === nativeTable;
      const cells = Array.from(row.querySelectorAll<HTMLElement>('td, th')).filter(ownsCellElement);
      const cell = cells.find((candidate) => candidate.dataset.fieldName === selectorName)
        ?? cells.find((candidate) => candidate.dataset.fieldName === 'rffield' || candidate.dataset.fieldName === 'dffield')
        ?? cells[1];

      // When a row is actively focused or edited in NetSuite, the cell contains an input
      // with the chosen field label (input.dropdownInput, input[name^="inpt_"]) and a hidden
      // input with the internal ID (e.g. input[name="rffield"]). Meanwhile, cell.textContent
      // is polluted with dropdown scripts ("More Options...").
      const textInput = Array.from(cell?.querySelectorAll<HTMLInputElement>('input[name^="inpt_"], input.dropdownInput, input[type="text"]') ?? []).find(ownsCellElement);
      const hiddenInputs = Array.from(cell?.querySelectorAll<HTMLInputElement>(`input[type="hidden"][name="${selectorName}"]`) ?? []).filter(ownsCellElement);

      let fieldId: string | undefined;
      // A present native ID is authoritative. Unknown or conflicting IDs must
      // never fall back to a coincidentally matching display label.
      if (hiddenInputs.length) {
        if (hiddenInputs.length !== 1) continue;
        fieldId = uniqueIdentity(normalizedIds.get(cleanText(hiddenInputs[0].value).toLowerCase()));
        if (!fieldId) continue;
      }

      if (!fieldId) {
        // A once-confirmed Related row cannot become a same-label standard
        // field merely because its revocable receipt expired or was invalidated.
        if (receiptOwnedLines.get(nativeTable)?.has(lineIndex) || retainedReceiptLines.get(nativeTable)?.has(lineIndex)) continue;
        // A nested table's text/controls cannot identify the native row.
        if (cell?.querySelector('table')) continue;
        const rawText = textInput?.value ? textInput.value : (cell?.textContent ?? '');
        const cellText = cleanText(rawText);
        if (!cellText || cellText.startsWith('More Options')) continue;

        const normCellText = cellText.toLowerCase().replace(/\s*:\s*/g, ':');
        fieldId = uniqueIdentity(labelToIds.get(normCellText));
        if (!fieldId && !labelToIds.has(normCellText)) fieldId = uniqueIdentity(normalizedIds.get(normCellText));
      }

      if (fieldId) {
        rememberResultOccurrence(fieldId, lineIndex);
      }
    }
  };
  const observeMachineTable = (): void => {
    if (!supportsMultiSelection || machineTableObserver) return;
    const machineName = selectorName === 'rffield' ? 'returnfields' : 'detailfields';
    const table = document.getElementById(`${machineName}_splits`)
      ?? document.querySelector(`[id*="${machineName}" i] table`)
      ?? document.querySelector(`table[id*="${machineName}"]`);
    if (!(table instanceof HTMLElement)) return;
    machineTableElement = table;
    const triggerSync = (): void => {
      if (!current() || palette.hidden || activity.signal.aborted) return;
      if (machineTableSyncTimeout) window.clearTimeout(machineTableSyncTimeout);
      const isCurrent = gestureCurrent();
      machineTableSyncTimeout = scope.timeout(() => {
        if (!isCurrent()) return;
        snapshotVisibleResultOccurrences();
        render();
      }, 50);
    };
    machineTableObserver = subscribeDomMutations('field-option-inspector:results-machine', triggerSync, table, {
      attributes: true,
      attributeFilter: ['class', 'data-line-number', 'value'],
    });
    machineTableInputListener = triggerSync;
    table.addEventListener('input', triggerSync);
    table.addEventListener('change', triggerSync);
  };
  const loadRelatedJoin = async (field: SavedSearchFieldCatalogItem): Promise<void> => {
    const isCurrent = gestureCurrent();
    const signal = activity.signal;
    if (!isCurrent() || palette.hidden) return;
    if (!isClassicSavedSearchResultsMachine(selector, selectorName)) return;
    const cached = getCachedRelatedFields(selectorName, field.id);
    if (cached) {
      loadedRelatedFields.set(field.id, cached);
      expandedRelatedJoinIds.add(field.id);
      status.textContent = `${cached.length} related field${cached.length === 1 ? '' : 's'} loaded from this session.`;
      snapshotVisibleResultOccurrences();
      render();
      return;
    }
    const visibleSearchType = document.querySelector<HTMLInputElement>('input[name="searchtype"], input#searchtype')?.value ?? '';
    const type = new URL(location.href).searchParams.get('searchtype') ?? visibleSearchType;
    const url = buildSavedSearchRelatedFieldsUrl(location.href, selectorName, field.id, type);
    if (!url) { status.textContent = 'This related-field request is not available for the current Saved Search.'; return; }
    status.textContent = `Loading related fields for ${field.label.replace(/\s+fields?\.\.\.$/i, '')}…`;
    try {
      const response = await fetch(url, { credentials: 'same-origin', signal });
      if (!isCurrent()) return;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const source = await response.text();
      if (!isCurrent()) return;
      const fields = parseSavedSearchRelatedFieldOptions(source, selectorName, field.label, field.id);
      if (!fields.length) { status.textContent = 'No related fields were exposed by NetSuite for this join.'; return; }
      cacheRelatedFields(selectorName, field.id, fields);
      loadedRelatedFields.set(field.id, fields);
      expandedRelatedJoinIds.add(field.id);
      status.textContent = `${fields.length} related field${fields.length === 1 ? '' : 's'} loaded.`;
      snapshotVisibleResultOccurrences();
      render();
    } catch (error) {
      if (!isCurrent()) return;
      status.textContent = `Related fields could not be loaded (${error instanceof Error ? error.message : 'request failed'}).`;
    }
  };
  const toggleRelatedJoin = async (field: SavedSearchFieldCatalogItem): Promise<void> => {
    if (!current() || activity.signal.aborted || palette.hidden) return;
    if (expandedRelatedJoinIds.has(field.id)) {
      expandedRelatedJoinIds.delete(field.id);
      status.textContent = `${field.label.replace(/\s+fields?\.\.\.$/i, '')} collapsed.`;
      render();
      return;
    }
    await loadRelatedJoin(field);
  };
  const render = (): void => writeFinderAppearance(ownerScope, () => {
    if (!current()) return;
    const renderedOccurrenceTable = resultOccurrenceTable;
    const renderedFilterForm = filter.form;
    const renderedFilterFormAttribute = filter.getAttribute('form');
    const focused = getDeepActiveElement(doc);
    const focusKey = focused ? renderedFocusKeys.get(focused) : undefined;
    let focusReplacement: HTMLElement | undefined;
    const trackFocus = (element: HTMLElement, fieldId: string, control: string): void => {
      renderedFocusKeys.set(element, { fieldId, control });
      if (focusKey?.fieldId === fieldId && focusKey.control === control) focusReplacement = element;
    };
    void renderScope.dispose();
    const currentRenderScope = renderScope = new LifecycleScope();
    const needle = query.value.trim().toLowerCase();
    const catalog = currentCatalog();
    const knownCatalog = allKnownCatalog();
    const currentTypes = new Set(knownCatalog.map((field) => field.dataType));
    const currentValue = dataType.value;
    dataType.replaceChildren();
    for (const type of ['All types', ...[...currentTypes].sort((left, right) => left.localeCompare(right))]) {
      const option = document.createElement('option'); option.value = type === 'All types' ? '' : type; option.textContent = type; dataType.append(option);
    }
    dataType.value = currentTypes.has(currentValue) ? currentValue : '';
    const fieldMatches = (field: SavedSearchFieldCatalogItem): boolean =>
      (activeCategory === 'all' || field.category === activeCategory)
      && (!dataType.value || field.dataType === dataType.value)
      && (!needle || `${field.label} ${field.id} ${field.dataType}`.toLowerCase().includes(needle));
    const roots = [...catalog].sort((left, right) => {
      if (activeCategory !== 'all' || left.category === right.category) return left.label.localeCompare(right.label);
      return left.category === 'related' ? 1 : right.category === 'related' ? -1 : 0;
    });
    const matches: SavedSearchFieldCatalogItem[] = [];
    for (const root of roots) {
      if (!isRelatedJoin(root)) {
        if (fieldMatches(root)) matches.push(root);
        continue;
      }
      const children = loadedRelatedFields.get(root.id) ?? [];
      const matchingChildren = children.filter(fieldMatches);
      const rootMatches = fieldMatches(root);
      const showChildren = expandedRelatedJoinIds.has(root.id) || Boolean(needle && matchingChildren.length);
      if (rootMatches || matchingChildren.length || (activeCategory === 'all' && !needle)) matches.push(root);
      if (showChildren) matches.push(...(needle ? matchingChildren : children.filter(fieldMatches)));
    }
    matches.splice(250);
    currentMatches = matches;
    activeIndex = Math.min(activeIndex, Math.max(matches.length - 1, 0));
    grid.replaceChildren();
    if (!matches.length) { const empty = document.createElement('p'); empty.className = 'nsp-field-finder-empty'; empty.textContent = 'No native Saved Search fields match this filter.'; grid.append(empty); }
    for (const field of matches) {
      const relatedJoin = isRelatedJoin(field);
      const relatedChild = isRelatedChild(field);
      const row = document.createElement('div'); row.className = 'nsp-field-finder-row'; row.classList.toggle('nsp-field-finder-related-join', relatedJoin); row.classList.toggle('nsp-field-finder-related-child', relatedChild); row.setAttribute('role', 'option'); row.tabIndex = -1; row.dataset.active = String(matches.indexOf(field) === activeIndex);
      trackFocus(row, field.id, 'row');
      const multi = supportsMultiSelection && field.category !== 'related' ? document.createElement('input') : undefined;
      if (multi) { multi.type = 'checkbox'; multi.checked = selectedFieldIds.has(field.id); multi.setAttribute('aria-label', `Select ${field.label}`); trackFocus(multi, field.id, 'select'); }
      const category = document.createElement(relatedJoin ? 'button' : 'span'); category.className = `nsp-field-finder-icon nsp-field-finder-category nsp-field-finder-category-${field.category}`;
      if (relatedJoin) {
        trackFocus(category, field.id, 'join');
        (category as HTMLButtonElement).type = 'button';
        setFieldFinderActionIcon(category as HTMLButtonElement, expandedRelatedJoinIds.has(field.id) ? 'chevron-down' : 'chevron-right');
        category.title = `${expandedRelatedJoinIds.has(field.id) ? 'Collapse' : 'Expand'} ${field.label.replace(/\s+fields?\.\.\.$/i, '')}`;
        category.setAttribute('aria-label', category.title);
        category.setAttribute('aria-expanded', String(expandedRelatedJoinIds.has(field.id)));
        category.addEventListener('click', async (event) => { event.stopPropagation(); await toggleRelatedJoin(field); });
      } else {
        category.textContent = fieldCategoryIcon(field); category.title = fieldCategoryLabel(field); category.setAttribute('aria-label', fieldCategoryLabel(field));
      }
      const label = document.createElement('strong');
      const labelText = document.createElement('span'); labelText.className = 'nsp-field-finder-label-text'; labelText.textContent = field.label;
      label.append(labelText);
      if (supportsMultiSelection) {
        for (const line of resultOccurrences.get(field.id) ?? []) {
          const occurrence = document.createElement('span'); occurrence.className = 'nsp-field-finder-occurrence'; occurrence.textContent = `#${line + 1}`;
          const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'nsp-field-finder-remove'; setFieldFinderActionIcon(remove, 'trash'); remove.title = `Remove Results row ${line + 1}`; remove.setAttribute('aria-label', `Remove Results row ${line + 1}`);
          trackFocus(remove, field.id, `remove-${line}`);
          remove.addEventListener('click', (event) => {
            event.stopPropagation();
            if (!remove.isConnected) return;
            runMutation(async (isCurrent, signal) => {
            // Native edits may precede the deferred observer/resync. The
            // rendered field/line and exact owners must still be current at
            // this explicit click, before the service freezes new evidence.
            snapshotVisibleResultOccurrences();
            if (!isCurrent() || !renderedOccurrenceTable?.isConnected
              || resultOccurrenceTable !== renderedOccurrenceTable
              || filter.form !== renderedFilterForm || filter.getAttribute('form') !== renderedFilterFormAttribute
              || !resultOccurrences.get(field.id)?.includes(line)) {
              status.textContent = savedSearchDraftOutcomeMessage({ outcome: 'blocked', affectedCount: 0, auditPending: false, diagnostic: 'content-target' });
              renderRemovalDiagnostic({ stage: 'pre-click', phase: 'unknown', finish: 'not-observed', refusal: 'content-target', receiver: 'unknown', audit: 'unknown' });
              render();
              return;
            }
            remove.disabled = true;
            const confirmed = [...confirmedOccurrences].find(occurrence => occurrence.receipt.line === line && occurrence.receipt.fieldId === field.id && occurrence.isCurrent());
            const execution = await runFieldFinderDraft(filter, 'remove', { line, ...(confirmed ? { expectedOccurrence: confirmed.receipt } : {}) }, isCurrent, signal, confirmed,
              value => { if (isCurrent() && !palette.hidden) renderRemovalDiagnostic(value); });
            // The receiver may have applied before audit completed, while the
            // consumed occurrence's reader/observer has already retired. Its
            // terminal feedback still requires the actual public DOM owners.
            const result: SavedSearchDraftExecution = confirmed && isConfirmedDraftChange(execution) && !confirmed.isRemovalCurrent()
              ? { ...execution, outcome: 'unknown', affectedCount: 0, diagnostic: 'content-apply-response' }
              : execution;
            if (result !== execution && isCurrent() && !palette.hidden && lastRemovalDiagnostic) renderRemovalDiagnostic({ ...lastRemovalDiagnostic,
              stage: 'terminal-return', refusal: lastRemovalDiagnostic.refusal === 'none' || lastRemovalDiagnostic.refusal === 'unknown' ? 'terminal-continuity' : lastRemovalDiagnostic.refusal });
            if (confirmed) { confirmed.dispose(); confirmedOccurrences.delete(confirmed); }
            if (result.outcome === 'applied' && renderedOccurrenceTable) forgetReceiptOwnedLine(renderedOccurrenceTable, line);
            if (!isCurrent()) return;
            snapshotVisibleResultOccurrences();
            // A table resync may prune the consumed certificate while the real
            // receiver/audit return is awaited. Clear only that exact transient
            // diagnostic after the correlated removal was fully verified.
            if (confirmed?.getRevocationReason() === 'removal-consumed'
              && result.outcome === 'applied' && result.affectedCount === 1 && !result.auditPending
              && latestFinderDiagnostic?.occurrence === confirmed && latestFinderDiagnostic.finder === 'pruned-stale'
              && resultOccurrenceTable === renderedOccurrenceTable) latestFinderDiagnostic = undefined;
            remove.disabled = false;
            status.textContent = savedSearchDraftOutcomeMessage(result);
            render();
            });
          });
          occurrence.append(remove); label.append(' ', occurrence);
        }
      }
      const id = document.createElement('span'); id.className = 'nsp-field-finder-id'; id.textContent = field.id;
      const type = document.createElement('span'); type.className = 'nsp-field-finder-type'; type.textContent = field.dataType === 'Unknown' ? '—' : field.dataType;
      const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'nsp-field-finder-icon nsp-field-finder-copy'; setFieldFinderActionIcon(copy, 'copy'); copy.title = `Copy internal ID ${field.id}`; copy.setAttribute('aria-label', `Copy internal ID ${field.id}`);
      trackFocus(copy, field.id, 'copy');
      currentRenderScope.listen(copy, 'click', () => {
        const gestureIsCurrent = gestureCurrent();
        const isCurrent = (): boolean => !currentRenderScope.signal.aborted && gestureIsCurrent();
        if (!isCurrent() || !copy.isConnected || copy.disabled || palette.hidden) return;
        copy.disabled = true;
        void copyTextToClipboard(field.id, document, { signal: activity.signal, timeoutMs: 5000, allowFallback: false }).then(() => {
          if (!isCurrent() || !copy.isConnected) return;
          setFieldFinderActionIcon(copy, 'check'); status.textContent = `Copied ${field.id}.`;
        }, () => {
          if (isCurrent() && copy.isConnected) status.textContent = `Could not copy ${field.id}; copy it from the field card.`;
        }).finally(() => {
          if (!isCurrent() || !copy.isConnected) return;
          currentRenderScope.timeout(() => {
            if (isCurrent() && copy.isConnected) { copy.disabled = false; setFieldFinderActionIcon(copy, 'copy'); }
          }, 1_000);
        });
      });
      multi?.addEventListener('click', (event) => { event.stopPropagation(); if (multi.checked) selectedFieldIds.add(field.id); else selectedFieldIds.delete(field.id); render(); });
      row.addEventListener('click', (event) => {
        if (!row.isConnected || !current() || activity.signal.aborted || palette.hidden) return;
        if (event.target instanceof Node && (copy.contains(event.target) || Boolean(multi?.contains(event.target)))) return;
        if (isRelatedJoin(field) && isClassicSavedSearchResultsMachine(selector, selectorName)) { void toggleRelatedJoin(field); return; }
        runMutation(async (isCurrent, signal) => {
        if (isClassicSavedSearchResultsMachine(selector, selectorName)) {
          row.setAttribute('aria-busy', 'true');
          const result = await addClassicSavedSearchResultField(filter, field, isCurrent, signal);
          if (!isCurrent()) return;
          row.removeAttribute('aria-busy');
          if (!isConfirmedDraftChange(result)) {
            snapshotVisibleResultOccurrences();
            status.textContent = savedSearchDraftOutcomeMessage(result);
            render();
            return;
          }
          if (typeof result.line === 'number') finishResultAdd(field, result.line, result.occurrence, result);
          else status.textContent = savedSearchDraftOutcomeMessage(result);
          snapshotVisibleResultOccurrences();
          render();
          // A related rffield selection can synchronously rebuild the native
          // Results machine. Close after rendering so that reconstruction
          // cannot leave this palette visible behind the new row.
          if (!pinned) setFinderOpen(false);
          return;
        }
        // Hide before NetSuite opens its native operator/value dialog. Waiting
        // for its controller to return leaves our surface stranded above it.
        hideFinderForNativeSelection();
        const result = await runFieldFinderDraft(selector ?? filter, 'select', { fieldValues: [field.id] }, isCurrent, signal);
        if (!isCurrent()) return;
        if ((!isConfirmedDraftChange(result) && result.outcome !== 'delegated') || result.auditPending) {
          setFinderOpen(true);
          status.textContent = savedSearchDraftOutcomeMessage(result);
          return;
        }
        finishNativeSelection();
        status.textContent = savedSearchDraftOutcomeMessage(result);
        showFieldFinderToast(status.textContent);
        });
      });
      const multiSlot = supportsMultiSelection ? (multi ?? document.createElement('span')) : undefined;
      row.append(...(supportsMultiSelection ? [multiSlot!, category, label, id, type, copy] : [category, label, id, type, copy])); grid.append(row);
    }
    if (supportsMultiSelection) {
      addSelected.textContent = selectedFieldIds.size ? `Apply selected (${selectedFieldIds.size})` : 'Apply selected';
      addSelected.disabled = selectedFieldIds.size === 0;
    }
    if (!status.textContent) status.textContent = matches.length ? `${matches.length} field${matches.length === 1 ? '' : 's'} shown. ${supportsMultiSelection ? 'Select a row or use checkboxes to prepare a selection.' : 'Select a row to prepare it in NetSuite.'}` : '';
    // Only replace keyboard ownership lost by this synchronous grid rebuild.
    // A user/native/peer focus move while a Related request waited is untouched.
    const active = getDeepActiveElement(doc);
    if (focusKey && current() && !palette.hidden
      && (active === focused || (!focused?.isConnected && (!active || active === doc.body || active === palette)))) {
      const replacement = focusReplacement ?? query;
      if (!replacement.matches(':disabled')) replacement.focus({ preventScroll: true });
    }
  });
  for (const category of categories) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'nsp-field-finder-filter'; button.textContent = category === 'all' ? 'All' : `${category[0].toUpperCase()}${category.slice(1)}`; button.setAttribute('aria-pressed', String(category === 'all'));
    categoryButtons.set(category, button); button.addEventListener('click', () => { activeCategory = category; categoryButtons.forEach((candidate, key) => candidate.setAttribute('aria-pressed', String(key === category))); render(); }); toolbarPrimary.append(button);
  }
  dataType.addEventListener('change', render);
  addSelected.addEventListener('click', () => runMutation(async (isCurrent, signal) => {
    const selected = currentCatalog().filter((field) => selectedFieldIds.has(field.id) && field.category !== 'related');
    if (!selected.length) { status.textContent = 'Select one or more fields before preparing them.'; return; }
    if (isClassicSavedSearchResultsMachine(selector, selectorName)) {
      addSelected.disabled = true;
      addSelected.setAttribute('aria-busy', 'true');
      status.textContent = `Applying ${selected.length} Results field${selected.length === 1 ? '' : 's'}…`;
      let added = 0;
      let stopped: SavedSearchDraftExecution | undefined;
      for (const field of selected) {
        if (!isCurrent()) return;
        const result = await addClassicSavedSearchResultField(filter, field, isCurrent, signal);
        if (!isCurrent()) return;
        if (!isConfirmedDraftChange(result)) { stopped = result; break; }
        if (typeof result.line === 'number') rememberResultOccurrence(field.id, result.line);
        added += result.affectedCount;
        selectedFieldIds.delete(field.id);
      }
      addSelected.removeAttribute('aria-busy');
      snapshotVisibleResultOccurrences();
      status.textContent = stopped
        ? savedSearchDraftOutcomeMessage(stopped)
        : `${added} Results field${added === 1 ? '' : 's'} added.`;
      render();
      if (!stopped && !pinned && added) setFinderOpen(false);
      return;
    }
    const result = await runFieldFinderDraft(selector ?? filter, selected.length > 1 ? 'selectMany' : 'select', {
      fieldValues: selected.map((field) => field.id),
    }, isCurrent, signal);
    if (!isCurrent()) return;
    status.textContent = savedSearchDraftOutcomeMessage(result);
    if (!isConfirmedDraftChange(result)) return;
    setFinderOpen(false);
  }));
  toolbarSecondary.append(query, dataType);
  if (supportsMultiSelection) toolbarSecondary.append(addSelected);
  const chooseActive = (): void => {
    if (!current() || palette.hidden || activity.signal.aborted) return;
    const field = currentMatches[activeIndex];
    if (!field) return;
    if (isRelatedJoin(field) && isClassicSavedSearchResultsMachine(selector, selectorName)) { void toggleRelatedJoin(field); return; }
    runMutation(async (isCurrent, signal) => {
    if (isClassicSavedSearchResultsMachine(selector, selectorName)) {
      const result = await addClassicSavedSearchResultField(filter, field, isCurrent, signal);
      if (!isCurrent()) return;
      if (!isConfirmedDraftChange(result)) status.textContent = savedSearchDraftOutcomeMessage(result);
      else {
        if (typeof result.line === 'number') finishResultAdd(field, result.line, result.occurrence, result);
        else status.textContent = savedSearchDraftOutcomeMessage(result);
      }
      snapshotVisibleResultOccurrences();
      render();
      if (!pinned && isConfirmedDraftChange(result)) setFinderOpen(false);
      return;
    }
    hideFinderForNativeSelection();
    const result = await runFieldFinderDraft(selector ?? filter, 'select', { fieldValues: [field.id] }, isCurrent, signal);
    if (!isCurrent()) return;
    if ((!isConfirmedDraftChange(result) && result.outcome !== 'delegated') || result.auditPending) {
      setFinderOpen(true);
      status.textContent = savedSearchDraftOutcomeMessage(result);
      return;
    }
    finishNativeSelection();
    status.textContent = savedSearchDraftOutcomeMessage(result);
    showFieldFinderToast(status.textContent);
    });
  };
  query.addEventListener('input', render);
  query.addEventListener('keydown', (event) => {
    if (!currentMatches.length) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); activeIndex = Math.min(activeIndex + 1, currentMatches.length - 1); render(); }
    if (event.key === 'ArrowUp') { event.preventDefault(); activeIndex = Math.max(activeIndex - 1, 0); render(); }
    if (event.key === 'Enter' || event.key === 'Tab') { event.preventDefault(); chooseActive(); }
  });
  const onFinderEscape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || palette.hidden || !current()) return;
    const path = event.composedPath();
    // No dismissal from unrelated native fields or another module's surface.
    if (!path.includes(palette) && !path.includes(filter)) return;
    if (!dismissalLease?.consumeEscape(event)) return;
    event.preventDefault();
    event.stopPropagation();
    dismissFinder(true);
  };
  scope.listen(doc, 'keydown', onFinderEscape as EventListener, true);
  const title = document.createElement('strong'); title.className = 'nsp-field-finder-toolbar-title'; title.textContent = 'Field Finder';
  pin.addEventListener('click', () => {
    pinned = !pinned;
    pin.setAttribute('aria-pressed', String(pinned));
    pin.title = pinned ? 'Unpin and close Field Finder' : 'Keep Finder open';
    pin.setAttribute('aria-label', pin.title);
    if (pinned) status.textContent = 'Finder pinned. Add Results fields continuously; unpin, Escape, or click outside to close.';
    if (!pinned) dismissFinder(true);
  });
  close.addEventListener('click', () => dismissFinder(true));
  const toolbarActions = document.createElement('div'); toolbarActions.className = 'nsp-field-finder-toolbar-actions'; toolbarActions.append(pin, close);
  toolbarPrimary.prepend(title);
  toolbarPrimary.append(toolbarActions);
  toolbar.append(toolbarPrimary, toolbarSecondary);
  content.append(toolbar, grid, status);
  const positionPalette = (): void => {
    if (deferFinderAppearance(ownerScope)) return;
    if (!palette.isConnected || palette.hidden) return;
    const rect = filter.getBoundingClientRect();
    const width = Math.min(880, Math.max(560, Math.min(window.innerWidth - 24, rect.width * 3.4)));
    palette.style.width = `${width}px`;
    palette.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))}px`;
    palette.style.top = `${rect.top}px`;
    const paletteHeight = palette.getBoundingClientRect().height;
    if (!palettePlacement) palettePlacement = window.innerHeight - rect.bottom - 12 >= paletteHeight + 4 ? 'below' : 'above';
    palette.style.top = `${palettePlacement === 'below' ? Math.min(window.innerHeight - paletteHeight - 12, rect.bottom + 4) : Math.max(12, rect.top - paletteHeight - 4)}px`;
  };
  const onViewportChange = (): void => positionPalette();
  scope.listen(window, 'resize', onViewportChange);
  scope.listen(window, 'scroll', onViewportChange, true);
  const onDocumentPointerDown = (event: PointerEvent): void => {
    const target = event.target instanceof Node ? event.target : null;
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    const isLauncher = Boolean(
      (target instanceof Element && target.closest(`[${FIELD_FINDER_LAUNCHER_ATTRIBUTE}="1"]`))
      || path.some((node) => node instanceof Element && node.matches(`[${FIELD_FINDER_LAUNCHER_ATTRIBUTE}="1"]`))
    );
    if (
      isLauncher
      || path.includes(palette)
      || (nativeControl && path.includes(nativeControl))
      || (target && (palette.contains(target) || nativeControl?.contains(target)))
    ) {
      return;
    }
    setFinderOpen(false);
  };
  scope.listen(document, 'pointerdown', onDocumentPointerDown as EventListener, true);
  const openPalette = (): void => {
    invalidateFinderAppearance(ownerScope);
    if (!current()) return;
    setFinderOpen(true);
    render();
    positionPalette();
    const isCurrent = gestureCurrent();
    scope.timeout(() => { if (isCurrent() && !palette.hidden) query.focus(); }, 0);
  };
  const closePalette = (): void => {
    invalidateFinderAppearance(ownerScope);
    setFinderOpen(false);
  };
  const onResync = (): void => {
    if (!current() || activity.signal.aborted) return;
    snapshotVisibleResultOccurrences();
    render();
  };
  palette.addEventListener('nsp-field-finder-open', openPalette);
  palette.addEventListener('nsp-field-finder-close', closePalette);
  palette.addEventListener('nsp-field-finder-resync', onResync);
  let disposed = false;
  fieldFinderPositionCleanups.set(palette, () => {
    if (disposed) return;
    disposed = true;
    invalidateFinderAppearance(ownerScope);
    activity.abort();
    releaseDismissal();
    doc.removeEventListener('keydown', onFinderEscape, true);
    void scope.dispose();
    window.removeEventListener('resize', onViewportChange);
    window.removeEventListener('scroll', onViewportChange, true);
    document.removeEventListener('pointerdown', onDocumentPointerDown, true);
    palette.removeEventListener('nsp-field-finder-open', openPalette);
    palette.removeEventListener('nsp-field-finder-close', closePalette);
    palette.removeEventListener('nsp-field-finder-resync', onResync);
    stopMachineTableObserver();
    stopObservingNativeDropdownSurface();
    restoreNativeDropdownSurface();
    nativeBridge?.destroy();
    surface.destroy();
  });
  scope.add(subscribeDomMutations('field-option-inspector:palette-lifetime', () => {
    if (deferFinderAppearance(ownerScope)) return;
    if (!current()) fieldFinderPositionCleanups.get(palette)?.();
  }, document.documentElement));
  scope.listen(ownerScope.signal, 'abort', () => fieldFinderPositionCleanups.get(palette)?.(), { once: true });
  resetRemovalDiagnostic();
  setFinderOpen(open);
  snapshotVisibleResultOccurrences();
  render();
  positionPalette();
  return palette;
}

function mountFieldFinderLauncherButton(filter: HTMLInputElement, selector: HTMLSelectElement | undefined): void {
  const scope = finderScope!;
  const nativeDropdown = filter.closest<HTMLElement>('.nldropdown');
  const host = nativeDropdown ?? filter.parentElement;
  const existingLaunchers = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"]'))
    .filter((launcher) => launcher.dataset.nspFieldFinderTarget === filter.id);
  // NetSuite rebuilds Results machine cells after edits. A launcher belonging
  // to the previous cell can stay connected in an empty placeholder, so its
  // presence alone is not proof that it is still beside the live dropdown.
  const alignedLauncher = existingLaunchers.find((launcher) => launcher.isConnected
    && launcher.dataset.nspFieldFinderVersion === FIELD_FINDER_UI_VERSION
    && launcher.parentElement === host && finderTargets.get(launcher) === filter);
  if (alignedLauncher && existingLaunchers.length === 1) { mountRemoveResultsBelowButton(filter); return; }
  for (const existing of existingLaunchers) {
    fieldFinderLauncherCleanups.get(existing)?.();
    existing.remove();
  }
  const launcher = document.createElement('button');
  finderTargets.set(launcher, filter);
  launcher.type = 'button'; launcher.className = 'nsp-field-finder-launcher'; launcher.append(createSvgIcon(document, 'search', { size: 16 }));
  launcher.title = 'Open Field Finder'; launcher.setAttribute('aria-label', 'Open Field Finder');
  launcher.setAttribute('data-nsp-field-finder-launcher', '1'); launcher.dataset.nspFieldFinderTarget = filter.id;
  launcher.dataset.nspFieldFinderVersion = FIELD_FINDER_UI_VERSION;
  Object.assign(launcher.style, {
    alignItems: 'center',
    background: '#fff',
    border: '1px solid #7195bb',
    borderRadius: '3px',
    boxSizing: 'border-box',
    color: '#1f5f94',
    cursor: 'pointer',
    display: 'inline-flex',
    fontSize: '15px',
    height: '24px',
    justifyContent: 'center',
    margin: '0 5px 0 0',
    padding: '0',
    position: 'relative',
    verticalAlign: 'middle',
    width: '26px',
    zIndex: '2',
  });
  const doc = filter.ownerDocument ?? document;
  const uiMode = resolveNetSuiteUiAdapter(doc).contentMode;
  launcher.dataset.nspUiMode = uiMode;
  if (uiMode === 'classic') {
    launcher.style.top = '2px';
  } else {
    launcher.style.top = '0';
  }
  const onMouseEnter = (): void => writeFinderAppearance(scope, () => { launcher.style.background = '#e4f0fb'; });
  const onMouseLeave = (): void => writeFinderAppearance(scope, () => { launcher.style.background = '#fff'; });
  launcher.addEventListener('mouseenter', onMouseEnter);
  launcher.addEventListener('mouseleave', onMouseLeave);
  const openFinder = (event?: Event): void => {
    if (!isFinderCurrent(scope, filter) || !launcher.isConnected) return;
    invalidateFinderAppearance(scope);
    event?.preventDefault();
    event?.stopPropagation();
    const existingPalette = document.querySelector<HTMLElement>(`[${FIELD_FINDER_PALETTE_ATTRIBUTE}="1"]`);
    if (existingPalette?.dataset.nspFieldFinderTarget === filter.id && finderTargets.get(existingPalette) === filter) {
      if (!existingPalette.hidden) {
        existingPalette.dispatchEvent(new Event('nsp-field-finder-close'));
        return;
      }
      existingPalette.dispatchEvent(new Event('nsp-field-finder-open'));
      return;
    }
    const palette = mountFieldFinderPalette(filter, selector, true);
    (palette.shadowRoot ?? palette).querySelector<HTMLInputElement>('.nsp-field-finder-query')?.focus();
  };
  const onLauncherPointer = (event: Event): void => {
    event.stopPropagation();
  };
  launcher.addEventListener('pointerdown', onLauncherPointer);
  launcher.addEventListener('mousedown', onLauncherPointer);
  launcher.addEventListener('click', openFinder);
  // Keep a real inline slot before the native input. Negative offsets look
  // external but are clipped by Criteria rows and overlap Results drag grips.
  // This slot is distinct from the input's hit area while remaining stable in
  // Classic and Redwood machine layouts.
  if (nativeDropdown) nativeDropdown.insertAdjacentElement('afterbegin', launcher);
  else host?.insertAdjacentElement('afterbegin', launcher);
  fieldFinderLauncherCleanups.set(launcher, () => {
    launcher.disabled = true;
    launcher.removeEventListener('click', openFinder);
    launcher.removeEventListener('pointerdown', onLauncherPointer);
    launcher.removeEventListener('mousedown', onLauncherPointer);
    launcher.removeEventListener('mouseenter', onMouseEnter);
    launcher.removeEventListener('mouseleave', onMouseLeave);
  });
  mountRemoveResultsBelowButton(filter);
}

function mountRemoveResultsBelowButton(filter: HTMLInputElement): void {
  const scope = finderScope!;
  const dropdownName = savedSearchFieldSelectorName(filter);
  // Columns and Drill Down Fields can both exist in the page DOM, but share
  // one native action bar. This command intentionally applies only to the
  // visible Columns machine, never to the hidden Drill Down Fields machine.
  if (dropdownName !== 'rffield') return;
  const existingButtons = Array.from(document.querySelectorAll<HTMLButtonElement | HTMLInputElement>('[data-nsp-remove-results-below]'));
  const existing = existingButtons.find((candidate) => candidate.dataset.nspRemoveResultsBelow === filter.id && finderTargets.get(candidate) === filter);
  for (const separator of Array.from(document.querySelectorAll<HTMLElement>('[data-nsp-remove-results-below-separator]'))) {
    if (separator.dataset.nspRemoveResultsBelowSeparator !== filter.id || !existing?.isConnected) separator.remove();
  }
  for (const candidate of existingButtons) {
    if (candidate !== existing) {
      removeBelowCleanups.get(candidate)?.();
      const classicHost = candidate.closest<HTMLElement>('[data-nsp-remove-results-below-host]');
      if (classicHost) classicHost.remove();
      else candidate.remove();
    }
  }
  if (existing?.isConnected) return;
  const moveToBottom = Array.from(document.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input[type="button"], input[type="submit"]'))
    .find((button) => /move to bottom/i.test(`${button.value} ${button.textContent ?? ''}`));
  const host = moveToBottom?.parentElement;
  if (!host) return;
  const button = moveToBottom instanceof HTMLInputElement
    ? document.createElement('input')
    : document.createElement('button');
  finderTargets.set(button, filter);
  button.type = 'button';
  button.className = `${moveToBottom?.className || 'pgBntG pgBntB'} nsp-remove-results-below`;
  if (button instanceof HTMLInputElement) {
    // Classic renders machine actions as input controls.  Preserve that
    // contract exactly; SVG children are invalid here and become oversized.
    button.value = 'Remove below';
    // Classic's machine stylesheet distinguishes inputs carrying the native
    // empty style attribute.  Mirror it so the control keeps normal (not
    // disabled-looking) text contrast.
    button.setAttribute('style', moveToBottom.getAttribute('style') ?? '');
  } else {
    // Redwood/Next use the uir button contract.  The SVG is ours; its data
    // attributes let NetSuite apply the native visual treatment per UI mode.
    button.dataset.buttonType = 'default';
    button.dataset.withIcon = 'true';
    button.dataset.withLabel = 'true';
    const icon = createSvgIcon(document, 'trash', { size: 16 });
    icon.classList.add('uir-button-icon');
    const label = document.createElement('span');
    label.className = 'uir-button-label';
    label.textContent = 'Remove below';
    button.replaceChildren(icon, label);
  }
  button.title = 'Remove all Results rows below the selected row';
  button.setAttribute('aria-label', button.title);
  button.dataset.nspRemoveResultsBelow = filter.id;
  // The host action bar owns Move To Bottom.  Keep this custom action from
  // bubbling into that handler and changing the native currentRowNum first.
  const preventNativeAction = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
  };
  button.addEventListener('pointerdown', preventNativeAction);
  button.addEventListener('mousedown', preventNativeAction);
  let disposed = false;
  const ownedNodes: HTMLElement[] = [];
  const current = (): boolean => !disposed && button.isConnected && isFinderCurrent(scope, filter);
  const onClick = (event: Event): void => {
    preventNativeAction(event);
    void runFinderMutation(current, async () => {
    if (!window.confirm('Remove all Results rows below the selected row? This changes only the unsaved NetSuite draft.') || !current()) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    const result = await runFieldFinderDraft(filter, 'removeBelow', {}, current, scope.signal);
    if (!current()) return;
    button.removeAttribute('aria-busy');
    button.disabled = false;
    const existingPalette = document.querySelector<HTMLElement>(`[${FIELD_FINDER_PALETTE_ATTRIBUTE}="1"]`);
    existingPalette?.dispatchEvent(new CustomEvent('nsp-field-finder-resync'));
    showFieldFinderToast(savedSearchDraftOutcomeMessage(result));
    }).finally(() => {
      if (current()) { button.disabled = false; button.removeAttribute('aria-busy'); }
    });
  };
  button.addEventListener('click', onClick);
  const classicTable = host.closest<HTMLTableElement>('table.machBnt');
  const classicOuterHost = classicTable?.parentElement;
  if (classicTable && classicOuterHost instanceof HTMLTableCellElement && classicOuterHost.parentElement instanceof HTMLTableRowElement) {
    // Classic machine actions are independent outer cells.  Each cell owns a
    // machBnt table (top cap, action row, bottom cap); inserting into the
    // Move To Bottom table couples its layout and breaks its native spacing.
    const classicHost = document.createElement('td');
    classicHost.dataset.nspRemoveResultsBelowHost = filter.id;
    const buttonTable = document.createElement('table');
    buttonTable.className = classicTable.className;
    for (const name of ['cellpadding', 'cellspacing', 'border', 'role', 'style']) {
      const value = classicTable.getAttribute(name);
      if (value !== null) buttonTable.setAttribute(name, value);
    }
    const buttonBody = document.createElement('tbody');
    const nativeRows = classicTable.tBodies[0]?.rows;
    const topRow = nativeRows?.[0]?.cloneNode(true) as HTMLTableRowElement | undefined;
    const bottomRow = nativeRows?.[2]?.cloneNode(true) as HTMLTableRowElement | undefined;
    if (topRow) buttonBody.append(topRow);
    const actionRow = document.createElement('tr');
    const actionCell = document.createElement('td');
    actionCell.className = 'uir-remove bntBg';
    actionCell.setAttribute('valign', 'top');
    actionCell.append(button);
    actionRow.append(actionCell);
    buttonBody.append(actionRow);
    if (bottomRow) buttonBody.append(bottomRow);
    buttonTable.append(buttonBody);
    classicHost.append(buttonTable);
    const separator = document.createElement('td');
    // Classic supplies its own separator asset through this native cell class.
    // Keeping the span empty is the exact contract used by the machine toolbar.
    separator.className = 'uir-machinebutton-separator';
    separator.dataset.nspRemoveResultsBelowSeparator = filter.id;
    separator.setAttribute('aria-hidden', 'true');
    separator.innerHTML = '<span>&nbsp;</span>';
    classicOuterHost.after(separator);
    separator.after(classicHost);
    ownedNodes.push(separator, classicHost);
  } else {
    const nativeWrapper = moveToBottom.closest<HTMLTableCellElement>('td.uir-button-wrapper');
    if (nativeWrapper?.parentElement instanceof HTMLTableRowElement) {
      // Redwood machine actions are table cells, not flex children.  Keep the
      // exact native wrapper/div hierarchy so its vertical alignment, spacing,
      // hover treatment and separator asset all come from NetSuite's CSS.
      const wrapper = document.createElement('td');
      wrapper.className = 'uir-button-wrapper';
      wrapper.dataset.buttonId = `nsp_remove_results_below_${filter.id}`;
      wrapper.dataset.nspRemoveResultsBelowHost = filter.id;
      const tableDiv = document.createElement('div');
      tableDiv.id = `nsp_tbl_remove_results_below_${filter.id}`;
      const rowDiv = document.createElement('div');
      rowDiv.id = `nsp_tr_remove_results_below_${filter.id}`;
      rowDiv.append(button);
      tableDiv.append(rowDiv);
      wrapper.append(tableDiv);
      const separator = document.createElement('td');
      separator.className = 'uir-machinebutton-separator';
      separator.dataset.nspRemoveResultsBelowSeparator = filter.id;
      separator.setAttribute('aria-hidden', 'true');
      separator.innerHTML = '<span>&nbsp;</span>';
      nativeWrapper.after(separator);
      separator.after(wrapper);
      ownedNodes.push(separator, wrapper);
    } else {
      // Future non-table action bars retain a compact fallback until their
      // native button wrapper contract is known.
      host.append(button);
    }
  }
  const cleanup = (): void => {
    if (disposed) return;
    disposed = true;
    button.disabled = true;
    button.removeEventListener('pointerdown', preventNativeAction);
    button.removeEventListener('mousedown', preventNativeAction);
    button.removeEventListener('click', onClick);
    button.remove();
    ownedNodes.forEach((node) => node.remove());
    removeBelowCleanups.delete(button);
  };
  removeBelowCleanups.set(button, cleanup);
  scope.add(cleanup);
}

export function mountSavedSearchFieldFinderLauncher(context: Pick<FeatureContext, 'url' | 'scope'>): void {
  if (context.scope?.signal.aborted) return;
  if (!isSavedSearchPage(context.url)) {
    void finderScope?.dispose();
    return;
  }
  if (!finderScope || finderScope.signal.aborted || finderParentScope !== context.scope
    || finderUrl !== context.url || finderDocumentRoot !== document.documentElement || finderLocation !== location.href
    || (finderAppearanceOwner && !finderAppearanceOwner.current())) {
    void finderScope?.dispose();
    const scope = new LifecycleScope();
    finderScope = scope;
    finderParentScope = context.scope;
    finderUrl = context.url;
    finderDocumentRoot = document.documentElement;
    finderLocation = location.href;
    registerFinderAppearance(scope);
    const paletteScopes = new Set<LifecycleScope>();
    finderPaletteScopes.set(scope, paletteScopes);
    // One parent disposer owns only its live/in-progress palette scopes. A
    // retired palette removes itself after cleanup, without retaining its DOM.
    scope.add(async () => { await Promise.all([...paletteScopes].map((paletteScope) => paletteScope.dispose())); });
    scope.signal.addEventListener('abort', () => {
      if (finderScope === scope) removeSavedSearchFieldFinderLaunchers();
    }, { once: true });
    context.scope?.add(() => scope.dispose());
  }
  const scope = finderScope;
  // Remove only an obsolete document-owned stylesheet from a previous build;
  // the current Finder has no document UI stylesheet of its own.
  const mountWhenReady = (allowAutoOpen = true): boolean => {
    if (deferFinderAppearance(scope)) return false;
    if (!isFinderCurrent(scope)) return false;
    const owner = finderAppearanceOwner;
    if (owner?.scope === scope) owner.writing++;
    try {
    document.getElementById(FIELD_FINDER_STYLE_ID)?.remove();
    const filters = findSavedSearchFieldFilters(document);
    if (!filters.length) return false;
    for (const filter of filters) {
      mountFieldFinderLauncherButton(filter, nativeSavedSearchFieldSelector(document, savedSearchFieldSelectorName(filter)));
    }
    const existingPalette = document.querySelector<HTMLElement>(`[${FIELD_FINDER_PALETTE_ATTRIBUTE}="1"]`);
    if (existingPalette && !filters.includes(finderTargets.get(existingPalette)!)) {
      fieldFinderPositionCleanups.get(existingPalette)?.();
      existingPalette.remove();
    }
    // If a palette is already connected and open, never destroy or hide it during background DOM reconciliation!
    if (existingPalette?.isConnected && !existingPalette.hidden && filters.includes(finderTargets.get(existingPalette)!)) return true;

    const activeEl = getDeepActiveElement(document);
    const activeFilter = filters.find((candidate) => candidate === activeEl);
    // Only mount or retarget if no palette is mounted yet, or if a specific native filter has focus
    if (!existingPalette?.isConnected || activeFilter) {
      const filter = activeFilter ?? filters[0];
      const selector = nativeSavedSearchFieldSelector(document, savedSearchFieldSelectorName(filter));
      mountFieldFinderPalette(filter, selector, allowAutoOpen && activeEl === filter);
    }
    return true;
    } catch (error) {
      invalidateFinderAppearance(scope); void scope.dispose(); throw error;
    } finally { if (owner?.scope === scope) owner.writing--; }
  };
  if (finderAppearanceOwner?.scope === scope) finderAppearanceOwner.reconcile = mountWhenReady;
  if (finderObservedScope === scope) { mountWhenReady(); return; }
  finderObservedScope = scope;
  let scheduled = false;
  scope.add(subscribeDomMutations('field-option-inspector:launchers', (records) => {
    if (finderAppearanceOwner?.scope === scope) finderAppearanceOwner.observe(records);
    if (deferFinderAppearance(scope)) return;
    if (scheduled || !isFinderCurrent(scope)) return;
    if (!records.some(mutationMayAffectSavedSearchFieldFinder)) return;
    scheduled = true;
    scope.timeout(() => {
      scheduled = false;
      if (deferFinderAppearance(scope)) return;
      if (!isFinderCurrent(scope)) return;
      mountWhenReady();
    }, 0);
  }, document.documentElement, finderAppearanceOwner?.scope === scope ? finderAppearanceOwner.observationOptions : undefined));
  mountWhenReady();
}

function fieldMatchesQuery(field: FieldOptionGroup, query: string): { field: FieldOptionGroup; matchedOptions: FieldOptionItem[] } | undefined {
  if (!query) return { field, matchedOptions: field.options.slice(0, 40) };
  const fieldHaystack = `${field.fieldId} ${field.label} ${field.kind}`.toLowerCase();
  const matchedOptions = field.options.filter((option) =>
    `${option.value} ${option.text} ${option.source} ${option.selected ? 'selected' : ''} ${option.disabled ? 'disabled' : ''}`
      .toLowerCase()
      .includes(query),
  );
  if (!fieldHaystack.includes(query) && matchedOptions.length === 0) return undefined;
  return {
    field,
    matchedOptions: (matchedOptions.length > 0 ? matchedOptions : field.options).slice(0, 40),
  };
}

function renderFieldCard(ownerDocument: Document, field: FieldOptionGroup, matchedOptions = field.options.slice(0, 40)): HTMLElement {
  const card = ownerDocument.createElement('article');
  card.style.border = '1px solid #e2e8f0';
  card.style.borderRadius = '6px';
  card.style.display = 'grid';
  card.style.gap = '8px';
  card.style.padding = '10px';

  const title = ownerDocument.createElement('strong');
  title.textContent = `${field.label} (${field.fieldId})`;
  const meta = ownerDocument.createElement('span');
  meta.className = 'muted';
  const visibleCount = matchedOptions.length;
  meta.textContent = `${field.kind} | ${visibleCount} of ${field.optionCount} options visible | ${field.selectedCount} selected`;

  const table = ownerDocument.createElement('table');
  table.innerHTML = '<thead><tr><th>Selected</th><th>Value</th><th>Text</th><th>Source</th></tr></thead>';
  const body = ownerDocument.createElement('tbody');
  for (const option of matchedOptions) {
    const row = ownerDocument.createElement('tr');
    for (const value of [option.selected ? 'yes' : '', option.value, option.text, option.source]) {
      const cell = ownerDocument.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    body.append(row);
  }
  table.append(body);
  card.append(title, meta, table);
  return card;
}

export function renderFieldOptionInspectorPanel(
  container: HTMLElement,
  _context?: FeatureContext,
  helpers?: FeaturePanelHelpers,
): void {
  const ownerDocument = container.ownerDocument;
  const target = resolveFeatureContentTarget(
    _context ?? { url: ownerDocument.location.href },
    ownerDocument,
    (pathname) => /\.nl$/i.test(pathname),
  );
  const sourceDocument = target.contentDocument;
  const inspection = inspectFieldOptions(sourceDocument, target.expectedUrl);
  const visibleFields = resolveNetSuiteUiAdapter(sourceDocument).collectFields(FIELD_OPTION_FIELD_LIMIT);
  const root = ownerDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';
  container.replaceChildren(root);
  const session = createInspectionPanelSession(root, _context ?? { url: target.expectedUrl }, 'field-option-inspector', () => {
    root.querySelectorAll<HTMLButtonElement>('button').forEach((button) => { button.disabled = true; });
  });
  let renderScope = new LifecycleScope();
  session.scope.add(() => renderScope.dispose());
  const highlights = createFieldOptionHighlights(sourceDocument);
  const cleanup = (): void => {
    highlights.dispose();
    root.querySelectorAll<HTMLButtonElement>('button').forEach((button) => { button.disabled = true; });
    session.dispose();
    panelCleanups.delete(cleanup);
  };
  panelCleanups.add(cleanup);
  session.scope.add(() => { highlights.dispose(); panelCleanups.delete(cleanup); });

  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = `${visibleFields.length} visible field(s) and ${inspection.fields.length} select or NetSuite multiselect field(s) detected. This panel only reads visible DOM metadata.`;

  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  const search = ownerDocument.createElement('input');
  search.type = 'search';
  search.placeholder = 'Find by field name, ID, label, or value...';
  const category = ownerDocument.createElement('select');
  for (const value of ['all', 'standard', 'custom', 'related', 'formula']) { const option = ownerDocument.createElement('option'); option.value = value; option.textContent = value === 'all' ? 'All field categories' : `${value[0].toUpperCase()}${value.slice(1)} fields`; category.append(option); }
  const dataType = ownerDocument.createElement('select');
  for (const value of ['all', ...new Set(visibleFields.map((field) => field.fieldKind))]) { const option = ownerDocument.createElement('option'); option.value = value; option.textContent = value === 'all' ? 'All data types' : value; dataType.append(option); }
  let copying = false;
  const copySnapshot = (button: HTMLButtonElement, text: () => string, success: string, isRendered = (): boolean => true): void => {
    if (copying || !isRendered() || !button.isConnected || button.disabled || !session.isCurrent()) return;
    copying = true;
    button.disabled = true;
    void copyTextToClipboard(text(), ownerDocument, { signal: session.signal, timeoutMs: 5000, allowFallback: false }).then(() => {
      if (isRendered() && session.isCurrent()) { summary.className = 'success'; summary.textContent = success; }
    }, () => {
      if (isRendered() && session.isCurrent()) { summary.className = 'warning'; summary.textContent = t('snapshotExportFailed', 'Copy failed. Try again.'); }
    }).finally(() => {
      copying = false;
      if (isRendered() && session.isCurrent() && button.isConnected) button.disabled = false;
    });
  };
  for (const [label, text] of [
    ['Copy JSON', () => JSON.stringify(inspection, null, 2)],
    ['Copy Markdown', () => serializeFieldOptionsToMarkdown(inspection)],
  ] as const) {
    const button = ownerDocument.createElement('button'); button.type = 'button'; button.textContent = label;
    button.disabled = inspection.fields.length === 0;
    session.scope.listen(button, 'click', () => copySnapshot(button, text, t('snapshotExportCopied', 'Copied to clipboard.')));
    toolbar.append(button);
  }
  toolbar.prepend(search, category, dataType);

  const fieldList = ownerDocument.createElement('div'); fieldList.style.display = 'grid'; fieldList.style.gap = '8px';

  const list = ownerDocument.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '8px';

  const renderList = (): void => {
    void renderScope.dispose();
    const currentRenderScope = renderScope = new LifecycleScope();
    const query = search.value.trim().toLowerCase();
    const selectedCategory = category.value;
    const selectedDataType = dataType.value;
    const matches = visibleFields.filter((field) =>
      (selectedCategory === 'all' || classifySavedSearchField(field) === selectedCategory) &&
      (selectedDataType === 'all' || field.fieldKind === selectedDataType) &&
      (!query || `${field.id} ${field.label} ${field.value}`.toLowerCase().includes(query)),
    );
    highlights.clear(); if (query && session.isCurrent()) highlights.apply(matches);
    fieldList.replaceChildren();
    const fieldTitle = ownerDocument.createElement('h3'); fieldTitle.textContent = `Field Finder (${matches.length})`; fieldList.append(fieldTitle);
    for (const field of matches.slice(0, 100)) {
      const row = ownerDocument.createElement('article'); row.className = 'nsp-field-finder-row';
      const name = ownerDocument.createElement('strong'); name.textContent = `${field.label} (${field.id})`;
      const meta = ownerDocument.createElement('span'); meta.className = 'muted'; meta.textContent = `${classifySavedSearchField(field)} · ${field.fieldKind}${field.value ? ` · ${field.value.slice(0, 120)}` : ''}`;
      const copy = ownerDocument.createElement('button');
      copy.type = 'button'; copy.textContent = 'Copy ID';
      currentRenderScope.listen(copy, 'click', () => copySnapshot(copy, () => field.id, `Copied field ID: ${field.id}`, () => !currentRenderScope.signal.aborted));
      const go = ownerDocument.createElement('button');
      go.type = 'button'; go.textContent = 'Go';
      currentRenderScope.listen(go, 'click', () => {
        if (currentRenderScope.signal.aborted || !go.isConnected || !session.isCurrent() || !(field.valueElement ?? field.labelElement).isConnected) return;
        summary.className = 'success'; summary.textContent = `Locating ${field.label} (${field.id}) on this page.`;
        scrollToField(field);
        showLocatedField(field, sourceDocument);
        helpers?.close();
      });
      row.append(name, meta, copy, go); fieldList.append(row);
    }
    if (!matches.length) { const empty = ownerDocument.createElement('p'); empty.className = 'muted'; empty.textContent = 'No visible fields match these filters.'; fieldList.append(empty); }
    list.textContent = '';
    for (const field of inspection.fields) {
      const match = fieldMatchesQuery(field, query);
      if (match) list.append(renderFieldCard(ownerDocument, match.field, match.matchedOptions));
    }
    if (!list.childElementCount) {
      const empty = ownerDocument.createElement('p');
      empty.className = 'muted';
      empty.textContent = 'No visible select options match this filter.';
      list.append(empty);
    }
  };

  const onFilter = (): void => { if (session.isCurrent()) renderList(); };
  session.scope.listen(search, 'input', onFilter); session.scope.listen(category, 'change', onFilter); session.scope.listen(dataType, 'change', onFilter);

  root.append(summary, toolbar, fieldList, list);
  renderList();
}

const entry: FeatureEntry = {
  onEnable(context) {
    mountSavedSearchFieldFinderLauncher(context);
  },
  onPageLoad(context) {
    mountSavedSearchFieldFinderLauncher(context);
  },
  async onDisable(context) {
    if (context.scope && finderParentScope && context.scope !== finderParentScope) return;
    invalidateFinderAppearance();
    const disposal = finderScope?.dispose();
    removeSavedSearchFieldFinderLaunchers();
    for (const cleanup of [...panelCleanups]) cleanup();
    for (const cleanup of [...goHighlightCleanups]) cleanup();
    await disposal;
  },
  onAction(context) {
    openWorkbench({ initialFeatureId: 'field-option-inspector', context });
  },
  renderPanel(container, context, helpers) {
    renderFieldOptionInspectorPanel(container, context, helpers);
  },
};

export default entry;
