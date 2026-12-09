import { createSvgIcon } from '../../core/icons/svg-icon';

export interface SublistPaginationOption {
  value: string;
  label: string;
  isAll: boolean;
  isTwentyFive: boolean;
  /** An explicit displayed page-size choice, never a native range value. */
  isPageSize: boolean;
  pageNumber?: number;
  count?: number;
}

export interface SublistPaginationInfo {
  select: HTMLSelectElement;
  hasAllOption: boolean;
  allOptionValue?: string;
  has25Option: boolean;
  twentyFiveOptionValue?: string;
  currentValue: string;
  currentLabel: string;
  currentIndex: number;
  isCurrentlyAll: boolean;
  totalCount?: number;
  /** Explicit overall row total, never a page count or range endpoint. */
  evidencedTotalCount?: number;
  /** Explicit displayed page-size choices; native ranges are deliberately excluded. */
  pageSizeOptions: SublistPaginationOption[];
  options: SublistPaginationOption[];
}

export type NativePaginationCapabilityKind =
  | 'native-page-size-and-all'
  | 'native-page-size'
  | 'native-all'
  | 'range-navigation'
  | 'unsupported-input'
  | 'unknown';

export interface NativePaginationCapability {
  kind: NativePaginationCapabilityKind;
  element: HTMLElement;
}

export const SUBLIST_PAGINATION_PILL_ATTR = 'data-nsp-sublist-pagination-pill';
export const SUBLIST_AUTO_EXPANDED_ATTR = 'data-nsp-sublist-auto-expanded';
const paginationControlOwners = new WeakMap<HTMLElement, HTMLSelectElement>();
const currentPaginationPills = new WeakMap<HTMLSelectElement, HTMLElement>();
const revokedPaginationPills = new WeakSet<HTMLElement>();
const paginationPillOptionSnapshots = new WeakMap<HTMLElement, readonly NativeOptionSnapshot[]>();

/**
 * Universal range regex matching:
 * - "1 to 25 of 37"
 * - "1 - 25 of 142"
 * - "1 à 25 sur 80"
 * - "26 to 37 of 37"
 * - "76 - 120"
 * - "1..25"
 * - "1 to 25 (37)"
 * - "Lines 1 to 25 of 37"
 */
export const RANGE_PATTERN =
  /(?:^|\b)(?:lines?\s*)?(\d+)\s*(?:[-–—]|to|à|\.\.)\s*(\d+)(?:\s*(?:of|sur|\/)\s*([0-9,]+)|\s*\(([0-9,]+)\))?/i;

const SUBLIST_CONTAINER_SELECTORS = [
  'table[id$="machine"]',
  'table[id$="_splits"]',
  'table.uir-machine-table',
  'table.uir-list-table',
  '.uir-machine-table-container',
  '[data-ns-sublist-id]',
  '[data-sublist-id]',
  '.uir-list-pagesize',
  '.listpagelinks',
  'tr.uir-list-footer',
  'div[id$="_tab"]',
  'div[id$="_layer"]',
  'div[id*="systemnote"]',
  'div[id*="systeminfo"]',
].join(', ');

function hasNativeTag(element: HTMLElement, tagName: string): boolean {
  return element.tagName.toUpperCase() === tagName;
}

function isNativeInput(element: HTMLElement): element is HTMLInputElement {
  return hasNativeTag(element, 'INPUT');
}

export function isPaginatedSelect(element: HTMLElement): element is HTMLSelectElement {
  if (!hasNativeTag(element, 'SELECT')) return false;
  const select = element as HTMLSelectElement;
  if (select.closest(`[${SUBLIST_PAGINATION_PILL_ATTR}="1"], [data-nsp-injected]`)) return false;

  const id = (select.id || '').toLowerCase();
  const name = (select.name || '').toLowerCase();

  // 1. Explicit NetSuite pagination name/id patterns
  const namedPager = (
    /range$/i.test(name) ||
    /range$/i.test(id) ||
    /_pager$/i.test(name) ||
    /_pager$/i.test(id) ||
    /pager$/i.test(name) ||
    /pager$/i.test(id) ||
    /scriptnote/i.test(name) ||
    /scriptnote/i.test(id) ||
    /systemnote/i.test(name) ||
    /systemnote/i.test(id) ||
    /sysinfo/i.test(name) ||
    /sysinfo/i.test(id) ||
    /pagesize/i.test(name) ||
    /pagesize/i.test(id)
  );

  // Generic All/Tous business filters are not pagination. Unnamed controls
  // need both a native pagination container and explicit range evidence.
  if (!namedPager && !select.closest(SUBLIST_CONTAINER_SELECTORS)) return false;
  const options = Array.from(select.options);
  if (options.length >= 1) {
    const hasRangeOption = options.some((opt) => {
      const text = opt.textContent?.trim() ?? '';
      return RANGE_PATTERN.test(text) || /^page\s+\d+\s+(?:of|sur)\s+\d+/i.test(text);
    });

    if (hasRangeOption) {
      return true;
    }
    // Known page-size controls may offer just numeric sizes and All, without
    // totals. They remain manual-only until a count is evidenced.
    if (namedPager && options.length > 1 && options.every((opt) =>
      /^(?:25|50|100|all|tous)(?:\s*\([0-9,]+\))?$/i.test(opt.textContent?.trim() ?? ''))) return true;
  }

  return false;
}

export function extractTotalLines(text: string): number | undefined {
  const range = text.match(RANGE_PATTERN);
  const explicit = range?.[3] ?? range?.[4]
    ?? text.match(/^(?:all|tous)\s*\(([0-9,]+)\)\s*$/i)?.[1];
  if (explicit) {
    const parsed = Number(explicit.replace(/,/g, ''));
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  return undefined;
}

function isExplicitPageSizeLabel(text: string): boolean {
  return /^(?:25|50|100)$/i.test(text.trim());
}

function isExplicitAllOption(option: HTMLOptionElement): boolean {
  return /^(?:all|tous)\b/i.test(option.textContent?.trim() ?? '');
}

/**
 * Reports only capabilities demonstrated by an associated native control.
 * INPUT dropdowns are recognized as a distinct unsupported case: this module
 * never guesses their menu protocol or substitutes a SELECT/SDK transport.
 */
export function classifyNativePaginationCapability(element: HTMLElement): NativePaginationCapability {
  if (isNativeInput(element)) {
    const id = `${element.id} ${element.name}`.toLowerCase();
    const associated = /(?:range|pager|pagesize)/.test(id)
      && Boolean(element.closest(SUBLIST_CONTAINER_SELECTORS));
    return { kind: associated ? 'unsupported-input' : 'unknown', element };
  }

  if (!isPaginatedSelect(element)) return { kind: 'unknown', element };
  const options = Array.from(element.options);
  const hasAll = options.some(isExplicitAllOption);
  const hasPageSize = options.some((option) => isExplicitPageSizeLabel(option.textContent ?? ''));
  const hasRanges = options.some((option) => RANGE_PATTERN.test(option.textContent?.trim() ?? ''));
  const kind: NativePaginationCapabilityKind = hasAll && hasPageSize
    ? 'native-page-size-and-all'
    : hasAll
      ? 'native-all'
      : hasPageSize
        ? 'native-page-size'
        : hasRanges
          ? 'range-navigation'
          : 'unknown';
  return { kind, element };
}

export function extractPaginationInfo(select: HTMLSelectElement): SublistPaginationInfo {
  const rawOptions = Array.from(select.options);
  let totalCount: number | undefined;
  let evidencedTotalCount: number | undefined;
  let hasAllOption = false;
  let allOptionValue: string | undefined;
  let has25Option = false;
  let twentyFiveOptionValue: string | undefined;

  const parsedOptions: SublistPaginationOption[] = rawOptions.map((opt, index) => {
    const text = (opt.textContent ?? '').trim();
    const val = opt.value;
    const isAll = isExplicitAllOption(opt);
    const isTwentyFive =
      /^\s*1\s*(?:[-–—]|to|à|\.\.)\s*25\b/i.test(text) ||
      isExplicitPageSizeLabel(text) && text.trim() === '25';
    const isPageSize = isExplicitPageSizeLabel(text);

    const count = extractTotalLines(text);
    const range = text.match(RANGE_PATTERN);
    const explicit = range?.[3] ?? range?.[4]
      ?? text.match(/^(?:all|tous)\s*\(([0-9,]+)\)\s*$/i)?.[1];
    if (explicit) {
      const total = Number(explicit.replace(/,/g, ''));
      if (Number.isSafeInteger(total) && total > 0) {
        evidencedTotalCount = Math.max(evidencedTotalCount ?? 0, total);
      }
    }
    if (count !== undefined && (totalCount === undefined || count > totalCount)) {
      totalCount = count;
    }

    if (isAll) {
      hasAllOption = true;
      allOptionValue = val;
    }
    if (isTwentyFive) {
      has25Option = true;
      twentyFiveOptionValue = val;
    }

    return {
      value: val,
      label: text,
      isAll,
      isTwentyFive,
      isPageSize,
      pageNumber: index + 1,
      count,
    };
  });

  const selectedIndex = select.selectedIndex >= 0 ? select.selectedIndex : 0;
  const selectedOpt = select.selectedOptions[0] ?? rawOptions[selectedIndex] ?? rawOptions[0];
  const currentValue = select.value || (selectedOpt?.value ?? '');
  const currentLabel = (selectedOpt?.textContent ?? '').trim();
  const isCurrentlyAll = Boolean(selectedOpt && isExplicitAllOption(selectedOpt));

  return {
    select,
    hasAllOption,
    allOptionValue,
    has25Option,
    twentyFiveOptionValue,
    currentValue,
    currentLabel,
    currentIndex: selectedIndex,
    isCurrentlyAll,
    totalCount,
    evidencedTotalCount,
    pageSizeOptions: parsedOptions.filter((option) => option.isPageSize),
    options: parsedOptions,
  };
}

export function selectSublistPageSize(
  select: HTMLSelectElement,
  target: 'all' | '25' | '50' | '100' | string,
): boolean {
  if (!select.isConnected || select.disabled || !isPaginatedSelect(select)) return false;
  const targetOption = findNativePageSizeOption(select, target);

  if (!targetOption) return false;
  if (select.value === targetOption.value) return false;

  select.value = targetOption.value;
  select.dispatchEvent(new Event('input', { bubbles: true }));
  select.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

function findNativePageSizeOption(
  select: HTMLSelectElement,
  target: 'all' | '25' | '50' | '100' | string,
): HTMLOptionElement | undefined {
  const options = Array.from(select.options);
  if (target === 'all') return options.find(isExplicitAllOption);
  if (target === '25') {
    return options.find(
      (opt) => isExplicitPageSizeLabel(opt.textContent ?? '') && opt.textContent?.trim() === '25',
    )
      // Range navigation remains supported, but only through the displayed first range.
      ?? options.find((opt) => /^\s*1\s*(?:[-–—]|to|à|\.\.)\s*25\b/i.test(opt.textContent?.trim() ?? ''));
  }
  if (target === '50' || target === '100') {
    return options.find((opt) => isExplicitPageSizeLabel(opt.textContent ?? '') && opt.textContent?.trim() === target);
  }
  return options.find((opt) => opt.value === target || opt.textContent?.trim() === target);
}

function ownsCurrentNativeSelect(pill: HTMLElement, select: HTMLSelectElement): boolean {
  return pill.isConnected
    && select.isConnected
    && !select.disabled
    && pill.ownerDocument === select.ownerDocument
    && paginationControlOwners.get(pill) === select
    && currentPaginationPills.get(select) === pill
    && resolvePaginationMountTarget(select).previousElementSibling === pill
    && isPaginatedSelect(select);
}

interface NativeOptionTarget {
  index: number;
  option: HTMLOptionElement;
  label: string;
  value: string;
}

interface NativeOptionSnapshot {
  index: number;
  option: HTMLOptionElement;
  label: string;
  value: string;
}

function captureNativeOptionTarget(
  select: HTMLSelectElement,
  index: number,
): NativeOptionTarget | undefined {
  const option = select.options[index];
  if (!option) return undefined;
  return { index, option, label: (option.textContent ?? '').trim(), value: option.value };
}

function captureNativeOptionSnapshots(select: HTMLSelectElement): readonly NativeOptionSnapshot[] {
  return Array.from(select.options, (option, index) => ({
    index,
    option,
    label: (option.textContent ?? '').trim(),
    value: option.value,
  }));
}

function matchesNativeOptionSnapshots(pill: HTMLElement, select: HTMLSelectElement): boolean {
  const snapshots = paginationPillOptionSnapshots.get(pill);
  return snapshots !== undefined
    && snapshots.length === select.options.length
    && snapshots.every((snapshot) => {
      const option = select.options[snapshot.index];
      return option === snapshot.option
        && (option.textContent ?? '').trim() === snapshot.label
        && option.value === snapshot.value;
    });
}

function revokePaginationPill(pill: HTMLElement): void {
  const select = paginationControlOwners.get(pill);
  if (select && currentPaginationPills.get(select) === pill) {
    currentPaginationPills.delete(select);
  }
  paginationControlOwners.delete(pill);
  paginationPillOptionSnapshots.delete(pill);
  revokedPaginationPills.add(pill);
}

function activatePaginationPill(pill: HTMLElement, select: HTMLSelectElement): boolean {
  if (revokedPaginationPills.has(pill)) return false;
  paginationControlOwners.set(pill, select);
  currentPaginationPills.set(select, pill);
  return true;
}

function selectOwnedNativeOption(
  pill: HTMLElement,
  select: HTMLSelectElement,
  target: NativeOptionTarget,
): boolean {
  if (!ownsCurrentNativeSelect(pill, select)) return false;
  const targetOption = select.options[target.index];
  if (targetOption !== target.option
    || targetOption.disabled
    || (targetOption.textContent ?? '').trim() !== target.label
    || targetOption.value !== target.value) return false;
  if (select.selectedIndex === target.index) return false;

  select.selectedIndex = target.index;
  select.dispatchEvent(new Event('input', { bubbles: true }));
  select.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

export interface AdHocPillOptions {
  onOpenWorkbench?: () => void;
  uiMode?: string;
  labels?: {
    showAll?: string;
    show25?: string;
    openWorkbench?: string;
    prevPage?: string;
    nextPage?: string;
  };
}

export function createAdHocPaginationPill(
  select: HTMLSelectElement,
  info: SublistPaginationInfo,
  options: AdHocPillOptions = {},
): HTMLElement {
  const doc = select.ownerDocument;
  const container = doc.createElement('span');
  container.setAttribute(SUBLIST_PAGINATION_PILL_ATTR, '1');
  container.setAttribute('data-nsp-injected', 'true');
  paginationPillOptionSnapshots.set(container, captureNativeOptionSnapshots(select));
  const sig = JSON.stringify([info.currentValue, info.currentIndex, info.totalCount,
    info.options.map(({ value, label }) => [value, label]), options.labels]);
  container.setAttribute('data-nsp-pill-sig', sig);

  container.style.display = 'inline-flex';
  container.style.alignItems = 'center';
  container.style.gap = '4px';
  container.style.marginRight = '6px';
  container.style.marginLeft = '4px';
  container.style.verticalAlign = 'middle';
  container.style.fontFamily =
    'var(--oj-sp-font-family, "Oracle Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif)';
  container.style.fontSize = '11px';

  const labels = options.labels ?? {};
  const showAllText = labels.showAll ?? 'Show all';
  const show25Text = labels.show25 ?? 'Show 25';
  const workbenchText = labels.openWorkbench ?? 'Inspect';

  const buttonStyle = (active: boolean) => `
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    padding: 0 7px;
    border: 1px solid ${active ? '#0572ce' : '#d8d6d2'};
    border-radius: 4px;
    background: ${active ? '#ebf3fb' : 'var(--oj-sp-color-bg-neutral-subtle, #f5f4f2)'};
    color: ${active ? '#024b89' : 'var(--oj-sp-color-text-primary, #161514)'};
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    user-select: none;
    transition: background-color 0.15s ease, border-color 0.15s ease;
  `;

  if (info.hasAllOption) {
    if (!info.isCurrentlyAll) {
      const allTarget = captureNativeOptionTarget(
        select,
        Array.from(select.options).findIndex(isExplicitAllOption),
      );
      const allBtn = doc.createElement('button');
      allBtn.type = 'button';
      allBtn.style.cssText = buttonStyle(false);
      allBtn.setAttribute('title', `${showAllText}${info.totalCount ? ` (${info.totalCount})` : ''}`);
      allBtn.setAttribute('aria-label', `${showAllText}${info.totalCount ? ` (${info.totalCount})` : ''}`);
      allBtn.append(createSvgIcon(doc, 'unfold', { size: 13 }));
      allBtn.append(doc.createTextNode(` ${showAllText}`));
      if (info.totalCount) {
        const countSpan = doc.createElement('span');
        countSpan.style.opacity = '0.75';
        countSpan.textContent = ` (${info.totalCount})`;
        allBtn.append(countSpan);
      }
      allBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (allTarget) selectOwnedNativeOption(container, select, allTarget);
      });
      container.append(allBtn);
    } else {
      const twentyFiveOption = findNativePageSizeOption(select, '25');
      const twentyFiveTarget = twentyFiveOption
        ? captureNativeOptionTarget(select, Array.from(select.options).indexOf(twentyFiveOption))
        : undefined;
      const revertBtn = doc.createElement('button');
      revertBtn.type = 'button';
      revertBtn.style.cssText = buttonStyle(true);
      revertBtn.setAttribute('title', show25Text);
      revertBtn.setAttribute('aria-label', show25Text);
      revertBtn.append(createSvgIcon(doc, 'fold', { size: 13 }));
      revertBtn.append(doc.createTextNode(` ${show25Text}`));
      revertBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (twentyFiveTarget) selectOwnedNativeOption(container, select, twentyFiveTarget);
      });
      if (info.has25Option) {
        container.append(revertBtn);
      }
    }
  } else {
    // Sublist does not have native All option (e.g. System Notes, Saved Searches)
    const hasOnlyPageSizeChoices = info.options.length > 0
      && info.pageSizeOptions.length === info.options.length;
    if (hasOnlyPageSizeChoices) {
      info.options.forEach((opt, idx) => {
        const target = captureNativeOptionTarget(select, idx);
        if (!target) return;
        const isCurrent = idx === info.currentIndex;
        const sizeBtn = doc.createElement('button');
        sizeBtn.type = 'button';
        sizeBtn.style.cssText = buttonStyle(isCurrent);
        sizeBtn.style.padding = '0 6px';
        sizeBtn.textContent = opt.label;
        sizeBtn.setAttribute('title', opt.label);
        sizeBtn.setAttribute('aria-label', opt.label);
        sizeBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          selectOwnedNativeOption(container, select, target);
        });
        container.append(sizeBtn);
      });
    } else if (info.options.length > 1) {
      // Prev button
      const prevBtn = doc.createElement('button');
      prevBtn.type = 'button';
      prevBtn.style.cssText = buttonStyle(false);
      prevBtn.style.padding = '0 5px';
      prevBtn.disabled = info.currentIndex <= 0;
      prevBtn.style.opacity = info.currentIndex <= 0 ? '0.5' : '1';
      prevBtn.setAttribute('title', labels.prevPage ?? 'Previous page');
      prevBtn.setAttribute('aria-label', labels.prevPage ?? 'Previous page');
      prevBtn.append(createSvgIcon(doc, 'chevron-left', { size: 12 }));
      const previousTarget = captureNativeOptionTarget(select, info.currentIndex - 1);
      prevBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (previousTarget) selectOwnedNativeOption(container, select, previousTarget);
      });

      container.append(prevBtn);

      // Compact page number jumpers for up to 5 pages
      if (info.options.length <= 5) {
        info.options.forEach((opt, idx) => {
          const isCurrent = idx === info.currentIndex;
          const pageBtn = doc.createElement('button');
          pageBtn.type = 'button';
          pageBtn.style.cssText = buttonStyle(isCurrent);
          pageBtn.style.padding = '0 6px';
          pageBtn.textContent = String(idx + 1);
          pageBtn.setAttribute('title', opt.label);
          pageBtn.setAttribute('aria-label', opt.label);
          const target = captureNativeOptionTarget(select, idx);
          pageBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (target) selectOwnedNativeOption(container, select, target);
          });
          container.append(pageBtn);
        });
      } else {
        const pageIndicator = doc.createElement('span');
        pageIndicator.style.fontSize = '10px';
        pageIndicator.style.fontWeight = '600';
        pageIndicator.style.opacity = '0.8';
        pageIndicator.style.padding = '0 2px';
        pageIndicator.textContent = `${info.currentIndex + 1}/${info.options.length}`;
        container.append(pageIndicator);
      }

      // Next button
      const nextBtn = doc.createElement('button');
      nextBtn.type = 'button';
      nextBtn.style.cssText = buttonStyle(false);
      nextBtn.style.padding = '0 5px';
      nextBtn.disabled = info.currentIndex >= info.options.length - 1;
      nextBtn.style.opacity = info.currentIndex >= info.options.length - 1 ? '0.5' : '1';
      nextBtn.setAttribute('title', labels.nextPage ?? 'Next page');
      nextBtn.setAttribute('aria-label', labels.nextPage ?? 'Next page');
      nextBtn.append(createSvgIcon(doc, 'chevron-right', { size: 12 }));
      const nextTarget = captureNativeOptionTarget(select, info.currentIndex + 1);
      nextBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (nextTarget) selectOwnedNativeOption(container, select, nextTarget);
      });

      container.append(nextBtn);
    }

    if (options.onOpenWorkbench) {
      const wbBtn = doc.createElement('button');
      wbBtn.type = 'button';
      wbBtn.style.cssText = buttonStyle(false);
      const countSuffix = info.totalCount ? ` (${info.totalCount})` : '';
      wbBtn.setAttribute('title', `${workbenchText} (Sublist Workbench)${countSuffix}`);
      wbBtn.setAttribute('aria-label', `${workbenchText} (Sublist Workbench)${countSuffix}`);
      wbBtn.append(createSvgIcon(doc, 'table', { size: 13 }));
      wbBtn.append(doc.createTextNode(` ${workbenchText}${countSuffix}`));
      wbBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        options.onOpenWorkbench?.();
      });
      container.append(wbBtn);
    }
  }

  return container;
}

export function resolvePaginationMountTarget(element: HTMLElement): HTMLElement {
  // If the select is inside a NetSuite field wrapper (e.g. #systemnotesrange_fs, .nldropdown, .uir-field)
  // or a list pagesize wrapper, we mount the pill BEFORE that wrapper so it sits cleanly outside the dropdown widget.
  const wrapper = element.closest<HTMLElement>(
    'span[id$="_fs"], div[id$="_fs"], td[id$="_fs"], .nldropdown, .uir-field, .uir-select-input',
  );
  if (wrapper && wrapper !== element && wrapper.parentElement) {
    return wrapper;
  }
  return element;
}

export function mountAdHocPaginationPill(select: HTMLSelectElement, pill: HTMLElement): void {
  if (revokedPaginationPills.has(pill)) {
    pill.remove();
    return;
  }
  const mountTarget = resolvePaginationMountTarget(select);

  // Check if previous element of mountTarget is already our pill
  const prev = mountTarget.previousElementSibling as HTMLElement | null;
  if (prev && prev.getAttribute(SUBLIST_PAGINATION_PILL_ATTR) === '1') {
    if (prev === pill) {
      activatePaginationPill(pill, select);
      return;
    }
    const prevSig = prev.getAttribute('data-nsp-pill-sig');
    const newSig = pill.getAttribute('data-nsp-pill-sig');
    if (paginationControlOwners.get(prev) === select
      && currentPaginationPills.get(select) === prev
      && matchesNativeOptionSnapshots(prev, select)
      && prevSig && newSig && prevSig === newSig) {
      revokePaginationPill(pill);
      return;
    }
    revokePaginationPill(prev);
    prev.replaceWith(pill);
    activatePaginationPill(pill, select);
    return;
  }

  // Check if next element was an old pill (from older version)
  const next = mountTarget.nextElementSibling as HTMLElement | null;
  if (next && next.getAttribute(SUBLIST_PAGINATION_PILL_ATTR) === '1'
    && paginationControlOwners.get(next) === select) {
    revokePaginationPill(next);
    next.remove();
  }

  // Also clean up any pill trapped inside the field wrapper
  if (mountTarget !== select) {
    const internalPill = mountTarget.querySelector(`[${SUBLIST_PAGINATION_PILL_ATTR}="1"]`);
    if (internalPill && internalPill !== pill) {
      revokePaginationPill(internalPill as HTMLElement);
      internalPill.remove();
    }
  }

  // Mount BEFORE mountTarget so it sits cleanly on the left of right-aligned pagination controls
  mountTarget.insertAdjacentElement('beforebegin', pill);
  activatePaginationPill(pill, select);
}

export function cleanupSublistPagination(root: ParentNode): void {
  for (const pill of Array.from(root.querySelectorAll(`[${SUBLIST_PAGINATION_PILL_ATTR}="1"]`))) {
    revokePaginationPill(pill as HTMLElement);
    pill.remove();
  }
  for (const el of Array.from(root.querySelectorAll(`[${SUBLIST_AUTO_EXPANDED_ATTR}]`))) {
    el.removeAttribute(SUBLIST_AUTO_EXPANDED_ATTR);
  }
}

export function mutationMayAffectSublistPagination(record: MutationRecord): boolean {
  const target = record.target.nodeType === Node.ELEMENT_NODE
    ? (record.target as Element)
    : record.target.parentElement;

  if (target?.closest(`[${SUBLIST_PAGINATION_PILL_ATTR}="1"], [data-nsp-injected]`)) {
    return false;
  }

  // 1. Direct mutation on or inside any select, option, or pagination container
  if (
    target?.matches('select, option, .uir-list-pagesize, .listpagelinks, [id*="range"], [id*="pager"]') ||
    target?.closest('select, .uir-list-pagesize, .listpagelinks, [id*="range"], [id*="pager"]')
  ) {
    return true;
  }

  // 2. Handle attribute mutations on tabs or containers (e.g. style="display:block" or class changes on subtab)
  if (record.type === 'attributes') {
    return Boolean(
      target?.matches('select, [role="tab"], .uir-tab, .uir-subtab, [id*="tab"], [id*="layer"], [id*="notes"], [id*="splits"]') ||
      target?.closest(SUBLIST_CONTAINER_SELECTORS)
    );
  }

  const changedNodes = [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)];
  if (
    changedNodes.length > 0 &&
    changedNodes.every(
      (n) =>
        n instanceof Element &&
        (n.matches(`[${SUBLIST_PAGINATION_PILL_ATTR}="1"], [data-nsp-injected]`) ||
          n.closest(`[${SUBLIST_PAGINATION_PILL_ATTR}="1"], [data-nsp-injected]`)),
    )
  ) {
    return false;
  }

  return (
    Boolean(target?.closest(SUBLIST_CONTAINER_SELECTORS)) ||
    changedNodes.some((node) => {
      if (!(node instanceof Element)) return false;
      return (
        node.matches(SUBLIST_CONTAINER_SELECTORS) ||
        node.matches('select, option, table, [id*="splits"], [id*="div"], [id*="tab"], [id*="layer"], [id*="range"]') ||
        node.querySelector(SUBLIST_CONTAINER_SELECTORS) !== null ||
        node.querySelector('select, option, table') !== null
      );
    })
  );
}
