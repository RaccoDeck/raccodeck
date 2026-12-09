import { useState, useEffect, useSyncExternalStore } from 'react';
import {
  readUiThemePreference,
  setUiThemePreference,
  subscribeToUiThemePreference,
} from '../core/storage/ui-theme-preference';
import {
  isUiThemePreference,
  type ResolvedUiTheme,
  type UiThemePreference,
} from '../core/storage/ui-theme-preference-schema';
import type { ExtensionDocumentSurface } from './i18n';

export interface ThemeSnapshot {
  error?: string;
  preference: UiThemePreference;
  ready: boolean;
  resolved: ResolvedUiTheme;
  revision: number;
}

export interface ThemeInitializationOptions {
  document?: Document;
  surface?: ExtensionDocumentSurface;
}

const EXTENSION_DOCUMENT_ATTRIBUTE = 'data-nsp-extension-surface';

const listeners = new Set<() => void>();
const extensionDocuments = new Map<Document, ExtensionDocumentSurface>();

let snapshot: ThemeSnapshot = Object.freeze({
  preference: 'system',
  ready: false,
  resolved: 'light',
  revision: 0,
});

let mediaQueryList: MediaQueryList | undefined;
let mediaListener: ((event: MediaQueryListEvent) => void) | undefined;
let unsubscribeStorage: (() => void) | undefined;
let initializationPromise: Promise<ThemeSnapshot> | undefined;
let runtimeGeneration = 0;
let storageRevision = 0;

export function getSystemDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches === true;
  } catch {
    return false;
  }
}

export function resolveUiTheme(
  preference: UiThemePreference,
  isSystemDark = getSystemDark(),
): ResolvedUiTheme {
  if (preference === 'dark') return 'dark';
  if (preference === 'light') return 'light';
  return isSystemDark ? 'dark' : 'light';
}

function updateExtensionDocuments(): void {
  for (const [targetDocument, surface] of extensionDocuments) {
    const root = targetDocument.documentElement;
    if (!root?.isConnected || root.getAttribute(EXTENSION_DOCUMENT_ATTRIBUTE) !== surface) {
      extensionDocuments.delete(targetDocument);
      continue;
    }
    applyThemeToDocument(targetDocument, snapshot.preference, snapshot.resolved);
  }
}

export function applyThemeToDocument(
  doc: Document,
  preference: UiThemePreference,
  resolved: ResolvedUiTheme,
): void {
  const root = doc.documentElement;
  if (!root) return;
  root.setAttribute('data-theme', resolved);
  root.setAttribute('data-nsp-theme-preference', preference);
  try {
    root.style.colorScheme = resolved;
  } catch {
    // Style property may be read-only in synthetic test environments.
  }
}

function registerExtensionDocument(options: ThemeInitializationOptions): void {
  if (!options.document || !options.surface) return;
  const root = options.document.documentElement;
  if (root?.getAttribute(EXTENSION_DOCUMENT_ATTRIBUTE) !== options.surface) return;
  extensionDocuments.set(options.document, options.surface);
}

function publish(next: Omit<ThemeSnapshot, 'revision'>): void {
  snapshot = Object.freeze({ ...next, revision: snapshot.revision + 1 });
  updateExtensionDocuments();
  for (const listener of listeners) {
    listener();
  }
}

function setupMediaListener(): void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function' || mediaQueryList) {
    return;
  }
  try {
    mediaQueryList = window.matchMedia('(prefers-color-scheme: dark)');
    mediaListener = (event) => {
      if (snapshot.preference === 'system') {
        const nextResolved = event.matches ? 'dark' : 'light';
        if (nextResolved !== snapshot.resolved) {
          publish({
            ...snapshot,
            resolved: nextResolved,
          });
        }
      }
    };
    if (typeof mediaQueryList.addEventListener === 'function') {
      mediaQueryList.addEventListener('change', mediaListener);
    } else if (typeof mediaQueryList.addListener === 'function') {
      mediaQueryList.addListener(mediaListener);
    }
  } catch {
    // Gracefully handle environments lacking matchMedia listeners.
  }
}

export function getThemeSnapshot(): ThemeSnapshot {
  return snapshot;
}

export function subscribeToTheme(callback: () => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

export async function setThemePreference(preference: UiThemePreference): Promise<void> {
  if (!isUiThemePreference(preference)) {
    throw new TypeError('Invalid UI theme preference.');
  }
  await setUiThemePreference(preference);
}

export async function initializeTheme(
  options: ThemeInitializationOptions = {},
): Promise<ThemeSnapshot> {
  registerExtensionDocument(options);

  if (initializationPromise) {
    if (options.document && options.surface) {
      applyThemeToDocument(options.document, snapshot.preference, snapshot.resolved);
    }
    return initializationPromise;
  }

  setupMediaListener();
  const generation = runtimeGeneration, initialStorageRevision = storageRevision;

  if (!unsubscribeStorage) {
    unsubscribeStorage = subscribeToUiThemePreference(({ error, preference }) => {
      if (generation !== runtimeGeneration) return;
      storageRevision += 1;
      const resolved = resolveUiTheme(preference);
      publish({
        ...(error ? { error } : {}),
        preference,
        ready: true,
        resolved,
      });
    });
  }

  initializationPromise = (async () => {
    const { error, preference } = await readUiThemePreference();
    if (generation !== runtimeGeneration || storageRevision !== initialStorageRevision) return snapshot;
    const resolved = resolveUiTheme(preference);
    publish({
      ...(error ? { error } : {}),
      preference,
      ready: true,
      resolved,
    });
    return snapshot;
  })();

  return initializationPromise;
}

export function useUiTheme() {
  const currentSnapshot = useSyncExternalStore(
    subscribeToTheme,
    getThemeSnapshot,
    getThemeSnapshot,
  );
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | undefined>(undefined);

  const changePreference = async (next: UiThemePreference) => {
    if (next === currentSnapshot.preference || busy) return;
    setBusy(true);
    setSaveError(undefined);
    try {
      await setThemePreference(next);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save theme preference');
      throw err;
    } finally {
      setBusy(false);
    }
  };

  return {
    busy,
    error: saveError ?? currentSnapshot.error,
    preference: currentSnapshot.preference,
    ready: currentSnapshot.ready,
    resolved: currentSnapshot.resolved,
    setPreference: changePreference,
  };
}

export function disposeThemeRuntime(): void {
  runtimeGeneration += 1;
  storageRevision = 0;
  if (mediaQueryList && mediaListener) {
    try {
      if (typeof mediaQueryList.removeEventListener === 'function') {
        mediaQueryList.removeEventListener('change', mediaListener);
      } else if (typeof mediaQueryList.removeListener === 'function') {
        mediaQueryList.removeListener(mediaListener);
      }
    } catch {
      // Ignored
    }
    mediaQueryList = undefined;
    mediaListener = undefined;
  }

  if (unsubscribeStorage) {
    unsubscribeStorage();
    unsubscribeStorage = undefined;
  }

  listeners.clear();
  extensionDocuments.clear();
  initializationPromise = undefined;
  snapshot = Object.freeze({
    preference: 'system',
    ready: false,
    resolved: 'light',
    revision: 0,
  });
}
