import { browser } from 'wxt/browser';
import englishMessages from '../../public/_locales/en/messages.json';
import frenchMessages from '../../public/_locales/fr/messages.json';
import {
  readUiLanguagePreference,
  setUiLanguagePreference,
  subscribeToUiLanguagePreference,
} from '../core/storage/ui-language-preference';
import type {
  UiLanguage,
  UiLanguagePreference,
} from '../core/storage/ui-language-preference-schema';

type CanonicalMessages = typeof englishMessages;
type LocaleCatalog = Readonly<Record<string, { message: string }>>;

export type MessageKey = Extract<keyof CanonicalMessages, string>;
export type MessageParameters = Readonly<Record<string, string | number>>;
export type ExtensionDocumentSurface = 'options' | 'popup' | 'showcase' | 'sidepanel';

export interface TranslationOptions {
  fallback?: string;
  params?: MessageParameters;
}

export interface LocaleSnapshot {
  error?: string;
  language: UiLanguage;
  preference: UiLanguagePreference;
  ready: boolean;
  revision: number;
}

export interface LocaleInitializationOptions {
  document?: Document;
  surface?: ExtensionDocumentSurface;
}

export interface PluralMessageKeys {
  few?: MessageKey;
  many?: MessageKey;
  one?: MessageKey;
  other: MessageKey;
  two?: MessageKey;
  zero?: MessageKey;
}

const EXTENSION_DOCUMENT_ATTRIBUTE = 'data-nsp-extension-surface';
const DOCUMENT_TITLE_KEYS: Readonly<Record<ExtensionDocumentSurface, MessageKey>> = {
  options: 'optionsDocumentTitle',
  popup: 'popupDocumentTitle',
  showcase: 'showcaseDocumentTitle',
  sidepanel: 'sidePanelDocumentTitle',
};

const listeners = new Set<() => void>();
const extensionDocuments = new Map<Document, ExtensionDocumentSurface>();
const packagedCatalogs: Readonly<Record<UiLanguage, unknown>> = {
  en: englishMessages,
  fr: frenchMessages,
};
let catalog: LocaleCatalog = englishMessages;
let fallbackCatalog: LocaleCatalog = englishMessages;
let localeGeneration = 0;
let initialization: Promise<LocaleSnapshot> | undefined;
let unsubscribePreference: (() => void) | undefined;
let snapshot: LocaleSnapshot = Object.freeze({
  language: 'en',
  preference: 'auto',
  ready: false,
  revision: 0,
});

function getBrowserLocale(): string {
  try {
    const language = browser.i18n?.getUILanguage?.();
    if (language) return language;
  } catch {
    // The navigator fallback also covers test and restricted extension contexts.
  }
  return typeof navigator !== 'undefined' ? navigator.language : 'en';
}

export function resolveUiLanguage(
  preference: UiLanguagePreference,
  browserLocale = getBrowserLocale(),
): UiLanguage {
  if (preference !== 'auto') return preference;
  return /^fr(?:[-_]|$)/i.test(browserLocale.trim()) ? 'fr' : 'en';
}

function isLocaleCatalog(value: unknown): value is LocaleCatalog {
  return Boolean(value)
    && typeof value === 'object'
    && !Array.isArray(value)
    && Object.values(value as Record<string, unknown>).every((entry) =>
      Boolean(entry)
      && typeof entry === 'object'
      && !Array.isArray(entry)
      && typeof (entry as { message?: unknown }).message === 'string',
    );
}

async function loadLocaleCatalog(language: UiLanguage): Promise<LocaleCatalog> {
  const parsed = packagedCatalogs[language];
  if (!isLocaleCatalog(parsed)) {
    throw new Error(`The ${language} translation catalog is invalid.`);
  }
  return parsed;
}

function interpolate(message: string, params?: MessageParameters): string {
  if (!params) return message;
  return message.replace(/\{([A-Za-z][A-Za-z0-9_.-]*)\}/g, (placeholder, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : placeholder,
  );
}

function browserMessage(key: string): string {
  try {
    const getMessage = browser.i18n?.getMessage as ((messageName: string) => string) | undefined;
    return getMessage?.(key) || '';
  } catch {
    return '';
  }
}

/** Legacy-compatible translation lookup for feature metadata and existing modules. */
export function t(key: string, fallback?: string): string {
  if (!snapshot.ready) return browserMessage(key) || fallback || key;
  const catalogMessage = catalog[key]?.message || fallbackCatalog[key]?.message;
  if (catalogMessage) return catalogMessage;
  return fallback || key;
}

/** Typed translation lookup for platform UI. */
export function translate(key: MessageKey, options: TranslationOptions = {}): string {
  const canonicalMessage = catalog[key]?.message
    || fallbackCatalog[key]?.message
    || englishMessages[key]?.message;
  return interpolate(
    canonicalMessage || browserMessage(key) || options.fallback || key,
    options.params,
  );
}

export function translatePlural(
  keys: PluralMessageKeys,
  count: number,
  options: TranslationOptions = {},
): string {
  const exactKey = count === 0 ? keys.zero : undefined;
  const rule = new Intl.PluralRules(snapshot.language).select(count);
  const key = exactKey ?? keys[rule] ?? keys.other;
  return translate(key, {
    ...options,
    params: { ...options.params, count },
  });
}

export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(snapshot.language, options).format(value);
}

export function formatDate(
  value: Date | number | string,
  options?: Intl.DateTimeFormatOptions,
): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return new Intl.DateTimeFormat(snapshot.language, options).format(date);
}

export function getLocaleSnapshot(): LocaleSnapshot {
  return snapshot;
}

export function subscribeToLocale(callback: () => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function publish(next: Omit<LocaleSnapshot, 'revision'>): void {
  snapshot = Object.freeze({ ...next, revision: snapshot.revision + 1 });
  updateExtensionDocuments();
  for (const listener of listeners) listener();
}

function updateExtensionDocuments(): void {
  for (const [targetDocument, surface] of extensionDocuments) {
    const root = targetDocument.documentElement;
    if (!root?.isConnected || root.getAttribute(EXTENSION_DOCUMENT_ATTRIBUTE) !== surface) {
      extensionDocuments.delete(targetDocument);
      continue;
    }
    root.lang = snapshot.language;
    targetDocument.title = translate(DOCUMENT_TITLE_KEYS[surface]);
  }
}

function registerExtensionDocument(options: LocaleInitializationOptions): void {
  if (!options.document || !options.surface) return;
  const root = options.document.documentElement;
  if (root?.getAttribute(EXTENSION_DOCUMENT_ATTRIBUTE) !== options.surface) return;
  extensionDocuments.set(options.document, options.surface);
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : 'Translations are unavailable.';
}

async function activatePreference(
  preference: UiLanguagePreference,
  storageError?: string,
): Promise<LocaleSnapshot> {
  const generation = ++localeGeneration;
  const requestedLanguage = resolveUiLanguage(preference);
  try {
    const [nextCatalog, englishCatalog] = await Promise.all([
      loadLocaleCatalog(requestedLanguage),
      loadLocaleCatalog('en'),
    ]);
    if (generation !== localeGeneration) return snapshot;
    catalog = nextCatalog;
    fallbackCatalog = englishCatalog;
    publish({
      ...(storageError ? { error: storageError } : {}),
      language: requestedLanguage,
      preference,
      ready: true,
    });
  } catch (error) {
    if (generation !== localeGeneration) return snapshot;
    const primaryError = formatError(error);
    if (requestedLanguage !== 'en') {
      try {
        catalog = await loadLocaleCatalog('en');
        fallbackCatalog = catalog;
        if (generation !== localeGeneration) return snapshot;
        publish({
          error: [storageError, primaryError].filter(Boolean).join(' '),
          language: 'en',
          preference,
          ready: true,
        });
        return snapshot;
      } catch (fallbackError) {
        catalog = {};
        fallbackCatalog = {};
        publish({
          error: [storageError, primaryError, formatError(fallbackError)].filter(Boolean).join(' '),
          language: 'en',
          preference,
          ready: true,
        });
        return snapshot;
      }
    }
    catalog = {};
    fallbackCatalog = {};
    publish({
      error: [storageError, primaryError].filter(Boolean).join(' '),
      language: 'en',
      preference,
      ready: true,
    });
  }
  return snapshot;
}

function ensurePreferenceSubscription(): void {
  if (unsubscribePreference) return;
  unsubscribePreference = subscribeToUiLanguagePreference(({ error, preference }) => {
    void activatePreference(preference, error);
  });
}

export async function initializeLocale(
  options: LocaleInitializationOptions = {},
): Promise<LocaleSnapshot> {
  registerExtensionDocument(options);
  ensurePreferenceSubscription();
  if (!initialization) {
    initialization = readUiLanguagePreference()
      .then(({ error, preference }) => activatePreference(preference, error))
      .catch((error) => activatePreference('auto', formatError(error)));
  }
  const initialized = await initialization;
  updateExtensionDocuments();
  return initialized;
}

export async function setLocalePreference(preference: UiLanguagePreference): Promise<LocaleSnapshot> {
  ensurePreferenceSubscription();
  try {
    await setUiLanguagePreference(preference);
  } catch (error) {
    publish({
      error: formatError(error),
      language: snapshot.language,
      preference: snapshot.preference,
      ready: true,
    });
    throw error;
  }
  return activatePreference(preference);
}

/** Synchronous locale override for test suites and headless verification. */
export function setTestLocale(language: UiLanguage): void {
  catalog = (language === 'fr' ? frenchMessages : englishMessages) as LocaleCatalog;
  fallbackCatalog = englishMessages as LocaleCatalog;
  publish({
    language,
    preference: language,
    ready: true,
  });
}

/** Releases listeners and registered documents for short-lived/test runtimes. */
export function disposeLocaleRuntime(): void {
  localeGeneration += 1;
  unsubscribePreference?.();
  unsubscribePreference = undefined;
  initialization = undefined;
  extensionDocuments.clear();
  listeners.clear();
  catalog = englishMessages;
  fallbackCatalog = englishMessages;
  snapshot = Object.freeze({
    language: 'en',
    preference: 'auto',
    ready: false,
    revision: snapshot.revision + 1,
  });
}
