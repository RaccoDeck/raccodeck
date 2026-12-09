export const FORMULA_LIBRARY_STORAGE_KEY = 'formulaLibrary';

export interface FormulaLibraryEntry {
  createdAt: string;
  id: string;
  name: string;
  text: string;
}

export function normalizeFormulaLibraryEntry(
  value: unknown,
): FormulaLibraryEntry | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const entry = value as Record<string, unknown>;
  if (typeof entry.id !== 'string' || !/^[a-zA-Z0-9:_-]{1,80}$/.test(entry.id)) return undefined;
  if (typeof entry.name !== 'string' || !entry.name.trim() || entry.name.length > 120) return undefined;
  if (typeof entry.text !== 'string' || !entry.text.trim() || entry.text.length > 20_000) return undefined;
  return {
    createdAt: typeof entry.createdAt === 'string'
      ? entry.createdAt.slice(0, 64)
      : new Date().toISOString(),
    id: entry.id,
    name: entry.name.trim(),
    text: entry.text,
  };
}
