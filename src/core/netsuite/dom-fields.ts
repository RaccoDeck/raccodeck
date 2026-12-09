import {
  isInputElement,
  isLabelElement,
  isSelectElement,
  isTextAreaElement,
} from '../dom/elements';
import { isComputedVisible } from '../dom/visible';
import { detectNetSuiteUiMode, getTargetDocument, type NetSuiteUiMode } from './ui-mode';

export interface NetSuiteFieldReference {
  id: string;
  fieldKind: NetSuiteFieldKind;
  label: string;
  value: string;
  labelElement: HTMLElement;
  valueElement?: HTMLElement;
  uiMode: NetSuiteUiMode;
}

export type NetSuiteFieldKind =
  | 'checkbox'
  | 'date'
  | 'empty'
  | 'hidden'
  | 'input'
  | 'link'
  | 'multiselect'
  | 'number'
  | 'radio'
  | 'select'
  | 'textarea'
  | 'text';

export interface NetSuiteSublistColumnReference {
  id?: string;
  index: number;
  label: string;
}

export interface NetSuiteSublistCellReference {
  text: string;
  value: string;
}

export interface NetSuiteSublistRowReference {
  line: number;
  values: Record<string, NetSuiteSublistCellReference>;
}

export interface NetSuiteSublistReference {
  id: string;
  label: string;
  rowCount: number;
  columnCount: number;
  columns: NetSuiteSublistColumnReference[];
  element: HTMLElement;
  uiMode: NetSuiteUiMode;
}

export const NETSUITE_FIELD_LABEL_SELECTORS = [
  '[id$="_fs_lbl"]',
  '[id$="_fs_lbl_uir_label"]',
  '[id$="_lbl_uir_label"]',
  '[data-ns-tooltip-field]',
  '[data-field-id]',
  '[data-fieldid]',
  '[data-field-name]',
  '[data-nsps-type="field_label"] a',
  '[data-nsps-type="field_label"]',
  '[data-nsps-type="label"] a',
  '[data-nsps-type="label"]',
  '.uir-label[id]',
  'oj-label',
  'label.oj-label',
  '[data-automation-id*="field-label"]',
  '[data-automation-id*="field_label"]',
  '[data-testid*="field-label"]',
  'label[for]',
];

const NETSUITE_EXPLICIT_FIELD_LABEL_SELECTOR = NETSUITE_FIELD_LABEL_SELECTORS
  .filter((selector) => selector !== 'label[for]')
  .join(',');

const POWERTOYS_OWNED_SURFACE_SELECTOR = [
  '[data-nsp-injected]',
  '[data-nsp-shadow-surface]',
  '[data-nsp-placement-slot]',
].join(',');

export const NETSUITE_SUBLIST_SELECTORS = [
  '[id$="_splits"]',
  '[id$="_tab"]',
  '[data-ns-sublist-id]',
  '[data-sublist-id]',
  'table.uir-machine-table[id]',
  'oj-table',
  '[data-automation-id*="sublist"]',
  '[data-testid*="sublist"]',
  '.oj-table-element',
  'table.oj-table-element',
] as const;

function getDocument(root: ParentNode): Document {
  if ('nodeType' in root && root.nodeType === Node.DOCUMENT_NODE) return getTargetDocument(root as Document);
  return getTargetDocument(root.ownerDocument ?? (typeof document === 'undefined' ? (root as unknown as Document) : document));
}

function getTargetRoot(root: ParentNode): ParentNode {
  if ('nodeType' in root && root.nodeType === Node.DOCUMENT_NODE) return getTargetDocument(root as Document);
  const ownerDocument = root.ownerDocument ?? (typeof document === 'undefined' ? undefined : document);
  if (!ownerDocument) return root;
  const targetDocument = getTargetDocument(ownerDocument);
  return targetDocument === ownerDocument ? root : targetDocument;
}

function containsNode(root: ParentNode, node: Node): boolean {
  return root.nodeType === Node.DOCUMENT_NODE
    ? node.ownerDocument === root
    : (root as Node).contains(node);
}

export function isInsideRaccoDeckOwnedSurface(element: Element): boolean {
  let current: Element | null = element;
  while (current) {
    if (current.matches(POWERTOYS_OWNED_SURFACE_SELECTOR)) return true;
    if (current.parentElement) {
      current = current.parentElement;
      continue;
    }
    const treeRoot: Node = current.getRootNode();
    const host: unknown = 'host' in treeRoot ? treeRoot.host : undefined;
    current = host && typeof host === 'object' && 'nodeType' in host && host.nodeType === 1
      ? host as Element
      : null;
  }
  return false;
}

export function isRecognizedNetSuiteFieldLabel(
  root: ParentNode,
  candidate: HTMLElement,
): boolean {
  if (isInsideRaccoDeckOwnedSurface(candidate)) return false;
  if (candidate.matches(NETSUITE_EXPLICIT_FIELD_LABEL_SELECTOR)) return true;
  if (candidate.tagName.toLowerCase() !== 'label') return true;
  const targetId = candidate.getAttribute('for')?.trim();
  if (!targetId) return true;
  const target = candidate.ownerDocument.getElementById(targetId);
  return Boolean(target && containsNode(root, target));
}

export function hasRecognizedNetSuiteFieldStructure(root: ParentNode): boolean {
  for (const selector of NETSUITE_FIELD_LABEL_SELECTORS) {
    for (const candidate of root.querySelectorAll<HTMLElement>(selector)) {
      if (isRecognizedNetSuiteFieldLabel(root, candidate)) return true;
    }
  }
  return false;
}

function uniqueElements(elements: HTMLElement[]): HTMLElement[] {
  return [...new Set(elements)];
}

export function removeInjectedText(element: HTMLElement): string {
  const clone = element.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(
    `${POWERTOYS_OWNED_SURFACE_SELECTOR}, [data-nsp-field-id-badge="1"]`,
  ).forEach((node) => node.remove());
  clone.querySelectorAll('script, style, noscript').forEach((node) => node.remove());
  return (clone.textContent ?? '').trim().replace(/\s+/g, ' ');
}

export function getNetSuiteFieldIdFromLabel(label: HTMLElement): string | undefined {
  const forAttribute = isLabelElement(label) ? label.htmlFor : label.getAttribute('for');
  if (forAttribute) return forAttribute.toLowerCase();

  const dataField =
    label.getAttribute('data-ns-tooltip-field') ??
    label.getAttribute('data-field-id') ??
    label.getAttribute('data-fieldid') ??
    label.getAttribute('data-field-name') ??
    label.getAttribute('data-nsps-field-id') ??
    label.getAttribute('data-nsps-id')?.replace(/^field_/i, '');
  if (dataField) return dataField.toLowerCase();

  const parentField = label.closest?.('[data-nsps-type="field"]');
  const parentFieldId =
    parentField?.getAttribute('data-field-id') ??
    parentField?.getAttribute('data-fieldid') ??
    parentField?.getAttribute('data-field-name') ??
    parentField?.getAttribute('data-nsps-id')?.replace(/^field_/i, '');
  if (parentFieldId) return parentFieldId.toLowerCase();

  const fromId = label.id
    ?.replace(/_fs_lbl(?:_uir_label)?$/i, '')
    .replace(/_lbl(?:_uir_label)?$/i, '')
    .toLowerCase();
  if (fromId) return fromId;

  const onclick = label.getAttribute('onclick') ?? '';
  const match = onclick.match(/['"]([a-z0-9_]+)_fs['"]/i);
  return match?.[1]?.toLowerCase();
}

function findElementById(root: ParentNode, id: string): HTMLElement | null {
  const doc = getDocument(root);
  return doc.getElementById(id) as HTMLElement | null;
}

export function readElementValue(element: HTMLElement | null | undefined): string {
  if (!element) return '';

  if (isInputElement(element) && element.type === 'checkbox') return element.checked ? 'T' : 'F';

  if (
    isInputElement(element) ||
    isTextAreaElement(element) ||
    isSelectElement(element)
  ) {
    return element.value.trim();
  }

  const innerInput = element.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
    'input, textarea, select',
  );
  if (innerInput && (isInputElement(innerInput) || isTextAreaElement(innerInput) || isSelectElement(innerInput))) {
    if (isInputElement(innerInput) && innerInput.type === 'checkbox') return innerInput.checked ? 'T' : 'F';
    return innerInput.value.trim();
  }

  const dropdownInput = element.querySelector<HTMLInputElement>(
    'input.dropdownInput, input[role="combobox"], input[name^="inpt_"], input[id^="inpt_"]',
  );
  if (dropdownInput?.value.trim()) return dropdownInput.value.trim();

  return removeInjectedText(element);
}

export function inferFieldKind(element: HTMLElement | null | undefined): NetSuiteFieldKind {
  if (!element) return 'empty';

  const declaredType = (element.getAttribute('data-fieldtype') ?? element.getAttribute('data-field-type') ?? '')
    .toLowerCase();
  if (declaredType === 'checkbox') return 'checkbox';
  if (declaredType === 'date' || declaredType === 'datetime' || declaredType === 'datetime-local') return 'date';
  if (declaredType === 'multiselect') return 'multiselect';
  if (declaredType === 'radio') return 'radio';
  if (declaredType === 'select') return 'select';
  if (declaredType === 'textarea') return 'textarea';

  const target = isInputElement(element) || isTextAreaElement(element) || isSelectElement(element)
    ? element
    : element.querySelector<HTMLElement>('input, textarea, select') ?? element;

  if (isTextAreaElement(target)) return 'textarea';
  if (isSelectElement(target)) return 'select';

  if (isInputElement(target)) {
    const type = target.type.toLowerCase();
    if (type === 'checkbox') return 'checkbox';
    if (type === 'date' || type === 'datetime-local' || type === 'month' || type === 'time') return 'date';
    if (type === 'hidden') return 'hidden';
    if (type === 'number' || type === 'range') return 'number';
    if (type === 'radio') return 'radio';
    return 'input';
  }

  const role = target.getAttribute('role')?.toLowerCase();
  const className = target.className.toString().toLowerCase();
  const tagName = target.tagName.toLowerCase();
  if (target.hasAttribute('nlmultidropdown') || className.includes('multiselect')) return 'multiselect';
  if (
    role === 'combobox' ||
    role === 'listbox' ||
    className.includes('nldropdown') ||
    target.querySelector('input[role="combobox"], input.dropdownInput, input[name^="inpt_"], input[id^="inpt_"]')
  ) {
    return 'select';
  }
  if (tagName === 'a' || target.querySelector('a')) return 'link';

  return readElementValue(target) ? 'text' : 'empty';
}

function getFieldValueElement(root: ParentNode, label: HTMLElement, fieldId: string): HTMLElement | undefined {
  const direct =
    findElementById(root, fieldId) ??
    findElementById(root, `${fieldId}_val`) ??
    findElementById(root, `${fieldId}_display`) ??
    findElementById(root, `${fieldId}_fs`);
  if (direct) return direct;

  const nspsField = label.closest?.('[data-nsps-type="field"]')?.querySelector<HTMLElement>(
    'input, textarea, select, [data-nsps-type="field_input"]',
  );
  if (nspsField && nspsField !== label) return nspsField;

  const classicField = label.closest('.uir-field-wrapper, tr, td')?.querySelector<HTMLElement>('.uir-field, input, select, textarea');
  if (classicField && classicField !== label) return classicField;

  let sibling = label.nextElementSibling;
  while (sibling && isInsideRaccoDeckOwnedSurface(sibling)) {
    sibling = sibling.nextElementSibling;
  }
  return sibling?.namespaceURI === 'http://www.w3.org/1999/xhtml'
    ? sibling as HTMLElement
    : undefined;
}

function readText(element: HTMLElement | null | undefined): string {
  return element ? removeInjectedText(element) : '';
}

// Identity attributes prove native structure, but do not turn a cell's data into
// a body-field label. Real label markup on layout-table cells remains semantic.
function isSemanticFieldLabel(candidate: HTMLElement): boolean {
  if (!candidate.matches('td, th, [role="gridcell"], [role="cell"], [role="columnheader"]')) return true;
  return candidate.matches([
    '[id$="_fs_lbl"]', '[id$="_fs_lbl_uir_label"]', '[id$="_lbl_uir_label"]',
    '.uir-label', '[data-nsps-type="field_label"]', '[data-nsps-type="label"]',
    '[data-automation-id*="field-label"]', '[data-automation-id*="field_label"]', '[data-testid*="field-label"]',
  ].join(','));
}

export function collectNetSuiteFields(
  root: ParentNode = document,
  maxCandidates = Number.POSITIVE_INFINITY,
): NetSuiteFieldReference[] {
  const targetRoot = getTargetRoot(root);
  const uiMode = detectNetSuiteUiMode(targetRoot);
  const limit = Number.isFinite(maxCandidates) ? Math.max(0, Math.floor(maxCandidates)) : Number.POSITIVE_INFINITY;
  if (limit === 0) return [];
  const labels: HTMLElement[] = [];
  const labelSet = new Set<HTMLElement>();
  outer: for (const selector of NETSUITE_FIELD_LABEL_SELECTORS) {
    for (const candidate of targetRoot.querySelectorAll<HTMLElement>(selector)) {
      if (!isRecognizedNetSuiteFieldLabel(targetRoot, candidate)) continue;
      if (!isSemanticFieldLabel(candidate)) continue;
      if (labelSet.has(candidate)) continue;
      labelSet.add(candidate);
      labels.push(candidate);
      if (labels.length >= limit) break outer;
    }
  }
  const seen = new Set<string>();
  const fields: NetSuiteFieldReference[] = [];

  for (const labelElement of labels) {
    const id = getNetSuiteFieldIdFromLabel(labelElement);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const valueElement = getFieldValueElement(targetRoot, labelElement, id);
    fields.push({
      id,
      fieldKind: inferFieldKind(valueElement),
      label: removeInjectedText(labelElement) || id,
      value: readElementValue(valueElement),
      labelElement,
      valueElement,
      uiMode,
    });
  }

  return fields.sort((a, b) => a.id.localeCompare(b.id));
}

function getSublistId(node: HTMLElement): string | undefined {
  const explicit = node.getAttribute('data-ns-sublist-id') ?? node.getAttribute('data-sublist-id');
  const id = explicit ?? node.id.replace(/_(splits|tab)$/i, '');
  if (!id || id.startsWith('recmachcustrecord')) return undefined;
  return id.toLowerCase();
}

function getColumnId(column: HTMLElement, label: string, index: number): string | undefined {
  const explicit =
    column.getAttribute('data-ns-column-id') ??
    column.getAttribute('data-column-id') ??
    column.getAttribute('data-fieldid') ??
    column.getAttribute('data-field-id') ??
    column.getAttribute('data-field-name') ??
    // Machine UI identities (column_Label__..._timestamp) are not field IDs.
    column.getAttribute('data-nsps-id')?.match(/^columnheader_(.+)$/i)?.[1];
  if (explicit) return explicit.toLowerCase();

  const fromId = column.id
    ?.replace(/(_fs_lbl|_lbl|_uir_label|_header|_col)$/gi, '')
    .replace(/^custpage_/i, '')
    .toLowerCase();
  if (fromId) return fromId;

  const normalizedLabel = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return normalizedLabel ? `${normalizedLabel}_${index + 1}` : undefined;
}

/**
 * Returns only a column identifier explicitly exposed by NetSuite markup.
 * Unlike the legacy sublist metadata fallback, this never derives an ID from
 * visible text and never removes a custom-field prefix such as `custpage_`.
 */
export function getNetSuiteColumnIdFromHeader(element: HTMLElement): string | undefined {
  const explicit = [
    element.getAttribute('data-ns-column-id'),
    element.getAttribute('data-column-id'),
    element.getAttribute('data-fieldid'),
    element.getAttribute('data-field-id'),
    element.getAttribute('data-field-name'),
    element.getAttribute('data-nsps-id')?.match(/^columnheader_(.+)$/i)?.[1],
  ].find((value) => Boolean(value?.trim()))?.trim();
  if (explicit) return explicit;

  const declaredId = element.id.trim();
  const match = declaredId.match(/^(.+?)(?:_fs_lbl(?:_uir_label)?|_lbl(?:_uir_label)?|_uir_label|_header|_col|_label)$/i);
  return match?.[1];
}

function isOwnedSublistDecoration(element: Element): boolean {
  return element.matches([
    '.pt-line-number-header',
    '.pt-line-number-cell',
    '[data-nsp-sublist-line-number-cell="1"]',
  ].join(', '));
}

function collectSublistColumns(node: HTMLElement): NetSuiteSublistColumnReference[] {
  const columnNodes = Array.from(
    node.querySelectorAll<HTMLElement>([
      'thead th',
      'tr:first-child th',
      'tr.uir-machine-headerrow > td',
      'tr.uir-list-headerrow > td',
      'tr.listheaderrow > td',
      'tr[id$="_headerrow"] > td',
      'tr:first-child > td.listheadertd',
      'tr:first-child > td.listheadertdleft',
      '[role="columnheader"]',
      '[data-ns-column-id]',
      '[data-column-id]',
    ].join(', ')),
  );
  const seen = new Set<string>();
  const columns: NetSuiteSublistColumnReference[] = [];

  for (const column of columnNodes) {
    if (isOwnedSublistDecoration(column)) continue;
    const label = readText(column);
    const id = getColumnId(column, label, columns.length);
    const uniqueKey = `${id ?? ''}:${label}`;
    if (!label || seen.has(uniqueKey)) continue;

    seen.add(uniqueKey);
    columns.push({
      id,
      index: columns.length,
      label,
    });
  }

  return columns;
}

function isSublistHeaderRow(row: HTMLElement): boolean {
  return row.matches('.uir-machine-headerrow, .uir-list-headerrow, .listheaderrow') ||
    /_headerrow$/i.test(row.id) ||
    Boolean(row.querySelector(
      ':scope > th, :scope > [role="columnheader"], :scope > td.listheadertd, :scope > td.listheadertdleft',
    ));
}

function resolveSublistDataElement(node: HTMLElement): HTMLElement {
  if (
    node.tagName === 'TABLE' ||
    node.getAttribute('role') === 'grid' ||
    node.hasAttribute('data-ns-sublist-id') ||
    node.hasAttribute('data-sublist-id')
  ) return node;

  const tables = Array.from(node.querySelectorAll<HTMLTableElement>('table'));
  return tables.find((table) =>
    /_splits$/i.test(table.id) || table.classList.contains('uir-machine-table'),
  ) ?? tables.find((table) => table.querySelector('tr')) ?? node;
}

function scoreSublistCandidate(
  source: HTMLElement,
  element: HTMLElement,
  columns: readonly NetSuiteSublistColumnReference[],
  rowCount: number,
): number {
  return columns.length * 1_000_000 +
    rowCount * 10_000 +
    (element.tagName === 'TABLE' ? 1_000 : 0) +
    (/_splits$/i.test(element.id) ? 100 : 0) +
    (source === element ? 10 : 0);
}

function isBlankNativeMachineEditor(row: HTMLElement): boolean {
  // This uncommitted native editor has no uir-new-row cell. Require the whole
  // observed machine shape; missing identity or an empty control alone cannot
  // distinguish a new editor from an existing (possibly empty) business line.
  if (!row.matches('tr.uir-machine-row.listtextnonedit.uir-machine-row-focused[data-ui-role="sublist-row"]') ||
    !row.nextElementSibling?.classList.contains('uir-machine-button-row') ||
    ['id', 'data-line-id', 'data-line-uuid', 'data-lineuuid', 'lineuuid']
      .some(attribute => Boolean(row.getAttribute(attribute)?.trim()))) return false;

  const cells = Array.from(row.children).filter((cell): cell is HTMLElement =>
    cell.matches('td') && !isOwnedSublistDecoration(cell),
  );
  if (cells.length === 0 || !cells[0].classList.contains('uir-machine-focused-cell') ||
    !cells.every(cell => cell.getAttribute('data-ui-role') === 'sublist-cell' &&
      cell.matches('.listinlinefocusedrowleft, .listinlinefocusedrow, .listinlinefocusedrowright'))) return false;

  const nativeEditor = cells[0].querySelector<HTMLElement>('.uir-field-input[data-fieldtype="select"]');
  if (!nativeEditor || isInsideRaccoDeckOwnedSurface(nativeEditor) ||
    !nativeEditor.querySelector('input[role="combobox"], input.dropdownInput, input[id^="inpt_"], select')) return false;
  return cells.every(cell => {
    // A native dropdown retains hidden machine state beside its visible editor.
    // Its values are not row text and must not decide whether this exact blank
    // editor is technical. removeInjectedText also excludes inline bootstrap
    // scripts and explicitly owned decoration from the visible-cell check.
    const clone = cell.cloneNode(true) as HTMLElement;
    const originals = Array.from(cell.querySelectorAll<HTMLElement>('*'));
    const copies = Array.from(clone.querySelectorAll<HTMLElement>('*'));
    originals.forEach((original, index) => {
      const copy = copies[index];
      if (copy && clone.contains(copy) && (!isComputedVisible(original) || original.matches('input, select, textarea'))) copy.remove();
    });
    if (removeInjectedText(clone) !== '') return false;
    return Array.from(cell.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'input, select, textarea',
    )).filter((control) =>
      !isInsideRaccoDeckOwnedSurface(control) &&
      isComputedVisible(control) &&
      (!isInputElement(control) || !['button', 'hidden', 'image', 'reset', 'submit'].includes(control.type)),
    ).every(control => readElementValue(control) === '');
  });
}

function isSublistDataRow(row: HTMLElement): boolean {
  // Native machine controls are not data. An existing business row can itself
  // contain buttons or an inline editor, so do not classify by control presence.
  // A hidden spacer can retain client rects; computed visibility is authoritative.
  const style = row.ownerDocument.defaultView?.getComputedStyle(row);
  return !isSublistHeaderRow(row) &&
    !row.hidden && row.getAttribute('aria-hidden') !== 'true' &&
    style?.display !== 'none' && style?.visibility !== 'hidden' && style?.visibility !== 'collapse' &&
    !row.classList.contains('uir-machine-button-row') &&
    !row.querySelector(':scope > td.uir-new-row, :scope > [role="gridcell"].uir-new-row, :scope > [role="cell"].uir-new-row') &&
    !isBlankNativeMachineEditor(row);
}

function collectSublistDataRows(node: HTMLElement): HTMLElement[] {
  if (node.tagName === 'TABLE') {
    return Array.from(node.querySelectorAll<HTMLTableRowElement>('tr')).filter((row) =>
      row.closest('table') === node &&
      row.querySelectorAll(':scope > td, :scope > [role="gridcell"], :scope > [role="cell"]').length > 0 &&
      isSublistDataRow(row),
    );
  }

  const redwoodRows = uniqueElements(Array.from(node.querySelectorAll<HTMLElement>(
    [
      '[data-row-type="data"]',
      '[data-ns-row-type="data"]',
      '[data-widget="GridRowSegment"]:not([data-row-type="header"])',
    ].join(','),
  )));
  if (redwoodRows.length > 0) return redwoodRows.filter(isSublistDataRow);

  const tableRows = Array.from(node.querySelectorAll<HTMLElement>('tbody tr'))
    .filter(isSublistDataRow);
  if (tableRows.length > 0) return tableRows;

  return Array.from(node.querySelectorAll<HTMLElement>('[role="row"]'))
    .filter(isSublistDataRow);
}

function collectSublistRowCells(row: HTMLElement): HTMLElement[] {
  const directCells = Array.from(row.children).filter((child): child is HTMLElement =>
    child.matches('td, [role="gridcell"], [role="cell"]') && !isOwnedSublistDecoration(child),
  );
  if (directCells.length > 0) return directCells;
  return Array.from(row.querySelectorAll<HTMLElement>('[role="gridcell"], [role="cell"]'))
    .filter((cell) => !isOwnedSublistDecoration(cell));
}

function countSublistRows(node: HTMLElement): number {
  return collectSublistDataRows(node).length;
}

export function isNetSuiteSublistVisible(sublist: NetSuiteSublistReference): boolean {
  for (let current: HTMLElement | null = sublist.element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
  }
  return true;
}

export function collectNetSuiteSublistRows(
  sublist: NetSuiteSublistReference,
  maxRows = 100,
  maxColumns = 40,
): NetSuiteSublistRowReference[] {
  const rowLimit = Math.max(0, Math.floor(maxRows));
  const columnLimit = Math.max(0, Math.floor(maxColumns));
  if (rowLimit === 0 || columnLimit === 0 || !isNetSuiteSublistVisible(sublist)) return [];
  const columns = sublist.columns.slice(0, columnLimit);
  return collectSublistDataRows(sublist.element).slice(0, rowLimit).map((row, line) => {
    const cells = collectSublistRowCells(row);
    return {
      line,
      values: Object.fromEntries(columns.map((column, index) => {
        const value = readElementValue(cells[index]);
        return [column.id || column.label, { text: value, value }];
      })),
    };
  });
}

function getSublistLabel(root: ParentNode, node: HTMLElement, id: string): string {
  const explicit =
    node.getAttribute('aria-label') ??
    node.getAttribute('data-label') ??
    node.getAttribute('data-title') ??
    node.getAttribute('title');
  if (explicit) return explicit.trim();

  const doc = getDocument(root);
  const labelById =
    (doc.getElementById(`${id}_txt`) as HTMLElement | null) ??
    (doc.getElementById(`${id}_lnk`) as HTMLElement | null) ??
    (doc.querySelector(`[data-ns-sublist-label="${id}"]`) as HTMLElement | null);
  const label = readText(labelById);
  return label || id;
}

export function collectNetSuiteSublistMetadata(
  root: ParentNode = document,
  maxCandidates = Number.POSITIVE_INFINITY,
): NetSuiteSublistReference[] {
  const targetRoot = getTargetRoot(root);
  const uiMode = detectNetSuiteUiMode(targetRoot);
  const limit = Number.isFinite(maxCandidates) ? Math.max(0, Math.floor(maxCandidates)) : Number.POSITIVE_INFINITY;
  if (limit === 0) return [];
  const candidates = uniqueElements(Array.from(targetRoot.querySelectorAll<HTMLElement>(
    NETSUITE_SUBLIST_SELECTORS.join(','),
  ))).slice(0, limit);
  const sublistsById = new Map<string, { score: number; sublist: NetSuiteSublistReference }>();

  for (const node of candidates) {
    const id = getSublistId(node);
    if (!id) continue;

    const element = resolveSublistDataElement(node);
    const columns = collectSublistColumns(element);
    const rowCount = countSublistRows(element);
    if (columns.length === 0 && rowCount === 0) continue;
    const sublist: NetSuiteSublistReference = {
      id,
      label: getSublistLabel(root, node, id),
      rowCount,
      columnCount: columns.length,
      columns,
      element,
      uiMode,
    };
    const score = scoreSublistCandidate(node, element, columns, rowCount);
    const current = sublistsById.get(id);
    if (!current || score > current.score) sublistsById.set(id, { score, sublist });
  }

  return Array.from(sublistsById.values(), ({ sublist }) => sublist)
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function collectNetSuiteSublists(root: ParentNode = document): string[] {
  return collectNetSuiteSublistMetadata(root).map((sublist) => sublist.id);
}
