import { isComputedVisible } from '../../core/dom/visible';
import { isInsideRaccoDeckOwnedSurface } from '../../core/netsuite/dom-fields';

const SUMMARY_SELECTOR = 'select[name*="summarytype"], select[id*="summarytype"], select[name*="summary_type"], select[id*="summary_type"]';
const CUSTOM_SUMMARY_SELECTOR = 'input[id^="inpt_rfsummary"], input[id="rfsummary"], input[name="rfsummary"]';
const OWNED_SELECTOR = '[id^="nsp-"], [data-nsp-overlay-portal], [data-nsp-workbench], [data-nsp-command-center]';

export interface SummaryControlSnapshot {
  control: HTMLSelectElement;
  row: Element;
  cell: Element | null;
  id: string;
  name: string;
  formAttribute: string | null;
  rowIdentity: string;
  value: string;
  options: string;
}

export interface SummaryTargetSnapshot {
  ok: true;
  owner: HTMLFormElement;
  container: HTMLElement;
  controls: SummaryControlSnapshot[];
}

export type SummaryTargets = SummaryTargetSnapshot | { ok: false; reason: 'empty' | 'unsupported' | 'ambiguous' };

function isPubliclyHidden(control: HTMLElement): boolean {
  for (let ancestor: HTMLElement | null = control; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor.hidden || ancestor.hasAttribute('hidden') || ancestor.getAttribute('aria-hidden') === 'true'
      || ancestor.style.display === 'none' || ancestor.style.visibility === 'hidden' || ancestor.style.visibility === 'collapse') return true;
  }
  return false;
}

function isSummaryControlAvailable(control: HTMLElement): boolean {
  if (!control.isConnected || control.closest(OWNED_SELECTOR)
    || isInsideRaccoDeckOwnedSurface(control) || isPubliclyHidden(control) || !isComputedVisible(control)) return false;
  for (let ancestor: HTMLElement | null = control; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor.getAttribute('aria-disabled') === 'true' || ancestor.matches('fieldset[disabled]')) return false;
  }
  return !control.matches(':disabled');
}

function summaryOptions(control: HTMLSelectElement): string {
  return JSON.stringify([...control.options].map(option => [
    option.value, option.disabled, option.parentElement?.matches('optgroup[disabled]') ?? false,
  ]));
}

/** One explicit Results form and distinct visible row SELECTs only. The native
 * shared rfsummary INPUT is not a row mutation capability. */
export function captureSummaryTargets(doc: Document): SummaryTargets {
  const forms = doc.querySelectorAll<HTMLFormElement>('form#returnfields_form');
  const containers = doc.querySelectorAll<HTMLElement>('#returnfields_splits');
  if (forms.length !== 1 || containers.length !== 1) {
    return { ok: false, reason: forms.length > 1 || containers.length > 1 ? 'ambiguous' : 'unsupported' };
  }
  const owner = forms[0], container = containers[0];
  if (doc.getElementById(owner.id) !== owner || !owner.contains(container) || !isSummaryControlAvailable(container)) {
    return { ok: false, reason: 'unsupported' };
  }
  if ([...container.querySelectorAll<HTMLInputElement>(CUSTOM_SUMMARY_SELECTOR)]
    .some(control => control.form === owner && isSummaryControlAvailable(control))) {
    return { ok: false, reason: 'unsupported' };
  }
  const controls: SummaryControlSnapshot[] = [];
  for (const control of container.querySelectorAll<HTMLSelectElement>(SUMMARY_SELECTOR)) {
    // Check both the browser's association and the explicit attribute. Some
    // DOM implementations cache the ancestor association after form= changes.
    const formAttribute = control.getAttribute('form');
    if (control.form !== owner || (formAttribute !== null && formAttribute !== owner.id)
      || control.multiple || !isSummaryControlAvailable(control)) continue;
    const row = control.closest('tr, [role="row"]');
    if (!row || !container.contains(row)) continue;
    controls.push({
      control, row, cell: control.closest('td, [role="gridcell"], [role="cell"]'),
      id: control.id, name: control.name, formAttribute,
      rowIdentity: `${row.id}\u0000${row.getAttribute('data-row-index') ?? ''}`,
      value: control.value, options: summaryOptions(control),
    });
  }
  if (!controls.length) return { ok: false, reason: 'empty' };
  const rows = new Set<Element>(), ids = new Set<string>(), names = new Set<string>();
  for (const item of controls) {
    if (rows.has(item.row) || (item.id && ids.has(item.id)) || (item.name && names.has(item.name))) {
      return { ok: false, reason: 'ambiguous' };
    }
    rows.add(item.row);
    if (item.id) ids.add(item.id);
    if (item.name) names.add(item.name);
  }
  return { ok: true, owner, container, controls };
}

export function summaryTargetsAreCurrent(doc: Document, snapshot: SummaryTargetSnapshot): boolean {
  const current = captureSummaryTargets(doc);
  return current.ok && current.owner === snapshot.owner && current.container === snapshot.container
    && current.controls.length === snapshot.controls.length && current.controls.every((item, index) => {
      const expected = snapshot.controls[index];
      return item.control === expected.control && item.row === expected.row && item.cell === expected.cell
        && item.id === expected.id && item.name === expected.name && item.formAttribute === expected.formAttribute
        && item.rowIdentity === expected.rowIdentity
        && item.value === expected.value && item.options === expected.options;
    });
}

export function summaryTargetsSupportValue(snapshot: SummaryTargetSnapshot, value: string): boolean {
  return snapshot.controls.every(({ control }) => [...control.options].some(option =>
    option.value === value && !option.disabled && !option.parentElement?.matches('optgroup[disabled]')));
}
