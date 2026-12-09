import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';

let activeDocument: Document | null = null;
let lastAnchorCheckbox: HTMLInputElement | null = null;
let isProcessingRange = false;
let clickListener: ((event: MouseEvent) => void) | null = null;

export function resolveCheckboxFromTarget(target: EventTarget | null): HTMLInputElement | null {
  if (!target || !(target instanceof Element)) return null;
  if (target instanceof HTMLInputElement && target.type === 'checkbox') {
    return target;
  }
  const checkboxWrapper = target.closest('.checkboximage, .uir-checkbox');
  if (checkboxWrapper) {
    const candidate = checkboxWrapper.previousElementSibling || checkboxWrapper.querySelector('input[type="checkbox"]');
    if (candidate instanceof HTMLInputElement && candidate.type === 'checkbox') {
      return candidate;
    }
  }
  return null;
}

export function getColumnCheckboxes(checkbox: HTMLInputElement): HTMLInputElement[] {
  const cell = checkbox.closest('td, th');
  const table = cell?.closest('table');
  if (!cell || !table) return [];

  const cellIndex = (cell as HTMLTableCellElement).cellIndex;
  const rows = Array.from(table.querySelectorAll('tr'));
  const columnCheckboxes: HTMLInputElement[] = [];

  for (const row of rows) {
    const targetCell = row.cells?.[cellIndex];
    if (targetCell) {
      const input = targetCell.querySelector<HTMLInputElement>('input[type="checkbox"]');
      if (input && !input.disabled) {
        columnCheckboxes.push(input);
      }
    }
  }
  return columnCheckboxes;
}

export function fillCheckboxRange(
  columnCheckboxes: readonly HTMLInputElement[],
  anchor: HTMLInputElement,
  target: HTMLInputElement,
): number {
  const anchorIndex = columnCheckboxes.indexOf(anchor);
  const targetIndex = columnCheckboxes.indexOf(target);
  if (anchorIndex === -1 || targetIndex === -1) return 0;

  const startIndex = Math.min(anchorIndex, targetIndex);
  const endIndex = Math.max(anchorIndex, targetIndex);
  const shouldBeChecked = target.checked;
  let affectedCount = 0;

  isProcessingRange = true;
  try {
    for (let index = startIndex; index <= endIndex; index += 1) {
      const current = columnCheckboxes[index];
      if (current && !current.disabled && current.checked !== shouldBeChecked) {
        current.checked = shouldBeChecked;
        current.dispatchEvent(new Event('change', { bubbles: true }));
        affectedCount += 1;
      }
    }
  } finally {
    isProcessingRange = false;
  }

  return affectedCount;
}

function handleDocumentClick(event: MouseEvent): void {
  if (isProcessingRange) return;

  const checkbox = resolveCheckboxFromTarget(event.target);
  if (!checkbox) return;

  if (event.shiftKey && lastAnchorCheckbox && lastAnchorCheckbox !== checkbox) {
    const columnCheckboxes = getColumnCheckboxes(checkbox);
    if (columnCheckboxes.includes(lastAnchorCheckbox)) {
      fillCheckboxRange(columnCheckboxes, lastAnchorCheckbox, checkbox);
    }
  }

  lastAnchorCheckbox = checkbox;
}

export function enableSublistShiftRangeSelect(context?: FeatureContext): void {
  cleanupSublistShiftRangeSelect();
  const targetDocument = context?.uiAdapter?.contentDocument ?? document;
  activeDocument = targetDocument;

  clickListener = (event: MouseEvent) => handleDocumentClick(event);
  targetDocument.addEventListener('click', clickListener, true);

  context?.reportState?.('running');
}

export function cleanupSublistShiftRangeSelect(): void {
  if (activeDocument && clickListener) {
    activeDocument.removeEventListener('click', clickListener, true);
  }
  clickListener = null;
  activeDocument = null;
  lastAnchorCheckbox = null;
  isProcessingRange = false;
}

const entry: FeatureEntry = {
  onEnable(context) {
    enableSublistShiftRangeSelect(context);
  },
  onPageLoad(context) {
    enableSublistShiftRangeSelect(context);
  },
  onDisable() {
    cleanupSublistShiftRangeSelect();
  },
};

export default entry;
