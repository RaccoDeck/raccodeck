import { takeArrayLike as boundedElements } from '../utils/arrays';
import { normalizeTextLimited } from '../utils/text';
import { resolveNetSuiteUiAdapter } from './ui-adapter';

/**
 * Read-only option snapshots shared by inspection/export consumers.
 * No listeners, caches, native mutations or feature UI belong to this boundary.
 * Source precedence and legacy visibility/URL policies are preserved: callers
 * qualify their own target; this is not a permission or completeness guarantee.
 */
export interface FieldOptionItem {
  disabled: boolean;
  depth?: number;
  index: number;
  selected: boolean;
  source: 'native-select' | 'netsuite-multiselect-data' | 'netsuite-multiselect-dom';
  text: string;
  value: string;
}

export interface FieldOptionGroup {
  fieldId: string;
  kind: 'select' | 'multiselect';
  label: string;
  optionCount: number;
  options: FieldOptionItem[];
  selectedCount: number;
}

export interface FieldOptionInspection {
  fields: FieldOptionGroup[];
  url: string;
}

export const FIELD_OPTION_FIELD_LIMIT = 500;
export const FIELD_OPTION_PER_FIELD_LIMIT = 2_000;
export const FIELD_OPTION_SERIALIZED_LENGTH_LIMIT = 1_000_000;
export const FIELD_OPTION_VALUE_LENGTH_LIMIT = 2_000;

export interface NetSuiteMultiOption {
  text?: unknown;
  value?: unknown;
}

export const cleanFieldOptionText = (value: string | null | undefined): string => normalizeTextLimited(value, FIELD_OPTION_VALUE_LENGTH_LIMIT);

function inferOptionDepth(value: string | null | undefined): number | undefined {
  const raw = value ?? '';
  const leadingWhitespace = raw.match(/^[\s\u00a0]+/)?.[0]?.length ?? 0;
  const leadingMarkers = raw.match(/^\s*[-–—>]+/)?.[0]?.trim().length ?? 0;
  const depth = Math.max(Math.floor(leadingWhitespace / 2), leadingMarkers);
  return depth > 0 ? depth : undefined;
}

function cleanLabel(value: string | null | undefined, fallback: string): string {
  return cleanFieldOptionText(value).replace(/\s*\*+\s*$/, '') || fallback;
}

function fieldIdFromElement(element: HTMLElement): string | undefined {
  const raw =
    element.getAttribute('data-name') ??
    element.getAttribute('name') ??
    element.getAttribute('id') ??
    element.getAttribute('nlmultidropdown') ??
    element.getAttribute('data-automation-id') ??
    element.getAttribute('data-testid');
  return raw?.replace(/^hddn_/i, '').replace(/_\d+$/i, '').toLowerCase();
}

function labelForElement(element: HTMLElement, labels: Map<string, string>, fieldId: string): string {
  const wrapper = element.closest<HTMLElement>(
    '.uir-field-wrapper, [data-nsps-type="field"], .oj-form-layout, .oj-form-control-container, [data-automation-id], [data-testid]',
  );
  const wrapperLabel =
    wrapper?.getAttribute('data-nsps-label') ??
    wrapper?.querySelector<HTMLElement>(
      '[data-nsps-type="label"], .uir-label-span, label, [id$="_fs_lbl"], oj-label, .oj-label, [data-automation-id*="label"], [data-testid*="label"]',
    )?.textContent;
  return cleanLabel(wrapperLabel ?? labels.get(fieldId), fieldId);
}

function isHiddenNativeSelect(select: HTMLSelectElement): boolean {
  return select.hidden || select.style.display === 'none' || select.closest('.ns-multi-dropdown') !== null;
}

export function parseFieldOptionJsonArray(value: string | null): unknown[] {
  if (!value || value.length > FIELD_OPTION_SERIALIZED_LENGTH_LIMIT) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function collectLabelMap(root: ParentNode): Map<string, string> {
  return new Map(resolveNetSuiteUiAdapter(root).collectFields(FIELD_OPTION_FIELD_LIMIT).map((field) => [field.id, cleanLabel(field.label, field.id)]));
}

function collectNetSuiteMultiselectData(
  root: ParentNode,
  labels: Map<string, string>,
  seen: Set<string>,
): FieldOptionGroup[] {
  const groups: FieldOptionGroup[] = [];
  for (const source of boundedElements(root.querySelectorAll<HTMLElement>('.ns-multi-dropdown[data-name][data-options]'), FIELD_OPTION_FIELD_LIMIT)) {
    const fieldId = fieldIdFromElement(source);
    if (!fieldId || seen.has(fieldId)) continue;
    const options = parseFieldOptionJsonArray(source.getAttribute('data-options')) as NetSuiteMultiOption[];
    if (options.length === 0) continue;
    const selected = new Set(parseFieldOptionJsonArray(source.getAttribute('data-selected')).map((value) => Number(value)));
    const items = options.slice(0, FIELD_OPTION_PER_FIELD_LIMIT).map((option, index) => ({
      disabled: false,
      depth: inferOptionDepth(String(option.text ?? option.value ?? '')),
      index,
      selected: selected.has(index),
      source: 'netsuite-multiselect-data' as const,
      text: cleanFieldOptionText(String(option.text ?? option.value ?? '')),
      value: cleanFieldOptionText(String(option.value ?? option.text ?? '')),
    }));
    seen.add(fieldId);
    groups.push({
      fieldId,
      kind: 'multiselect',
      label: labelForElement(source, labels, fieldId),
      optionCount: options.length,
      options: items,
      selectedCount: items.filter((option) => option.selected).length,
    });
  }
  return groups;
}

function collectNetSuiteMultiselectDom(
  root: ParentNode,
  labels: Map<string, string>,
  seen: Set<string>,
): FieldOptionGroup[] {
  const groups: FieldOptionGroup[] = [];
  for (const listbox of boundedElements(root.querySelectorAll<HTMLElement>(
    '.uir-multiselect .dropdownDiv[role="listbox"], .dropdownDiv[role="listbox"][nlmultidropdown], oj-select-many, [role="listbox"][data-automation-id], [role="listbox"][data-testid]',
  ), FIELD_OPTION_FIELD_LIMIT)) {
    const fieldId =
      listbox.closest<HTMLElement>('.uir-field-wrapper')?.getAttribute('data-field-name') ??
      listbox.parentElement?.querySelector<HTMLElement>('.ns-multi-dropdown[data-name]')?.getAttribute('data-name') ??
      listbox.closest<HTMLElement>('[data-automation-id]')?.getAttribute('data-automation-id') ??
      listbox.closest<HTMLElement>('[data-testid]')?.getAttribute('data-testid') ??
      fieldIdFromElement(listbox);
    if (!fieldId || seen.has(fieldId.toLowerCase())) continue;
    const optionRows = listbox.querySelectorAll<HTMLElement>('[role="option"], td[id^="row_"], oj-option');
    const items = boundedElements(optionRows, FIELD_OPTION_PER_FIELD_LIMIT).map((row, index) => ({
      disabled: row.getAttribute('aria-disabled') === 'true' || row.hasAttribute('disabled'),
      depth:
        inferOptionDepth(row.textContent) ??
        (Number.parseInt(row.style.paddingLeft, 10) > 0 ? Math.max(1, Math.floor(Number.parseInt(row.style.paddingLeft, 10) / 12)) : undefined),
      index,
      selected:
        row.classList.contains('dropdownSelected') ||
        row.getAttribute('aria-selected') === 'true' ||
        row.hasAttribute('selected'),
      source: 'netsuite-multiselect-dom' as const,
      text: cleanFieldOptionText(row.textContent),
      value: row.id.replace(/^row_[^_]+_\d+_/i, '') || cleanFieldOptionText(row.textContent),
    }));
    if (items.length === 0) continue;
    const normalizedId = fieldId.toLowerCase();
    seen.add(normalizedId);
    groups.push({
      fieldId: normalizedId,
      kind: 'multiselect',
      label: labelForElement(listbox, labels, normalizedId),
      optionCount: optionRows.length,
      options: items,
      selectedCount: items.filter((option) => option.selected).length,
    });
  }
  return groups;
}

function collectNativeSelects(root: ParentNode, labels: Map<string, string>, seen: Set<string>): FieldOptionGroup[] {
  const groups: FieldOptionGroup[] = [];
  for (const select of boundedElements(root.querySelectorAll<HTMLSelectElement>('select[name], select[id]'), FIELD_OPTION_FIELD_LIMIT)) {
    if (isHiddenNativeSelect(select)) continue;
    const fieldId = fieldIdFromElement(select);
    if (!fieldId || seen.has(fieldId)) continue;
    const items = boundedElements(select.options, FIELD_OPTION_PER_FIELD_LIMIT).map((option, index) => ({
      disabled: option.disabled,
      depth: inferOptionDepth(option.textContent),
      index,
      selected: option.selected,
      source: 'native-select' as const,
      text: cleanFieldOptionText(option.textContent),
      value: cleanFieldOptionText(option.value),
    }));
    if (items.length === 0) continue;
    seen.add(fieldId);
    groups.push({
      fieldId,
      kind: 'select',
      label: labelForElement(select, labels, fieldId),
      optionCount: select.options.length,
      options: items,
      selectedCount: items.filter((option) => option.selected).length,
    });
  }
  return groups;
}

export function inspectFieldOptions(root: ParentNode = document, url = location.href): FieldOptionInspection {
  const labels = collectLabelMap(root);
  const seen = new Set<string>();
  const fields = [
    ...collectNetSuiteMultiselectData(root, labels, seen),
    ...collectNetSuiteMultiselectDom(root, labels, seen),
    ...collectNativeSelects(root, labels, seen),
  ].sort((a, b) => a.fieldId.localeCompare(b.fieldId)).slice(0, FIELD_OPTION_FIELD_LIMIT);
  return { fields, url };
}

export function serializeFieldOptionsToMarkdown(inspection: FieldOptionInspection): string {
  const sections = inspection.fields.map((field) => {
    const rows = field.options.map((option) =>
      `| ${option.selected ? 'yes' : 'no'} | ${option.disabled ? 'yes' : 'no'} | ${option.index} | ${option.value.replace(/\|/g, '\\|')} | ${option.text.replace(/\|/g, '\\|')} | ${option.source} |`,
    );
    return [
      `## ${field.label} (${field.fieldId})`,
      '',
      `Kind: ${field.kind}`,
      `Options: ${field.optionCount}`,
      `Selected: ${field.selectedCount}`,
      '',
      '| Selected | Disabled | Index | Value | Text | Source |',
      '| --- | --- | ---: | --- | --- | --- |',
      ...rows,
    ].join('\n');
  });
  return ['# Field option inspection', '', `Source: ${inspection.url}`, '', ...sections].join('\n\n');
}
