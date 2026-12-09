import { browser } from 'wxt/browser';
import { runCollectionStorageMutation } from '../../core/storage/collection-storage-client';
import {
  FORMULA_LIBRARY_STORAGE_KEY,
  normalizeFormulaLibraryEntry,
  type FormulaLibraryEntry,
} from '../../platform/domains/services/formula-library-records';

export {
  FORMULA_LIBRARY_STORAGE_KEY,
  normalizeFormulaLibraryEntry,
  type FormulaLibraryEntry,
} from '../../platform/domains/services/formula-library-records';

export async function getFormulaLibrary(): Promise<FormulaLibraryEntry[]> {
  try {
    const stored = await browser.storage.local.get(FORMULA_LIBRARY_STORAGE_KEY as any) as Record<string, unknown>;
    return Array.isArray(stored[FORMULA_LIBRARY_STORAGE_KEY]) ? stored[FORMULA_LIBRARY_STORAGE_KEY].map(normalizeFormulaLibraryEntry).filter((item): item is FormulaLibraryEntry => Boolean(item)) : [];
  } catch { return []; }
}

export async function saveFormulaLibraryEntry(entry: FormulaLibraryEntry): Promise<void> {
  const normalized = normalizeFormulaLibraryEntry(entry); if (!normalized) throw new Error('Formula library entry is invalid.');
  await runCollectionStorageMutation({ entry: normalized, type: 'formula-library.entry-upsert' });
}
export async function removeFormulaLibraryEntry(id: string): Promise<void> {
  await runCollectionStorageMutation({ id: String(id).slice(0, 80), type: 'formula-library.entry-remove' });
}
