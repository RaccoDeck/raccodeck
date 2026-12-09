import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { downloadTextFile } from '../../core/export/download';
import { buildExportFilename } from '../../core/export/filenames';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import type {
  SuiteRunnerExecutionType,
  SuiteRunnerResult,
} from '../../core/page-bridge/page-write-runner';
import {
  buildSuiteRunnerOperation,
  executeAuditedSuiteRunnerOperation,
  type AuditedSuiteRunnerExecutionDependencies,
  type AuditedSuiteRunnerExecutionOutcome,
} from '../../core/suite-runner/execution-service';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import {
  createRedwoodBadge,
  createRedwoodButton,
  createRedwoodField,
  createRedwoodStatus,
  redwoodPrimitiveCss,
  setRedwoodButtonLabel,
  type RedwoodStatusTone,
} from '../../core/ui-kit/redwood-primitives';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { getLocaleSnapshot, subscribeToLocale, t } from '../../ui/i18n';
import { suitescriptReplStudioManifest } from './module.manifest';

export type ReplExecutionVersion = '2.x' | '1.0';

export interface ReplExecutionRequest {
  code: string;
  contextUrl: string;
  pageRoot?: ParentNode;
  signal?: AbortSignal;
  timeoutMs?: number;
  validateBeforeExecution?: () => boolean;
  version: ReplExecutionVersion;
}

export interface ReplSnippet {
  code: string;
  nameKey: string;
  nameFallback: string;
  version: ReplExecutionVersion;
}

export const REPL_SNIPPETS: readonly ReplSnippet[] = [
  {
    nameKey: 'replStudioSnippetCurrentRecord',
    nameFallback: 'Current record snapshot (2.x)',
    version: '2.x',
    code: `return new Promise((resolve, reject) => {
  require(['N/currentRecord'], (currentRecord) => {
    try {
      const record = currentRecord.get();
      resolve({ type: record.type, id: record.id, isNew: record.isNew });
    } catch (error) {
      reject(error);
    }
  }, reject);
});`,
  },
  {
    nameKey: 'replStudioSnippetActiveCustomers',
    nameFallback: 'Active customers (2.x)',
    version: '2.x',
    code: `return new Promise((resolve, reject) => {
  require(['N/search'], (search) => {
    try {
      const rows = search.create({
        type: search.Type.CUSTOMER,
        filters: [['isinactive', 'is', 'false']],
        columns: ['entityid', 'companyname']
      }).run().getRange({ start: 0, end: 10 });
      resolve(rows.map((row) => ({
        id: row.id,
        name: row.getValue({ name: 'entityid' }),
        company: row.getValue({ name: 'companyname' })
      })));
    } catch (error) {
      reject(error);
    }
  }, reject);
});`,
  },
  {
    nameKey: 'replStudioSnippetContext',
    nameFallback: 'Current context (1.0)',
    version: '1.0',
    code: `const context = nlapiGetContext();
return {
  user: context.getName(),
  role: context.getRole(),
  environment: context.getEnvironment(),
  company: context.getCompany()
};`,
  },
] as const;

// User-authored/debug code is technical output, not a translated UI string.
// This is copied only; executing it manually in DevTools is outside our audit.
export const DEVTOOLS_CONSOLE_INIT_SNIPPET = `if ('N' in window) throw new Error('window.N already exists; nothing was changed.');
require(['N/currentRecord', 'N/search', 'N/record', 'N/url', 'N/format'], (currentRecord, search, record, url, format) => {
  if ('N' in window) throw new Error('window.N already exists; nothing was changed.');
  window.N = { currentRecord, search, record, url, format };
  console.log('%c[RaccoDeck]%c Modules loaded into window.N:', 'color:#007069;font-weight:bold;', 'color:inherit;', Object.keys(window.N));
});`;

export interface DeveloperReferenceLink {
  href: string;
  labelFallback: string;
  labelKey: string;
}

export function buildDeveloperReferenceLinks(contextUrl: string): readonly DeveloperReferenceLink[] {
  const origin = resolveSameOriginNetSuiteHttpsUrl(contextUrl, contextUrl)?.origin
    ?? 'https://system.netsuite.com';
  return [
    {
      href: `${origin}/app/recordscatalog/rcbrowser.nl`,
      labelFallback: 'Records Catalog',
      labelKey: 'replStudioLinkRecordsCatalog',
    },
    {
      href: 'https://system.netsuite.com/help/helpcenter/en_US/srbrowser/Browser2024_1/script/record/account.html',
      labelFallback: 'Schema Browser (2024.1 reference)',
      labelKey: 'replStudioLinkSchemaBrowser',
    },
    {
      href: `${origin}/app/help/helpcenter.nl?topic=SUITEANSWERS`,
      labelFallback: 'SuiteAnswers',
      labelKey: 'replStudioLinkSuiteAnswers',
    },
  ] as const;
}

export interface ReplStudioPanelOptions {
  execute?: typeof executeReplSnippet;
  executionDependencies?: AuditedSuiteRunnerExecutionDependencies;
  subscribeLocale?: (callback: () => void) => () => void;
  translate?: (key: string, fallback?: string) => string;
}

type ReplStatusState =
  | 'audit-unavailable'
  | 'cancelled'
  | 'cleared'
  | 'empty'
  | 'error'
  | 'idle'
  | 'running'
  | 'success'
  | 'success-audit-pending';

const MAX_REPL_SOURCE_LENGTH = 100_000;
const REPL_TIMEOUT_MS = 15_000;
const activePanelScopes = new Set<LifecycleScope>();
const panelScopes = new WeakMap<HTMLElement, LifecycleScope>();

function executionTypeForVersion(version: ReplExecutionVersion): SuiteRunnerExecutionType {
  return version === '1.0' ? 'suitescript1' : 'suitescript2';
}

export function executeReplSnippet(
  request: ReplExecutionRequest,
  dependencies: AuditedSuiteRunnerExecutionDependencies = {},
): Promise<AuditedSuiteRunnerExecutionOutcome> {
  const targetUrl = resolveSameOriginNetSuiteHttpsUrl(request.contextUrl, request.contextUrl);
  if (!targetUrl || !targetUrl.pathname.startsWith('/app/')) {
    return Promise.resolve({
      auditFinalized: false,
      error: 'SuiteScript REPL requires a supported HTTPS NetSuite application page.',
      intentRecorded: false,
      ok: false,
      reason: 'cancelled-before-execution',
      status: 'not-started',
    });
  }
  const operation = buildSuiteRunnerOperation(
    executionTypeForVersion(request.version),
    request.code.trim(),
    targetUrl.href,
  );
  return executeAuditedSuiteRunnerOperation({
    contextUrl: targetUrl.href,
    featureId: suitescriptReplStudioManifest.id,
    operation,
    pageRoot: request.pageRoot,
    signal: request.signal,
    timeoutMs: request.timeoutMs ?? REPL_TIMEOUT_MS,
    validateBeforeExecution: request.validateBeforeExecution,
  }, dependencies);
}

function renderStyle(document: Document): HTMLStyleElement {
  const style = document.createElement('style');
  style.textContent = `${redwoodPrimitiveCss}
    .nsp-repl-studio { display:grid; gap:var(--nsp-rds-space-md); height:100%; min-height:0; padding:var(--nsp-rds-space-sm); color:var(--nsp-rds-text-primary); }
    .nsp-repl-studio .nsp-repl-heading { display:grid; gap:var(--nsp-rds-space-xs); }
    .nsp-repl-studio .nsp-repl-heading h2,
    .nsp-repl-studio .nsp-repl-heading p { margin:0; }
    .nsp-repl-studio .nsp-repl-heading h2 { font:var(--nsp-rds-type-section-title); }
    .nsp-repl-studio .nsp-repl-heading p { color:var(--nsp-rds-text-secondary); font:var(--nsp-rds-type-body); }
    .nsp-repl-studio .nsp-repl-controls { align-items:end; display:grid; gap:var(--nsp-rds-space-sm); grid-template-columns:minmax(0, 2fr) minmax(140px, 1fr); }
    .nsp-repl-studio .nsp-repl-editor { box-sizing:border-box; font:400 12px/1.5 Consolas, "Liberation Mono", Menlo, monospace; min-height:190px; resize:vertical; width:100%; }
    .nsp-repl-studio .nsp-repl-toolbar { align-items:center; display:flex; flex-wrap:wrap; gap:var(--nsp-rds-space-sm); }
    .nsp-repl-studio .nsp-repl-output-heading { align-items:center; display:flex; gap:var(--nsp-rds-space-sm); justify-content:space-between; }
    .nsp-repl-studio .nsp-repl-output-heading h3 { font:var(--nsp-rds-type-subsection-title); margin:0; }
    .nsp-repl-studio .nsp-repl-output { background:var(--nsp-rds-surface-subtle); border:1px solid var(--nsp-rds-border-divider); border-radius:var(--nsp-rds-radius-lg); box-sizing:border-box; color:var(--nsp-rds-text-primary); font:400 12px/1.5 Consolas, "Liberation Mono", Menlo, monospace; margin:0; max-height:42vh; min-height:150px; overflow:auto; overflow-wrap:anywhere; padding:var(--nsp-rds-space-md); white-space:pre-wrap; }
    .nsp-repl-studio .nsp-repl-references { align-items:center; display:flex; flex-wrap:wrap; gap:var(--nsp-rds-space-sm); font:var(--nsp-rds-type-body); margin-top:var(--nsp-rds-space-xs); }
    .nsp-repl-studio .nsp-repl-references-label { font-weight:600; color:var(--nsp-rds-text-primary); font-size:12px; }
    .nsp-repl-studio .nsp-repl-ref-link { color:var(--nsp-rds-text-primary); display:inline-flex; align-items:center; gap:var(--nsp-rds-space-xs); font:var(--nsp-rds-type-caption); text-decoration:underline; padding:var(--nsp-rds-space-xs); border-radius:var(--nsp-rds-radius-sm); }
    .nsp-repl-studio .nsp-repl-ref-link:hover { text-decoration:underline; background:var(--nsp-rds-surface-subtle); }
    @media (max-width:620px) { .nsp-repl-studio .nsp-repl-controls { grid-template-columns:1fr; } }
  `;
  return style;
}

function outcomeText(outcome: AuditedSuiteRunnerExecutionOutcome): string {
  return outcome.error || 'SuiteRunner execution failed.';
}

export function renderReplStudioPanel(
  container: HTMLElement,
  context: FeatureContext,
  helpers?: FeaturePanelHelpers,
  options: ReplStudioPanelOptions = {},
): void {
  void panelScopes.get(container)?.dispose();
  const scope = new LifecycleScope();
  panelScopes.set(container, scope);
  activePanelScopes.add(scope);
  context.scope?.add(() => scope.dispose());
  if (context.scope?.signal.aborted) {
    void scope.dispose();
    return;
  }

  const doc = container.ownerDocument;
  const contentTarget = resolveFeatureContentTarget(
    context,
    doc,
    (pathname) => pathname.startsWith('/app/'),
  );
  const pageRoot = contentTarget.contentDocument;
  const pageUrl = contentTarget.expectedUrl;
  const translate = options.translate ?? t;
  const listenToLocale = options.subscribeLocale ?? subscribeToLocale;
  const execute = options.execute ?? executeReplSnippet;
  const root = doc.createElement('section');
  root.className = 'nsp-rds-scope nsp-repl-studio';
  root.dataset.nspReplStudio = '1';

  const heading = doc.createElement('header');
  heading.className = 'nsp-repl-heading';
  const title = doc.createElement('h2');
  const warning = doc.createElement('p');
  heading.append(title, warning);

  const controls = doc.createElement('div');
  controls.className = 'nsp-repl-controls';
  const snippetSelect = doc.createElement('select');
  snippetSelect.dataset.testid = 'repl-studio-snippet';
  for (const [index] of REPL_SNIPPETS.entries()) {
    const option = doc.createElement('option');
    option.value = String(index);
    snippetSelect.append(option);
  }
  const snippetField = createRedwoodField(doc, { control: snippetSelect, label: '' });
  const runtimeSelect = doc.createElement('select');
  runtimeSelect.dataset.testid = 'repl-studio-runtime';
  for (const value of ['2.x', '1.0'] as const) {
    const option = doc.createElement('option');
    option.value = value;
    runtimeSelect.append(option);
  }
  const runtimeField = createRedwoodField(doc, { control: runtimeSelect, label: '' });
  controls.append(snippetField.element, runtimeField.element);

  const editor = doc.createElement('textarea');
  editor.className = 'nsp-repl-editor';
  editor.dataset.testid = 'repl-studio-editor';
  editor.maxLength = MAX_REPL_SOURCE_LENGTH;
  editor.spellcheck = false;
  editor.value = REPL_SNIPPETS[0]?.code ?? '';
  const editorField = createRedwoodField(doc, { control: editor, label: '' });

  const toolbar = doc.createElement('div');
  toolbar.className = 'nsp-repl-toolbar';
  const runButton = createRedwoodButton(doc, { icon: 'terminal', label: '', variant: 'primary' });
  runButton.dataset.testid = 'repl-studio-run';
  const clearButton = createRedwoodButton(doc, { icon: 'trash', label: '' });
  clearButton.dataset.testid = 'repl-studio-clear';
  const exportButton = createRedwoodButton(doc, { disabled: true, icon: 'download', label: '' });
  exportButton.dataset.testid = 'repl-studio-export';
  const copyConsoleSnippetButton = createRedwoodButton(doc, { icon: 'copy', label: '' });
  copyConsoleSnippetButton.dataset.testid = 'repl-studio-copy-snippet';
  toolbar.append(runButton, clearButton, exportButton, copyConsoleSnippetButton);

  const refLinks = buildDeveloperReferenceLinks(pageUrl);
  const referencesNav = doc.createElement('nav');
  referencesNav.className = 'nsp-repl-references';
  referencesNav.setAttribute('aria-label', translate('replStudioReferencesLabel', 'Developer References'));
  const referencesTitle = doc.createElement('span');
  referencesTitle.className = 'nsp-repl-references-label';
  referencesNav.append(referencesTitle);
  for (const ref of refLinks) {
    const link = doc.createElement('a');
    link.className = 'nsp-repl-ref-link';
    link.href = ref.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const linkIcon = createSvgIcon(doc, 'external-link', { size: 12 });
    const linkText = doc.createElement('span');
    linkText.dataset.refKey = ref.labelKey;
    linkText.textContent = translate(ref.labelKey, ref.labelFallback);
    link.append(linkText, linkIcon);
    referencesNav.append(link);
  }

  const status = createRedwoodStatus(doc);
  status.element.dataset.testid = 'repl-studio-status';
  const copyStatus = createRedwoodStatus(doc);
  copyStatus.element.dataset.testid = 'repl-studio-copy-status';
  const outputHeading = doc.createElement('div');
  outputHeading.className = 'nsp-repl-output-heading';
  const outputTitle = doc.createElement('h3');
  const durationBadge = createRedwoodBadge(doc, '—');
  durationBadge.dataset.testid = 'repl-studio-duration';
  outputHeading.append(outputTitle, durationBadge);
  const output = doc.createElement('pre');
  output.className = 'nsp-repl-output';
  output.dataset.testid = 'repl-studio-output';

  root.append(
    renderStyle(doc),
    heading,
    controls,
    editorField.element,
    toolbar,
    referencesNav,
    copyStatus.element,
    status.element,
    outputHeading,
    output,
  );
  container.replaceChildren(root);

  let generation = 0;
  let lastResult: SuiteRunnerResult | undefined;
  let outputMessage: readonly [string, string] | undefined = [
    'replStudioOutputPlaceholder',
    'Results appear here after an explicit run.',
  ];
  let running = false;
  let copying = false;
  let copyState: 'idle' | 'copying' | 'copied' | 'error' = 'idle';
  let state: ReplStatusState = 'idle';

  const statusMessages: Record<ReplStatusState, readonly [string, string, RedwoodStatusTone]> = {
    'audit-unavailable': ['replStudioStatusAuditUnavailable', 'Execution was blocked because the local audit intent could not be recorded.', 'danger'],
    cancelled: ['replStudioStatusCancelled', 'Execution was cancelled before launch.', 'warning'],
    cleared: ['replStudioStatusCleared', 'Output cleared.', 'neutral'],
    empty: ['replStudioStatusEmpty', 'Enter SuiteScript source before running.', 'warning'],
    error: ['replStudioStatusError', 'Execution failed. Review the bounded error below.', 'danger'],
    idle: ['replStudioStatusIdle', 'Ready. Nothing runs until you select Run.', 'neutral'],
    running: ['replStudioStatusRunning', 'Running through the audited SuiteRunner pipeline…', 'info'],
    success: ['replStudioStatusSuccess', 'Execution completed and its audit outcome was recorded.', 'success'],
    'success-audit-pending': ['replStudioStatusAuditPending', 'Execution completed; its durable audit outcome is still pending.', 'warning'],
  };

  const setState = (next: ReplStatusState): void => {
    state = next;
    refreshLocale();
  };
  const setMessageOutput = (key: string, fallback: string): void => {
    outputMessage = [key, fallback];
    output.textContent = translate(key, fallback);
  };
  const isCurrent = (runGeneration?: number): boolean =>
    !scope.signal.aborted &&
    panelScopes.get(container) === scope &&
    container.isConnected &&
    root.isConnected &&
    (runGeneration === undefined || generation === runGeneration);

  function refreshLocale(): void {
    root.lang = getLocaleSnapshot().language;
    title.textContent = translate('replStudioTitle', 'SuiteScript REPL Studio');
    warning.textContent = translate(
      'replStudioWarning',
      'Debug feature: snippets run with the current NetSuite session and may change data. Static mutation detection is only a hint.',
    );
    snippetField.element.querySelector<HTMLElement>('.nsp-rds-field-label')!.textContent = translate('replStudioSnippetLabel', 'Example');
    runtimeField.element.querySelector<HTMLElement>('.nsp-rds-field-label')!.textContent = translate('replStudioRuntimeLabel', 'Runtime');
    editorField.element.querySelector<HTMLElement>('.nsp-rds-field-label')!.textContent = translate('replStudioSourceLabel', 'SuiteScript source');
    REPL_SNIPPETS.forEach((snippet, index) => {
      snippetSelect.options[index]!.textContent = translate(snippet.nameKey, snippet.nameFallback);
    });
    runtimeSelect.options[0]!.textContent = translate('replStudioRuntime2', 'SuiteScript 2.x');
    runtimeSelect.options[1]!.textContent = translate('replStudioRuntime1', 'SuiteScript 1.0');
    setRedwoodButtonLabel(runButton, translate('replStudioRun', 'Run (Ctrl/⌘+Enter)'));
    setRedwoodButtonLabel(clearButton, translate('replStudioClear', 'Clear output'));
    setRedwoodButtonLabel(exportButton, translate('replStudioExport', 'Export validated JSON'));
    setRedwoodButtonLabel(copyConsoleSnippetButton, translate('replStudioCopyDevTools', 'Copy DevTools loader'));
    referencesTitle.textContent = translate('replStudioReferencesLabel', 'Developer References:');
    referencesNav.setAttribute('aria-label', translate('replStudioReferencesLabel', 'Developer References'));
    const copyMessages = {
      idle: ['replStudioDevToolsNotice', 'The loader is copied only. Running it manually in DevTools is outside the RaccoDeck audit; use Run for audited execution.'],
      copying: ['replStudioDevToolsCopying', 'Copying the DevTools loader…'],
      copied: ['replStudioDevToolsCopied', 'Loader copied. It refuses to overwrite an existing window.N. Manual console execution is outside the RaccoDeck audit.'],
      error: ['replStudioDevToolsCopyFailed', 'The loader could not be copied. Check clipboard access and retry.'],
    } as const;
    const [copyKey, copyFallback] = copyMessages[copyState];
    copyStatus.setText(translate(copyKey, copyFallback), { busy: copying });
    copyStatus.setTone(copyState === 'error' ? 'danger' : copyState === 'copied' ? 'success' : 'neutral');
    for (const ref of refLinks) {
      const linkSpan = referencesNav.querySelector<HTMLElement>(`[data-ref-key="${ref.labelKey}"]`);
      if (linkSpan) linkSpan.textContent = translate(ref.labelKey, ref.labelFallback);
    }
    outputTitle.textContent = translate('replStudioOutputLabel', 'Validated output');
    if (outputMessage) output.textContent = translate(...outputMessage);
    const [key, fallback, tone] = statusMessages[state];
    const statusText = translate(key, fallback);
    status.setText(statusText, { busy: state === 'running' });
    status.setTone(tone);
    helpers?.setStatus({
      text: statusText,
      tone: tone === 'danger' ? 'error' : tone === 'info' ? 'neutral' : tone,
    });
  }

  const updateRunAvailability = (): void => {
    runButton.disabled = running || !editor.value.trim();
    runButton.setAttribute('aria-busy', String(running));
    clearButton.disabled = running;
    exportButton.disabled = running || !lastResult;
    copyConsoleSnippetButton.disabled = running || copying;
    copyConsoleSnippetButton.setAttribute('aria-busy', String(copying));
    editor.disabled = running;
    runtimeSelect.disabled = running;
    snippetSelect.disabled = running;
  };

  const run = async (): Promise<void> => {
    if (running || scope.signal.aborted) return;
    const code = editor.value.trim();
    if (!code) {
      setState('empty');
      updateRunAvailability();
      return;
    }
    const version = runtimeSelect.value as ReplExecutionVersion;
    const sourceRole = buildFeatureExclusionContext(pageUrl, pageRoot).role;
    const runGeneration = ++generation;
    running = true;
    lastResult = undefined;
    durationBadge.textContent = '—';
    helpers?.setBusy(true);
    setMessageOutput('replStudioOutputRunning', 'Executing in the current NetSuite page context…');
    setState('running');
    updateRunAvailability();

    let outcome: AuditedSuiteRunnerExecutionOutcome;
    try {
      outcome = await execute({
        code,
        contextUrl: pageUrl,
        pageRoot,
        signal: scope.signal,
        timeoutMs: REPL_TIMEOUT_MS,
        validateBeforeExecution: () =>
          isCurrent(runGeneration) &&
          contentTarget.liveUrl() === pageUrl &&
          buildFeatureExclusionContext(contentTarget.liveUrl(), pageRoot).role === sourceRole &&
          editor.value.trim() === code &&
          runtimeSelect.value === version,
        version,
      }, options.executionDependencies);
    } catch (error) {
      outcome = {
        auditFinalized: false,
        error: error instanceof Error ? error.message : String(error),
        intentRecorded: false,
        ok: false,
        reason: 'execution-error',
        status: 'not-started',
      };
    }
    if (!isCurrent(runGeneration)) return;
    running = false;
    helpers?.setBusy(false);
    outputMessage = undefined;
    if (outcome.ok && outcome.result) {
      lastResult = outcome.result;
      output.textContent = outcome.result.resultPreview;
      durationBadge.textContent = `${outcome.result.elapsedMs} ms`;
      setState(outcome.auditFinalized ? 'success' : 'success-audit-pending');
    } else {
      output.textContent = outcomeText(outcome);
      durationBadge.textContent = '—';
      setState(
        outcome.reason === 'audit-intent-unavailable'
          ? 'audit-unavailable'
          : outcome.reason === 'cancelled-before-execution'
            ? 'cancelled'
            : 'error',
      );
    }
    updateRunAvailability();
  };

  scope.listen(snippetSelect, 'change', () => {
    const snippet = REPL_SNIPPETS[Number(snippetSelect.value)];
    if (!snippet || running) return;
    editor.value = snippet.code;
    runtimeSelect.value = snippet.version;
    updateRunAvailability();
  });
  scope.listen(editor, 'input', updateRunAvailability);
  scope.listen(runButton, 'click', () => void run());
  scope.listen(clearButton, 'click', () => {
    if (running) return;
    ++generation;
    lastResult = undefined;
    durationBadge.textContent = '—';
    setMessageOutput('replStudioOutputCleared', 'Output cleared.');
    setState('cleared');
    updateRunAvailability();
  });
  scope.listen(exportButton, 'click', () => {
    if (!lastResult || running) return;
    const filename = buildExportFilename(
      ['netsuite', 'repl', lastResult.executionType, lastResult.codeHash],
      'json',
      'netsuite-repl-result',
    );
    downloadTextFile(filename, JSON.stringify(lastResult, null, 2), 'application/json;charset=utf-8', doc);
  });
  scope.listen(copyConsoleSnippetButton, 'click', async () => {
    if (copying || running || !isCurrent()) return;
    copying = true;
    copyState = 'copying';
    refreshLocale();
    updateRunAvailability();
    try {
      await copyTextToClipboard(DEVTOOLS_CONSOLE_INIT_SNIPPET, doc, { signal: scope.signal, timeoutMs: 5000 });
      if (!isCurrent()) return;
      copyState = 'copied';
    } catch {
      if (!isCurrent()) return;
      copyState = 'error';
    } finally {
      if (isCurrent()) {
        copying = false;
        refreshLocale();
        updateRunAvailability();
      }
    }
  });
  scope.listen(editor, 'keydown', (event) => {
    const keyboardEvent = event as KeyboardEvent;
    if ((keyboardEvent.ctrlKey || keyboardEvent.metaKey) && keyboardEvent.key === 'Enter') {
      keyboardEvent.preventDefault();
      if (!running) void run();
    }
  });
  scope.add(listenToLocale(refreshLocale));
  scope.add(() => {
    helpers?.setBusy(false);
    activePanelScopes.delete(scope);
    if (panelScopes.get(container) === scope) panelScopes.delete(container);
    root.remove();
  });

  runtimeSelect.value = REPL_SNIPPETS[0]?.version ?? '2.x';
  refreshLocale();
  updateRunAvailability();
}

async function disableReplStudio(): Promise<void> {
  await Promise.all([...activePanelScopes].map((scope) => scope.dispose()));
}

const entry: FeatureEntry = {
  onAction(context: FeatureContext) {
    openWorkbench({ initialFeatureId: suitescriptReplStudioManifest.id, context });
  },
  onDisable: disableReplStudio,
  renderPanel: renderReplStudioPanel,
};

export default entry;
