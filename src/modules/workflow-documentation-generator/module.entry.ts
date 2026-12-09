import type { FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { escapeCsv as escapeWorkflowCsv, escapeMarkdown, normalizeText as clean } from '../../core/utils/text';
import type { NetSuiteFieldKind } from '../../core/netsuite/dom-fields';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { collectDomTables, serializeTableToMarkdown, type DomTableSnapshot } from '../../core/netsuite/dom-tables';
import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { appendCopyButton, appendMetric } from '../../core/ui-kit/content';
import {
  isWorkflowPage,
  loadWorkflowExplorerDataCached,
  workflowIdFromUrl,
  type WorkflowExplorerData,
  type WorkflowFinderFetch,
} from '../workflow-field-finder/workflow-explorer';

export const WORKFLOW_DOCUMENTATION_TABLE_LIMIT = 50;
export const WORKFLOW_DOCUMENTATION_ROW_LIMIT = 5000;
export const WORKFLOW_DOCUMENTATION_STATE_LIMIT = 500;
export const WORKFLOW_DOCUMENTATION_TRANSITION_LIMIT = 2000;
export const WORKFLOW_DOCUMENTATION_ACTION_LIMIT = 2500;

export interface WorkflowActionSummary {
  label: string;
  state?: string;
  targetState?: string;
  source: string;
}

export interface WorkflowTransitionSummary {
  from?: string;
  to: string;
  action?: string;
  source: string;
}

export interface WorkflowDocumentationField {
  fieldKind: NetSuiteFieldKind;
  id: string;
  label: string;
  uiMode: string;
  value: string;
}

export interface WorkflowGraphSummary {
  incompleteTransitionCount: number;
  isolatedStates: string[];
  rootStates: string[];
  terminalStates: string[];
}

export interface WorkflowDocumentationReport {
  actions: WorkflowActionSummary[];
  evidenceSource: 'visible-dom' | 'workflow-explorer';
  fields: WorkflowDocumentationField[];
  graph: WorkflowGraphSummary;
  isLikelyWorkflowPage: boolean;
  limits: {
    actionLimit: number;
    rowLimit: number;
    stateLimit: number;
    tableLimit: number;
    transitionLimit: number;
  };
  mermaid: string;
  states: string[];
  tables: DomTableSnapshot[];
  transitions: WorkflowTransitionSummary[];
  truncated: boolean;
  url: string;
  visibleRowCount: number;
  workflowId?: string;
}

function sanitizeWorkflowValue(value: string): string {
  return value.replace(/https?:\/\/[^\s<>"']+/gi, (url) => sanitizeNetSuiteUrl(url));
}

function collectStateNames(root: ParentNode): string[] {
  const candidates = new Set<string>();
  for (const element of Array.from(root.querySelectorAll<HTMLElement>(
    'a[href*="/workflowstate.nl" i], [data-workflow-state], [id*="state" i]',
  ))) {
    const text = clean(element.getAttribute('data-workflow-state') ?? element.textContent ?? '');
    if (!text || text.length > 80) continue;
    if (/state/i.test(text) || element.id.toLowerCase().includes('state')) {
      candidates.add(text.replace(/^state\s*[:#-]?\s*/i, '') || text);
    }
  }
  return [...candidates]
    .sort((a, b) => a.localeCompare(b))
    .slice(0, WORKFLOW_DOCUMENTATION_STATE_LIMIT + 1);
}

function columnIndex(headers: string[], patterns: RegExp[]): number {
  return headers.findIndex((header) => patterns.some((pattern) => pattern.test(header)));
}

function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set([...values].map(clean).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function collectWorkflowTables(root: ParentNode): DomTableSnapshot[] {
  const keywords = ['workflow', 'state', 'action', 'transition', 'condition'];
  return collectDomTables(root).filter((table) => {
    const structuralText = [table.caption, ...table.headers].join(' ').toLowerCase();
    return keywords.some((keyword) => structuralText.includes(keyword));
  });
}

function collectTransitions(tables: DomTableSnapshot[]): WorkflowTransitionSummary[] {
  const transitions: WorkflowTransitionSummary[] = [];
  const seen = new Set<string>();

  for (const table of tables) {
    const headers = table.headers.map((header) => header.toLowerCase());
    const fromIndex = columnIndex(headers, [/^from\b/, /source state/, /current state/, /^state$/]);
    const toIndex = columnIndex(headers, [/^to\b/, /target state/, /next state/, /transition/]);
    const actionIndex = columnIndex(headers, [/action/, /button/, /trigger/]);

    if (toIndex < 0 && actionIndex < 0) continue;

    for (const row of table.rows) {
      const from = fromIndex >= 0 ? clean(row[fromIndex]) : undefined;
      const to = toIndex >= 0 ? clean(row[toIndex]) : undefined;
      const action = actionIndex >= 0 ? clean(row[actionIndex]) : undefined;
      if (!to || to.length > 120) continue;

      const transition = {
        from: from && from.length <= 120 ? from : undefined,
        to,
        action: action && action.length <= 120 ? action : undefined,
        source: table.caption,
      };
      const key = `${transition.from ?? ''}:${transition.to}:${transition.action ?? ''}:${transition.source}`;
      if (seen.has(key)) continue;
      seen.add(key);
      transitions.push(transition);
    }
  }

  return transitions.slice(0, WORKFLOW_DOCUMENTATION_TRANSITION_LIMIT + 1);
}

function collectActions(tables: DomTableSnapshot[], transitions: WorkflowTransitionSummary[]): WorkflowActionSummary[] {
  const actions: WorkflowActionSummary[] = transitions
    .filter((transition) => transition.action)
    .map((transition) => ({
      label: transition.action ?? '',
      state: transition.from,
      targetState: transition.to,
      source: transition.source,
    }));
  const seen = new Set<string>();
  for (const action of actions) {
    seen.add(`${action.label}:${action.state ?? ''}:${action.targetState ?? ''}:${action.source}`);
    seen.add(`${action.label}:${action.state ?? ''}:${action.source}`);
  }

  for (const table of tables) {
    const headers = table.headers.map((header) => header.toLowerCase());
    const actionIndex = columnIndex(headers, [/action/, /button/, /trigger/]);
    const stateIndex = columnIndex(headers, [/^state$/, /current state/, /source state/, /from state/]);
    if (actionIndex < 0) continue;

    for (const row of table.rows) {
      const label = clean(row[actionIndex]);
      if (!label || label.length > 120) continue;
      const state = stateIndex >= 0 ? clean(row[stateIndex]) : undefined;
      const key = `${label}:${state ?? ''}:${table.caption}`;
      if (seen.has(key)) continue;
      seen.add(key);
      actions.push({ label, state, source: table.caption });
    }
  }

  return actions
    .sort((a, b) => `${a.state ?? ''}:${a.label}`.localeCompare(`${b.state ?? ''}:${b.label}`))
    .slice(0, WORKFLOW_DOCUMENTATION_ACTION_LIMIT + 1);
}

function escapeMermaidLabel(value: string): string {
  return value.replace(/"/g, "'").replace(/\r?\n/g, ' ');
}

function mermaidNodeId(index: number): string {
  return `S${index + 1}`;
}

function buildMermaid(states: string[], transitions: WorkflowTransitionSummary[]): string {
  const allStates = uniqueSorted([...states, ...transitions.flatMap((transition) => [transition.from ?? '', transition.to])]);
  if (!allStates.length) return 'flowchart TD\n  Unknown["No visible workflow states detected"]';

  const idByState = new Map(allStates.map((state, index) => [state, mermaidNodeId(index)]));
  const lines = [
    'flowchart TD',
    ...allStates.map((state, index) => `  ${mermaidNodeId(index)}["${escapeMermaidLabel(state)}"]`),
  ];

  for (const transition of transitions) {
    if (!transition.from) continue;
    const fromId = idByState.get(transition.from);
    const toId = idByState.get(transition.to);
    if (!fromId || !toId) continue;
    const label = transition.action ? `|${escapeMermaidLabel(transition.action)}|` : '';
    lines.push(`  ${fromId} -->${label} ${toId}`);
  }

  return lines.join('\n');
}

function boundWorkflowTables(tables: readonly DomTableSnapshot[]): {
  tables: DomTableSnapshot[];
  truncated: boolean;
  visibleRowCount: number;
} {
  const visibleRowCount = tables.reduce((count, table) => count + table.rows.length, 0);
  let remainingRows = WORKFLOW_DOCUMENTATION_ROW_LIMIT;
  const boundedTables = tables.slice(0, WORKFLOW_DOCUMENTATION_TABLE_LIMIT).map((table) => {
    const rows = table.rows.slice(0, Math.max(remainingRows, 0));
    remainingRows -= rows.length;
    return {
      caption: table.caption,
      headers: [...table.headers],
      rows: rows.map((row) => [...row]),
    };
  }).filter((table) => table.rows.length > 0);
  return {
    tables: boundedTables,
    truncated: tables.length > boundedTables.length || visibleRowCount > WORKFLOW_DOCUMENTATION_ROW_LIMIT,
    visibleRowCount,
  };
}

function buildGraphSummary(states: readonly string[], transitions: readonly WorkflowTransitionSummary[]): WorkflowGraphSummary {
  const incoming = new Set<string>();
  const outgoing = new Set<string>();
  let incompleteTransitionCount = 0;
  for (const transition of transitions) {
    if (!transition.from) incompleteTransitionCount += 1;
    else outgoing.add(transition.from);
    if (transition.to) incoming.add(transition.to);
  }
  return {
    incompleteTransitionCount,
    isolatedStates: states.filter((state) => !incoming.has(state) && !outgoing.has(state)),
    rootStates: states.filter((state) => outgoing.has(state) && !incoming.has(state)),
    terminalStates: states.filter((state) => incoming.has(state) && !outgoing.has(state)),
  };
}

function collectWorkflowFields(root: ParentNode): WorkflowDocumentationField[] {
  return resolveNetSuiteUiAdapter(root).collectFields()
    .filter((field) => /workflow|state|action|transition|condition/i.test(`${field.id} ${field.label}`))
    .filter((field) => !/password|secret|token|credential|private.?key/i.test(`${field.id} ${field.label}`))
    .map((field) => ({
      fieldKind: field.fieldKind,
      id: field.id,
      label: clean(field.label),
      uiMode: field.uiMode,
      value: sanitizeWorkflowValue(clean(field.value)),
    }))
    .sort((left, right) => left.label.localeCompare(right.label) || left.id.localeCompare(right.id))
    .slice(0, 200);
}

function reportLimits(): WorkflowDocumentationReport['limits'] {
  return {
    actionLimit: WORKFLOW_DOCUMENTATION_ACTION_LIMIT,
    rowLimit: WORKFLOW_DOCUMENTATION_ROW_LIMIT,
    stateLimit: WORKFLOW_DOCUMENTATION_STATE_LIMIT,
    tableLimit: WORKFLOW_DOCUMENTATION_TABLE_LIMIT,
    transitionLimit: WORKFLOW_DOCUMENTATION_TRANSITION_LIMIT,
  };
}

export function buildWorkflowDocumentationReport(root: ParentNode = document, url = location.href): WorkflowDocumentationReport {
  const isLikelyWorkflowPage = isWorkflowPage(url);
  const boundedTables = boundWorkflowTables(isLikelyWorkflowPage ? collectWorkflowTables(root) : []);
  const tables = boundedTables.tables;
  const transitionCandidates = collectTransitions(tables);
  const stateCandidates = uniqueSorted([
    ...collectStateNames(root),
    ...transitionCandidates.flatMap((transition) => [transition.from ?? '', transition.to]),
  ]);
  const states = stateCandidates.slice(0, WORKFLOW_DOCUMENTATION_STATE_LIMIT);
  const stateSet = new Set(states);
  const transitions = transitionCandidates
    .slice(0, WORKFLOW_DOCUMENTATION_TRANSITION_LIMIT)
    .filter((transition) => stateSet.has(transition.to) && (!transition.from || stateSet.has(transition.from)));
  const actionCandidates = collectActions(tables, transitionCandidates);
  const actions = actionCandidates.slice(0, WORKFLOW_DOCUMENTATION_ACTION_LIMIT);
  return {
    actions,
    evidenceSource: 'visible-dom',
    fields: isLikelyWorkflowPage ? collectWorkflowFields(root) : [],
    graph: buildGraphSummary(states, transitions),
    isLikelyWorkflowPage,
    limits: reportLimits(),
    mermaid: buildMermaid(states, transitions),
    states,
    tables,
    transitions,
    truncated: boundedTables.truncated
      || stateCandidates.length > WORKFLOW_DOCUMENTATION_STATE_LIMIT
      || transitionCandidates.length > transitions.length
      || actionCandidates.length > WORKFLOW_DOCUMENTATION_ACTION_LIMIT,
    url: sanitizeNetSuiteUrl(url),
    visibleRowCount: boundedTables.visibleRowCount,
    workflowId: workflowIdFromUrl(url),
  };
}

function stateLabelMap(data: WorkflowExplorerData): Map<string, string> {
  return new Map(data.states.map((state) => [state.id, clean(state.label) || `State ${state.id}`]));
}

export function buildWorkflowDocumentationReportFromExplorer(
  data: WorkflowExplorerData,
  url: string,
  root: ParentNode = document,
): WorkflowDocumentationReport {
  const expectedWorkflowId = workflowIdFromUrl(url);
  if (!expectedWorkflowId || expectedWorkflowId !== data.workflowId) {
    throw new Error('Workflow documentation target changed before the structure was loaded.');
  }
  const visible = buildWorkflowDocumentationReport(root, url);
  const labels = stateLabelMap(data);
  const allStateCount = data.states.length;
  const allTransitionCount = data.transitions.length;
  const allActionCount = data.states.reduce((count, state) => count + state.actions.length, 0);
  const transitionCandidates = data.transitions
    .slice(0, WORKFLOW_DOCUMENTATION_TRANSITION_LIMIT)
    .map((transition) => ({
      from: labels.get(transition.fromState) ?? (clean(transition.fromState) || undefined),
      to: labels.get(transition.toState) ?? clean(transition.toState),
      action: clean(transition.label) || undefined,
      source: 'Workflow Explorer bounded structure',
    }))
    .filter((transition) => transition.to);
  const stateCandidates = uniqueSorted([
    ...data.states.map((state) => labels.get(state.id) ?? state.id),
    ...transitionCandidates.flatMap((transition) => [transition.from ?? '', transition.to]),
  ]);
  const states = stateCandidates.slice(0, WORKFLOW_DOCUMENTATION_STATE_LIMIT);
  const stateSet = new Set(states);
  const transitions = transitionCandidates
    .filter((transition) => stateSet.has(transition.to) && (!transition.from || stateSet.has(transition.from)));
  const actions = data.states.flatMap((state) => state.actions.map((action) => ({
    label: clean(action.label),
    state: clean(action.stateLabel) || labels.get(state.id),
    source: 'Workflow Explorer bounded state/action detail',
  }))).filter((action) => action.label).slice(0, WORKFLOW_DOCUMENTATION_ACTION_LIMIT);

  return {
    ...visible,
    actions,
    evidenceSource: 'workflow-explorer',
    graph: buildGraphSummary(states, transitions),
    mermaid: buildMermaid(states, transitions),
    states,
    transitions,
    truncated: visible.truncated
      || allStateCount > WORKFLOW_DOCUMENTATION_STATE_LIMIT
      || allTransitionCount > WORKFLOW_DOCUMENTATION_TRANSITION_LIMIT
      || allActionCount > WORKFLOW_DOCUMENTATION_ACTION_LIMIT
      || stateCandidates.length > states.length
      || transitionCandidates.length > transitions.length,
    workflowId: data.workflowId,
  };
}

export function serializeWorkflowDocumentationMarkdown(report: WorkflowDocumentationReport): string {
  const fieldRows = report.fields.map((field) =>
    `| \`${escapeMarkdown(field.id)}\` | ${escapeMarkdown(field.label)} | ${field.fieldKind} | ${escapeMarkdown(field.value)} |`
  );
  return [
    '# NetSuite workflow documentation',
    '',
    `Source: ${report.url}`,
    `Evidence source: ${report.evidenceSource}`,
    `Workflow ID: ${report.workflowId ?? '(not detected)'}`,
    `Truncated: ${report.truncated ? 'yes' : 'no'}`,
    '',
    '## State sketch',
    '',
    '```mermaid',
    report.mermaid,
    '```',
    '',
    '## Workflow summary',
    '',
    `- States: ${report.states.length}`,
    `- Actions: ${report.actions.length}`,
    `- Transitions: ${report.transitions.length}`,
    `- Workflow fields: ${report.fields.length}`,
    `- Root states: ${report.graph.rootStates.join(', ') || '(none detected)'}`,
    `- Terminal states: ${report.graph.terminalStates.join(', ') || '(none detected)'}`,
    `- Isolated states: ${report.graph.isolatedStates.join(', ') || '(none detected)'}`,
    `- Incomplete visible transitions: ${report.graph.incompleteTransitionCount}`,
    '',
    '## Visible workflow fields',
    '',
    ...(fieldRows.length
      ? [
          '| Field ID | Label | Kind | Value |',
          '| --- | --- | --- | --- |',
          ...fieldRows,
        ]
      : ['_No visible workflow fields detected._']),
    '',
    ...(report.transitions.length
      ? [
          '## Workflow transitions',
          '',
          '| From | Action | To | Source |',
          '| --- | --- | --- | --- |',
          ...report.transitions.map((transition) =>
            `| ${escapeMarkdown(transition.from ?? '')} | ${escapeMarkdown(transition.action ?? '')} | ${escapeMarkdown(transition.to)} | ${escapeMarkdown(transition.source)} |`
          ),
          '',
        ]
      : []),
    ...report.tables.map(serializeTableToMarkdown),
  ].join('\n');
}

export function serializeWorkflowTransitionsCsv(report: Pick<WorkflowDocumentationReport, 'transitions'>): string {
  return [
    'from,action,to,source',
    ...report.transitions.map((transition) => [
      transition.from ?? '',
      transition.action ?? '',
      transition.to,
      transition.source,
    ].map(escapeWorkflowCsv).join(',')),
  ].join('\n');
}

export interface WorkflowDocumentationPanelOptions {
  currentUrl?: () => string;
  fetcher?: WorkflowFinderFetch;
  helpers?: FeaturePanelHelpers;
  loadExplorer?: (workflowId: string, url: string, signal?: AbortSignal) => Promise<WorkflowExplorerData>;
  report?: WorkflowDocumentationReport;
  signal?: AbortSignal;
}

function assertWorkflowTargetContinuity(report: WorkflowDocumentationReport, currentUrl: string): void {
  try {
    const expected = new URL(report.url);
    const current = new URL(currentUrl);
    if (
      expected.origin !== current.origin
      || workflowIdFromUrl(current.toString()) !== report.workflowId
    ) {
      throw new Error('changed');
    }
  } catch {
    throw new Error('Workflow documentation target changed; reopen the panel before reading structure.');
  }
}

export function renderWorkflowDocumentationGeneratorPanel(
  container: HTMLElement,
  options: WorkflowDocumentationPanelOptions = {},
): void {
  const report = options.report ?? buildWorkflowDocumentationReport(document, location.href);
  const markdown = serializeWorkflowDocumentationMarkdown(report);
  const root = document.createElement('div');

  if (!report.isLikelyWorkflowPage) {
    appendMetric(root, 'Workflow page', 'Not detected. Open a NetSuite workflow page to build documentation.');
    container.textContent = '';
    container.append(root);
    return;
  }

  appendMetric(root, 'Evidence source', report.evidenceSource);
  appendMetric(root, 'Workflow ID', report.workflowId ?? '(not detected)');
  appendMetric(root, 'States / actions / transitions', `${report.states.length} / ${report.actions.length} / ${report.transitions.length}`);
  appendMetric(root, 'Visible workflow fields / tables', `${report.fields.length} / ${report.tables.length}`);
  if (report.truncated) appendMetric(root, 'Capture warning', 'One or more bounded documentation limits were reached.');

  const toolbar = document.createElement('div');
  toolbar.style.display = 'flex';
  toolbar.style.flexWrap = 'wrap';
  toolbar.style.gap = '8px';
  toolbar.style.marginBottom = '10px';
  appendCopyButton(toolbar, 'Copy JSON', () => JSON.stringify(report, null, 2));
  appendCopyButton(toolbar, 'Copy Markdown', () => markdown);
  appendCopyButton(toolbar, 'Copy Mermaid', () => report.mermaid);
  appendCopyButton(toolbar, 'Copy transitions CSV', () => serializeWorkflowTransitionsCsv(report));

  const readStatus = document.createElement('p');
  readStatus.className = 'muted';
  if (report.evidenceSource === 'visible-dom' && report.workflowId) {
    const read = document.createElement('button');
    read.type = 'button';
    read.textContent = 'Read bounded workflow structure';
    read.addEventListener('click', async () => {
      if (options.signal?.aborted) return;
      read.disabled = true;
      readStatus.textContent = 'Reading bounded workflow structure, states, and actions...';
      options.helpers?.setStatus('Reading bounded workflow structure, states, and actions...');
      try {
        const targetUrl = options.currentUrl?.() ?? location.href;
        assertWorkflowTargetContinuity(report, targetUrl);
        const data = options.loadExplorer
          ? await options.loadExplorer(report.workflowId ?? '', targetUrl, options.signal)
          : await loadWorkflowExplorerDataCached(
              report.workflowId ?? '',
              options.fetcher ?? ((input, init) => fetch(input, init)),
              { baseUrl: targetUrl, signal: options.signal },
            );
        if (options.signal?.aborted) return;
        const finalTargetUrl = options.currentUrl?.() ?? location.href;
        assertWorkflowTargetContinuity(report, finalTargetUrl);
        const enriched = buildWorkflowDocumentationReportFromExplorer(data, finalTargetUrl, document);
        renderWorkflowDocumentationGeneratorPanel(container, { ...options, report: enriched });
        options.helpers?.setStatus({ text: 'Workflow documentation enriched from the bounded Workflow Explorer cache.', tone: 'success' });
      } catch (error) {
        if (options.signal?.aborted) return;
        const message = error instanceof Error ? error.message : String(error);
        read.disabled = false;
        readStatus.textContent = `Workflow structure unavailable: ${message}`;
        options.helpers?.setStatus({ text: `Workflow structure unavailable: ${message}`, tone: 'warning' });
      }
    });
    toolbar.appendChild(read);
  }

  const textarea = document.createElement('textarea');
  textarea.rows = 18;
  textarea.readOnly = true;
  textarea.value = markdown;
  root.append(toolbar, readStatus, textarea);
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'workflow-documentation-generator', context });
  },
  renderPanel(container, context, helpers) {
    renderWorkflowDocumentationGeneratorPanel(container, {
      helpers,
      signal: context.scope?.signal,
    });
  },
};

export default entry;
