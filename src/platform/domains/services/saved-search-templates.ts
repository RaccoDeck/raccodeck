// Persisted identity is unchanged so existing libraries remain available.
export const SAVED_SEARCH_TEMPLATES_STORAGE_KEY = 'nspSavedSearchTemplates';
export const MAX_SAVED_SEARCH_TEMPLATES = 30;
export const SAVED_SEARCH_TEMPLATE_EXPORT_FORMAT = 'raccodeck-saved-search-templates';
const LEGACY_SAVED_SEARCH_TEMPLATE_EXPORT_FORMAT = 'netsuite-powertoys-saved-search-templates';
export const SAVED_SEARCH_TEMPLATE_EXPORT_VERSION = 1;

export interface SavedSearchDefinitionSection {
  headers: string[];
  rows: string[][];
  title: string;
}

export interface SavedSearchExportModel {
  columns: SavedSearchDefinitionSection[];
  criteria: SavedSearchDefinitionSection[];
  id: string;
  searchType: string;
}

export interface SavedSearchTemplate {
  createdAt: string;
  id: string;
  model: SavedSearchExportModel;
  name: string;
  searchType: string;
}

function normalizeIdentifier(value: unknown, maxLength: number): string {
  const normalized = String(value ?? '').trim().slice(0, maxLength);
  if (!normalized ||
    /[\u0000-\u001f\u007f]/.test(normalized) ||
    normalized === '__proto__' ||
    normalized === 'constructor' ||
    normalized === 'prototype') {
    return '';
  }
  return normalized;
}

function normalizeSection(value: unknown): SavedSearchDefinitionSection | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const candidate = value as Partial<SavedSearchDefinitionSection>;
  if (!Array.isArray(candidate.headers) || !Array.isArray(candidate.rows)) return undefined;
  return {
    title: String(candidate.title ?? '').trim().slice(0, 160),
    headers: candidate.headers.slice(0, 50).map((header) => String(header ?? '').trim().slice(0, 160)),
    rows: candidate.rows.slice(0, 100).filter(Array.isArray).map((row) => row.slice(0, 50).map((cell) => String(cell ?? '').trim().slice(0, 500))),
  };
}

function normalizeModel(value: unknown): SavedSearchExportModel | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const candidate = value as Partial<SavedSearchExportModel>;
  if (!Array.isArray(candidate.criteria) || !Array.isArray(candidate.columns)) return undefined;
  const id = normalizeIdentifier(candidate.id, 80);
  const searchType = normalizeIdentifier(candidate.searchType, 80);
  if (!id || !searchType) return undefined;
  return {
    id,
    searchType,
    criteria: candidate.criteria.map(normalizeSection).filter((section): section is SavedSearchDefinitionSection => Boolean(section)),
    columns: candidate.columns.map(normalizeSection).filter((section): section is SavedSearchDefinitionSection => Boolean(section)),
  };
}

export function normalizeSavedSearchTemplate(value: unknown): SavedSearchTemplate | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const candidate = value as Partial<SavedSearchTemplate>;
  const id = normalizeIdentifier(candidate.id, 80);
  const name = String(candidate.name ?? '').trim().slice(0, 120);
  const createdAtCandidate = String(candidate.createdAt ?? '').trim().slice(0, 256);
  const createdAt = /[\u0000-\u001f\u007f]/.test(createdAtCandidate)
    ? ''
    : createdAtCandidate;
  const model = normalizeModel(candidate.model);
  if (!id || !name || !createdAt || !model) return undefined;
  const searchTypeCandidate = String(candidate.searchType ?? '').trim().slice(0, 80);
  const searchType = searchTypeCandidate
    ? normalizeIdentifier(searchTypeCandidate, 80)
    : '';
  return { id, name, createdAt, searchType, model };
}

export function normalizeSavedSearchTemplates(value: unknown): SavedSearchTemplate[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((entry): SavedSearchTemplate[] => {
    const template = normalizeSavedSearchTemplate(entry);
    if (!template || seen.has(template.id)) return [];
    seen.add(template.id);
    return [template];
  }).slice(0, MAX_SAVED_SEARCH_TEMPLATES);
}

function retainsStoredText(value: unknown, normalized: string): boolean {
  // Historical reads coerce and trim strings; those canonicalizations stay valid.
  // Comparing before the schema's slice detects actual content truncation.
  return String(value ?? '').trim() === normalized;
}

function retainsStoredSection(value: SavedSearchDefinitionSection, normalized: SavedSearchDefinitionSection): boolean {
  return retainsStoredText(value.title, normalized.title)
    && value.headers.length === normalized.headers.length
    && value.headers.every((header, index) => retainsStoredText(header, normalized.headers[index]))
    && value.rows.length === normalized.rows.length
    && value.rows.every((row, index) => Array.isArray(row)
      && row.length === normalized.rows[index].length
      && row.every((cell, column) => retainsStoredText(cell, normalized.rows[index][column])));
}

/** Persisted reads must not silently discard data; import normalization stays tolerant. */
export function normalizeStoredSavedSearchTemplates(value: unknown): SavedSearchTemplate[] {
  if (value === undefined) return [];
  const malformed = (): never => { throw new Error('Stored template library would lose data during normalization.'); };
  if (!Array.isArray(value) || value.length > MAX_SAVED_SEARCH_TEMPLATES) return malformed();
  const normalized = normalizeSavedSearchTemplates(value);
  if (normalized.length !== value.length) return malformed();
  const retainsEveryTemplate = normalized.every((template, index) => {
    // A retained normalized entry already proves these required objects/arrays
    // exist. Check supported content only; legacy optional fields may be absent.
    const stored = value[index] as SavedSearchTemplate;
    return (['id', 'name', 'createdAt', 'searchType'] as const)
      .every((key) => retainsStoredText(stored[key], template[key]))
      && retainsStoredText(stored.model.id, template.model.id)
      && retainsStoredText(stored.model.searchType, template.model.searchType)
      && (['criteria', 'columns'] as const).every((key) =>
        stored.model[key].length === template.model[key].length
        && stored.model[key].every((section, sectionIndex) => retainsStoredSection(section, template.model[key][sectionIndex])));
  });
  if (!retainsEveryTemplate) return malformed();
  return normalized;
}

export function extractSavedSearchTemplateImport(value: unknown): SavedSearchTemplate[] {
  if (!value || typeof value !== 'object') return [];
  const payload = value as { format?: unknown; templates?: unknown; version?: unknown };
  if (
    (payload.format !== SAVED_SEARCH_TEMPLATE_EXPORT_FORMAT
      && payload.format !== LEGACY_SAVED_SEARCH_TEMPLATE_EXPORT_FORMAT)
    || payload.version !== SAVED_SEARCH_TEMPLATE_EXPORT_VERSION
  ) return [];
  return normalizeSavedSearchTemplates(payload.templates);
}
