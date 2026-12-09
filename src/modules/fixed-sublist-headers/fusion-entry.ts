import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { resolveFeatureLifecycleScope } from '../../core/lifecycle-scope-utils';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';
import { installSublistSurfaces, SUBLIST_SURFACE_CSS } from './sublist-surfaces';
import { Z_INDEX } from '../../core/ui-kit/z-index';
import { invalidateOwnedAppearance } from '../../core/ui-kit/owned-appearance-coordination';

export const FORM_ERGONOMICS_STYLE_ID = 'nsp-fixed-sublist-headers-style';
export const FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE = 'data-nsp-form-ergonomics-first-visible';

const SUBLIST_ROW_SELECTOR = [
  '.uir-machine-table-container > table:not(.openList) tr',
  'table.uir-machine-table tr',
  'table.uir-list-table tr',
  'table[id$="_splits"] tr',
  'table[id*="div__body"] tr',
  '[role="grid"] [role="row"]',
].join(',');

function nodeMayContainSublistRow(node: Node): boolean {
  if (node.nodeType !== 1) return false;
  const element = node as Element;
  return element.matches(SUBLIST_ROW_SELECTOR)
    || element.querySelector(SUBLIST_ROW_SELECTOR) !== null;
}

export function mutationMayAffectFirstVisibleColumn(record: MutationRecord): boolean {
  const target = record.target.nodeType === 1
    ? record.target as Element
    : record.target.parentElement;
  if (record.type === 'attributes') {
    return Boolean(target?.closest(SUBLIST_ROW_SELECTOR) || nodeMayContainSublistRow(target ?? record.target));
  }
  return Boolean(
    target?.closest(SUBLIST_ROW_SELECTOR)
    || Array.from(record.addedNodes).some(nodeMayContainSublistRow)
    || Array.from(record.removedNodes).some(nodeMayContainSublistRow),
  );
}

export interface FormErgonomicsCssOptions {
  colorFieldGroups?: boolean;
  compactDensity?: boolean;
  compactDropdownOptions?: boolean;
  compactNavigation?: boolean;
  constrainSublistHeight?: boolean;
  dropdownPixelHeight?: number;
  freezeFirstColumn?: boolean;
  navigationPixelHeight?: number;
  nowrapHeaders?: boolean;
  stickyTabs?: boolean;
  topOffset?: number;
}

interface NormalizedFormErgonomicsCssOptions {
  colorFieldGroups: boolean;
  compactDensity: boolean;
  compactDropdownOptions: boolean;
  compactNavigation: boolean;
  constrainSublistHeight: boolean;
  dropdownPixelHeight: number;
  freezeFirstColumn: boolean;
  navigationPixelHeight: number;
  nowrapHeaders: boolean;
  stickyTabs: boolean;
  topOffset: number;
}

function boundedNumber(value: unknown, fallback: number, minimum: number, maximum: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, parsed));
}

function normalizeOptions(
  optionsOrOffset: FormErgonomicsCssOptions | number = 0,
): NormalizedFormErgonomicsCssOptions {
  const options = typeof optionsOrOffset === 'number'
    ? { topOffset: optionsOrOffset }
    : optionsOrOffset;
  return {
    colorFieldGroups: options.colorFieldGroups === true,
    compactDensity: options.compactDensity === true,
    compactDropdownOptions: options.compactDropdownOptions === true,
    compactNavigation: options.compactNavigation === true,
    constrainSublistHeight: options.constrainSublistHeight === true,
    dropdownPixelHeight: boundedNumber(options.dropdownPixelHeight, 0, 0, 40),
    freezeFirstColumn: options.freezeFirstColumn === true,
    navigationPixelHeight: boundedNumber(options.navigationPixelHeight, 30, 18, 80),
    nowrapHeaders: options.nowrapHeaders === true,
    stickyTabs: options.stickyTabs === true,
    topOffset: boundedNumber(options.topOffset, 0, 0, 500),
  };
}

export function buildFormErgonomicsCss(
  optionsOrOffset: FormErgonomicsCssOptions | number = 0,
): string {
  const options = normalizeOptions(optionsOrOffset);
  const {
    colorFieldGroups,
    compactDensity,
    compactDropdownOptions,
    compactNavigation,
    constrainSublistHeight,
    dropdownPixelHeight,
    freezeFirstColumn,
    navigationPixelHeight,
    nowrapHeaders,
    stickyTabs,
    topOffset,
  } = options;

  const stickyHeaders = `
table.uir-machine-table thead th,
table.uir-list-table thead th,
table[id$="_splits"] thead th,
table[id*="div__body"] thead th,
td.listheadertd,
td.listheadertdleft,
td.uir-list-header-td,
[data-ns-sublist-id] [role="columnheader"],
[data-sublist-id] [role="columnheader"],
[role="grid"] [role="columnheader"] {
  position: sticky !important;
  top: ${topOffset}px !important;
  z-index: ${Z_INDEX.sticky} !important;

  box-shadow: 0 1px 0 rgba(15, 23, 42, 0.16) !important;
}`;

  const frozenFirstColumn = freezeFirstColumn ? `
[${FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE}][${FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE}="cell"],
[${FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE}][${FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE}="header"] {
  left: 0 !important;
  position: sticky !important;
  z-index: ${Z_INDEX.sticky - 1} !important;

  border-right: 1px solid #e3e3e2 !important;
  box-shadow: 1px 0 0 rgba(15, 23, 42, 0.16) !important;
}
[${FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE}][${FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE}="header"] {
  z-index: ${Z_INDEX.sticky + 1} !important;
}` : '';

  const constrainedHeight = constrainSublistHeight ? `
.uir-machine-table-container {
  max-height: max(240px, calc(100vh - 299px)) !important;
  overflow: auto !important;
}` : '';

  const fixedTabs = stickyTabs ? `
body:not([data-page-theme="redwood"]) #div__body > table.uir-table-block.uir_form_tab_container > tbody > tr:nth-child(1) {
  position: sticky !important;
  top: ${topOffset + 2}px !important;
  z-index: ${Z_INDEX.sticky - 2} !important;
}
body:not([data-page-theme="redwood"]) #results_tab_div > div > table > tbody > tr:nth-child(1),
body:not([data-page-theme="redwood"]) .nltabcontent > .uir-table-block > tbody > tr:nth-child(1) {
  position: sticky !important;
  top: ${topOffset + 32}px !important;
  z-index: ${Z_INDEX.sticky - 2} !important;
}
body[data-page-theme="redwood"] #div__body > table.uir-table-block.uir_form_tab_container > tbody > tr:nth-child(1) {
  position: sticky !important;
  top: ${topOffset}px !important;
  z-index: ${Z_INDEX.sticky - 2} !important;
  background-color: #fff !important;
}
body[data-page-theme="redwood"] #results_tab_div > div > table > tbody > tr:nth-child(1),
body[data-page-theme="redwood"] .nltabcontent > .uir-table-block > tbody > tr:nth-child(1) {
  position: sticky !important;
  top: ${topOffset + 49}px !important;
  z-index: ${Z_INDEX.sticky - 2} !important;
  background-color: rgb(251 249 248) !important;
}
.uir-tabs,
.uir-tab-bar,
[role="tablist"],
[data-widget="TabBar"] {
  position: sticky !important;
  top: ${topOffset}px !important;
  z-index: ${Z_INDEX.sticky - 2} !important;
  background: #fff !important;
}` : '';

  const colouredGroups = colorFieldGroups ? `
body:not([data-page-theme="redwood"]) .uir-field-group-title,
body:not([data-page-theme="redwood"]) td.fgroup_title.uir-field-group,
body:not([data-page-theme="redwood"]) [data-field-group] {
  border-left: 4px solid #0f766e !important; background: linear-gradient(90deg,#ecfdf5,#fff) !important; padding-left: 8px !important;
}
body[data-page-theme="redwood"] #main_form td.fgroup_title.uir-field-group {
  background: transparent !important;
  border: 0 !important;
  padding: 0 !important;
}
body[data-page-theme="redwood"] #main_form td.fgroup_title.uir-field-group > .uir-field-group-title,
body[data-page-theme="redwood"] [data-widget="FieldGroup"] > div:first-child:has(> [data-widget-section="title"]) {
  background-color: #cddfe4 !important;
  color: #00688c !important;
  border: 0 !important;
  border-radius: 3px !important;
  margin: 8px 0 4px !important;
  padding: 4px 10px !important;
  display: flex !important;
}` : '';

  const compactNavigationCss = compactNavigation ? `
body > div[data-widget="Popover"][data-state="floating"][data-role="popover"][aria-modal="false"][role="dialog"]:not(:has([data-widget="ScrollPanel"])) {
  height: initial !important;
  max-height: min(600px, calc(100vh - 16px)) !important;
  overflow-y: auto !important;
}
body > [data-widget="Popover"][data-state="floating"][data-role="popover"][role="dialog"]:not(:has([data-widget="ScrollPanel"])) {
  height: auto !important;
  max-height: min(600px, calc(100vh - 16px)) !important;
  overflow-y: auto !important;
}
body > [data-widget="Popover"][data-state="floating"][data-role="popover"][role="dialog"] [role="menuitem"][data-widget="MenuItem"] {
  min-height: ${navigationPixelHeight}px !important;
  height: ${navigationPixelHeight}px !important;
}
body > div[data-widget="Popover"][data-state="floating"][data-role="popover"][aria-modal="false"][role="dialog"] div[role="menuitem"][data-widget="MenuItem"],
body > div[data-widget="Popover"][data-state="floating"][data-role="popover"][aria-modal="false"][role="dialog"] div[role="menuitem"][data-widget="MenuItem"] div[data-widget="MenuItemContent"],
body[data-page-theme="redwood"] div[data-role="contextmenu"][data-state="floating"][role="dialog"][data-widget="Popover"] div[data-widget="MenuItem"],
body[data-page-theme="redwood"] div[data-role="contextmenu"][data-state="floating"][role="dialog"][data-widget="Popover"] div[data-widget="MenuItemContent"] {
  height: ${navigationPixelHeight}px !important;
  min-height: ${navigationPixelHeight}px !important;
  line-height: normal !important;
}` : '';

  const compactDropdownCss = compactDropdownOptions ? `
.dropdownDiv .dropdownNotSelected,
.dropdownDiv .dropdownSelected {
  padding: ${dropdownPixelHeight}px 3px !important;
}
body[data-page-theme="redwood"] .dropdownDiv > div {
  min-height: 20px !important;
  height: auto !important;
  padding-top: ${dropdownPixelHeight}px !important;
  padding-bottom: ${dropdownPixelHeight}px !important;
}
body[data-page-theme="redwood"] div[role="listbox"] > table > tbody > tr > td > .uir-multiselect-option {
  padding-top: ${dropdownPixelHeight}px !important;
  padding-bottom: ${dropdownPixelHeight}px !important;
}
body[data-page-theme="redwood"] div[data-widget="ListBox"] li[data-widget="ListItem"],
body[data-page-theme="redwood"] div[data-widget="ListBox"] li[data-widget="ListItem"] > span {
  min-height: 20px !important;
  height: auto !important;
  padding-top: ${dropdownPixelHeight}px !important;
  padding-bottom: ${dropdownPixelHeight}px !important;
}
body[data-page-theme="redwood"] .popupouter #inner_popup_div[data-multiple="false"] tr {
  height: auto !important;
}` : '';

  const nowrapHeaderCss = nowrapHeaders ? `
tr.uir-machine-headerrow,
tr.uir-list-headerrow {
  white-space: nowrap !important;
}` : '';

  const compactDensityCss = compactDensity ? `
#main_form .uir-field-wrapper,
#main_form table.uir-machine-table tr,
#main_form table.uir-machine-table td,
#main_form table.uir-list-table tr,
#main_form table.uir-list-table td,
#main_form table[id$="_splits"] tr,
#main_form table[id$="_splits"] td,
#main_form table[id*="div__body"] tr,
#main_form table[id*="div__body"] td {
  padding-top: 2px !important;
  padding-bottom: 2px !important;
}` : '';

  return [
    stickyHeaders,
    frozenFirstColumn,
    constrainedHeight,
    fixedTabs,
    colouredGroups,
    compactNavigationCss,
    compactDropdownCss,
    nowrapHeaderCss,
    compactDensityCss,
  ].join('');
}

export const buildFixedSublistHeadersCss = buildFormErgonomicsCss;

function settingsOptions(context: FeatureContext): FormErgonomicsCssOptions {
  const settings = context.settings ?? {};
  return {
    colorFieldGroups: settings.colorFieldGroups === true,
    compactDensity: settings.compactDensity === true,
    compactDropdownOptions: settings.compactDropdownOptions === true,
    compactNavigation: settings.compactNavigation === true,
    constrainSublistHeight: settings.constrainSublistHeight === true,
    dropdownPixelHeight: Number(settings.dropdownPixelHeight ?? 0),
    freezeFirstColumn: settings.freezeFirstColumn === true,
    navigationPixelHeight: Number(settings.navigationPixelHeight ?? 30),
    nowrapHeaders: settings.nowrapHeaders === true,
    stickyTabs: settings.stickyTabs === true && !/[?&]l=T(?:&|$)/i.test(context.url),
    topOffset: Number(settings.topOffset ?? 0),
  };
}

function rowCellCandidates(row: Element): HTMLElement[] {
  return Array.from(row.children).filter((candidate): candidate is HTMLElement => {
    const HtmlElement = candidate.ownerDocument.defaultView?.HTMLElement ?? HTMLElement;
    if (!(candidate instanceof HtmlElement)) return false;
    const role = candidate.getAttribute('role');
    return candidate.matches('td, th, [data-widget="GridCell"], [data-widget="GridRowSegment"]')
      || role === 'cell'
      || role === 'columnheader'
      || role === 'gridcell'
      || role === 'rowheader';
  });
}

function isCalculatedVisible(
  element: HTMLElement,
  cache: Map<HTMLElement, boolean>,
): boolean {
  const cached = cache.get(element);
  if (cached !== undefined) return cached;
  const targetWindow = element.ownerDocument.defaultView ?? window;
  const style = targetWindow.getComputedStyle(element);
  const ownVisibility = !element.hidden
    && element.getAttribute('aria-hidden')?.toLowerCase() !== 'true'
    && style.display !== 'none'
    && style.visibility !== 'hidden'
    && style.visibility !== 'collapse';
  const visible = ownVisibility
    && (!element.parentElement || isCalculatedVisible(element.parentElement, cache));
  cache.set(element, visible);
  return visible;
}

function markerValue(cell: HTMLElement, row: Element): 'cell' | 'header' {
  return cell.tagName === 'TH'
    || cell.getAttribute('role') === 'columnheader'
    || Boolean(row.closest('thead'))
    || row.classList.contains('uir-list-headerrow')
    || row.classList.contains('uir-machine-headerrow')
    ? 'header'
    : 'cell';
}

let directScope: LifecycleScope | undefined;
let activeSurfaceCleanup: (() => void) | undefined;
let activeDocument: Document | undefined;
let activeNativeBridge: NativeStyleBridge | undefined;

const lifecycle = (context: FeatureContext): LifecycleScope =>
  resolveFeatureLifecycleScope(context, directScope, (scope) => { directScope = scope; });

function scopedFormErgonomicsCss(options: FormErgonomicsCssOptions): string {
  const marker = '[data-nsp-fixed-sublist-headers]';
  return buildFormErgonomicsCss(options).replace(/(^|})([^{}]+)\{/g, (_match, boundary, selectorBlock) => {
    const selectors = selectorBlock
      .split(',')
      .map((selector: string) => selector.trim())
      .filter(Boolean)
      .map((selector: string) => selector.startsWith('body')
        ? selector.replace(/^body(?=\b|\[|:)/, `body${marker}`)
        : `body${marker} ${selector}`);
    return `${boundary}\n${selectors.join(',\n')} {`;
  });
}

function mountFixedSublistHeaders(context: FeatureContext): void {
  invalidateOwnedAppearance(context.uiAdapter?.contentDocument ?? document);
  const scope = lifecycle(context);
  const previousSurfaces = activeSurfaceCleanup, previousBridge = activeNativeBridge;
  activeSurfaceCleanup = undefined;
  activeNativeBridge = undefined; activeDocument = undefined;
  cleanupFormErgonomics([() => previousSurfaces?.(), () => previousBridge?.destroy()]);
  let targetDocument: Document;
  try { targetDocument = context.uiAdapter?.contentDocument ?? document; } catch { return; }
  activeDocument = targetDocument;
  const options = settingsOptions(context);
  let bridge: NativeStyleBridge | undefined;
  let disposeSurfaces: (() => void) | undefined;
  let disposed = false;
  const disposeMount = () => {
    if (disposed) return;
    disposed = true;
    invalidateOwnedAppearance(targetDocument);
    if (activeSurfaceCleanup === disposeMount) activeSurfaceCleanup = undefined;
    if (activeNativeBridge === bridge) activeNativeBridge = undefined;
    if (activeDocument === targetDocument) activeDocument = undefined;
    cleanupFormErgonomics([() => disposeSurfaces?.(), () => bridge?.destroy()]);
  };
  // Register the transaction before creating styles or mutating native nodes.
  activeSurfaceCleanup = disposeMount;
  scope.add(disposeMount);
  if (scope.disposed || scope.signal.aborted) { disposeMount(); return; }
  try {
    targetDocument.getElementById(FORM_ERGONOMICS_STYLE_ID)?.remove();
    bridge = createNativeStyleBridge({
    moduleId: 'fixed-sublist-headers',
    document: targetDocument,
    css: scopedFormErgonomicsCss(options) + SUBLIST_SURFACE_CSS,
  });
  activeNativeBridge = bridge;
  bridge.mark(targetDocument.body);
  disposeSurfaces = installSublistSurfaces({
    context: { ...context, scope }, document: targetDocument, bridge, rowSelector: SUBLIST_ROW_SELECTOR,
    headerSelector: 'table.uir-machine-table thead th, table.uir-list-table thead th, table[id$="_splits"] thead th, table[id*="div__body"] thead th, td.listheadertd, td.listheadertdleft, td.uir-list-header-td, [data-ns-sublist-id] [role="columnheader"], [data-sublist-id] [role="columnheader"], [role="grid"] [role="columnheader"]',
    firstAttribute: FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE, freeze: options.freezeFirstColumn === true,
    firstVisible: (row, cache) => {
      const cell = rowCellCandidates(row).find(candidate => isCalculatedVisible(candidate, cache));
      return cell ? { cell, value: markerValue(cell, row) } : undefined;
    },
  });
  context.reportState?.('running');
  } catch (error) {
    try { disposeMount(); } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Fixed sublist mount and rollback failed.');
    }
    throw error;
  }
}

function cleanupFormErgonomics(steps: Array<() => void>): void {
  const failures: unknown[] = [];
  for (const step of steps) try { step(); } catch (error) { failures.push(error); }
  if (failures.length) throw new AggregateError(failures, 'Fixed sublist cleanup was incomplete.');
}

const entry: FeatureEntry = {
  onEnable: mountFixedSublistHeaders,
  onPageLoad: mountFixedSublistHeaders,
  async onDisable(context) {
    const surfaces = activeSurfaceCleanup, bridge = activeNativeBridge, scope = directScope, targetDocument = activeDocument;
    if (targetDocument) invalidateOwnedAppearance(targetDocument);
    activeSurfaceCleanup = undefined; activeNativeBridge = undefined; directScope = undefined; activeDocument = undefined;
    const failures: unknown[] = [];
    for (const step of [() => surfaces?.(), () => bridge?.destroy(), () => targetDocument?.getElementById(FORM_ERGONOMICS_STYLE_ID)?.remove()]) try { step(); } catch (error) { failures.push(error); }
    try { await scope?.dispose(); } catch (error) { failures.push(error); }
    if (failures.length) throw new AggregateError(failures, 'Fixed sublist disable was incomplete.');
  },
};

export default entry;
