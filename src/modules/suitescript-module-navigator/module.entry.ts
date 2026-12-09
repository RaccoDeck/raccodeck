import type {
  FeatureContext,
  FeatureEntry,
  FeaturePanelHelpers,
} from '../../core/feature-contract';
import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { withoutUrlHash as normalizeTargetUrl } from '../../core/utils/url';
import { getNetSuiteApplicationDocumentUrl } from '../../core/netsuite/document-url';
import { isNetSuiteHostname, resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { createStatusRegion } from '../../core/ui-kit/status-region';
import type { SuiteScriptModuleSummary } from '../../platform/domains/services/script-workspace';

export type { SuiteScriptModuleSummary } from '../../platform/domains/services/script-workspace';

export const SUITESCRIPT_NAVIGATOR_SOURCE_LIMIT = 100_000;
export const SUITESCRIPT_NAVIGATOR_SOURCE_CANDIDATE_LIMIT = 1_000;
export const SUITESCRIPT_NAVIGATOR_DEPENDENCY_LIMIT = 1_000;
export const SUITESCRIPT_NAVIGATOR_MODULE_PATH_LIMIT = 500;
export const SUITESCRIPT_NAVIGATOR_RENDERED_MODULE_LIMIT = 250;
export const SUITESCRIPT_NAVIGATOR_COPY_TIMEOUT_MS = 2_500;
const ENTRY_POINT_NAMES = [
  'afterInstall',
  'afterSubmit',
  'beforeInstall',
  'beforeLoad',
  'beforeSubmit',
  'execute',
  'fieldChanged',
  'getInputData',
  'lineInit',
  'map',
  'onAction',
  'onRequest',
  'pageInit',
  'postSourcing',
  'reduce',
  'saveRecord',
  'sublistChanged',
  'summarize',
  'validateDelete',
  'validateField',
  'validateInsert',
  'validateLine',
  'validateSelect',
] as const;

export interface ModuleInfo {
  path: string;
  fileName: string;
  type: string;
  isExternalSuiteScript: boolean;
}

export interface SuiteScriptModuleNavigatorAnalysis {
  dependenciesObserved: number;
  dependenciesTruncated: boolean;
  entryPoints: string[];
  modules: ModuleInfo[];
  sourceLength: number;
  sourceTruncated: boolean;
}

function maskCommentsAndStrings(source: string): string {
  const output = [...source];
  let mode: 'block-comment' | 'code' | 'double' | 'line-comment' | 'single' | 'template' = 'code';
  let escaped = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (mode === 'code') {
      if (char === '/' && next === '/') {
        output[index] = output[index + 1] = ' ';
        mode = 'line-comment';
        index += 1;
      } else if (char === '/' && next === '*') {
        output[index] = output[index + 1] = ' ';
        mode = 'block-comment';
        index += 1;
      } else if (char === "'") {
        output[index] = ' ';
        mode = 'single';
      } else if (char === '"') {
        output[index] = ' ';
        mode = 'double';
      } else if (char === '`') {
        output[index] = ' ';
        mode = 'template';
      }
      continue;
    }
    if (char === '\n' || char === '\r') {
      if (mode === 'line-comment') mode = 'code';
      if (mode !== 'single' && mode !== 'double' && mode !== 'template') continue;
    }
    output[index] = char === '\n' || char === '\r' ? char : ' ';
    if (mode === 'line-comment') continue;
    if (mode === 'block-comment') {
      if (char === '*' && next === '/') {
        output[index + 1] = ' ';
        mode = 'code';
        index += 1;
      }
      continue;
    }
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === '\\') {
      escaped = true;
      continue;
    }
    if (
      (mode === 'single' && char === "'") ||
      (mode === 'double' && char === '"') ||
      (mode === 'template' && char === '`')
    ) mode = 'code';
  }
  return output.join('');
}

function findClosingBracket(masked: string, openingIndex: number): number {
  let depth = 0;
  for (let index = openingIndex; index < masked.length; index += 1) {
    if (masked[index] === '[') depth += 1;
    if (masked[index] === ']') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function readStringLiterals(value: string): string[] {
  const paths: string[] = [];
  const pattern = /(['"])((?:\\.|(?!\1)[\s\S])*)\1/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(value)) !== null) {
    const path = match[2].replace(/\\(['"\\])/g, '$1').trim();
    if (path) paths.push(path);
  }
  return paths;
}

function moduleInfo(path: string): ModuleInfo | undefined {
  const bounded = path.trim().slice(0, SUITESCRIPT_NAVIGATOR_MODULE_PATH_LIMIT);
  if (!bounded || /[\u0000-\u001f\u007f]/.test(bounded)) return undefined;
  return {
    path: bounded,
    fileName: getModuleFileName(bounded),
    type: getModuleType(bounded),
    isExternalSuiteScript: isExternalSuiteScript(bounded),
  };
}

function collectSuiteScriptDependencies(sourceText: string): {
  dependenciesObserved: number;
  modules: ModuleInfo[];
} {
  const source = sourceText.slice(0, SUITESCRIPT_NAVIGATOR_SOURCE_LIMIT);
  const masked = maskCommentsAndStrings(source);
  const discovered: Array<{ index: number; path: string }> = [];

  const amdPattern = /\b(?:define|require)\s*\(\s*\[/g;
  let match: RegExpExecArray | null;
  while ((match = amdPattern.exec(masked)) !== null) {
    const openingIndex = masked.indexOf('[', match.index);
    const closingIndex = findClosingBracket(masked, openingIndex);
    if (closingIndex < 0) continue;
    for (const path of readStringLiterals(source.slice(openingIndex + 1, closingIndex))) {
      discovered.push({ index: openingIndex, path });
    }
    amdPattern.lastIndex = closingIndex + 1;
  }

  const esmPattern = /\b(?:import|export)\b/g;
  while ((match = esmPattern.exec(masked)) !== null) {
    const remainder = masked.slice(match.index);
    const terminator = remainder.search(/[;\r\n]/);
    const end = match.index + (terminator < 0 ? Math.min(remainder.length, 2_000) : terminator + 1);
    const statement = source.slice(match.index, end);
    const from = statement.match(/\bfrom\s*(['"])([^'"]+)\1/);
    const sideEffect = statement.match(/^import\s*(['"])([^'"]+)\1/);
    const path = from?.[2] ?? sideEffect?.[2];
    if (path) discovered.push({ index: match.index, path });
  }

  const dynamicPattern = /\bimport\s*\(\s*/g;
  while ((match = dynamicPattern.exec(masked)) !== null) {
    const openingIndex = masked.indexOf('(', match.index);
    const closingIndex = masked.indexOf(')', openingIndex + 1);
    if (closingIndex < 0) continue;
    const path = readStringLiterals(source.slice(openingIndex + 1, closingIndex))[0];
    if (path) discovered.push({ index: match.index, path });
    dynamicPattern.lastIndex = closingIndex + 1;
  }

  discovered.sort((left, right) => left.index - right.index);
  const seen = new Set<string>();
  const modules: ModuleInfo[] = [];
  for (const candidate of discovered) {
    const info = moduleInfo(candidate.path);
    if (!info || seen.has(info.path)) continue;
    seen.add(info.path);
    if (modules.length < SUITESCRIPT_NAVIGATOR_DEPENDENCY_LIMIT) modules.push(info);
  }
  return { dependenciesObserved: seen.size, modules };
}

export function parseSuiteScriptDependencies(sourceText: string): ModuleInfo[] {
  return collectSuiteScriptDependencies(sourceText).modules;
}

export function parseDefineModules(sourceText: string): ModuleInfo[] {
  return parseSuiteScriptDependencies(sourceText);
}

export function parseSuiteScriptEntryPoints(sourceText: string): string[] {
  const code = maskCommentsAndStrings(sourceText.slice(0, SUITESCRIPT_NAVIGATOR_SOURCE_LIMIT));
  const entryPointPattern = new RegExp(
    `\\b(${ENTRY_POINT_NAMES.join('|')})\\b\\s*(?=[:(])`,
    'g',
  );
  const entryPoints = new Set<string>();
  let match: RegExpExecArray | null;

  while ((match = entryPointPattern.exec(code)) !== null) {
    entryPoints.add(match[1]);
  }

  return [...entryPoints].sort();
}

function isExternalSuiteScript(modulePath: string): boolean {
  return /^SuiteScripts\//i.test(modulePath) || /^\.\.\//.test(modulePath) || /^\.\//.test(modulePath);
}

function getModuleType(modulePath: string): string {
  if (/^N\//.test(modulePath)) return 'N/module';
  if (/^SuiteScripts\//i.test(modulePath)) return 'SuiteScripts';
  if (/^\.\.\//.test(modulePath) || /^\.\//.test(modulePath)) return 'Relative';
  return 'Other';
}

function getModuleFileName(modulePath: string): string {
  const parts = modulePath.split('/').filter(Boolean);
  const lastPart = parts[parts.length - 1] || modulePath;
  return /\.js$/i.test(lastPart) ? lastPart : `${lastPart}.js`;
}

function readSourceElement(element: HTMLElement): string {
  if (element.tagName === 'TEXTAREA' || element.tagName === 'INPUT') {
    return (element as HTMLTextAreaElement | HTMLInputElement).value;
  }

  const editor = element as HTMLElement & {
    CodeMirror?: { getValue?: () => unknown };
    env?: { editor?: { getValue?: () => unknown } };
  };
  const codeMirrorValue = editor.CodeMirror?.getValue?.();
  if (typeof codeMirrorValue === 'string') return codeMirrorValue;
  const aceValue = editor.env?.editor?.getValue?.();
  if (typeof aceValue === 'string') return aceValue;
  return element.textContent ?? '';
}

function isVisibleSourceElement(element: HTMLElement): boolean {
  if (element.closest('[data-nsp-suitescript-module-navigator="1"], [data-nsp-workbench], [data-nsp-overlay-portal], [id^="nsp-"]')) return false;
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (
      style?.display === 'none' ||
      style?.visibility === 'hidden' ||
      style?.visibility === 'collapse'
    ) {
      return false;
    }
  }
  return true;
}

export function readVisibleSuiteScriptSource(root: ParentNode = document): string {
  const candidates = Array.from(
    root.querySelectorAll<HTMLElement>(
      [
        'textarea#mediaitemtxt',
        'textarea[name="mediaitemtxt"]',
        'textarea#mCharData',
        'textarea[name="mCharData"]',
        'textarea',
        '.cm-content',
        '.CodeMirror',
        '.ace_editor',
        'pre',
        'code',
      ].join(','),
    ),
  ).slice(0, SUITESCRIPT_NAVIGATOR_SOURCE_CANDIDATE_LIMIT);
  let bestSource = '';
  let bestScore = -1;

  for (const element of candidates) {
    const isNativeFileEditor =
      element.id === 'mediaitemtxt' ||
      element.getAttribute('name') === 'mediaitemtxt' ||
      element.id === 'mCharData' ||
      element.getAttribute('name') === 'mCharData';
    if (!isVisibleSourceElement(element)) continue;
    const source = readSourceElement(element).trim();
    if (!/\b(?:define|require)\s*\(|@NApiVersion\b/i.test(source)) continue;

    const score = (isNativeFileEditor ? 1_000_000 : 0) + source.length;
    if (score <= bestScore) continue;
    bestScore = score;
    bestSource = source;
  }

  return bestSource.slice(0, SUITESCRIPT_NAVIGATOR_SOURCE_LIMIT);
}

export function analyzeSuiteScriptModuleNavigatorSource(
  sourceText: string,
): SuiteScriptModuleNavigatorAnalysis {
  const sourceTruncated = sourceText.length > SUITESCRIPT_NAVIGATOR_SOURCE_LIMIT;
  const source = sourceText.slice(0, SUITESCRIPT_NAVIGATOR_SOURCE_LIMIT);
  const dependencies = collectSuiteScriptDependencies(source);
  return {
    dependenciesObserved: dependencies.dependenciesObserved,
    dependenciesTruncated: dependencies.dependenciesObserved > dependencies.modules.length,
    entryPoints: parseSuiteScriptEntryPoints(source),
    modules: dependencies.modules,
    sourceLength: source.length,
    sourceTruncated,
  };
}

// Shims for tests
export function analyzeSuiteScriptModules(source: string): SuiteScriptModuleSummary {
  const modules = parseDefineModules(source);
  return {
    entryPoints: parseSuiteScriptEntryPoints(source),
    nativeModules: modules.filter(m => m.type === 'N/module').map(m => m.path),
    relativeModules: modules.filter(m => m.type === 'Relative').map(m => m.path),
    suiteScriptsModules: modules.filter(m => m.type === 'SuiteScripts').map(m => m.path),
    totalDependencies: modules.length,
  };
}

export interface SuiteScriptModuleNavigatorTargetQualification {
  allowed: boolean;
  reason?: string;
  url: string;
}

function isBlockedSuiteScriptNavigatorDocument(root: ParentNode): boolean {
  const ownerDocument = getDocument(root);
  if (/^(?:notice|netsuite login)$/i.test(ownerDocument.title.trim()) || ownerDocument.querySelector('input[type="password"]')) {
    return true;
  }
  const text = (ownerDocument.body?.innerText || ownerDocument.body?.textContent || "")
    .slice(0, 40_000)
    .toLowerCase();
  return /page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(text);
}

export function qualifySuiteScriptModuleNavigatorTarget(
  expectedUrl: string,
  root: ParentNode = document,
  liveUrl = location.href,
): SuiteScriptModuleNavigatorTargetQualification {
  const target = resolveSameOriginNetSuiteHttpsUrl(expectedUrl, expectedUrl);
  const safeUrl = target ? sanitizeNetSuiteUrl(target.href) : "";
  if (!target || !/^\/app\//i.test(target.pathname) || !/\.nl$/i.test(target.pathname)) {
    return {
      allowed: false,
      reason: "SuiteScript Module Navigator requires an HTTPS NetSuite application page.",
      url: safeUrl,
    };
  }
  const liveTarget = resolveSameOriginNetSuiteHttpsUrl(liveUrl, expectedUrl);
  if (!liveTarget || normalizeTargetUrl(liveTarget) !== normalizeTargetUrl(target)) {
    return {
      allowed: false,
      reason: "SuiteScript Module Navigator target changed before the operation started.",
      url: safeUrl,
    };
  }
  if (isBlockedSuiteScriptNavigatorDocument(root)) {
    return {
      allowed: false,
      reason: "SuiteScript Module Navigator is unavailable on login, Notice, permission, error, or expired-session pages.",
      url: safeUrl,
    };
  }
  return { allowed: true, url: safeUrl };
}

function createMetric(ownerDocument: Document, label: string, value: string): HTMLElement {
  const item = ownerDocument.createElement("div");
  const term = ownerDocument.createElement("dt");
  term.textContent = label;
  const definition = ownerDocument.createElement("dd");
  definition.textContent = value;
  item.append(term, definition);
  return item;
}

function createSafeFileSearchUrl(
  moduleInfo: ModuleInfo,
  pageUrl: string,
): string | undefined {
  try {
    const page = new URL(pageUrl);
    if (page.protocol !== "https:" || !isNetSuiteHostname(page.hostname)) return undefined;
    const search = new URL("/app/common/search/searchresults.nl", page.origin);
    search.searchParams.set("searchtype", "File");
    search.searchParams.set("File_NAME", moduleInfo.fileName);
    return search.toString();
  } catch {
    return undefined;
  }
}

export function serializeSuiteScriptModuleNavigatorAnalysis(
  analysis: SuiteScriptModuleNavigatorAnalysis,
): string {
  return JSON.stringify({
    capture: {
      dependenciesCaptured: analysis.modules.length,
      dependenciesObserved: analysis.dependenciesObserved,
      dependenciesTruncated: analysis.dependenciesTruncated,
      sourceLength: analysis.sourceLength,
      sourceTruncated: analysis.sourceTruncated,
    },
    entryPoints: analysis.entryPoints,
    modules: analysis.modules,
  }, null, 2);
}

export function renderSuiteScriptModuleNavigatorPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
  helpers?: FeaturePanelHelpers,
): void {
  if (context.scope?.signal.aborted) return;

  const ownerDocument = container.ownerDocument;
  const ownerWindow = ownerDocument.defaultView ?? window;
  const contentDocument = context.uiAdapter?.contentDocument ?? ownerDocument;
  const expectedUrl = getNetSuiteApplicationDocumentUrl(contentDocument) ??
    (context.url || ownerWindow.location.href);
  const currentLiveUrl = (): string =>
    getNetSuiteApplicationDocumentUrl(contentDocument) ?? expectedUrl;
  const abortController = new AbortController();
  let disposed = false;
  let actionTimeout: number | undefined;
  let actionInFlight = false;
  let analysisStale = false;
  let copyButtons: HTMLButtonElement[] = [];
  let renderedModules: ModuleInfo[] = [];
  let analyzedSource = "";
  let sourceWasTruncated = false;

  const root = ownerDocument.createElement("div");
  root.dataset.nspSuitescriptModuleNavigator = "1";
  root.style.display = "grid";
  root.style.gap = "10px";

  const note = ownerDocument.createElement("p");
  note.className = "muted";
  note.textContent =
    "Parses visible or pasted SuiteScript locally. It does not execute code, fetch files, or modify NetSuite records.";

  const source = ownerDocument.createElement("textarea");
  source.rows = 12;
  source.maxLength = SUITESCRIPT_NAVIGATOR_SOURCE_LIMIT;
  source.spellcheck = false;
  source.setAttribute("aria-label", "SuiteScript source");
  source.placeholder =
    "Paste SuiteScript with AMD or ESM dependencies here, or reload the visible page source.";

  const initialQualification = qualifySuiteScriptModuleNavigatorTarget(
    expectedUrl,
    contentDocument,
    currentLiveUrl(),
  );
  const panelSource = context.panelInput?.source;
  if (initialQualification.allowed) {
    const initialSource = (
      typeof panelSource === "string"
        ? panelSource
        : readVisibleSuiteScriptSource(contentDocument)
    );
    sourceWasTruncated = initialSource.length > SUITESCRIPT_NAVIGATOR_SOURCE_LIMIT;
    source.value = initialSource.slice(0, SUITESCRIPT_NAVIGATOR_SOURCE_LIMIT);
  } else {
    source.disabled = true;
  }

  const toolbar = ownerDocument.createElement("div");
  toolbar.className = "toolbar";
  const analyzeButton = ownerDocument.createElement("button");
  analyzeButton.type = "button";
  analyzeButton.textContent = "Analyze dependencies";
  const reloadButton = ownerDocument.createElement("button");
  reloadButton.type = "button";
  reloadButton.textContent = "Reload visible source";
  const copyJsonButton = ownerDocument.createElement("button");
  copyJsonButton.type = "button";
  copyJsonButton.textContent = "Copy analysis JSON";
  toolbar.append(analyzeButton, reloadButton, copyJsonButton);

  const status = createStatusRegion({ className: "muted", document: ownerDocument });
  const metrics = ownerDocument.createElement("dl");
  metrics.style.display = "grid";
  metrics.style.gridTemplateColumns = "repeat(auto-fit, minmax(110px, 1fr))";
  metrics.style.gap = "8px";

  const table = ownerDocument.createElement("table");
  const caption = ownerDocument.createElement("caption");
  caption.textContent = "SuiteScript dependencies";
  const head = ownerDocument.createElement("thead");
  const headRow = ownerDocument.createElement("tr");
  for (const label of ["Type", "Module path", "File", "Actions"]) {
    const cell = ownerDocument.createElement("th");
    cell.scope = "col";
    cell.textContent = label;
    headRow.append(cell);
  }
  head.append(headRow);
  const body = ownerDocument.createElement("tbody");
  table.append(caption, head, body);

  let analysis = analyzeSuiteScriptModuleNavigatorSource(source.value);

  const setBusy = (busy: boolean): void => {
    actionInFlight = busy;
    helpers?.setBusy(busy);
    analyzeButton.disabled = busy || !initialQualification.allowed;
    reloadButton.disabled = busy || !initialQualification.allowed;
    copyJsonButton.disabled = busy || analysisStale || !initialQualification.allowed;
    for (const button of copyButtons) {
      button.disabled = busy || analysisStale;
      button.setAttribute("aria-busy", busy ? "true" : "false");
    }
    for (const button of [analyzeButton, reloadButton, copyJsonButton]) {
      button.setAttribute("aria-busy", busy ? "true" : "false");
    }
  };

  const currentQualification = () => qualifySuiteScriptModuleNavigatorTarget(
    expectedUrl,
    contentDocument,
    currentLiveUrl(),
  );

  const runCopy = async (
    button: HTMLButtonElement,
    label: string,
    value: () => string,
  ): Promise<void> => {
    if (disposed || abortController.signal.aborted || actionInFlight) return;
    const qualification = currentQualification();
    if (!qualification.allowed) {
      status.setText(qualification.reason ?? "The page target changed; reopen the navigator.", { busy: false });
      return;
    }
    if (analysisStale || analyzedSource !== source.value.slice(0, SUITESCRIPT_NAVIGATOR_SOURCE_LIMIT)) {
      status.setText("Source changed. Analyze dependencies before copying.", { busy: false });
      return;
    }
    setBusy(true);
    const originalLabel = button.textContent ?? label;
    button.textContent = "Copying...";
    status.setText("Copying " + label + "...", { busy: true });
    try {
      const text = value();
      await copyTextToClipboard(text, ownerDocument, { timeoutMs: SUITESCRIPT_NAVIGATOR_COPY_TIMEOUT_MS });
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        status.setText(label + " copied (" + text.length.toLocaleString() + " characters).", { busy: false });
        helpers?.setStatus({ text: label + " copied.", tone: "success" });
      }
    } catch (error) {
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        const message = error instanceof Error ? error.message : "Unable to copy the analysis.";
        status.setText(message, { busy: false });
        helpers?.setStatus({ text: message, tone: "error" });
      }
    } finally {
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        button.textContent = originalLabel;
        setBusy(false);
      } else {
        actionInFlight = false;
      }
    }
  };

  const renderResults = (): void => {
    analysis = analyzeSuiteScriptModuleNavigatorSource(source.value);
    if (sourceWasTruncated) analysis = { ...analysis, sourceTruncated: true };
    analyzedSource = source.value.slice(0, SUITESCRIPT_NAVIGATOR_SOURCE_LIMIT);
    analysisStale = false;
    renderedModules = analysis.modules.slice(0, SUITESCRIPT_NAVIGATOR_RENDERED_MODULE_LIMIT);
    copyButtons = [];

    metrics.replaceChildren(
      createMetric(ownerDocument, "Dependencies", String(analysis.modules.length)),
      createMetric(
        ownerDocument,
        "N/modules",
        String(analysis.modules.filter((module) => module.type === "N/module").length),
      ),
      createMetric(
        ownerDocument,
        "External",
        String(analysis.modules.filter((module) => module.isExternalSuiteScript).length),
      ),
      createMetric(
        ownerDocument,
        "Entry points",
        analysis.entryPoints.join(", ") || "None detected",
      ),
    );

    body.replaceChildren();
    for (const [moduleIndex, moduleInfo] of renderedModules.entries()) {
      const row = ownerDocument.createElement("tr");
      const typeCell = ownerDocument.createElement("td");
      typeCell.textContent = moduleInfo.type;
      const pathCell = ownerDocument.createElement("td");
      const path = ownerDocument.createElement("code");
      path.textContent = moduleInfo.path;
      pathCell.append(path);
      const fileCell = ownerDocument.createElement("td");
      fileCell.textContent = moduleInfo.fileName;
      const actionsCell = ownerDocument.createElement("td");
      const copyButton = ownerDocument.createElement("button");
      copyButton.type = "button";
      copyButton.dataset.moduleIndex = String(moduleIndex);
      copyButton.textContent = "Copy path";
      copyButton.addEventListener(
        "click",
        () => void runCopy(copyButton, "Module path", () => moduleInfo.path),
        { signal: abortController.signal },
      );
      copyButtons.push(copyButton);
      actionsCell.append(copyButton);

      if (moduleInfo.isExternalSuiteScript) {
        const searchUrl = createSafeFileSearchUrl(moduleInfo, expectedUrl);
        if (searchUrl) {
          const searchLink = ownerDocument.createElement("a");
          searchLink.href = searchUrl;
          searchLink.target = "_blank";
          searchLink.rel = "noopener noreferrer";
          searchLink.textContent = "Search file";
          actionsCell.append(ownerDocument.createTextNode(" "), searchLink);
        }
      }
      row.append(typeCell, pathCell, fileCell, actionsCell);
      body.append(row);
    }

    if (!renderedModules.length) {
      const row = ownerDocument.createElement("tr");
      const cell = ownerDocument.createElement("td");
      cell.colSpan = 4;
      cell.textContent = source.value.trim()
        ? "No AMD or ESM dependencies detected."
        : "No source detected. Paste SuiteScript or reload visible source.";
      row.append(cell);
      body.append(row);
    }

    const omitted = analysis.modules.length - renderedModules.length;
    status.setText([
      String(analysis.modules.length) + " unique dependency module(s) detected",
      String(analysis.entryPoints.length) + " entry point(s)",
      omitted > 0 ? String(omitted) + " row(s) omitted from this bounded view" : "",
      analysis.dependenciesTruncated ? "dependency capture capped at 1,000" : "",
      analysis.sourceTruncated ? "source truncated to 100,000 characters" : "",
    ].filter(Boolean).join(" · "), { busy: false });
    setBusy(false);
  };

  const scheduleAnalysis = (mode: "analyze" | "reload"): void => {
    if (disposed || abortController.signal.aborted || actionInFlight || actionTimeout !== undefined) return;
    const qualification = currentQualification();
    if (!qualification.allowed) {
      status.setText(qualification.reason ?? "Unsupported page.", { busy: false });
      return;
    }
    setBusy(true);
    const button = mode === "reload" ? reloadButton : analyzeButton;
    const originalLabel = button.textContent ?? "";
    button.textContent = mode === "reload" ? "Reloading..." : "Analyzing...";
    status.setText(
      mode === "reload" ? "Reloading visible SuiteScript source..." : "Analyzing dependencies...",
      { busy: true },
    );
    actionTimeout = ownerWindow.setTimeout(() => {
      actionTimeout = undefined;
      if (disposed || abortController.signal.aborted) return;
      const latestQualification = currentQualification();
      if (!latestQualification.allowed) {
        button.textContent = originalLabel;
        setBusy(false);
        status.setText(latestQualification.reason ?? "Unsupported page.", { busy: false });
        return;
      }
      if (mode === "reload") {
        source.value = readVisibleSuiteScriptSource(contentDocument);
        sourceWasTruncated = false;
      }
      renderResults();
      button.textContent = originalLabel;
      status.setText(
        (mode === "reload" ? "Reload complete: " : "Analysis complete: ") +
          String(analysis.modules.length) + " dependency module(s).",
        { busy: false },
      );
      helpers?.setStatus({
        text: mode === "reload" ? "Visible source reloaded." : "Dependency analysis refreshed.",
        tone: "success",
      });
    }, 0);
  };

  analyzeButton.addEventListener("click", () => scheduleAnalysis("analyze"), { signal: abortController.signal });
  reloadButton.addEventListener("click", () => scheduleAnalysis("reload"), { signal: abortController.signal });
  copyJsonButton.addEventListener(
    "click",
    () => void runCopy(copyJsonButton, "Analysis JSON", () => serializeSuiteScriptModuleNavigatorAnalysis(analysis)),
    { signal: abortController.signal },
  );
  source.addEventListener("input", () => {
    sourceWasTruncated = false;
    analysisStale = true;
    setBusy(false);
    status.setText("Source changed. Analyze dependencies to refresh the results.", { busy: false });
  }, { signal: abortController.signal });

  root.append(note, source, toolbar, status.element, metrics, table);
  container.replaceChildren(root);
  if (initialQualification.allowed) {
    renderResults();
  } else {
    metrics.replaceChildren();
    body.replaceChildren();
    status.setText(initialQualification.reason ?? "Unsupported page.", { busy: false });
    setBusy(false);
    helpers?.setStatus({ text: initialQualification.reason ?? "Unsupported page.", tone: "warning" });
  }
  context.scope?.trackNode(root);
  context.scope?.add(() => {
    disposed = true;
    abortController.abort();
    if (actionTimeout !== undefined) ownerWindow.clearTimeout(actionTimeout);
    actionTimeout = undefined;
    actionInFlight = false;
  });
}

const entry: FeatureEntry = {
  renderPanel(container, context, helpers) {
    renderSuiteScriptModuleNavigatorPanel(container, context, helpers);
  },
};

export default entry;
