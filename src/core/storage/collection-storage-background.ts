import { browser } from 'wxt/browser';
import {
  COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
  COLLECTION_STORAGE_MUTATION_SOURCE,
  isCollectionStorageMutationRequest,
  type CollectionStorageMutation,
  type CollectionStorageMutationResponse,
} from '../messaging/collection-storage-mutations';
import {
  ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY,
  fitDetectedAccountSwitcherGroupingConfigToBudget,
  mergeDetectedAccountSwitcherGroupingConfig,
  parseAccountSwitcherGroupingConfigJson,
  serializeAccountSwitcherGroupingConfig,
} from '../../platform/domains/services/account-switcher-grouping';
import {
  normalizeRoleAccountSwitcherAccountCatalog,
  ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_STORAGE_KEY,
} from '../../platform/domains/services/role-account-catalog';
import {
  COLOR_THEME_LIBRARY_STORAGE_KEY,
  normalizeColorThemeLibrary,
  normalizeCustomColorTheme,
  type CustomColorTheme,
} from '../../platform/domains/services/color-theme-library';
import {
  SAVED_SEARCH_TEMPLATES_STORAGE_KEY,
  normalizeSavedSearchTemplate,
  normalizeSavedSearchTemplates,
  normalizeStoredSavedSearchTemplates,
  type SavedSearchTemplate,
} from '../../platform/domains/services/saved-search-templates';
import {
  FORMULA_LIBRARY_STORAGE_KEY,
  normalizeFormulaLibraryEntry,
} from '../../platform/domains/services/formula-library-records';
import {
  RECENT_NETSUITE_PAGES_MAX_LIMIT,
  RECENT_NETSUITE_PAGES_STORAGE_KEY,
  normalizeRecentNetSuitePageEntry,
  normalizeRecentNetSuitePages,
  normalizeStoredRecentNetSuitePages,
} from '../../platform/domains/services/recent-net-suite-pages';
import {
  fitSuiteQlHistoryToStorageBudget,
  isSuiteQlCollectionWithinStorageBudget,
  normalizeStoredSuiteQlHistory,
  normalizeStoredSuiteQlSnippets,
  normalizeStoredSuiteQlVariables,
  normalizeSuiteQlSnippets,
  normalizeSuiteQlVariables,
  SUITEQL_HISTORY_STORAGE_KEY,
  SUITEQL_SNIPPETS_STORAGE_MAX_BYTES,
  SUITEQL_SNIPPETS_STORAGE_KEY,
  SUITEQL_VARIABLES_STORAGE_KEY,
  SUITEQL_VARIABLES_STORAGE_MAX_BYTES,
} from '../../platform/domains/services/suiteql-storage';
import {
  EXPORT_AUDIT_STORAGE_KEY,
  RECORD_TAB_PRESETS_STORAGE_KEY,
} from '../../platform/domains/services/collection-storage-records';
import { installLocalCollectionStorageMutationExecutor } from './collection-storage-client';

interface CollectionStorageArea {
  get(keys?: string | string[]): Promise<Record<string, unknown>>;
  set(values: Record<string, unknown>): Promise<void>;
}

function normalizeThemeOrThrow(theme: unknown): CustomColorTheme {
  const normalized = normalizeCustomColorTheme(theme);
  if (!normalized) throw new Error('Custom color theme payload is invalid.');
  return normalized;
}

function normalizeTemplateOrThrow(template: unknown): SavedSearchTemplate {
  const normalized = normalizeSavedSearchTemplate(template);
  if (!normalized) throw new Error('Saved Search template payload is invalid.');
  return normalized;
}

export class CollectionStorageMutationExecutor {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly storage: CollectionStorageArea =
      browser.storage.local as CollectionStorageArea,
  ) {}

  execute(mutation: CollectionStorageMutation): Promise<void> {
    const result = this.tail.then(
      () => this.executeNow(mutation),
      () => this.executeNow(mutation),
    );
    this.tail = result.catch(() => undefined);
    return result;
  }

  private async readStorageValue(key: string): Promise<unknown> {
    const result = await this.storage.get(key);
    return result && typeof result === 'object' ? result[key] : undefined;
  }

  private async executeNow(mutation: CollectionStorageMutation): Promise<void> {
    switch (mutation.type) {
      case 'account-grouping.account-catalog-replace': {
        await this.storage.set({
          [ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_STORAGE_KEY]:
            normalizeRoleAccountSwitcherAccountCatalog(mutation.entries),
        });
        return;
      }
      case 'account-grouping.detected-groups-merge': {
        const existing = await this.readStorageValue(
          ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY,
        );
        const parsedExisting = existing === undefined
          ? null
          : parseAccountSwitcherGroupingConfigJson(existing);
        if (existing !== undefined && !parsedExisting) {
          throw new Error('Detected account grouping configuration is invalid.');
        }
        // The detected fallback consumes only labels, order and priorities.
        // Buckets are recomputed from the live account id and must not become
        // permanent protected assignments that prevent FIFO quota eviction.
        const labelGroups = mutation.groups.map((group) => ({
          id: group.id,
          label: group.label,
          ...(group.labelPriority === undefined
            ? {}
            : { labelPriority: group.labelPriority }),
        }));
        const merged = mergeDetectedAccountSwitcherGroupingConfig(
          parsedExisting,
          labelGroups,
        );
        const newestGroup = labelGroups.at(-1);
        const next = fitDetectedAccountSwitcherGroupingConfigToBudget(
          merged,
          newestGroup ? [newestGroup.id] : [],
        );
        if (!next) {
          throw new Error('Detected account grouping configuration exceeds its storage budget.');
        }
        if (parsedExisting &&
          serializeAccountSwitcherGroupingConfig(next) ===
            serializeAccountSwitcherGroupingConfig(parsedExisting)) {
          return;
        }
        await this.storage.set({
          [ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY]: next,
        });
        return;
      }
      case 'saved-search.template-upsert': {
        const current = normalizeStoredSavedSearchTemplates(
          await this.readStorageValue(SAVED_SEARCH_TEMPLATES_STORAGE_KEY),
        );
        const template = normalizeTemplateOrThrow(mutation.template);
        const next = normalizeSavedSearchTemplates([
          template,
          ...current.filter((entry) => entry.id !== template.id),
        ]);
        await this.storage.set({ [SAVED_SEARCH_TEMPLATES_STORAGE_KEY]: next });
        return;
      }
      case 'saved-search.template-remove': {
        const current = normalizeStoredSavedSearchTemplates(
          await this.readStorageValue(SAVED_SEARCH_TEMPLATES_STORAGE_KEY),
        );
        const next = current.filter((entry) => entry.id !== mutation.id);
        await this.storage.set({ [SAVED_SEARCH_TEMPLATES_STORAGE_KEY]: next });
        return;
      }
      case 'saved-search.templates-merge': {
        const current = normalizeStoredSavedSearchTemplates(
          await this.readStorageValue(SAVED_SEARCH_TEMPLATES_STORAGE_KEY),
        );
        const imported = normalizeSavedSearchTemplates(mutation.templates);
        const importedIds = new Set(imported.map((entry) => entry.id));
        const next = normalizeSavedSearchTemplates([
          ...imported,
          ...current.filter((entry) => !importedIds.has(entry.id)),
        ]);
        await this.storage.set({ [SAVED_SEARCH_TEMPLATES_STORAGE_KEY]: next });
        return;
      }
      case 'formula-library.entry-upsert': {
        const existing = await this.readStorageValue(FORMULA_LIBRARY_STORAGE_KEY);
        const current = Array.isArray(existing) ? existing.map(normalizeFormulaLibraryEntry).filter(Boolean) : [];
        const next = [mutation.entry, ...current.filter((entry) => entry?.id !== mutation.entry.id)].slice(0, 100);
        await this.storage.set({ [FORMULA_LIBRARY_STORAGE_KEY]: next });
        return;
      }
      case 'formula-library.entry-remove': {
        const existing = await this.readStorageValue(FORMULA_LIBRARY_STORAGE_KEY);
        const next = Array.isArray(existing) ? existing.map(normalizeFormulaLibraryEntry).filter((entry) => entry && entry.id !== mutation.id) : [];
        await this.storage.set({ [FORMULA_LIBRARY_STORAGE_KEY]: next });
        return;
      }
      case 'color-theme.theme-upsert': {
        const current = normalizeColorThemeLibrary(
          await this.readStorageValue(COLOR_THEME_LIBRARY_STORAGE_KEY),
        );
        const theme = normalizeThemeOrThrow(mutation.theme);
        const customThemes = current.customThemes.filter(
          (candidate) => candidate.id !== theme.id,
        );
        customThemes.push(theme);
        await this.storage.set({
          [COLOR_THEME_LIBRARY_STORAGE_KEY]: { customThemes },
        });
        return;
      }
      case 'color-theme.theme-remove': {
        const current = normalizeColorThemeLibrary(
          await this.readStorageValue(COLOR_THEME_LIBRARY_STORAGE_KEY),
        );
        const customThemes = current.customThemes.filter(
          (theme) => theme.id !== mutation.id,
        );
        await this.storage.set({
          [COLOR_THEME_LIBRARY_STORAGE_KEY]: { customThemes },
        });
        return;
      }
      case 'color-theme.themes-merge': {
        const current = normalizeColorThemeLibrary(
          await this.readStorageValue(COLOR_THEME_LIBRARY_STORAGE_KEY),
        );
        const incoming = normalizeColorThemeLibrary(mutation.themes);
        const merged = new Map<string, CustomColorTheme>();
        for (const theme of current.customThemes) merged.set(theme.id, theme);
        for (const theme of incoming.customThemes) merged.set(theme.id, theme);
        await this.storage.set({
          [COLOR_THEME_LIBRARY_STORAGE_KEY]: {
            customThemes: Array.from(merged.values()),
          },
        });
        return;
      }
      case 'recent-pages.record': {
        const current = normalizeStoredRecentNetSuitePages(
          await this.readStorageValue(RECENT_NETSUITE_PAGES_STORAGE_KEY),
          RECENT_NETSUITE_PAGES_MAX_LIMIT,
        );
        const entry = normalizeRecentNetSuitePageEntry(mutation.entry, { strict: true });
        if (!entry || entry.visits !== 1) {
          throw new Error('Recent NetSuite page payload is invalid.');
        }
        const next = normalizeRecentNetSuitePages(
          current,
          entry,
          mutation.limit,
        );
        await this.storage.set({ [RECENT_NETSUITE_PAGES_STORAGE_KEY]: next });
        return;
      }
      case 'recent-pages.clear': {
        await this.storage.set({ [RECENT_NETSUITE_PAGES_STORAGE_KEY]: [] });
        return;
      }
      case 'suiteql.history-upsert': {
        const current = normalizeStoredSuiteQlHistory(
          await this.readStorageValue(SUITEQL_HISTORY_STORAGE_KEY),
        );
        const next = fitSuiteQlHistoryToStorageBudget([mutation.entry, ...current]);
        if (!next.some((entry) => entry.id === mutation.entry.id)) {
          throw new Error('SuiteQL history payload is invalid.');
        }
        await this.storage.set({ [SUITEQL_HISTORY_STORAGE_KEY]: next });
        return;
      }
      case 'suiteql.history-clear': {
        await this.storage.set({ [SUITEQL_HISTORY_STORAGE_KEY]: [] });
        return;
      }
      case 'suiteql.snippet-upsert': {
        const current = normalizeStoredSuiteQlSnippets(
          await this.readStorageValue(SUITEQL_SNIPPETS_STORAGE_KEY),
        );
        const next = normalizeSuiteQlSnippets([mutation.entry, ...current]);
        if (!next.some((entry) => entry.id === mutation.entry.id)) {
          throw new Error('SuiteQL snippet payload is invalid.');
        }
        if (!isSuiteQlCollectionWithinStorageBudget(
          next,
          SUITEQL_SNIPPETS_STORAGE_MAX_BYTES,
        )) {
          throw new Error('SuiteQL snippet storage budget would be exceeded.');
        }
        await this.storage.set({ [SUITEQL_SNIPPETS_STORAGE_KEY]: next });
        return;
      }
      case 'suiteql.snippet-remove': {
        const current = normalizeStoredSuiteQlSnippets(
          await this.readStorageValue(SUITEQL_SNIPPETS_STORAGE_KEY),
        );
        const next = current.filter((entry) => entry.id !== mutation.id);
        await this.storage.set({ [SUITEQL_SNIPPETS_STORAGE_KEY]: next });
        return;
      }
      case 'suiteql.snippets-clear': {
        await this.storage.set({ [SUITEQL_SNIPPETS_STORAGE_KEY]: [] });
        return;
      }
      case 'suiteql.variable-upsert': {
        const current = normalizeStoredSuiteQlVariables(
          await this.readStorageValue(SUITEQL_VARIABLES_STORAGE_KEY),
        );
        const next = normalizeSuiteQlVariables([mutation.entry, ...current]);
        if (!next.some((entry) => entry.name === mutation.entry.name)) {
          throw new Error('SuiteQL variable payload is invalid.');
        }
        if (!isSuiteQlCollectionWithinStorageBudget(
          next,
          SUITEQL_VARIABLES_STORAGE_MAX_BYTES,
        )) {
          throw new Error('SuiteQL variable storage budget would be exceeded.');
        }
        await this.storage.set({ [SUITEQL_VARIABLES_STORAGE_KEY]: next });
        return;
      }
      case 'suiteql.variable-remove': {
        const current = normalizeStoredSuiteQlVariables(
          await this.readStorageValue(SUITEQL_VARIABLES_STORAGE_KEY),
        );
        const next = current.filter((entry) => entry.name !== mutation.name);
        await this.storage.set({ [SUITEQL_VARIABLES_STORAGE_KEY]: next });
        return;
      }
      case 'suiteql.variables-clear': {
        await this.storage.set({ [SUITEQL_VARIABLES_STORAGE_KEY]: [] });
        return;
      }
      case 'export-audit.history-replace': {
        await this.storage.set({ [EXPORT_AUDIT_STORAGE_KEY]: mutation.entries });
        return;
      }
      case 'record-tab-presets.replace': {
        await this.storage.set({ [RECORD_TAB_PRESETS_STORAGE_KEY]: mutation.presets });
        return;
      }
    }
  }
}

export const collectionStorageMutationExecutor =
  new CollectionStorageMutationExecutor();

function responseCorrelationId(message: unknown): string {
  if (message && typeof message === 'object') {
    const correlationId = (message as { correlationId?: unknown }).correlationId;
    if (typeof correlationId === 'string' &&
      /^[A-Za-z0-9._:-]{1,128}$/.test(correlationId)) {
      return correlationId;
    }
  }
  return 'invalid';
}

function errorResponse(
  message: unknown,
  error: string,
): CollectionStorageMutationResponse {
  return {
    correlationId: responseCorrelationId(message),
    error: error.slice(0, 500) || 'Collection storage mutation failed.',
    ok: false,
    schemaVersion: COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
    source: COLLECTION_STORAGE_MUTATION_SOURCE,
  };
}

export async function runCollectionStorageMutationInBackground(
  message: unknown,
  sender: { id?: string },
  executor: CollectionStorageMutationExecutor = collectionStorageMutationExecutor,
): Promise<CollectionStorageMutationResponse> {
  if (!isCollectionStorageMutationRequest(message)) {
    return errorResponse(message, 'Invalid collection storage mutation request.');
  }
  if (!sender.id || sender.id !== browser.runtime.id) {
    return errorResponse(message, 'Collection storage mutation sender is not authorized.');
  }

  try {
    await executor.execute(message.mutation);
    return {
      correlationId: message.correlationId,
      ok: true,
      schemaVersion: COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
      source: COLLECTION_STORAGE_MUTATION_SOURCE,
    };
  } catch (error) {
    return errorResponse(
      message,
      error instanceof Error ? error.message : 'Collection storage mutation failed.',
    );
  }
}

export function installCollectionStorageBackgroundExecutor(): () => void {
  return installLocalCollectionStorageMutationExecutor((mutation) =>
    collectionStorageMutationExecutor.execute(mutation),
  );
}
