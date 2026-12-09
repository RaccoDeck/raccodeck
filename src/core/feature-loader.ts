import type { FeatureEntry, RegisteredFeatureDefinition } from './feature-contract';

const loadedEntries = new Map<string, Promise<FeatureEntry>>();

export function loadFeatureEntry(
  feature: RegisteredFeatureDefinition,
  retries = 2,
  delayMs = 150,
): Promise<FeatureEntry> {
  const existing = loadedEntries.get(feature.id);
  if (existing) return existing;

  // Concurrent launchers share one load and retry sequence. An invalidated old
  // promise must never repopulate or delete a newer generation's cache entry.
  const pending = loadWithRetry(feature, retries, delayMs);
  loadedEntries.set(feature.id, pending);
  void pending.catch(() => {
    if (loadedEntries.get(feature.id) === pending) loadedEntries.delete(feature.id);
  });
  return pending;
}

async function loadWithRetry(feature: RegisteredFeatureDefinition, retries: number, delayMs: number): Promise<FeatureEntry> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const entry = await feature.load();
      return entry;
    } catch (error) {
      lastError = error;
      const isDynamicImportError =
        error instanceof Error &&
        (error.message.includes('Failed to fetch dynamically imported module') ||
          error.message.includes('Importing a module script failed'));
      if (attempt < retries && isDynamicImportError) {
        await new Promise((resolve) => setTimeout(resolve, delayMs * (attempt + 1)));
        continue;
      }
      break;
    }
  }

  throw lastError;
}

export function clearLoadedFeatureEntry(featureId: string): void {
  loadedEntries.delete(featureId);
}

