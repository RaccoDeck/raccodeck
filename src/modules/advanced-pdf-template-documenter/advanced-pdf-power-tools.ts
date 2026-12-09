import type { LifecycleScope } from '../../core/lifecycle-scope';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import {
  ADVANCED_PDF_EDITOR_MAX_COUNT,
  ADVANCED_PDF_TEMPLATE_PATH,
  advancedPdfEditorContentHash,
  advancedPdfSaveEditControlFingerprint,
  advancedPdfTemplateUrlMatches,
  isAdvancedPdfExistingToken,
  isAdvancedPdfTemplateId,
  type AdvancedPdfEditorSnapshot,
  type AdvancedPdfEditorSuggestion,
  type AdvancedPdfFixedSnippetId,
} from '../../core/page-bridge/advanced-pdf-editor';
import { readAdvancedPdfEditorSnapshots } from '../../core/page-bridge/page-bridge';
import { runAdvancedPdfWriteOperation } from '../../core/page-bridge/page-write-runner';
import { sha256Hex } from '../../core/security/hash';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import {
  authorizeHighRiskDelegation,
  beginHighRiskAction,
  completeHighRiskAction,
  type HighRiskAuditEntryV2,
} from '../../core/storage/write-power-mode';
import {
  applyOverlayLayer,
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';
import { t } from '../../ui/i18n';

const TOOLBAR_ID = 'nsp-advanced-pdf-toolbar';
const PREVIEW_ID = 'nsp-advanced-pdf-preview';
const SIDE_PREVIEW_ID = 'nsp-advanced-pdf-side-preview';
const SIDE_PREVIEW_FRAME_ID = 'nsp-advanced-pdf-side-preview-frame';
const SIDE_PREVIEW_DIVIDER_ID = 'nsp-advanced-pdf-side-preview-divider';
const SUGGESTIONS_ID = 'nsp-advanced-pdf-suggestions';
const PREVIEW_STATUS_ID = 'nsp-advanced-pdf-preview-status';
export const ADVANCED_PDF_PREVIEW_SANDBOX = 'allow-scripts allow-downloads';
export const ADVANCED_PDF_PREVIEW_BOOTSTRAP_DOCUMENT = '<!doctype html>';
export const ADVANCED_PDF_SIDE_PREVIEW_TIMEOUT_MS = 15_000;
const DIRECT_CLAIM = Symbol('advanced-pdf-direct');
const OWNED_IDS = [
  TOOLBAR_ID,
  PREVIEW_ID,
  SIDE_PREVIEW_ID,
  SIDE_PREVIEW_DIVIDER_ID,
  SUGGESTIONS_ID,
  PREVIEW_STATUS_ID,
  'nsp-pdf-version-container',
  'nsp-side-preview-toggle',
  'nsp-live-preview-wrapper',
  'nsp-live-preview-toggle',
  'nsp-side-preview-container',
  'nsp-side-preview-iframe',
  'nsp-preview-loading',
  'nsp-floating-pdf-buttons',
  'nsp-pdf-preview-btn',
  'nsp-pdf-save-btn',
] as const;

type InstallationClaim = symbol;

interface AdvancedPdfInstallation {
  claims: Set<InstallationClaim>;
  cleanup: () => void;
  root: Document;
  scopeClaims: WeakMap<LifecycleScope, InstallationClaim>;
  url: string;
}

export interface AdvancedPdfRaccoDeckOptions {
  previewFetch?: typeof fetch;
  scope?: LifecycleScope;
  settings?: Record<string, string | number | boolean>;
}

export interface AdvancedPdfRuntimeSettings {
  livePreviewByDefault: boolean;
  livePreviewDelayMs: number;
  previewWidthPercent: number;
  sidePreviewByDefault: boolean;
}

let activeInstallation: AdvancedPdfInstallation | undefined;

const clean = (value: string | null | undefined): string =>
  (value ?? '').trim().replace(/\s+/g, ' ');

function visible(element: HTMLElement): boolean {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (
      (style?.display ?? current.style.display) === 'none' ||
      (style?.visibility ?? current.style.visibility) === 'hidden'
    ) return false;
  }
  return true;
}

const textOf = (element: HTMLElement): string =>
  element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement
    ? element.value
    : element.textContent ?? '';

const templateLike = (text: string): boolean =>
  /<pdf[\s>]|<#(?:list|if|assign|macro)|\$\{[^}]+}/i.test(text);

function safeNetSuiteUrl(
  value: string,
  base: string,
  expectedOrigin?: string,
): URL | undefined {
  try {
    const url = new URL(value, base);
    if (url.protocol !== 'https:' || !isNetSuiteHostname(url.hostname)) return undefined;
    if (expectedOrigin && url.origin !== expectedOrigin) return undefined;
    return url;
  } catch {
    return undefined;
  }
}

function hasSameAdvancedPdfTemplateIdentity(candidate: URL, expected: URL): boolean {
  const expectedIds = expected.searchParams.getAll('id');
  const candidateIds = candidate.searchParams.getAll('id');
  return expected.pathname === ADVANCED_PDF_TEMPLATE_PATH
    && candidate.pathname === ADVANCED_PDF_TEMPLATE_PATH
    && expectedIds.length === 1
    && candidateIds.length === 1
    && candidateIds[0] === expectedIds[0]
    && candidate.origin === expected.origin;
}

function exactAdvancedPdfTemplateId(pageUrl: URL): string | undefined {
  const ids = pageUrl.searchParams.getAll('id');
  const templateId = ids.length === 1 ? ids[0] : undefined;
  return templateId
    && isAdvancedPdfTemplateId(templateId)
    && advancedPdfTemplateUrlMatches(pageUrl.href, templateId)
    ? templateId
    : undefined;
}

function editorValue(element: HTMLElement): string {
  const host = element.closest<HTMLElement>('.ace_editor, .CodeMirror, .cm-content[contenteditable="true"]') ?? element;
  if (host.matches('.ace_editor, .CodeMirror, .cm-content[contenteditable="true"]')) return '';
  return textOf(element);
}

export function advancedPdfEditors(root: ParentNode = document): HTMLElement[] {
  const seen = new Set<HTMLElement>();
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'textarea, .ace_editor, .CodeMirror, .cm-content[contenteditable="true"], [contenteditable="true"]',
    ),
  )
    .map((element) => element.closest<HTMLElement>('.ace_editor, .CodeMirror, .cm-content[contenteditable="true"]') ?? element)
    .filter((element) => !seen.has(element) && Boolean(seen.add(element)))
    .filter(visible)
    .filter(
      (element) =>
        element.matches('.ace_editor, .CodeMirror, .cm-content[contenteditable="true"]') ||
        templateLike(editorValue(element)) ||
        /template|freemarker|source|xml/i.test(
          `${element.id} ${element.className} ${element.getAttribute('name')}`,
        ),
    );
}

export function isAdvancedPdfEditor(
  root: ParentNode = document,
  urlLike = location.href,
): boolean {
  const pageUrl = safeNetSuiteUrl(urlLike, location.href);
  if (!pageUrl) return false;

  const nativeEditor = root.querySelector<HTMLElement>('#pdftemplate-editor');
  const nativeForm = root.querySelector<HTMLFormElement>('#pdftemplate-form');
  if (
    nativeEditor &&
    nativeForm &&
    /\/advancedprint\/pdftemplate\.nl$/i.test(pageUrl.pathname)
  ) {
    return true;
  }

  const pageText = clean(
    (root instanceof Document ? root.body?.textContent : root.textContent) || '',
  );
  return (
    /advanced\s*(pdf|html)|pdf\s*template|pdftemplate\.nl|advancedprint/i.test(
      `${pageUrl.href} ${pageText}`,
    ) && advancedPdfEditors(root).length > 0
  );
}

export function findVisibleNativeControl(
  action: 'preview' | 'save' | 'save-edit',
  root: ParentNode = document,
): HTMLElement | undefined {
  const label =
    action === 'preview'
      ? /^preview$/i
      : action === 'save-edit'
        ? /^save\s*&\s*edit$/i
        : /^save$/i;
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'button, input[type="button"], input[type="submit"], a[href], a[role="button"]',
    ),
  ).find(
    (element) =>
      !element.closest(
        `#${TOOLBAR_ID}, #${PREVIEW_ID}, #${SIDE_PREVIEW_ID}, #${SUGGESTIONS_ID}, #nsp-command-center, [data-nsp-workbench-host], [data-nsp-command-center-host]`,
      ) &&
      visible(element) &&
      element.getAttribute('aria-disabled') !== 'true' &&
      (!(element instanceof HTMLButtonElement || element instanceof HTMLInputElement) ||
        !element.disabled) &&
      label.test(clean(textOf(element))),
  );
}

const COLLAPSED_SAVE_EDIT_ACTION =
  /^javascript:\s*NLMultiButton_doAction\(\s*(['"])multibutton_pdfsubmit\1\s*,\s*(['"])submitedit\2\s*\)\s*;\s*return\s+false\s*;?\s*$/i;

export function findNativeSaveEditControl(
  root: ParentNode = document,
): HTMLElement | undefined {
  const visibleControl = findVisibleNativeControl('save-edit', root);
  if (visibleControl) return visibleControl;
  const collapsedControls = Array.from(
    root.querySelectorAll<HTMLAnchorElement>('a[href]'),
  ).filter(
    (element) =>
      !element.closest(
        `#${TOOLBAR_ID}, #${PREVIEW_ID}, #${SIDE_PREVIEW_ID}, #${SUGGESTIONS_ID}, #nsp-command-center, [data-nsp-workbench-host], [data-nsp-command-center-host]`,
      ) &&
      !visible(element) &&
      element.getAttribute('aria-disabled') !== 'true' &&
      /^save\s*&\s*edit$/i.test(clean(textOf(element))) &&
      COLLAPSED_SAVE_EDIT_ACTION.test(element.getAttribute('href') ?? ''),
  );
  return collapsedControls.length === 1 ? collapsedControls[0] : undefined;
}

export function findSameOriginPreviewUrl(
  root: ParentNode = document,
  origin = location.origin,
): string | undefined {
  const originUrl = safeNetSuiteUrl(origin, origin);
  if (!originUrl) return undefined;
  for (const value of Array.from(
    root.querySelectorAll<HTMLElement>(
      '[data-preview-url], a[href*="preview"], iframe[src*="preview"]',
    ),
  )
    .filter(visible)
    .map(
      (element) =>
        element.getAttribute('data-preview-url') ||
        element.getAttribute('href') ||
        element.getAttribute('src'),
    )
    .filter((value): value is string => Boolean(value))) {
    const url = safeNetSuiteUrl(value, originUrl.href, originUrl.origin);
    if (url) return url.href;
  }
  return undefined;
}

export function readAdvancedPdfVersion(root: ParentNode = document): number | undefined {
  const value = clean(
    root.querySelector<HTMLElement>('#pdftemplate-version-number')?.textContent,
  );
  const version = Number(value);
  return Number.isInteger(version) && version > 0 ? version : undefined;
}

export function advancedPdfVersionUrl(
  urlLike: string,
  selectedVersion: number,
  latestVersion: number,
): string | undefined {
  if (
    !Number.isInteger(selectedVersion) ||
    selectedVersion < 1 ||
    selectedVersion > latestVersion
  ) {
    return undefined;
  }
  const url = safeNetSuiteUrl(urlLike, location.href);
  if (!url) return undefined;
  if (selectedVersion === latestVersion) url.searchParams.delete('version');
  else url.searchParams.set('version', String(selectedVersion));
  return url.href;
}

const HISTORICAL_ADVANCED_PDF_SNIPPETS: Readonly<
  Record<string, AdvancedPdfFixedSnippetId>
> = Object.freeze({
  '<#assign name = value>': 'freemarker-assign',
  '<#if condition>': 'freemarker-if-open',
  '<#list collection as item>': 'freemarker-list-open',
  '<#macro name>': 'freemarker-macro-open',
  '</#if>': 'freemarker-if-close',
  '</#list>': 'freemarker-list-close',
  '</#macro>': 'freemarker-macro-close',
});

export function getAdvancedPdfSuggestions(
  root: ParentNode = document,
  pageWorldValues: readonly string[] = [],
): string[] {
  const tokens = Array.from(
    [...advancedPdfEditors(root).map(editorValue), ...pageWorldValues]
      .join('\n')
      .matchAll(/\$\{([^}]+)\}/g),
    (match) => `\${${match[1].trim()}}`,
  );
  const fixed = Object.keys(HISTORICAL_ADVANCED_PDF_SNIPPETS);
  const existing = [...new Set(tokens)].sort();
  return [...fixed, ...existing.filter((token) => !fixed.includes(token))];
}

function dispatchEditorInput(host: HTMLElement): void {
  (
    host.matches('textarea, [contenteditable="true"]')
      ? host
      : host.querySelector<HTMLElement>('textarea, [contenteditable="true"]')
  )?.dispatchEvent(new Event('input', { bubbles: true }));
}

export function insertAdvancedPdfSuggestion(
  target: HTMLElement,
  suggestion: string,
): boolean {
  const host = target.closest<HTMLElement>('.ace_editor, .CodeMirror, .cm-content[contenteditable="true"]') ?? target;
  if (host instanceof HTMLTextAreaElement) {
    const start = host.selectionStart ?? host.value.length;
    host.setRangeText(suggestion, start, host.selectionEnd ?? start, 'end');
    dispatchEditorInput(host);
    return true;
  }
  if (host.matches('.ace_editor, .CodeMirror, .cm-content[contenteditable="true"]')) return false;
  if (host.getAttribute('contenteditable') === 'true') {
    host.textContent = `${host.textContent ?? ''}${suggestion}`;
    dispatchEditorInput(host);
    return true;
  }
  return false;
}

function advancedPdfEditorKeyForHost(
  root: ParentNode,
  target: HTMLElement,
): string | undefined {
  const host = target.closest<HTMLElement>('.ace_editor, .CodeMirror, .cm-content[contenteditable="true"]') ?? target;
  const adapter = host.matches('.ace_editor')
    ? 'ace'
    : host.matches('.CodeMirror')
      ? 'codemirror'
      : host.matches('.cm-content[contenteditable="true"]')
        ? 'codemirror6'
        : undefined;
  if (!adapter) return undefined;
  const selector = adapter === 'ace'
    ? '.ace_editor'
    : adapter === 'codemirror'
      ? '.CodeMirror'
      : '.cm-content[contenteditable="true"]';
  const index = Array.from(
    root.querySelectorAll<HTMLElement>(selector),
  ).slice(0, ADVANCED_PDF_EDITOR_MAX_COUNT).indexOf(host);
  return index >= 0 ? `${adapter}:${index}` : undefined;
}

function typedAdvancedPdfSuggestion(
  suggestion: string,
  snapshots: ReadonlyMap<string, AdvancedPdfEditorSnapshot>,
  targetSnapshot: AdvancedPdfEditorSnapshot,
): AdvancedPdfEditorSuggestion | undefined {
  const snippetId = HISTORICAL_ADVANCED_PDF_SNIPPETS[suggestion];
  if (snippetId) return { snippetId, type: 'snippet' };
  if (!isAdvancedPdfExistingToken(suggestion)) return undefined;
  const source = [
    targetSnapshot,
    ...Array.from(snapshots.values()).filter(
      (snapshot) => snapshot.editorKey !== targetSnapshot.editorKey,
    ),
  ].find((snapshot) => snapshot.value.includes(suggestion));
  return source
    ? {
        sourceEditorInstanceId: source.editorInstanceId,
        sourceEditorKey: source.editorKey,
        sourceHash: advancedPdfEditorContentHash(source.value),
        token: suggestion,
        type: 'existingToken',
      }
    : undefined;
}

function autocompleteInput(target: HTMLElement): HTMLElement {
  return target.matches('textarea, [contenteditable="true"]')
    ? target
    : target.querySelector<HTMLElement>('textarea, [contenteditable="true"]') ?? target;
}

function button(root: Document, label: string): HTMLButtonElement {
  const element = root.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.style.cssText =
    'border:0;border-radius:5px;padding:6px 10px;background:#fff;color:#243b53;font:600 12px system-ui;cursor:pointer';
  return element;
}

function readBoolean(
  settings: Record<string, string | number | boolean> | undefined,
  keys: readonly string[],
  fallback: boolean,
): boolean {
  for (const key of keys) {
    const value = settings?.[key];
    if (typeof value === 'boolean') return value;
    if (value === 'true' || value === 'T' || value === 1) return true;
    if (value === 'false' || value === 'F' || value === 0) return false;
  }
  return fallback;
}

function readNumber(
  settings: Record<string, string | number | boolean> | undefined,
  keys: readonly string[],
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  for (const key of keys) {
    const raw = settings?.[key];
    if (typeof raw === 'boolean' || raw === undefined || raw === '') continue;
    const value = Number(raw);
    if (Number.isFinite(value)) return Math.min(maximum, Math.max(minimum, value));
  }
  return fallback;
}

export function resolveAdvancedPdfRuntimeSettings(
  settings?: Record<string, string | number | boolean>,
): AdvancedPdfRuntimeSettings {
  return {
    livePreviewByDefault: readBoolean(
      settings,
      ['livePreviewByDefault', 'livePreviewEnabled', 'livePreview'],
      false,
    ),
    livePreviewDelayMs: readNumber(
      settings,
      ['livePreviewDelayMs', 'livePreviewDelay'],
      3000,
      250,
      15000,
    ),
    previewWidthPercent: readNumber(
      settings,
      ['previewWidthPercent', 'previewWidth'],
      45,
      25,
      75,
    ),
    sidePreviewByDefault: readBoolean(
      settings,
      ['sidePreviewByDefault', 'sidePreviewEnabled', 'sidePreview'],
      false,
    ),
  };
}

function autocomplete(
  root: Document,
  signal: AbortSignal,
  currentEditors: () => readonly HTMLElement[],
  currentSuggestions: (target: HTMLElement) => Promise<readonly string[]>,
  insertSuggestion: (target: HTMLElement, suggestion: string) => void,
): () => void {
  let menuLease: OverlayLease | undefined;
  let menuRequest = 0;

  const closeMenu = (): void => {
    menuRequest += 1;
    root.getElementById(SUGGESTIONS_ID)?.remove();
    menuLease?.release();
    menuLease = undefined;
  };

  const onKeydown = (event: KeyboardEvent): void => {
    const eventTarget = event.target;
    if (!(eventTarget instanceof HTMLElement)) return;
    const target = currentEditors().find(
      (editor) => editor === eventTarget || editor.contains(eventTarget),
    );
    if (!target) return;
    const input = autocompleteInput(target);
    const activeMenu = root.getElementById(SUGGESTIONS_ID);
    if (activeMenu && ['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)) {
      const items = Array.from(activeMenu.querySelectorAll<HTMLButtonElement>('button'));
      const active = Number(activeMenu.dataset.activeIndex ?? 0);
      if (event.key === 'Escape') closeMenu();
      else if (event.key === 'Enter') {
        items[Math.max(0, Math.min(active, items.length - 1))]?.click();
      } else if (items.length) {
        activeMenu.dataset.activeIndex = String(
          (active + (event.key === 'ArrowDown' ? 1 : -1) + items.length) %
            items.length,
        );
      }
      event.stopPropagation();
      event.preventDefault();
      return;
    }
    if ((!event.ctrlKey && !event.metaKey) || event.key !== ' ') return;
    closeMenu();
    const request = menuRequest;
    event.stopPropagation();
    event.preventDefault();
    void currentSuggestions(target).then((suggestions) => {
      if (
        signal.aborted
        || request !== menuRequest
        || !target.isConnected
        || !currentEditors().includes(target)
      ) return;
      menuLease = claimOverlay({
        document: root,
        owner: 'advanced-pdf-template-documenter',
        slot: 'autocomplete',
        layer: OVERLAY_LAYER.panel,
        lane: OVERLAY_LANE.free,
      });
      const menu = root.createElement('div');
      menu.id = SUGGESTIONS_ID;
      menu.textContent = '';
      menu.dataset.activeIndex = '0';
      menu.style.cssText =
        'max-width:320px;padding:6px;background:#102a43;color:#fff;border-radius:6px;font:12px monospace';
      const visibleSuggestions = [
        ...suggestions.filter((suggestion) =>
          Object.prototype.hasOwnProperty.call(
            HISTORICAL_ADVANCED_PDF_SNIPPETS,
            suggestion,
          )),
        ...suggestions
          .filter((suggestion) =>
            !Object.prototype.hasOwnProperty.call(
              HISTORICAL_ADVANCED_PDF_SNIPPETS,
              suggestion,
            ))
          .slice(0, 8),
      ];
      for (const suggestion of visibleSuggestions) {
        const item = button(root, suggestion);
        item.style.cssText =
          'display:block;width:100%;text-align:left;background:transparent;color:inherit;border:0;padding:4px;cursor:pointer';
        item.addEventListener(
          'click',
          () => {
            closeMenu();
            insertSuggestion(target, suggestion);
          },
          { signal },
        );
        menu.append(item);
      }
      menuLease.host.append(menu);
      const box = input.getBoundingClientRect();
      const menuBox = menu.getBoundingClientRect();
      const viewportWidth = root.defaultView?.innerWidth ?? root.documentElement.clientWidth;
      const viewportHeight = root.defaultView?.innerHeight ?? root.documentElement.clientHeight;
      const edge = 8;
      const maxLeft = Math.max(edge, viewportWidth - Math.max(menuBox.width, 1) - edge);
      const maxTop = Math.max(edge, viewportHeight - Math.max(menuBox.height, 1) - edge);
      menu.style.position = 'fixed';
      menu.style.left = `${Math.min(Math.max(edge, box.left), maxLeft)}px`;
      menu.style.top = `${Math.min(Math.max(edge, box.bottom + 4), maxTop)}px`;
    });
  };

  signal.addEventListener('abort', closeMenu, { once: true });
  root.addEventListener('keydown', onKeydown, { capture: true, signal });
  return closeMenu;
}

function releaseInstallationClaim(
  installation: AdvancedPdfInstallation,
  claim: InstallationClaim,
): void {
  installation.claims.delete(claim);
  if (installation.claims.size === 0) installation.cleanup();
}

function claimInstallation(
  installation: AdvancedPdfInstallation,
  scope?: LifecycleScope,
): void {
  if (!scope) {
    installation.claims.add(DIRECT_CLAIM);
    return;
  }
  if (installation.scopeClaims.has(scope)) return;
  const claim = Symbol('advanced-pdf-scope');
  installation.scopeClaims.set(scope, claim);
  installation.claims.add(claim);
  scope.add(() => releaseInstallationClaim(installation, claim));
}

function removeOwnedNodes(root: Document): void {
  for (const id of OWNED_IDS) root.getElementById(id)?.remove();
}

export function cleanupAdvancedPdfRaccoDeck(root: Document = document): void {
  if (activeInstallation?.root === root) activeInstallation.cleanup();
  removeOwnedNodes(root);
}

export function installAdvancedPdfRaccoDeck(
  root: Document = document,
  urlLike = location.href,
  options: AdvancedPdfRaccoDeckOptions = {},
): boolean {
  const pageUrl = safeNetSuiteUrl(urlLike, location.href);
  const templateId = pageUrl ? exactAdvancedPdfTemplateId(pageUrl) : undefined;
  if (
    !pageUrl
    || !templateId
    || !root.body
    || !isAdvancedPdfEditor(root, pageUrl.href)
  ) return false;
  const validatedPageUrl = pageUrl;
  const documentUrlAtInstall = root.defaultView?.location.href
    ? safeNetSuiteUrl(root.defaultView.location.href, pageUrl.href)
    : undefined;
  if (
    documentUrlAtInstall
    && !hasSameAdvancedPdfTemplateIdentity(documentUrlAtInstall, validatedPageUrl)
  ) return false;

  if (
    activeInstallation?.root === root &&
    activeInstallation.url === pageUrl.href &&
    root.getElementById(TOOLBAR_ID)
  ) {
    claimInstallation(activeInstallation, options.scope);
    return true;
  }

  activeInstallation?.cleanup();
  removeOwnedNodes(root);

  const controller = new AbortController();
  const { signal } = controller;
  const settings = resolveAdvancedPdfRuntimeSettings(options.settings);
  let editors = advancedPdfEditors(root);
  const editorSnapshots = new WeakMap<HTMLElement, string>();
  for (const editor of editors) editorSnapshots.set(editor, editorValue(editor));

  const nativeForm = root.querySelector<HTMLFormElement>('#pdftemplate-form');
  const nativeAction = root.querySelector<HTMLInputElement>('#pdftemplate-action');
  const nativeEditor = root.querySelector<HTMLElement>('#pdftemplate-editor');
  const editorDesktop = root.querySelector<HTMLElement>('#pdftemplate-desktop');
  let nativeRichTextEditor = nativeEditor?.querySelector<HTMLElement>('.uir-rteditor');
  let originalRichTextEditorHeight = nativeRichTextEditor?.style.height ?? '';
  let originalRichTextEditorMinHeight = nativeRichTextEditor?.style.minHeight ?? '';
  const original = {
    desktopDisplay: editorDesktop?.style.display ?? '',
    editorDisplay: nativeEditor?.style.display ?? '',
    editorMinHeight: nativeEditor?.style.minHeight ?? '',
    editorVerticalAlign: nativeEditor?.style.verticalAlign ?? '',
    editorWidth: nativeEditor?.style.width ?? '',
  };

  let cleaned = false;
  let livePreviewTimer: number | undefined;
  let sidePreviewActive = false;
  let livePreviewActive = false;
  let sidePreview: HTMLElement | undefined;
  let sideFrame: HTMLIFrameElement | undefined;
  let sidePreviewObjectUrl: string | undefined;
  let sidePlaceholder: HTMLElement | undefined;
  let sideDivider: HTMLElement | undefined;
  let sideLoading: HTMLElement | undefined;
  let sideToggle: HTMLInputElement | undefined;
  let liveToggle: HTMLInputElement | undefined;
  let liveLabel: HTMLLabelElement | undefined;
  let toolbarLease: OverlayLease | undefined;
  let floatingPreviewLease: OverlayLease | undefined;
  let disposeSidePreviewLayer: (() => void) | undefined;
  let disposeAutocomplete: (() => void) | undefined;
  let previewWidthPercent = settings.previewWidthPercent;
  let nativeEditorBaselineHeight: number | undefined;
  let richTextEditorBaselineHeight: number | undefined;
  let previewSequence = 0;
  let previewDirty = false;
  let sidePreviewPrimed = false;
  let dividerDragController: AbortController | undefined;
  let editorObserver: MutationObserver | undefined;
  let editorRescanScheduled = false;
  let editorRescanAgain = false;
  let pageSnapshotGeneration = 0;
  let latestPageSnapshots = new Map<string, AdvancedPdfEditorSnapshot>();
  const initialPageSnapshotsByHost = new WeakMap<
    HTMLElement,
    AdvancedPdfEditorSnapshot
  >();
  let initialPageSnapshotPromise:
    | Promise<Map<string, AdvancedPdfEditorSnapshot> | undefined>
    | undefined;
  const pendingEditorWrites = new Set<HTMLElement>();
  const terminalEditorWrites = new Set<string>();
  const editorBindings = new Map<
    HTMLElement,
    { controller: AbortController; input: HTMLElement }
  >();
  interface PendingSidePreview {
    controller: AbortController;
    frame: HTMLIFrameElement;
    formAction: string | null;
    formTarget: string | null;
    id: number;
    nativeActionValue: string;
    submitted: boolean;
    timeoutId: number | undefined;
  }
  let pendingSidePreview: PendingSidePreview | undefined;

  const readPageWorldSnapshots = async (): Promise<
    Map<string, AdvancedPdfEditorSnapshot> | undefined
  > => {
    const result = await readAdvancedPdfEditorSnapshots(templateId);
    if (
      signal.aborted
      || cleaned
      || !result.ok
      || result.data.templateId !== templateId
    ) return undefined;
    return new Map(
      result.data.snapshots.map((snapshot) => [snapshot.editorKey, snapshot]),
    );
  };

  const captureInitialPageWorldSnapshots = (): Promise<
    Map<string, AdvancedPdfEditorSnapshot> | undefined
  > => {
    return readPageWorldSnapshots().then((snapshots) => {
      if (!snapshots || signal.aborted || cleaned) return undefined;
      for (const snapshot of snapshots.values()) {
        const [adapter] = snapshot.editorKey.split(':');
        const index = Number(snapshot.editorKey.split(':')[1]);
        const selector = adapter === 'ace'
          ? '.ace_editor'
          : adapter === 'codemirror'
            ? '.CodeMirror'
            : '.cm-content[contenteditable="true"]';
        const host = Array.from(
          root.querySelectorAll<HTMLElement>(selector),
        ).slice(0, ADVANCED_PDF_EDITOR_MAX_COUNT)[index];
        if (host && !initialPageSnapshotsByHost.has(host)) {
          initialPageSnapshotsByHost.set(host, snapshot);
        }
      }
      if (latestPageSnapshots.size === 0) latestPageSnapshots = snapshots;
      return snapshots;
    });
  };

  const ensureInitialPageWorldSnapshots = async (
    requiredHost?: HTMLElement,
  ): Promise<Map<string, AdvancedPdfEditorSnapshot> | undefined> => {
    if (!initialPageSnapshotPromise) {
      initialPageSnapshotPromise = captureInitialPageWorldSnapshots();
    }
    const currentRequest = initialPageSnapshotPromise;
    const snapshots = await currentRequest;
    if (
      !snapshots
      || !requiredHost
      || initialPageSnapshotsByHost.has(requiredHost)
      || cleaned
      || signal.aborted
    ) return snapshots;
    if (initialPageSnapshotPromise !== currentRequest) {
      return ensureInitialPageWorldSnapshots(requiredHost);
    }
    const extensionRequest = captureInitialPageWorldSnapshots();
    initialPageSnapshotPromise = extensionRequest;
    return extensionRequest;
  };

  const refreshPageWorldSnapshots = async (): Promise<
    Map<string, AdvancedPdfEditorSnapshot> | undefined
  > => {
    const generation = ++pageSnapshotGeneration;
    const snapshots = await readPageWorldSnapshots();
    if (
      signal.aborted
      || cleaned
      || generation !== pageSnapshotGeneration
      || !snapshots
    ) return undefined;
    latestPageSnapshots = snapshots;
    return snapshots;
  };

  const closeFloatingPreview = (): void => {
    root.getElementById(PREVIEW_ID)?.remove();
    floatingPreviewLease?.release();
    floatingPreviewLease = undefined;
  };

  const restoreSidePreviewFormState = (pending: PendingSidePreview): void => {
    if (!nativeForm || !nativeAction) return;
    if (pending.formTarget === null) nativeForm.removeAttribute('target');
    else nativeForm.setAttribute('target', pending.formTarget);
    if (pending.formAction === null) nativeForm.removeAttribute('action');
    else nativeForm.setAttribute('action', pending.formAction);
    nativeAction.value = pending.nativeActionValue;
  };
  const clearLivePreviewTimer = (): void => {
    if (livePreviewTimer === undefined) return;
    root.defaultView?.clearTimeout(livePreviewTimer);
    livePreviewTimer = undefined;
  };
  const stopDividerDrag = (): void => {
    dividerDragController?.abort();
    dividerDragController = undefined;
  };
  const revokeSidePreviewObjectUrl = (): void => {
    if (sidePreviewObjectUrl) {
      root.defaultView?.URL.revokeObjectURL(sidePreviewObjectUrl);
      sidePreviewObjectUrl = undefined;
    }
  };
  const resetSidePreviewFrame = (): void => {
    sideFrame?.remove();
    sideFrame = undefined;
    revokeSidePreviewObjectUrl();
    if (sidePreview && sidePlaceholder && !sidePlaceholder.isConnected) {
      sidePreview.append(sidePlaceholder);
    }
  };
  const cancelPendingSidePreview = (): void => {
    const pending = pendingSidePreview;
    pendingSidePreview = undefined;
    previewDirty = false;
    if (pending?.timeoutId !== undefined) {
      root.defaultView?.clearTimeout(pending.timeoutId);
    }
    pending?.controller.abort();
    if (pending) restoreSidePreviewFormState(pending);
    if (sideLoading) sideLoading.style.display = 'none';
    resetSidePreviewFrame();
  };
  const cleanup = (): void => {
    if (cleaned) return;
    cleaned = true;
    pageSnapshotGeneration += 1;
    pendingEditorWrites.clear();
    terminalEditorWrites.clear();
    sidePreviewActive = false;
    livePreviewActive = false;
    cancelPendingSidePreview();
    stopDividerDrag();
    editorObserver?.disconnect();
    editorObserver = undefined;
    for (const binding of editorBindings.values()) binding.controller.abort();
    editorBindings.clear();
    controller.abort();
    disposeAutocomplete?.();
    disposeAutocomplete = undefined;
    closeFloatingPreview();
    disposeSidePreviewLayer?.();
    disposeSidePreviewLayer = undefined;
    toolbarLease?.release();
    toolbarLease = undefined;
    clearLivePreviewTimer();
    if (editorDesktop) editorDesktop.style.display = original.desktopDisplay;
    if (nativeEditor) {
      nativeEditor.style.display = original.editorDisplay;
      nativeEditor.style.minHeight = original.editorMinHeight;
      nativeEditor.style.verticalAlign = original.editorVerticalAlign;
      nativeEditor.style.width = original.editorWidth;
    }
    if (nativeRichTextEditor) {
      nativeRichTextEditor.style.height = originalRichTextEditorHeight;
      nativeRichTextEditor.style.minHeight = originalRichTextEditorMinHeight;
    }
    removeOwnedNodes(root);
    if (activeInstallation === installation) activeInstallation = undefined;
    installation.claims.clear();
  };
  const installation: AdvancedPdfInstallation = {
    claims: new Set(),
    cleanup,
    root,
    scopeClaims: new WeakMap(),
    url: pageUrl.href,
  };
  activeInstallation = installation;
  claimInstallation(installation, options.scope);

  const status = root.createElement('span');
  status.id = PREVIEW_STATUS_ID;
  status.setAttribute('role', 'status');
  status.style.cssText = 'max-width:260px;color:#fff;font:11px system-ui';

  const setStatus = (message: string): void => {
    if (cleaned || signal.aborted) return;
    status.textContent = message;
  };

  const insertSuggestion = (target: HTMLElement, suggestion: string): void => {
    const editorKey = advancedPdfEditorKeyForHost(root, target);
    if (!editorKey) {
      insertAdvancedPdfSuggestion(target, suggestion);
      return;
    }
    if (pendingEditorWrites.has(target)) return;
    pendingEditorWrites.add(target);
    void (async () => {
      const baseline = await ensureInitialPageWorldSnapshots(target);
      if (cleaned || signal.aborted) return;
      if (!baseline) throw new Error('The Advanced PDF editor baseline is unavailable.');
      const snapshots = await refreshPageWorldSnapshots();
      if (cleaned || signal.aborted) return;
      if (!snapshots) throw new Error('The Advanced PDF editor snapshot is unavailable.');
      const currentEditorKey = advancedPdfEditorKeyForHost(root, target);
      if (currentEditorKey !== editorKey) {
        throw new Error('The editor order changed before insertion.');
      }
      const snapshot = snapshots.get(currentEditorKey);
      const typedSuggestion = snapshot
        ? typedAdvancedPdfSuggestion(suggestion, snapshots, snapshot)
        : undefined;
      if (!snapshot || !typedSuggestion) {
        throw new Error('The selected suggestion is not valid for this editor.');
      }
      if (terminalEditorWrites.has(snapshot.editorInstanceId)) {
        throw new Error(
          'A previous insertion may have been applied but could not be verified. Reload the page or reactivate the feature before retrying this editor.',
        );
      }
      const result = await runAdvancedPdfWriteOperation({
        currentHash: advancedPdfEditorContentHash(snapshot.value),
        editorInstanceId: snapshot.editorInstanceId,
        editorKey: currentEditorKey,
        kind: 'advancedPdfEditorInsert',
        suggestion: typedSuggestion,
        templateId,
        url: pageUrl.href,
      });
      if (!result.ok) throw new Error(result.error);
      if (cleaned || signal.aborted) return;
      if (
        result.data.kind === 'advancedPdfEditorInsert'
        && result.data.outcome === 'mutation-unverified'
      ) {
        terminalEditorWrites.add(snapshot.editorInstanceId);
        setStatus(
          'The suggestion may have been applied, but the editor mutation could not be verified. Reload the page or reactivate the feature before retrying this editor.',
        );
        return;
      }
      scheduleLivePreview();
      await refreshPageWorldSnapshots();
    })()
      .catch((error) => {
        setStatus(
          error instanceof Error
            ? `Advanced PDF autocomplete could not insert the suggestion: ${error.message}`
            : 'Advanced PDF autocomplete could not insert the suggestion.',
        );
      })
      .finally(() => {
        pendingEditorWrites.delete(target);
      });
  };

  const resizeSidePreview = (): void => {
    if (!sidePreviewActive || !nativeEditor || !sidePreview) return;
    previewWidthPercent = Math.min(75, Math.max(25, previewWidthPercent));
    const parentWidth = sidePreview.parentElement?.getBoundingClientRect().width ||
      root.defaultView?.innerWidth || 1200;
    const dividerWidth = sideDivider?.getBoundingClientRect().width || 8;
    const frameWidth = Math.round(parentWidth * (previewWidthPercent / 100));
    // NetSuite's Classic desktop owns more than the editor. Turning that
    // entire container into a flex row reflows its native palette/canvas
    // children and can push the preview below a compressed editor. Preserve
    // the native block flow and leave the same small inline-layout allowance
    // used by the pre-P1 side preview.
    const editorWidth = Math.max(
      320,
      Math.round(parentWidth - frameWidth - dividerWidth - 47),
    );
    const currentRichTextEditor = nativeEditor.querySelector<HTMLElement>('.uir-rteditor');
    if (currentRichTextEditor !== nativeRichTextEditor) {
      if (nativeRichTextEditor?.isConnected) {
        nativeRichTextEditor.style.height = originalRichTextEditorHeight;
        nativeRichTextEditor.style.minHeight = originalRichTextEditorMinHeight;
      }
      nativeRichTextEditor = currentRichTextEditor ?? undefined;
      originalRichTextEditorHeight = nativeRichTextEditor?.style.height ?? '';
      originalRichTextEditorMinHeight = nativeRichTextEditor?.style.minHeight ?? '';
      richTextEditorBaselineHeight = undefined;
    }
    const nativeEditorRect = nativeEditor.getBoundingClientRect();
    const nativeEditorHeight = Math.round(nativeEditorRect.height);
    if (nativeEditorBaselineHeight === undefined && nativeEditorHeight > 0) {
      nativeEditorBaselineHeight = nativeEditorHeight;
    }
    const availableViewportHeight = nativeEditorRect.top > 0
      ? Math.round((root.defaultView?.innerHeight ?? 800) - nativeEditorRect.top - 24)
      : 0;
    // Classic fixes its TinyMCE host to roughly 400px. Expand both columns to
    // the actually available viewport height so the page does not reserve a
    // large blank band below the editor/preview pair. Preserve a measurable
    // taller native canvas and cap the owned layout for unusually tall views.
    const frameHeight = Math.min(
      1200,
      Math.max(320, nativeEditorBaselineHeight ?? nativeEditorHeight, availableViewportHeight),
    );
    const richTextEditorRect = nativeRichTextEditor?.getBoundingClientRect();
    const measuredRichTextEditorHeight = Math.round(richTextEditorRect?.height ?? 0);
    const inlineRichTextEditorHeight = Number.parseFloat(
      nativeRichTextEditor?.style.height ?? '',
    );
    const richTextEditorHeight = measuredRichTextEditorHeight > 0
      ? measuredRichTextEditorHeight
      : Number.isFinite(inlineRichTextEditorHeight)
        ? Math.round(inlineRichTextEditorHeight)
        : 0;
    if (richTextEditorBaselineHeight === undefined && richTextEditorHeight > 0) {
      richTextEditorBaselineHeight = richTextEditorHeight;
    }
    const nativeEditorOverhead = richTextEditorBaselineHeight !== undefined
      ? Math.max(
        0,
        (nativeEditorBaselineHeight ?? nativeEditorHeight) - richTextEditorBaselineHeight,
      )
      : 0;
    const availableRichTextEditorHeight = (richTextEditorRect?.top ?? 0) > 0
      ? Math.round(
        (root.defaultView?.innerHeight ?? 800) - (richTextEditorRect?.top ?? 0) - 24,
      )
      : 0;
    const targetRichTextEditorMinHeight = Math.min(
      1200,
      Math.max(
        320,
        availableRichTextEditorHeight > 0
          ? availableRichTextEditorHeight
          : frameHeight - nativeEditorOverhead,
      ),
    );
    nativeEditor.style.width = `${editorWidth}px`;
    nativeEditor.style.minHeight = `${frameHeight}px`;
    if (nativeRichTextEditor && richTextEditorHeight > 0) {
      nativeRichTextEditor.style.height = originalRichTextEditorHeight;
      nativeRichTextEditor.style.minHeight = `${targetRichTextEditorMinHeight}px`;
    }
    sidePreview.style.width = `${frameWidth}px`;
    sideDivider?.setAttribute('aria-valuenow', String(Math.round(previewWidthPercent)));
    if (sideDivider) sideDivider.style.height = `${frameHeight}px`;
    if (sideFrame) sideFrame.style.height = `${frameHeight}px`;
    if (sidePlaceholder) sidePlaceholder.style.minHeight = `${frameHeight}px`;
  };

  const completeSidePreview = (
    id: number,
    frame: HTMLIFrameElement,
    outcome: 'cancelled' | 'error' | 'invalid-target' | 'load' | 'timeout',
  ): void => {
    const pending = pendingSidePreview;
    if (!pending || pending.id !== id || pending.frame !== frame) return;
    if (pending.timeoutId !== undefined) {
      root.defaultView?.clearTimeout(pending.timeoutId);
    }
    pendingSidePreview = undefined;
    pending.controller.abort();
    restoreSidePreviewFormState(pending);
    if (sideLoading) sideLoading.style.display = 'none';
    if (outcome === 'cancelled') {
      setStatus(
        t(
          'advancedPdfPreviewSubmitCancelled',
          'NetSuite cancelled the template preview submission.',
        ),
      );
    } else if (outcome === 'invalid-target') {
      setStatus(
        t(
          'advancedPdfPreviewInvalidTarget',
          'Preview was not submitted because the NetSuite form target is invalid.',
        ),
      );
    } else if (outcome === 'error') {
      setStatus(
        t(
          'advancedPdfPreviewLoadFailed',
          'NetSuite could not load the template preview.',
        ),
      );
    } else if (outcome === 'timeout') {
      setStatus(
        t(
          'advancedPdfPreviewTimedOut',
          'The template preview timed out. You can try Preview again.',
        ),
      );
    } else {
      setStatus('');
    }
    if (outcome !== 'load') resetSidePreviewFrame();
    const rerun = previewDirty && sidePreviewActive;
    previewDirty = false;
    if (rerun) {
      livePreviewTimer = root.defaultView?.setTimeout(() => triggerSidePreview(), 0);
    }
  };

  const createSidePreviewFrame = (
    id: number,
    transactionController: AbortController,
  ): HTMLIFrameElement => {
    const frame = root.createElement('iframe');
    frame.id = SIDE_PREVIEW_FRAME_ID;
    frame.name = `${SIDE_PREVIEW_FRAME_ID}-${id}`;
    frame.title = t('advancedPdfPreviewTitle', 'Native Advanced PDF preview');
    frame.referrerPolicy = 'same-origin';
    frame.setAttribute('sandbox', ADVANCED_PDF_PREVIEW_SANDBOX);
    frame.srcdoc = ADVANCED_PDF_PREVIEW_BOOTSTRAP_DOCUMENT;
    frame.style.cssText = 'display:block;width:100%;min-height:320px;border:0';
    frame.dataset.nspPreviewTransaction = String(id);
    frame.dataset.nspAwaitingInitialLoad = '1';
    frame.addEventListener(
      'load',
      () => {
        // The sandbox intentionally omits allow-same-origin, so even the
        // parent cannot inspect the initial srcdoc URL. The first load is
        // nevertheless deterministic: srcdoc is assigned before insertion,
        // and the native form is submitted only from this branch.
        if (frame.dataset.nspAwaitingInitialLoad === '1') {
          delete frame.dataset.nspAwaitingInitialLoad;
          startSidePreviewRequest(id, frame);
          return;
        }
        if (pendingSidePreview?.submitted) completeSidePreview(id, frame, 'load');
      },
      { signal: transactionController.signal },
    );
    frame.addEventListener(
      'error',
      () => completeSidePreview(id, frame, 'error'),
      { once: true, signal: transactionController.signal },
    );
    return frame;
  };

  const previewErrorDocument = (message: string): string => {
    const parsed = new DOMParser()
      .parseFromString(message, 'text/html')
      .body.textContent
      ?.replace(/\s+/g, ' ')
      .trim() || 'NetSuite could not generate the PDF preview.';
    const escaped = parsed
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
    return `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:20px;background:#fff7ed;color:#7c2d12;font:14px/1.5 system-ui}h1{font-size:17px;margin:0 0 12px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.5 ui-monospace,monospace}</style><h1>NetSuite PDF preview error</h1><pre>${escaped}</pre>`;
  };

  const fetchSidePreview = async (
    id: number,
    frame: HTMLIFrameElement,
    submittedAction: URL,
    previewFetch: typeof fetch,
  ): Promise<boolean> => {
    const pending = pendingSidePreview;
    const view = root.defaultView;
    if (
      !pending
      || pending.id !== id
      || pending.frame !== frame
      || !nativeForm
      || !nativeAction
      || !view
    ) return false;

    nativeAction.value = 'PREVIEW';
    const body = new FormData(nativeForm);
    restoreSidePreviewFormState(pending);
    pending.submitted = true;
    const response = await previewFetch(submittedAction.href, {
      body,
      credentials: 'same-origin',
      method: 'POST',
      redirect: 'follow',
      signal: pending.controller.signal,
    });
    if (!response.ok) throw new Error(`Preview request failed with HTTP ${response.status}.`);
    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (pendingSidePreview !== pending || pending.controller.signal.aborted) return true;
    const isPdf = contentType.includes('application/pdf')
      && bytes.length >= 5
      && String.fromCharCode(...bytes.slice(0, 5)) === '%PDF-';
    if (isPdf) {
      revokeSidePreviewObjectUrl();
      sidePreviewObjectUrl = view.URL.createObjectURL(
        new Blob([bytes], { type: 'application/pdf' }),
      );
      frame.removeAttribute('sandbox');
      frame.removeAttribute('srcdoc');
      frame.src = sidePreviewObjectUrl;
      return true;
    }
    const text = new TextDecoder().decode(bytes);
    if (contentType.includes('json') || /^\s*\{/.test(text)) {
      try {
        const payload = JSON.parse(text) as { errorMessage?: unknown };
        if (typeof payload.errorMessage === 'string') {
          frame.srcdoc = previewErrorDocument(payload.errorMessage);
          return true;
        }
      } catch {
        // Fall back to NetSuite's native form transport for unknown responses.
      }
    }
    pending.submitted = false;
    return false;
  };

  function startSidePreviewRequest(id: number, frame: HTMLIFrameElement): void {
    const pending = pendingSidePreview;
    if (!pending || pending.id !== id || pending.frame !== frame || !nativeForm) return;
    const submittedAction = safeNetSuiteUrl(
      nativeForm.getAttribute('action') || validatedPageUrl.href,
      validatedPageUrl.href,
      validatedPageUrl.origin,
    );
    if (!submittedAction || !hasSameAdvancedPdfTemplateIdentity(submittedAction, validatedPageUrl)) {
      completeSidePreview(id, frame, 'invalid-target');
      return;
    }
    const view = root.defaultView;
    const previewFetch = options.previewFetch
      ?? (
        view
        && view.location.origin === submittedAction.origin
        && typeof view.fetch === 'function'
          ? view.fetch.bind(view)
          : undefined
      );
    if (!previewFetch) {
      submitSidePreviewViaForm(id, frame);
      return;
    }
    void fetchSidePreview(id, frame, submittedAction, previewFetch)
      .then((handled) => {
        if (!handled && pendingSidePreview === pending) submitSidePreviewViaForm(id, frame);
      })
      .catch(() => {
        if (pendingSidePreview !== pending || pending.controller.signal.aborted) return;
        pending.submitted = false;
        submitSidePreviewViaForm(id, frame);
      });
  }

  function submitSidePreviewViaForm(id: number, frame: HTMLIFrameElement): void {
    const pending = pendingSidePreview;
    if (
      !pending
      || pending.id !== id
      || pending.frame !== frame
      || pending.submitted
      || !nativeForm
      || !nativeAction
    ) return;
    const submittedAction = safeNetSuiteUrl(
      nativeForm.getAttribute('action') || validatedPageUrl.href,
      validatedPageUrl.href,
      validatedPageUrl.origin,
    );
    if (!submittedAction || !hasSameAdvancedPdfTemplateIdentity(submittedAction, validatedPageUrl)) {
      completeSidePreview(id, frame, 'invalid-target');
      return;
    }
    nativeAction.value = 'PREVIEW';
    nativeForm.target = frame.name;
    let observedSubmit: Event | undefined;
    let invalidSubmitTarget = false;
    const observeSubmit = (event: Event): void => {
      observedSubmit = event;
      const liveSubmittedAction = safeNetSuiteUrl(
        nativeForm.getAttribute('action') || validatedPageUrl.href,
        validatedPageUrl.href,
        validatedPageUrl.origin,
      );
      if (
        !liveSubmittedAction
        || !hasSameAdvancedPdfTemplateIdentity(liveSubmittedAction, validatedPageUrl)
      ) {
        invalidSubmitTarget = true;
        event.preventDefault();
      }
    };
    nativeForm.addEventListener('submit', observeSubmit, { once: true });
    try {
      pending.submitted = true;
      if (typeof nativeForm.requestSubmit === 'function') nativeForm.requestSubmit();
      else nativeForm.submit();
      if (invalidSubmitTarget) {
        completeSidePreview(id, frame, 'invalid-target');
      } else if (observedSubmit?.defaultPrevented) {
        completeSidePreview(id, frame, 'cancelled');
      }
    } catch {
      completeSidePreview(id, frame, 'error');
      setStatus(
        t(
          'advancedPdfPreviewSubmitFailed',
          'NetSuite could not submit the template preview.',
        ),
      );
    } finally {
      nativeForm.removeEventListener('submit', observeSubmit);
      restoreSidePreviewFormState(pending);
    }
  }

  function triggerSidePreview(): void {
    clearLivePreviewTimer();
    if (cleaned || signal.aborted) return;
    if (
      !sidePreviewActive ||
      !nativeForm ||
      !nativeAction ||
      !sidePreview ||
      !sideLoading
    ) {
      return;
    }
    if (pendingSidePreview) {
      previewDirty = true;
      return;
    }
    const formAction = safeNetSuiteUrl(
      nativeForm.getAttribute('action') || validatedPageUrl.href,
      validatedPageUrl.href,
      validatedPageUrl.origin,
    );
    const livePageUrl = documentUrlAtInstall && root.defaultView?.location.href
      ? safeNetSuiteUrl(root.defaultView.location.href, validatedPageUrl.href)
      : undefined;
    if (
      !formAction
      || !hasSameAdvancedPdfTemplateIdentity(formAction, validatedPageUrl)
      || (documentUrlAtInstall && (
        !livePageUrl
        || !hasSameAdvancedPdfTemplateIdentity(livePageUrl, documentUrlAtInstall)
      ))
    ) {
      setStatus(
        t(
          'advancedPdfPreviewInvalidTarget',
          'Preview was not submitted because the NetSuite form target is invalid.',
        ),
      );
      return;
    }
    sidePreviewPrimed = true;
    const id = ++previewSequence;
    const transactionController = new AbortController();
    const nextFrame = createSidePreviewFrame(id, transactionController);
    const pending: PendingSidePreview = {
      controller: transactionController,
      frame: nextFrame,
      formAction: nativeForm.getAttribute('action'),
      formTarget: nativeForm.getAttribute('target'),
      id,
      nativeActionValue: nativeAction.value,
      submitted: false,
      timeoutId: undefined,
    };
    pendingSidePreview = pending;
    revokeSidePreviewObjectUrl();
    if (sideFrame?.isConnected) sideFrame.replaceWith(nextFrame);
    else if (sidePlaceholder?.isConnected) sidePlaceholder.replaceWith(nextFrame);
    else sidePreview.append(nextFrame);
    sideFrame = nextFrame;
    resizeSidePreview();
    sideLoading.style.display = 'flex';
    pending.timeoutId = root.defaultView?.setTimeout(
      () => completeSidePreview(id, nextFrame, 'timeout'),
      ADVANCED_PDF_SIDE_PREVIEW_TIMEOUT_MS,
    );
  }

  const scheduleLivePreview = (): void => {
    clearLivePreviewTimer();
    if (!livePreviewActive || !sidePreviewActive || !sidePreviewPrimed) return;
    livePreviewTimer = root.defaultView?.setTimeout(
      triggerSidePreview,
      settings.livePreviewDelayMs,
    );
  };

  const deactivateSidePreview = (): void => {
    sidePreviewActive = false;
    livePreviewActive = false;
    sidePreviewPrimed = false;
    clearLivePreviewTimer();
    cancelPendingSidePreview();
    stopDividerDrag();
    if (sideToggle) sideToggle.checked = false;
    if (liveToggle) liveToggle.checked = false;
    if (liveLabel) liveLabel.hidden = true;
    if (sidePreview) sidePreview.style.display = 'none';
    if (sideDivider) sideDivider.style.display = 'none';
    if (editorDesktop) editorDesktop.style.display = original.desktopDisplay;
    if (nativeEditor) {
      nativeEditor.style.display = original.editorDisplay;
      nativeEditor.style.minHeight = original.editorMinHeight;
      nativeEditor.style.verticalAlign = original.editorVerticalAlign;
      nativeEditor.style.width = original.editorWidth;
    }
    if (nativeRichTextEditor) {
      nativeRichTextEditor.style.height = originalRichTextEditorHeight;
      nativeRichTextEditor.style.minHeight = originalRichTextEditorMinHeight;
    }
  };

  const activateSidePreview = (submitPreview = true): void => {
    if (!nativeEditor || !nativeForm || !nativeAction || !sidePreview) return;
    sidePreviewActive = true;
    if (sideToggle) sideToggle.checked = true;
    if (liveLabel) liveLabel.hidden = false;
    if (editorDesktop) editorDesktop.style.display = 'block';
    nativeEditor.style.display = 'inline-block';
    nativeEditor.style.verticalAlign = 'top';
    if (sideDivider) sideDivider.style.display = 'inline-block';
    sidePreview.style.display = 'inline-block';
    resizeSidePreview();
    if (submitPreview) triggerSidePreview();
  };

  const openGenericPreview = (): void => {
    const nativeControl = findVisibleNativeControl('preview', root);
    closeFloatingPreview();
    if (!nativeControl) {
      // Some Classic templates expose only the form action (no separately visible
      // Preview control). Reuse the constrained native form-to-owned-iframe path
      // instead of claiming that Preview is unavailable.
      if (nativeForm && nativeAction && sidePreview) {
        activateSidePreview();
        return;
      }
      setStatus(
        t(
          'advancedPdfPreviewUnavailable',
          'NetSuite does not expose a visible Preview control on this template.',
        ),
      );
      return;
    }
    const url = findSameOriginPreviewUrl(root, pageUrl.origin);
    nativeControl.click();
    if (!url) {
      setStatus(
        t(
          'advancedPdfPreviewFallback',
          'Native Preview opened. NetSuite did not expose an embeddable same-origin preview URL.',
        ),
      );
      return;
    }
    setStatus('');
    floatingPreviewLease = claimOverlay({
      document: root,
      owner: 'advanced-pdf-template-documenter',
      slot: 'floating-preview',
      layer: OVERLAY_LAYER.overlay,
      lane: OVERLAY_LANE.free,
    });
    Object.assign(floatingPreviewLease.host.style, {
      right: '16px',
      top: '80px',
      width: '46vw',
      height: '78vh',
      minWidth: '320px',
      minHeight: '240px',
      resize: 'both',
      overflow: 'hidden',
    });
    const panel = root.createElement('aside');
    panel.id = PREVIEW_ID;
    panel.style.cssText =
      'width:100%;height:100%;overflow:hidden;box-sizing:border-box;background:#fff;border:1px solid #9fb3c8;box-shadow:0 8px 28px #102a4340';
    const header = root.createElement('header');
    header.style.cssText =
      'height:32px;display:flex;align-items:center;justify-content:space-between;padding:0 8px;background:#102a43;color:#fff;font:600 12px system-ui';
    const title = root.createElement('span');
    title.textContent = t('advancedPdfPreviewTitle', 'Native Advanced PDF preview');
    const close = button(root, t('advancedPdfClosePreview', 'Close'));
    close.style.padding = '3px 8px';
    close.addEventListener('click', closeFloatingPreview, { signal });
    header.append(title, close);
    const frame = root.createElement('iframe');
    frame.title = t('advancedPdfPreviewTitle', 'Native Advanced PDF preview');
    frame.referrerPolicy = 'same-origin';
    frame.setAttribute('sandbox', ADVANCED_PDF_PREVIEW_SANDBOX);
    frame.src = url;
    frame.style.cssText = 'width:100%;height:calc(100% - 32px);border:0';
    frame.addEventListener(
      'error',
      () => {
        closeFloatingPreview();
        setStatus(
          t(
            'advancedPdfPreviewEmbedFailed',
            'The preview cannot be displayed side by side. Native Preview remains available in NetSuite.',
          ),
        );
      },
      { once: true, signal },
    );
    panel.append(header, frame);
    floatingPreviewLease.host.append(panel);
  };

  const emitSaveIntent = (
    mode: 'save' | 'save-edit',
    values?: { current: string; initial: string },
  ): void => {
    if (cleaned || signal.aborted) return;
    const source = editors[0];
    const currentValue = values?.current ?? (source ? editorValue(source) : '');
    const initialValue = values?.initial ??
      (source ? editorSnapshots.get(source) ?? currentValue : currentValue);
    root.defaultView?.dispatchEvent(
      new CustomEvent('nsp:advanced-pdf-save-intent', {
        detail: {
          at: new Date().toISOString(),
          changed: currentValue !== initialValue,
          characterCount: currentValue.length,
          initialCharacterCount: initialValue.length,
          mode,
        },
      }),
    );
  };

  type AuditedSaveTarget =
    | { control: HTMLElement; kind: 'control' }
    | {
        control: HTMLElement;
        controlFingerprint: string;
        kind: 'main-bridge';
      };
  interface AuditedEditorState {
    current: string;
    currentHash?: string;
    editorInstanceId?: string;
    editorKey?: string;
    initial: string;
    source?: HTMLElement;
  }
  interface SaveControlSnapshot {
    fingerprint: string;
    form: HTMLFormElement | null;
    onClick: HTMLElement['onclick'];
    onSubmit: HTMLFormElement['onsubmit'] | null;
  }
  let savePending = false;

  const saveControlSnapshot = (control: HTMLElement): SaveControlSnapshot => {
    const form = control instanceof HTMLButtonElement || control instanceof HTMLInputElement
      ? control.form
      : control.closest<HTMLFormElement>('form');
    const stableParts = [
      control.tagName,
      control.id,
      control.getAttribute('name') ?? '',
      control.getAttribute('type') ?? '',
      control.getAttribute('value') ?? '',
      control.getAttribute('href') ?? '',
      control.getAttribute('form') ?? '',
      control.getAttribute('formaction') ?? '',
      control.getAttribute('formmethod') ?? '',
      control.getAttribute('formenctype') ?? '',
      control.hasAttribute('formnovalidate') ? 'formnovalidate' : '',
      control.getAttribute('onclick') ?? '',
      control.getAttribute('data-action') ?? '',
      control.getAttribute('data-command') ?? '',
      form?.id ?? '',
      form?.getAttribute('name') ?? '',
      form?.getAttribute('action') ?? '',
      form?.action ?? '',
      form?.getAttribute('method') ?? '',
      form?.getAttribute('onsubmit') ?? '',
    ];
    const targetParts = [
      control.getAttribute('formtarget') ?? '',
      form?.getAttribute('target') ?? '',
    ];
    return {
      fingerprint: [...stableParts, ...targetParts].join('\u0000'),
      form,
      onClick: control.onclick,
      onSubmit: form?.onsubmit ?? null,
    };
  };

  const targetIsCurrent = (
    mode: 'save' | 'save-edit',
    target: AuditedSaveTarget,
    snapshot: SaveControlSnapshot,
  ): boolean => {
    const collapsedSaveEditTarget = mode === 'save-edit'
      && target.kind === 'control'
      && findNativeSaveEditControl(root) === target.control;
    if (
      cleaned
      || signal.aborted
      || !target.control.isConnected
      || (!visible(target.control) && !collapsedSaveEditTarget)
    ) return false;
    if (target.control.getAttribute('aria-disabled') === 'true') return false;
    if (
      (target.control instanceof HTMLButtonElement || target.control instanceof HTMLInputElement) &&
      target.control.disabled
    ) return false;
    if (documentUrlAtInstall) {
      const liveUrl = root.defaultView?.location.href;
      const parsedLiveUrl = liveUrl
        ? safeNetSuiteUrl(liveUrl, pageUrl.href)
        : undefined;
      if (
        !parsedLiveUrl ||
        parsedLiveUrl.origin !== pageUrl.origin ||
        parsedLiveUrl.pathname !== pageUrl.pathname ||
        parsedLiveUrl.search !== pageUrl.search
      ) return false;
    }
    const currentForm = target.control instanceof HTMLButtonElement || target.control instanceof HTMLInputElement
      ? target.control.form
      : target.control.closest<HTMLFormElement>('form');
    if (
      currentForm !== snapshot.form ||
      target.control.onclick !== snapshot.onClick ||
      (currentForm?.onsubmit ?? null) !== snapshot.onSubmit ||
      saveControlSnapshot(target.control).fingerprint !== snapshot.fingerprint
    ) return false;
    if (target.kind === 'control') {
      return (mode === 'save-edit'
        ? findNativeSaveEditControl(root)
        : findVisibleNativeControl(mode, root)) === target.control;
    }
    return root.querySelector('#spn_multibutton_pdfsubmit') === target.control
      && advancedPdfSaveEditControlFingerprint(target.control, templateId)
        === target.controlFingerprint;
  };

  const captureAuditedEditorState = async (): Promise<AuditedEditorState> => {
    const source = advancedPdfEditors(root)[0];
    if (!source) return { current: '', initial: '' };
    const editorKey = advancedPdfEditorKeyForHost(root, source);
    if (!editorKey) {
      const current = editorValue(source);
      return {
        current,
        initial: editorSnapshots.get(source) ?? current,
        source,
      };
    }
    const initialKey = editorKey;
    const baseline = await ensureInitialPageWorldSnapshots(source);
    if (
      cleaned
      || signal.aborted
      || !baseline
      || advancedPdfEditorKeyForHost(root, source) !== initialKey
    ) {
      throw new Error('The Advanced PDF editor baseline is unavailable or stale.');
    }
    const initialSnapshot = initialPageSnapshotsByHost.get(source);
    if (initialSnapshot === undefined) {
      throw new Error('The Advanced PDF editor baseline could not be correlated.');
    }
    const snapshots = await refreshPageWorldSnapshots();
    const currentKey = advancedPdfEditorKeyForHost(root, source);
    const snapshot = currentKey ? snapshots?.get(currentKey) : undefined;
    if (
      cleaned
      || signal.aborted
      || currentKey !== initialKey
      || !snapshot
      || snapshot.editorInstanceId !== initialSnapshot.editorInstanceId
    ) {
      throw new Error('The Advanced PDF editor changed identity before audit.');
    }
    return {
      current: snapshot.value,
      currentHash: advancedPdfEditorContentHash(snapshot.value),
      editorInstanceId: snapshot.editorInstanceId,
      editorKey: currentKey,
      initial: initialSnapshot.value,
      source,
    };
  };

  const revalidateAuditedEditorState = async (
    captured: AuditedEditorState,
  ): Promise<AuditedEditorState | undefined> => {
    if (cleaned || signal.aborted || (captured.source && !captured.source.isConnected)) {
      return undefined;
    }
    if (!captured.source) return captured;
    if (!captured.editorKey) {
      return advancedPdfEditorKeyForHost(root, captured.source) === undefined
        && editorValue(captured.source) === captured.current
        ? captured
        : undefined;
    }
    if (advancedPdfEditorKeyForHost(root, captured.source) !== captured.editorKey) {
      return undefined;
    }
    const snapshots = await refreshPageWorldSnapshots();
    if (
      cleaned
      || signal.aborted
      || advancedPdfEditorKeyForHost(root, captured.source) !== captured.editorKey
    ) return undefined;
    const snapshot = snapshots?.get(captured.editorKey);
    const currentHash = snapshot
      ? advancedPdfEditorContentHash(snapshot.value)
      : undefined;
    return snapshot
      && snapshot.value === captured.current
      && currentHash === captured.currentHash
      && snapshot.editorInstanceId === captured.editorInstanceId
      ? { ...captured, currentHash }
      : undefined;
  };

  const markBlocked = async (
    intent: HighRiskAuditEntryV2,
    result: string,
  ): Promise<void> => {
    await completeHighRiskAction(intent, { result, status: 'blocked' }).catch(() => undefined);
    setStatus(result);
  };

  const runAuditedSave = async (
    mode: 'save' | 'save-edit',
    target: AuditedSaveTarget,
  ): Promise<void> => {
    const editorState = await captureAuditedEditorState();
    const currentValue = editorState.current;
    const initialValue = editorState.initial;
    const marker = `advanced-pdf-template:${templateId}`;
    const hash = (value: string): `sha256:${string}` => `sha256:${sha256Hex(value)}`;
    const role = buildFeatureExclusionContext(pageUrl.href, root).role;
    const snapshot = saveControlSnapshot(target.control);
    const intent = await beginHighRiskAction({
      actionId: mode === 'save' ? 'save-template' : 'save-edit-template',
      featureId: 'advanced-pdf-template-documenter',
      operation: 'advancedPdfSave',
      pageUrl: pageUrl.href,
      result: 'Advanced PDF native save intent recorded; delegation pending.',
      riskLevel: 'write',
      role,
      safeguards: {
        backup: { hash: 'not-applicable', state: 'not-created' },
        dryRun: false,
        payload: {
          hash: hash(JSON.stringify({ currentValue, initialValue, mode })),
          marker,
        },
      },
      target: marker,
      targetUrl: pageUrl.href,
    });
    const auditedEditorState = await revalidateAuditedEditorState(editorState);
    if (!auditedEditorState || !targetIsCurrent(mode, target, snapshot)) {
      await markBlocked(
        intent,
        'Advanced PDF save blocked because the page, editor, or native action changed.',
      );
      return;
    }
    const revalidatedSnapshot = saveControlSnapshot(target.control);
    if (
      revalidatedSnapshot.form !== snapshot.form ||
      revalidatedSnapshot.onClick !== snapshot.onClick ||
      revalidatedSnapshot.onSubmit !== snapshot.onSubmit ||
      revalidatedSnapshot.fingerprint !== snapshot.fingerprint ||
      !targetIsCurrent(mode, target, revalidatedSnapshot)
    ) {
      await markBlocked(
        intent,
        'Advanced PDF save blocked because the native form identity changed during audit.',
      );
      return;
    }
    let authorized: HighRiskAuditEntryV2;
    try {
      authorized = await authorizeHighRiskDelegation(intent, {
        result: 'Native Advanced PDF save delegation authorized; execution outcome pending.',
      });
    } catch {
      await markBlocked(
        intent,
        'Advanced PDF save was not delegated because its authorization could not be recorded.',
      );
      return;
    }
    const delegatedEditorState = await revalidateAuditedEditorState(editorState);
    if (!delegatedEditorState || !targetIsCurrent(mode, target, revalidatedSnapshot)) {
      await markBlocked(
        authorized,
        'Advanced PDF save blocked because the target changed during delegation authorization.',
      );
      return;
    }
    try {
      if (target.kind === 'control') target.control.click();
      else {
        const result = delegatedEditorState.editorKey
          && delegatedEditorState.editorInstanceId
          && delegatedEditorState.currentHash
          ? await runAdvancedPdfWriteOperation({
              controlFingerprint: target.controlFingerprint,
              currentHash: delegatedEditorState.currentHash,
              editorInstanceId: delegatedEditorState.editorInstanceId,
              editorKey: delegatedEditorState.editorKey,
              kind: 'advancedPdfSaveEdit',
              templateId,
              url: pageUrl.href,
            })
          : await runAdvancedPdfWriteOperation({
              controlFingerprint: target.controlFingerprint,
              kind: 'advancedPdfSaveEdit',
              templateId,
              url: pageUrl.href,
            });
        if (!result.ok) throw new Error(result.error);
      }
    } catch (error) {
      await completeHighRiskAction(authorized, {
        result: 'Native Advanced PDF save failed during delegation.',
        status: 'error',
      }).catch(() => undefined);
      throw error;
    }
    try {
      await completeHighRiskAction(authorized, {
        result: 'Native Advanced PDF save delegated; outcome is not observable after navigation.',
        status: 'delegated-unobservable',
      });
    } catch {
      setStatus(
        'Native Advanced PDF save was delegated, but its terminal audit could not be recorded.',
      );
    }
    // This compatibility signal is intentionally post-click. Public listeners must
    // never get an opportunity to alter the authorized target before delegation.
    emitSaveIntent(mode, {
      current: currentValue,
      initial: initialValue,
    });
  };

  const saveNative = (): void => {
    const native = findVisibleNativeControl('save', root);
    if (!native) {
      setStatus(
        t('advancedPdfSaveUnavailable', 'NetSuite does not expose a visible Save control.'),
      );
      return;
    }
    if (savePending) return;
    savePending = true;
    void runAuditedSave('save', { control: native, kind: 'control' })
      .catch((error) => {
        setStatus(
          error instanceof Error
            ? `Advanced PDF Save was not delegated: ${error.message}`
            : 'Advanced PDF Save was not delegated because audit failed.',
        );
      })
      .finally(() => {
        savePending = false;
      });
  };

  const saveAndEditNative = (): void => {
    const native = findNativeSaveEditControl(root);
    if (native) {
      if (savePending) return;
      savePending = true;
      void runAuditedSave('save-edit', { control: native, kind: 'control' })
        .catch((error) => {
          setStatus(
            error instanceof Error
              ? `Advanced PDF Save & Edit was not delegated: ${error.message}`
              : 'Advanced PDF Save & Edit was not delegated because audit failed.',
          );
        })
        .finally(() => {
          savePending = false;
        });
      return;
    }
    const control = root.querySelector<HTMLElement>('#spn_multibutton_pdfsubmit');
    const controlFingerprint = advancedPdfSaveEditControlFingerprint(control, templateId);
    if (control && controlFingerprint) {
      if (savePending) return;
      savePending = true;
      void runAuditedSave('save-edit', {
        control,
        controlFingerprint,
        kind: 'main-bridge',
      })
        .catch((error) => {
          setStatus(
            error instanceof Error
              ? `Advanced PDF Save & Edit was not delegated: ${error.message}`
              : 'Advanced PDF Save & Edit was not delegated because audit failed.',
          );
        })
        .finally(() => {
          savePending = false;
        });
      return;
    }
    setStatus(
      t(
        'advancedPdfSaveEditUnavailable',
        'NetSuite does not expose a Save & Edit action on this template.',
      ),
    );
  };

  const bar = root.createElement('section');
  bar.id = TOOLBAR_ID;
  bar.setAttribute(
    'aria-label',
    t('advancedPdfToolbarLabel', 'RaccoDeck Advanced PDF tools'),
  );
  bar.style.cssText =
    'display:flex;flex-wrap:wrap;align-items:center;gap:6px;max-width:min(760px,calc(100vw - 32px));padding:8px;background:#102a43;border-radius:8px;box-shadow:0 6px 20px #102a4350';

  const previewButton = button(root, t('advancedPdfPreview', 'Preview'));
  const snippetsButton = button(root, t('advancedPdfSnippets', 'Snippets'));
  const saveButton = button(root, t('advancedPdfSave', 'Save'));
  const saveEditButton = button(root, t('advancedPdfSaveEdit', 'Save & Edit'));
  const syncNativeSaveActions = (): void => {
    const saveHidden = !findVisibleNativeControl('save', root);
    const saveEditHidden =
      !findNativeSaveEditControl(root) &&
      !advancedPdfSaveEditControlFingerprint(
        root.querySelector('#spn_multibutton_pdfsubmit'),
        templateId,
      );
    if (saveButton.hidden !== saveHidden) saveButton.hidden = saveHidden;
    if (saveEditButton.hidden !== saveEditHidden) saveEditButton.hidden = saveEditHidden;
  };
  syncNativeSaveActions();

  const nativeVersion = Array.from(
    root.querySelectorAll<HTMLElement>('select, button, a[role="button"]'),
  ).find(
    (element) =>
      !element.closest(`#${TOOLBAR_ID}`) &&
      visible(element) &&
      /version/i.test(
        `${element.textContent} ${element.getAttribute('aria-label')} ${element.id}`,
      ),
  );
  const visibleVersion = readAdvancedPdfVersion(root);
  const versions = button(root, t('advancedPdfVersions', 'Versions'));
  versions.hidden = !nativeVersion;
  const versionPicker = root.createElement('select');
  versionPicker.setAttribute('aria-label', t('advancedPdfVersions', 'Versions'));
  versionPicker.hidden = !(nativeVersion instanceof HTMLSelectElement) && !visibleVersion;
  versionPicker.style.cssText =
    'max-width:150px;border-radius:5px;padding:5px;font:12px system-ui';
  if (nativeVersion instanceof HTMLSelectElement) {
    for (const option of Array.from(nativeVersion.options)) {
      const clone = root.createElement('option');
      clone.value = option.value;
      clone.textContent = option.textContent;
      clone.selected = option.selected;
      versionPicker.append(clone);
    }
  } else if (visibleVersion) {
    const option = root.createElement('option');
    option.value = String(visibleVersion);
    option.textContent = String(visibleVersion);
    option.selected = true;
    versionPicker.append(option);
    versionPicker.disabled = true;
    versionPicker.dataset.nspReadOnly = 'current-version';
  }

  if (nativeEditor && nativeForm && nativeAction) {
    sidePreview = root.createElement('aside');
    sidePreview.id = SIDE_PREVIEW_ID;
    sidePreview.style.cssText =
      'display:none;position:sticky;top:8px;vertical-align:top;min-width:25%;max-width:75%;overflow:auto;box-sizing:border-box;background:#fff';
    disposeSidePreviewLayer = applyOverlayLayer(
      sidePreview,
      OVERLAY_LAYER.sticky,
    );
    sideLoading = root.createElement('div');
    sideLoading.style.cssText =
      'display:none;position:absolute;inset:0;align-items:center;justify-content:center;background:#ffffffd9;color:#486581;font:600 16px system-ui;z-index:2';
    sideLoading.textContent = t('advancedPdfGeneratingPreview', 'Generating Preview…');
    sidePlaceholder = root.createElement('div');
    sidePlaceholder.dataset.nspAdvancedPdfPreviewPlaceholder = '1';
    sidePlaceholder.style.cssText =
      'display:flex;min-height:320px;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;color:#486581;font:600 14px system-ui;text-align:center';
    sidePlaceholder.textContent = t(
      'advancedPdfPreviewOnRequest',
      'Select Preview to load the native preview.',
    );
    sideDivider = root.createElement('div');
    sideDivider.id = SIDE_PREVIEW_DIVIDER_ID;
    sideDivider.setAttribute('role', 'separator');
    sideDivider.setAttribute('aria-orientation', 'vertical');
    sideDivider.setAttribute('aria-valuemin', '25');
    sideDivider.setAttribute('aria-valuemax', '75');
    sideDivider.setAttribute('aria-valuenow', String(Math.round(previewWidthPercent)));
    sideDivider.tabIndex = 0;
    sideDivider.style.cssText =
      'display:none;width:8px;vertical-align:top;min-height:320px;background:#9fb3c8;cursor:col-resize;touch-action:none;user-select:none;box-sizing:border-box';
    sidePreview.append(sideLoading, sidePlaceholder);
    nativeEditor.after(sideDivider, sidePreview);

    sideDivider.addEventListener(
      'pointerdown',
      (event) => {
        if (!sidePreviewActive || !sidePreview?.parentElement) return;
        event.preventDefault();
        stopDividerDrag();
        const dragController = new AbortController();
        dividerDragController = dragController;
        try {
          sideDivider?.setPointerCapture?.(event.pointerId);
        } catch {
          // Pointer capture is an enhancement; window listeners still own the drag.
        }
        const update = (pointerEvent: PointerEvent): void => {
          const parent = sidePreview?.parentElement;
          if (!parent) return;
          const rect = parent.getBoundingClientRect();
          const width = rect.width || root.defaultView?.innerWidth || 1200;
          const right = rect.width ? rect.right : width;
          previewWidthPercent = Math.min(
            75,
            Math.max(25, ((right - pointerEvent.clientX) / width) * 100),
          );
          resizeSidePreview();
          pointerEvent.preventDefault();
        };
        const finish = (pointerEvent: PointerEvent): void => {
          try {
            sideDivider?.releasePointerCapture?.(pointerEvent.pointerId);
          } catch {
            // The pointer may already have been released by the browser.
          }
          stopDividerDrag();
        };
        root.defaultView?.addEventListener('pointermove', update, {
          signal: dragController.signal,
        });
        root.defaultView?.addEventListener('pointerup', finish, {
          once: true,
          signal: dragController.signal,
        });
        root.defaultView?.addEventListener('pointercancel', finish, {
          once: true,
          signal: dragController.signal,
        });
      },
      { signal },
    );

    const sideLabel = root.createElement('label');
    sideLabel.style.cssText =
      'display:inline-flex;align-items:center;gap:4px;color:#fff;font:600 12px system-ui';
    sideToggle = root.createElement('input');
    sideToggle.type = 'checkbox';
    sideLabel.append(
      sideToggle,
      root.createTextNode(t('advancedPdfSidePreview', 'Side Preview')),
    );
    liveLabel = root.createElement('label');
    liveLabel.hidden = true;
    liveLabel.style.cssText =
      'display:inline-flex;align-items:center;gap:4px;color:#fff;font:600 12px system-ui';
    liveToggle = root.createElement('input');
    liveToggle.type = 'checkbox';
    liveLabel.append(
      liveToggle,
      root.createTextNode(t('advancedPdfLivePreview', 'Live Preview')),
    );
    bar.append(sideLabel, liveLabel);

    sideToggle.addEventListener(
      'change',
      () => {
        if (sideToggle?.checked) activateSidePreview(false);
        else deactivateSidePreview();
      },
      { signal },
    );
    liveToggle.addEventListener(
      'change',
      () => {
        livePreviewActive = Boolean(liveToggle?.checked && sidePreviewActive);
        clearLivePreviewTimer();
        if (livePreviewActive) triggerSidePreview();
      },
      { signal },
    );
    root.defaultView?.addEventListener('resize', resizeSidePreview, { signal });
  }

  bar.prepend(
    previewButton,
    snippetsButton,
    saveButton,
    saveEditButton,
    versions,
    versionPicker,
  );
  bar.append(status);
  toolbarLease = claimOverlay({
    document: root,
    owner: 'advanced-pdf-template-documenter',
    slot: 'toolbar',
    layer: OVERLAY_LAYER.panel,
    lane: OVERLAY_LANE.bottomEnd,
  });
  toolbarLease.host.append(bar);

  previewButton.addEventListener(
    'click',
    () => {
      if (sidePreviewActive) triggerSidePreview();
      else openGenericPreview();
    },
    { signal },
  );
  snippetsButton.addEventListener(
    'click',
    () => {
      const target = advancedPdfEditors(root)[0];
      if (!target) {
        setStatus('No visible Advanced PDF source editor is available.');
        return;
      }
      const input = autocompleteInput(target);
      input.focus();
      const KeyboardEventCtor = root.defaultView?.KeyboardEvent ?? KeyboardEvent;
      input.dispatchEvent(new KeyboardEventCtor('keydown', {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
        key: ' ',
      }));
    },
    { signal },
  );  saveButton.addEventListener('click', saveNative, { signal });
  saveEditButton.addEventListener('click', saveAndEditNative, { signal });
  versions.addEventListener('click', () => nativeVersion?.click(), { signal });
  versionPicker.addEventListener(
    'change',
    () => {
      if (nativeVersion instanceof HTMLSelectElement) {
        nativeVersion.value = versionPicker.value;
        nativeVersion.dispatchEvent(new Event('input', { bubbles: true }));
        nativeVersion.dispatchEvent(new Event('change', { bubbles: true }));
      }
    },
    { signal },
  );
  root.defaultView?.addEventListener(
    'keydown',
    (event) => {
      if (livePreviewActive) scheduleLivePreview();
      if ((!event.ctrlKey && !event.metaKey) || event.altKey) return;
      if (event.key.toLowerCase() === 'p') {
        event.preventDefault();
        previewButton.click();
      } else if (event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (event.shiftKey) saveButton.click();
        else if (!saveEditButton.hidden) saveEditButton.click();
        else saveButton.click();
      }
    },
    { signal },
  );

  const syncEditorBindings = (): void => {
    if (signal.aborted) return;
    syncNativeSaveActions();
    const nextEditors = advancedPdfEditors(root);
    const nextSet = new Set(nextEditors);
    for (const [editor, binding] of editorBindings) {
      const nextInput = nextSet.has(editor) ? autocompleteInput(editor) : undefined;
      if (nextInput === binding.input) continue;
      binding.controller.abort();
      editorBindings.delete(editor);
    }
    for (const editor of nextEditors) {
      if (!editorSnapshots.has(editor)) editorSnapshots.set(editor, editorValue(editor));
      if (editorBindings.has(editor)) continue;
      const input = autocompleteInput(editor);
      const bindingController = new AbortController();
      input.addEventListener('input', scheduleLivePreview, {
        signal: bindingController.signal,
      });
      input.addEventListener('change', scheduleLivePreview, {
        signal: bindingController.signal,
      });
      editorBindings.set(editor, { controller: bindingController, input });
    }
    editors = nextEditors;
  };
  const scheduleEditorRescan = (): void => {
    editorRescanAgain = true;
    if (editorRescanScheduled || signal.aborted) return;
    editorRescanScheduled = true;
    void Promise.resolve().then(() => {
      try {
        while (editorRescanAgain && !signal.aborted) {
          editorRescanAgain = false;
          syncEditorBindings();
          if (
            sidePreviewActive
            && nativeEditor?.querySelector<HTMLElement>('.uir-rteditor') !== nativeRichTextEditor
          ) {
            resizeSidePreview();
          }
        }
      } finally {
        editorRescanScheduled = false;
        if (editorRescanAgain && !signal.aborted) scheduleEditorRescan();
      }
    });
  };
  syncEditorBindings();
  const MutationObserverCtor = root.defaultView?.MutationObserver ?? MutationObserver;
  editorObserver = new MutationObserverCtor(scheduleEditorRescan);
  editorObserver.observe(root.body, {
    attributeFilter: ['aria-hidden', 'class', 'hidden', 'style'],
    attributes: true,
    childList: true,
    subtree: true,
  });
  signal.addEventListener(
    'abort',
    () => {
      editorObserver?.disconnect();
      editorObserver = undefined;
      editorRescanAgain = false;
      for (const binding of editorBindings.values()) binding.controller.abort();
      editorBindings.clear();
    },
    { once: true },
  );
  disposeAutocomplete = autocomplete(
    root,
    signal,
    () => advancedPdfEditors(root),
    async (target) => {
      const editorKey = advancedPdfEditorKeyForHost(root, target);
      if (!editorKey) return getAdvancedPdfSuggestions(root);
      const baseline = await ensureInitialPageWorldSnapshots(target).catch(() => undefined);
      if (
        cleaned
        || signal.aborted
        || (editorKey && advancedPdfEditorKeyForHost(root, target) !== editorKey)
      ) return [];
      const current = baseline
        ? await refreshPageWorldSnapshots().catch(() => undefined)
        : undefined;
      if (
        cleaned
        || signal.aborted
        || (editorKey && advancedPdfEditorKeyForHost(root, target) !== editorKey)
      ) return [];
      return getAdvancedPdfSuggestions(
        root,
        Array.from(current?.values() ?? [], (snapshot) => snapshot.value),
      );
    },
    insertSuggestion,
  );

  if (settings.sidePreviewByDefault && sideToggle) {
    sideToggle.checked = true;
    activateSidePreview(false);
    if (settings.livePreviewByDefault && liveToggle) {
      liveToggle.checked = true;
      livePreviewActive = true;
    }
  }

  return true;
}
