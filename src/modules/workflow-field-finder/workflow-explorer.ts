import type { FeatureContext } from '../../core/feature-contract';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { t } from '../../ui/i18n';

const MAX_STATES = 150;
const MAX_TRANSITIONS = 500;
const MAX_ACTIONS_PER_STATE = 150;
const MAX_ITEMS = 2_500;
const MAX_DETAIL_FIELDS = 160;
const MAX_DETAIL_VALUE_LENGTH = 4_000;
const MAX_RENDERED_RESULTS = 400;
const MAX_COLOURED_PATHS = 1_200;
const REQUEST_TIMEOUT_MS = 15_000;
const CACHE_LIMIT = 8;

const BUTTON_ID = 'nsp-workflow-explorer-button';
const BUTTON_WRAPPER_ID = 'nsp-workflow-explorer-button-wrapper';
const MODAL_ID = 'nsp-workflow-explorer-modal';
const PROGRESS_ID = 'nsp-workflow-explorer-progress';
const OWNER_ATTRIBUTE = 'data-nsp-workflow-explorer-owner';
const OVERLAY_OWNER = 'workflow-field-finder';
const MODAL_OVERLAY_SLOT = 'explorer';
const PROGRESS_OVERLAY_SLOT = 'progress';

const WORKFLOW_PATH_PREFIX = '/app/common/workflow/';
const WORKFLOW_SETUP_PATH_PREFIX = '/app/common/workflow/setup/';
const WORKFLOW_RECORD_PATH = '/app/common/workflow/setup/workflow.nl';
const WORKFLOW_MANAGER_PATH = '/app/common/workflow/setup/workflowmanager.nl';
const WORKFLOW_DESKTOP_PATH = '/app/common/workflow/setup/nextgen/workflowdesktop.nl';
const WORKFLOW_STRUCTURE_PATH = '/app/common/workflow/setup/nextgen/data/workflowdesktopdata.nl';
const WORKFLOW_STATE_PATH = '/app/common/workflow/setup/workflowstate.nl';
const WORKFLOW_ACTION_PATH = '/app/common/workflow/setup/workflowaction.nl';

const TRANSITION_COLOURS = [
  '#C62828', '#AD1457', '#6A1B9A', '#4527A0', '#283593', '#1565C0', '#0277BD',
  '#00838F', '#00695C', '#2E7D32', '#558B2F', '#9E9D24', '#F9A825', '#EF6C00',
  '#D84315', '#4E342E', '#424242', '#37474F', '#212121',
] as const;

export type WorkflowExplorerSource =
  | 'workflow'
  | 'workflow-field-finder'
  | 'workflow-searcher'
  | 'wf-coloured-transitions';

export type WorkflowFinderKind = 'action' | 'field' | 'state' | 'transition';

export interface WorkflowFinderItem {
  details?: Record<string, string>;
  id: string;
  kind: WorkflowFinderKind;
  label: string;
  url?: string;
  value: string;
}

export interface WorkflowExplorerAction {
  actionId: string;
  actionType: string;
  conditionFormula: string;
  conditionText: string;
  details: Record<string, string>;
  executionContexts: string[];
  field: string;
  fieldType: string;
  inactive: boolean;
  label: string;
  scriptId: string;
  stateId: string;
  stateLabel: string;
  triggerType: string;
  url?: string;
  value: string;
}

export interface WorkflowExplorerState {
  actionName: string;
  actions: WorkflowExplorerAction[];
  details: Record<string, string>;
  id: string;
  label: string;
  startState: boolean;
  url: string;
}

export interface WorkflowExplorerTransition {
  details: Record<string, string>;
  fromState: string;
  id: string;
  label: string;
  toState: string;
}

export interface WorkflowExplorerData {
  items: WorkflowFinderItem[];
  states: WorkflowExplorerState[];
  transitions: WorkflowExplorerTransition[];
  workflowId: string;
}

export interface WorkflowFinderFetchResponse {
  json(): Promise<unknown>;
  ok: boolean;
  text(): Promise<string>;
}

export type WorkflowFinderFetch = (
  input: string,
  init?: RequestInit,
) => Promise<WorkflowFinderFetchResponse>;

export interface WorkflowExplorerProgress {
  current: number;
  stage: 'actions' | 'states' | 'structure';
  text: string;
  total: number;
}

export interface WorkflowExplorerLoadOptions {
  baseUrl?: string;
  onProgress?: (progress: WorkflowExplorerProgress) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface WorkflowExplorerCapabilities {
  explorer: boolean;
  transitionColours: boolean;
}

interface WorkflowExplorerClient {
  capabilities: WorkflowExplorerCapabilities;
  contentDocument: Document;
  hostDocument: Document;
  sequence: number;
  source: WorkflowExplorerSource;
  url: string;
}

interface ActionSummary {
  actionId: string;
  actionName: string;
  actionType: string;
  actionUrl?: string;
}

interface RuntimeShape {
  capabilities: WorkflowExplorerCapabilities;
  contentDocument: Document;
  hostDocument: Document;
  source: WorkflowExplorerSource;
  url: string;
}

function clean(value: string | null | undefined, maxLength = MAX_DETAIL_VALUE_LENGTH): string {
  return (value ?? '').trim().replace(/\s+/g, ' ').slice(0, maxLength);
}

function readText(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return clean(String(value));
  }
  return '';
}

function readRecordKey(value: unknown): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
  const record = value as Record<string, unknown>;
  return readText(record.key) || readText(record.id) || readText(record.internalid);
}

function readRecordLabel(value: unknown, fallback: string): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback;
  const record = value as Record<string, unknown>;
  return readText(record.name) || readText(record.label) || readText(record.text) || fallback;
}

function appendBoundedDetail(
  output: Record<string, string>,
  key: string,
  value: unknown,
): void {
  const safeKey = clean(key, 160);
  const safeValue = readText(value);
  if (!safeKey || !safeValue) return;
  const existing = output[safeKey];
  if (existing) {
    const values = existing.split(', ');
    if (!values.includes(safeValue)) {
      output[safeKey] = clean(`${existing}, ${safeValue}`);
    }
    return;
  }
  if (Object.keys(output).length >= MAX_DETAIL_FIELDS) return;

  output[safeKey] = safeValue;
}

function flattenRecordDetails(
  value: unknown,
  output: Record<string, string> = Object.create(null) as Record<string, string>,
  prefix = '',
  depth = 0,
): Record<string, string> {
  if (Object.keys(output).length >= MAX_DETAIL_FIELDS || depth > 3) return output;
  if (value === null || value === undefined) return output;
  if (typeof value !== 'object') {
    appendBoundedDetail(output, prefix || 'value', value);
    return output;
  }

  if (Array.isArray(value)) {
    const primitives = value
      .map((entry) => readText(entry))
      .filter(Boolean)
      .slice(0, 50);
    if (primitives.length) appendBoundedDetail(output, prefix || 'values', primitives.join(', '));
    for (let index = 0; index < value.length && index < 50; index += 1) {
      if (typeof value[index] === 'object' && value[index] !== null) {
        flattenRecordDetails(value[index], output, `${prefix || 'item'}[${index}]`, depth + 1);
      }
    }
    return output;
  }

  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) continue;
    const nextKey = prefix ? `${prefix}.${key}` : key;
    if (entry !== null && typeof entry === 'object') {
      flattenRecordDetails(entry, output, nextKey, depth + 1);
    } else {
      appendBoundedDetail(output, nextKey, entry);
    }
    if (Object.keys(output).length >= MAX_DETAIL_FIELDS) break;
  }
  return output;
}

function xmlLeafDetails(root: Document | Element): Record<string, string> {
  const details = Object.create(null) as Record<string, string>;
  for (const element of Array.from(root.querySelectorAll('*'))) {
    if (element.children.length > 0) continue;
    appendBoundedDetail(details, element.localName || element.tagName.toLowerCase(), element.textContent);
    if (Object.keys(details).length >= MAX_DETAIL_FIELDS) break;
  }
  return details;
}

function xmlValue(root: Document | Element, selector: string): string {
  return clean(root.querySelector(selector)?.textContent);
}

function parseXml(xmlText: string): Document | undefined {
  if (!xmlText || xmlText.length > 5_500_000) return undefined;
  const parsed = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (parsed.querySelector('parsererror')) return undefined;
  return parsed;
}

export function isWorkflowPage(urlLike: string): boolean {
  try {
    const url = new URL(urlLike);
    return url.protocol === 'https:'
      && isNetSuiteHostname(url.hostname)
      && url.pathname.startsWith(WORKFLOW_PATH_PREFIX);
  } catch {
    return false;
  }
}

export function workflowIdFromUrl(urlLike: string): string | undefined {
  try {
    const url = new URL(urlLike);
    if (
      url.protocol !== 'https:'
      || !isNetSuiteHostname(url.hostname)
      || !url.pathname.startsWith(WORKFLOW_PATH_PREFIX)
    ) {
      return undefined;
    }
    const idParameter = url.pathname === WORKFLOW_RECORD_PATH
      || url.pathname === WORKFLOW_MANAGER_PATH
      || url.pathname === WORKFLOW_DESKTOP_PATH
      ? 'id'
      : url.pathname === WORKFLOW_STATE_PATH || url.pathname === WORKFLOW_ACTION_PATH
        ? 'workflow'
        : undefined;
    if (!idParameter) return undefined;
    const id = url.searchParams.get(idParameter) ?? '';
    return /^\d{1,20}$/.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

export function safeWorkflowUrl(
  urlLike: string | null | undefined,
  baseUrl: string,
): string | undefined {
  if (!urlLike) return undefined;
  try {
    const url = new URL(urlLike, baseUrl);
    const base = new URL(baseUrl);
    if (
      url.protocol !== 'https:'
      || base.protocol !== 'https:'
      || !isNetSuiteHostname(url.hostname)
      || Boolean(url.username)
      || Boolean(url.password)
      || url.origin !== base.origin
      || !url.pathname.startsWith(WORKFLOW_SETUP_PATH_PREFIX)
    ) {
      return undefined;
    }
    url.username = '';
    url.password = '';
    url.hash = '';
    return url.toString();
  } catch {
    return undefined;
  }
}

function relativeWorkflowUrl(path: string, params: Record<string, string>): string {
  const query = new URLSearchParams(params);
  return `${path}?${query.toString()}`;
}

function abortError(): DOMException {
  return new DOMException('The workflow request was aborted.', 'AbortError');
}

async function boundedFetch(
  fetcher: WorkflowFinderFetch,
  input: string,
  options: WorkflowExplorerLoadOptions,
): Promise<WorkflowFinderFetchResponse> {
  if (options.signal?.aborted) throw abortError();
  const controller = new AbortController();
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? REQUEST_TIMEOUT_MS, 1_000), 30_000);
  const timeout = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  const abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  try {
    return await fetcher(input, {
      credentials: 'same-origin',
      signal: controller.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) throw abortError();
    if (controller.signal.aborted) throw new Error('Workflow request timed out.');
    throw error;
  } finally {
    globalThis.clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abort);
  }
}

function parseActionSummaries(stateXml: Document): ActionSummary[] {
  const actionList = stateXml.querySelector('machine[type="list"][name="actions"], machine[name="actions"]');
  const rows = Array.from(actionList?.children ?? []).slice(0, MAX_ACTIONS_PER_STATE);
  const summaries: ActionSummary[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const actionId = xmlValue(row, 'actionid, id');
    const actionName = xmlValue(row, 'actionname, label');
    const actionType = xmlValue(row, 'actiontypename, actiontype');
    const actionUrl = clean(row.querySelector('actionurl')?.textContent);
    if (!actionId && !actionName && !actionType) continue;
    const effectiveId = actionId || `${summaries.length + 1}`;
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(effectiveId) || seen.has(effectiveId)) continue;
    seen.add(effectiveId);
    summaries.push({
      actionId: effectiveId,
      actionName,
      actionType,
      actionUrl,
    });
  }
  return summaries;
}

function actionFromSummary(
  summary: ActionSummary,
  state: WorkflowExplorerState,
  actionDocument: Document | undefined,
  actionUrl: string | undefined,
): WorkflowExplorerAction {
  const details = actionDocument ? xmlLeafDetails(actionDocument) : Object.create(null) as Record<string, string>;
  const actionType = actionDocument
    ? xmlValue(actionDocument, 'actiontypename, actiontype')
    : summary.actionType;
  const contexts = actionDocument
    ? Array.from(actionDocument.querySelectorAll('contexttypes'))
      .map((element) => clean(element.textContent))
      .filter(Boolean)
      .slice(0, 100)
    : [];
  const fieldType = actionDocument ? xmlValue(actionDocument, 'fieldtype') : '';
  const value = actionDocument
    ? (
      fieldType === 'CHECKBOX'
        ? xmlValue(actionDocument, 'valuechecked')
        : xmlValue(actionDocument, 'valueselect')
          || xmlValue(actionDocument, 'valuetext')
          || xmlValue(actionDocument, 'valuefield').replace(/^STDUSER/, '')
          || xmlValue(actionDocument, 'value')
    )
    : '';

  return {
    actionId: summary.actionId,
    actionType,
    conditionFormula: actionDocument ? xmlValue(actionDocument, 'conditionformula') : '',
    conditionText: actionDocument ? xmlValue(actionDocument, 'conditiontext') : '',
    details,
    executionContexts: contexts,
    field: actionDocument ? xmlValue(actionDocument, 'field').replace(/^STDBODY/, '') : '',
    fieldType,
    inactive: actionDocument ? xmlValue(actionDocument, 'isinactive') === 'T' : false,
    label: summary.actionName || actionType || `Action ${summary.actionId}`,
    scriptId: actionDocument ? xmlValue(actionDocument, 'scriptid') : '',
    stateId: state.id,
    stateLabel: state.label,
    triggerType: actionDocument ? xmlValue(actionDocument, 'triggertype') : '',
    url: actionUrl,
    value,
  };
}

function itemDetails(...records: Array<Record<string, string> | undefined>): Record<string, string> {
  const output = Object.create(null) as Record<string, string>;
  for (const record of records) {
    if (!record) continue;
    for (const [key, value] of Object.entries(record)) {
      appendBoundedDetail(output, key, value);
    }
  }
  return output;
}

function itemsFromWorkflowData(
  states: WorkflowExplorerState[],
  transitions: WorkflowExplorerTransition[],
): WorkflowFinderItem[] {
  const items: WorkflowFinderItem[] = [];
  for (const state of states) {
    items.push({
      details: itemDetails(state.details, {
        actionName: state.actionName,
        startState: state.startState ? 'true' : 'false',
      }),
      id: state.id,
      kind: 'state',
      label: state.label,
      url: state.url,
      value: state.actionName,
    });
    for (const action of state.actions) {
      items.push({
        details: itemDetails(action.details, {
          actionType: action.actionType,
          conditionFormula: action.conditionFormula,
          conditionText: action.conditionText,
          executionContexts: action.executionContexts.join(', '),
          field: action.field,
          fieldType: action.fieldType,
          inactive: action.inactive ? 'true' : 'false',
          scriptId: action.scriptId,
          state: action.stateLabel,
          triggerType: action.triggerType,
          value: action.value,
        }),
        id: action.actionId,
        kind: 'action',
        label: action.label,
        url: action.url,
        value: [
          action.stateLabel,
          action.actionType,
          action.conditionText || action.conditionFormula,
          action.executionContexts.join(', '),
          action.field,
          action.value,
        ].filter(Boolean).join(' · '),
      });
    }
  }
  for (const transition of transitions) {
    items.push({
      details: transition.details,
      id: transition.id,
      kind: 'transition',
      label: transition.label,
      value: [transition.fromState, transition.toState].filter(Boolean).join(' → '),
    });
  }
  return items.slice(0, MAX_ITEMS);
}

export async function loadWorkflowExplorerData(
  workflowId: string,
  fetcher: WorkflowFinderFetch = (input, init) => fetch(input, init),
  options: WorkflowExplorerLoadOptions = {},
): Promise<WorkflowExplorerData> {
  if (!/^\d{1,20}$/.test(workflowId)) throw new Error('Invalid workflow ID.');
  const baseUrl = options.baseUrl ?? (
    typeof location !== 'undefined'
      ? location.href
      : `https://system.netsuite.com${WORKFLOW_RECORD_PATH}?id=${workflowId}`
  );
  if (!workflowIdFromUrl(new URL(`${WORKFLOW_RECORD_PATH}?id=${workflowId}`, baseUrl).toString())) {
    throw new Error('Workflow requests require a NetSuite workflow page.');
  }

  options.onProgress?.({
    current: 0,
    stage: 'structure',
    text: 'Loading workflow structure…',
    total: 1,
  });
  const structureUrl = relativeWorkflowUrl(WORKFLOW_STRUCTURE_PATH, {
    id: workflowId,
    path: 'structure',
    e: 'T',
  });
  const structureResponse = await boundedFetch(fetcher, structureUrl, options);
  if (!structureResponse.ok) throw new Error('Workflow structure request failed.');
  const structure = await structureResponse.json();
  if (!structure || typeof structure !== 'object' || Array.isArray(structure)) {
    throw new Error('Workflow structure response is invalid.');
  }

  const structureRecord = structure as Record<string, unknown>;
  const rawStates = Array.isArray(structureRecord.states)
    ? structureRecord.states.slice(0, MAX_STATES)
    : [];
  const transitionCollection = Array.isArray(structureRecord.transition)
    ? structureRecord.transition
    : Array.isArray(structureRecord.transitions)
      ? structureRecord.transitions
      : [];
  const rawTransitions = transitionCollection.slice(0, MAX_TRANSITIONS);
  const states: WorkflowExplorerState[] = [];
  const transitions: WorkflowExplorerTransition[] = [];
  const seenStateIds = new Set<string>();
  const seenTransitionIds = new Set<string>();

  for (const rawTransition of rawTransitions) {
    const id = readRecordKey(rawTransition);
    if (!id || !/^[A-Za-z0-9_-]{1,120}$/.test(id) || seenTransitionIds.has(id)) continue;
    seenTransitionIds.add(id);
    const details = flattenRecordDetails(rawTransition);
    transitions.push({
      details,
      fromState: details.fromstate || details.fromState || details.from || details.source || '',
      id,
      label: readRecordLabel(rawTransition, `Transition ${id}`),
      toState: details.tostate || details.toState || details.to || details.destination || '',
    });
  }

  options.onProgress?.({
    current: 0,
    stage: 'states',
    text: `Loading 0 of ${rawStates.length} states…`,
    total: rawStates.length,
  });
  for (let stateIndex = 0; stateIndex < rawStates.length; stateIndex += 1) {
    if (options.signal?.aborted) throw abortError();
    const rawState = rawStates[stateIndex];
    const id = readRecordKey(rawState);
    if (!id || !/^[A-Za-z0-9_-]{1,120}$/.test(id) || seenStateIds.has(id)) continue;
    seenStateIds.add(id);
    const label = readRecordLabel(rawState, `State ${id}`);
    const stateUrl = relativeWorkflowUrl(WORKFLOW_STATE_PATH, {
      workflow: workflowId,
      id,
    });
    const state: WorkflowExplorerState = {
      actionName: '',
      actions: [],
      details: flattenRecordDetails(rawState),
      id,
      label,
      startState: false,
      url: new URL(stateUrl, baseUrl).toString(),
    };
    states.push(state);

    const stateXmlUrl = `${stateUrl}&xml=T`;
    try {
      const stateResponse = await boundedFetch(fetcher, stateXmlUrl, options);
      if (!stateResponse.ok) continue;
      const stateDocument = parseXml(await stateResponse.text());
      if (!stateDocument) continue;
      state.details = itemDetails(state.details, xmlLeafDetails(stateDocument));
      state.actionName = xmlValue(stateDocument, 'actionname');
      state.startState = xmlValue(stateDocument, 'startstate') === 'T';
      const summaries = parseActionSummaries(stateDocument);
      options.onProgress?.({
        current: 0,
        stage: 'actions',
        text: `Loading ${summaries.length} actions for ${label}…`,
        total: summaries.length,
      });

      for (let actionIndex = 0; actionIndex < summaries.length; actionIndex += 1) {
        if (options.signal?.aborted) throw abortError();
        const summary = summaries[actionIndex];
        const safeBaseActionUrl = safeWorkflowUrl(summary.actionUrl, baseUrl);
        let actionDocument: Document | undefined;
        let displayUrl: string | undefined;
        if (safeBaseActionUrl) {
          const actionUrl = new URL(safeBaseActionUrl);
          actionUrl.searchParams.set('id', summary.actionId);
          actionUrl.searchParams.set('xml', 'T');
          try {
            const actionResponse = await boundedFetch(fetcher, actionUrl.toString(), options);
            if (actionResponse.ok) actionDocument = parseXml(await actionResponse.text());
          } catch (error) {
            if (options.signal?.aborted) throw error;
          }
          actionUrl.searchParams.delete('xml');
          displayUrl = safeWorkflowUrl(actionUrl.toString(), baseUrl);
        }
        state.actions.push(actionFromSummary(summary, state, actionDocument, displayUrl));
        options.onProgress?.({
          current: actionIndex + 1,
          stage: 'actions',
          text: `Loading ${actionIndex + 1} of ${summaries.length} actions for ${label}…`,
          total: summaries.length,
        });
      }
    } catch (error) {
      if (options.signal?.aborted) throw error;
      // Preserve the graph state even if its optional detail page cannot be read.
    } finally {
      options.onProgress?.({
        current: stateIndex + 1,
        stage: 'states',
        text: `Loading ${stateIndex + 1} of ${rawStates.length} states…`,
        total: rawStates.length,
      });
    }
  }

  const items = itemsFromWorkflowData(states, transitions);
  return { items, states, transitions, workflowId };
}

const workflowCache = new Map<string, Promise<WorkflowExplorerData>>();

function cacheKey(workflowId: string, baseUrl: string): string {
  const url = new URL(baseUrl);
  return `${url.origin}:${workflowId}`;
}

export function clearWorkflowExplorerCache(): void {
  workflowCache.clear();
}

export function invalidateWorkflowExplorerCache(
  workflowId: string,
  baseUrl: string,
): boolean {
  if (!/^\d{1,20}$/.test(workflowId)) return false;
  try {
    return workflowCache.delete(cacheKey(workflowId, baseUrl));
  } catch {
    return false;
  }
}

export function loadWorkflowExplorerDataCached(
  workflowId: string,
  fetcher: WorkflowFinderFetch = (input, init) => fetch(input, init),
  options: WorkflowExplorerLoadOptions = {},
): Promise<WorkflowExplorerData> {
  const baseUrl = options.baseUrl ?? location.href;
  const key = cacheKey(workflowId, baseUrl);
  const cached = workflowCache.get(key);
  if (cached) return cached;
  let pending: Promise<WorkflowExplorerData>;
  pending = loadWorkflowExplorerData(workflowId, fetcher, { ...options, baseUrl })
    .catch((error) => {
      if (workflowCache.get(key) === pending) workflowCache.delete(key);
      throw error;
    });
  workflowCache.set(key, pending);
  while (workflowCache.size > CACHE_LIMIT) {
    const firstKey = workflowCache.keys().next().value as string | undefined;
    if (!firstKey) break;
    workflowCache.delete(firstKey);
  }
  return pending;
}

function addFinderItem(
  items: WorkflowFinderItem[],
  seen: Set<string>,
  item: WorkflowFinderItem,
): void {
  const key = `${item.kind}:${item.id}:${item.label}:${item.value}`;
  if (!item.label || seen.has(key) || items.length >= MAX_ITEMS) return;
  seen.add(key);
  items.push(item);
}

export function collectWorkflowFinderItems(
  root: ParentNode = document,
  requestedBaseUrl?: string,
): WorkflowFinderItem[] {
  const ownerDocument = root.nodeType === 9 ? root as Document : root.ownerDocument ?? document;
  const baseUrl = requestedBaseUrl ?? ownerDocument.location?.href ?? 'about:blank';
  const items: WorkflowFinderItem[] = [];
  const seen = new Set<string>();
  for (const field of resolveNetSuiteUiAdapter(root).collectFields()) {
    addFinderItem(items, seen, {
      id: field.id,
      kind: 'field',
      label: field.label,
      value: field.value,
    });
  }

  const candidates = Array.from(
    root.querySelectorAll<HTMLElement>(
      'a, button, td, th, [id*="state" i], [id*="action" i], [id*="transition" i]',
    ),
  ).slice(0, 2_000);
  for (const element of candidates) {
    if (element.closest(`#${MODAL_ID}, #${PROGRESS_ID}, #${BUTTON_WRAPPER_ID}`)) continue;
    const text = clean(element.textContent || element.getAttribute('aria-label'), 240);
    if (!text) continue;
    const haystack = `${element.id} ${text}`.toLowerCase();
    const kind: WorkflowFinderKind | undefined = haystack.includes('transition')
      ? 'transition'
      : haystack.includes('state')
        ? 'state'
        : haystack.includes('action')
          ? 'action'
          : undefined;
    if (!kind) continue;
    const id = clean(element.id, 160)
      || text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 160);
    const url = element.tagName === 'A'
      ? safeWorkflowUrl(element.getAttribute('href'), baseUrl)
      : undefined;
    addFinderItem(items, seen, {
      id,
      kind,
      label: text,
      url,
      value: url ?? '',
    });
  }
  return items.sort((left, right) => `${left.kind}:${left.label}`.localeCompare(`${right.kind}:${right.label}`));
}

function mergeFinderItems(
  primary: WorkflowFinderItem[],
  supplemental: WorkflowFinderItem[],
): WorkflowFinderItem[] {
  const merged: WorkflowFinderItem[] = [];
  const seen = new Set<string>();
  for (const item of [...primary, ...supplemental]) addFinderItem(merged, seen, item);
  return merged.sort((left, right) => `${left.kind}:${left.label}`.localeCompare(`${right.kind}:${right.label}`));
}

function searchableItem(item: WorkflowFinderItem): string {
  return [
    item.kind,
    item.id,
    item.label,
    item.value,
    item.url,
    ...Object.entries(item.details ?? {}).flatMap(([key, value]) => [key, value]),
  ].filter(Boolean).join(' ').toLocaleLowerCase();
}

function appendDetailList(parent: HTMLElement, details: Record<string, string> | undefined): void {
  const ownerDocument = parent.ownerDocument;
  const entries = Object.entries(details ?? {}).filter(([, value]) => Boolean(value));
  if (!entries.length) return;
  const disclosure = ownerDocument.createElement('details');
  const summary = ownerDocument.createElement('summary');
  summary.textContent = t('workflowExplorerDetails', 'Details');
  disclosure.append(summary);
  const list = ownerDocument.createElement('dl');
  for (const [key, value] of entries.slice(0, MAX_DETAIL_FIELDS)) {
    const term = ownerDocument.createElement('dt');
    term.textContent = key;
    const definition = ownerDocument.createElement('dd');
    definition.textContent = value;
    list.append(term, definition);
  }
  disclosure.append(list);
  parent.append(disclosure);
}

function renderFinderItems(
  container: HTMLElement,
  items: WorkflowFinderItem[],
  filter: string,
): number {
  const ownerDocument = container.ownerDocument;
  container.replaceChildren();
  const query = filter.trim().toLocaleLowerCase();
  const visible = items
    .filter((item) => !query || searchableItem(item).includes(query))
    .slice(0, MAX_RENDERED_RESULTS);
  if (!visible.length) {
    const empty = ownerDocument.createElement('p');
    empty.className = 'nsp-workflow-explorer-empty';
    empty.textContent = t('workflowExplorerNoResults', 'No workflow items found.');
    container.append(empty);
    return 0;
  }

  for (const item of visible) {
    const card = ownerDocument.createElement('article');
    card.className = 'nsp-workflow-explorer-result';
    const meta = ownerDocument.createElement('div');
    meta.className = 'nsp-workflow-explorer-kind';
    meta.textContent = `${item.kind} · ${item.id}`;
    const heading = ownerDocument.createElement('h3');
    if (item.url) {
      const link = ownerDocument.createElement('a');
      link.href = item.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = item.label;
      heading.append(link);
    } else {
      heading.textContent = item.label;
    }
    card.append(meta, heading);
    if (item.value) {
      const value = ownerDocument.createElement('p');
      value.textContent = item.value;
      card.append(value);
    }
    appendDetailList(card, item.details);
    container.append(card);
  }
  return visible.length;
}

const MODAL_STYLE = `
    :host {
      position: fixed; inset: clamp(112px, 12vh, 160px) 7vw 7vh; display: none;
      flex-direction: column; min-width: 320px; overflow: hidden;
      color: var(--nsp-theme-text, #242424);
      background: var(--nsp-theme-surface, #fff);
      border: 1px solid var(--nsp-theme-border, #b8b8b8);
      border-radius: 6px; box-shadow: 0 12px 38px rgba(0,0,0,.28);
      font-family: Arial, sans-serif;
    }
    .nsp-workflow-explorer-header {
      display: flex; align-items: center; justify-content: space-between;
      gap: 12px; padding: 12px 16px;
      background: var(--nsp-theme-surface-2, #f3f4f6);
      border-bottom: 1px solid var(--nsp-theme-border, #d4d4d4);
    }
    .nsp-workflow-explorer-toolbar {
      display: flex; gap: 8px; padding: 10px 16px;
      border-bottom: 1px solid var(--nsp-theme-border, #e2e2e2);
    }
    input[type="search"] { flex: 1; min-width: 0; padding: 8px; }
    .nsp-workflow-explorer-results {
      flex: 1; overflow: auto; padding: 8px 16px 16px;
    }
    .nsp-workflow-explorer-result {
      padding: 10px 0; border-bottom: 1px solid var(--nsp-theme-border, #ececec);
    }
    h3 { margin: 3px 0 5px; font-size: 14px; }
    p { margin: 4px 0; white-space: pre-wrap; overflow-wrap: anywhere; }
    .nsp-workflow-explorer-kind {
      color: var(--nsp-theme-muted, #666); font-size: 11px; text-transform: uppercase;
    }
    dl {
      display: grid; grid-template-columns: minmax(110px,max-content) minmax(0,1fr);
      gap: 3px 10px; margin: 8px 0 0;
    }
    dt { font-weight: 600; }
    dd { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  `;

const PROGRESS_STYLE = `
    :host {
      display: none; width: min(360px, 80vw); padding: 20px;
      color: var(--nsp-theme-text, #242424);
      background: var(--nsp-theme-surface, #fff);
      border: 1px solid var(--nsp-theme-border, #b8b8b8);
      border-radius: 6px; box-shadow: 0 8px 24px rgba(0,0,0,.24);
    }
    progress { width: 100%; margin-top: 10px; }
  `;

function appendShadowStyle(root: ShadowRoot, css: string): void {
  const style = root.ownerDocument.createElement('style');
  style.textContent = css;
  root.append(style);
}

function createProgressUi(scope: LifecycleScope, hostDocument: Document): {
  hide: () => void;
  show: (progress: WorkflowExplorerProgress) => void;
} {
  hostDocument.getElementById(PROGRESS_ID)?.remove();
  const root = hostDocument.createElement('div');
  root.id = PROGRESS_ID;
  root.setAttribute('data-nsp-shadow-surface', 'workflow-field-finder-progress');
  const shadow = root.attachShadow({ mode: 'open' });
  appendShadowStyle(shadow, PROGRESS_STYLE);
  const surface = hostDocument.createElement('div');
  surface.setAttribute('role', 'status');
  surface.setAttribute('aria-live', 'polite');
  const title = hostDocument.createElement('strong');
  title.textContent = t('workflowExplorerLoading', 'Loading Workflow Explorer');
  const message = hostDocument.createElement('div');
  const progress = hostDocument.createElement('progress');
  surface.append(title, message, progress);
  shadow.append(surface);
  hostDocument.body.append(root);
  scope.trackNode(root);
  let lease: OverlayLease | undefined;
  const hide = (): void => {
    root.style.display = 'none';
    if (!lease) return;
    hostDocument.body.append(root);
    lease.release();
    lease = undefined;
  };
  const show = (next: WorkflowExplorerProgress): void => {
    if (scope.signal.aborted) return;
    message.textContent = next.text;
    if (next.total > 0) {
      progress.max = next.total;
      progress.value = Math.min(next.current, next.total);
    } else {
      progress.removeAttribute('value');
    }
    lease ??= claimOverlay({
      document: hostDocument,
      owner: OVERLAY_OWNER,
      slot: PROGRESS_OVERLAY_SLOT,
      layer: OVERLAY_LAYER.panel,
      lane: OVERLAY_LANE.bottomCenter,
    });
    lease.host.append(root);
    root.style.display = 'block';
  };
  scope.add(hide);
  return { hide, show };
}

function findNativeButtonHost(contentDocument: Document): HTMLElement | undefined {
  const candidates = [
    '.uir-page-title-buttons',
    '.uir-header-buttons > table > tbody > tr',
    '.uir-buttons',
    '[data-testid="page-header-actions"]',
  ];
  for (const selector of candidates) {
    const element = contentDocument.querySelector<HTMLElement>(selector);
    if (element) return element;
  }
  const redwoodWorkflowButton = contentDocument.querySelector<HTMLElement>(
    '.workflow-title-button .uir-button',
  );
  if (redwoodWorkflowButton?.parentElement) return redwoodWorkflowButton.parentElement;
  return undefined;
}

class WorkflowExplorerButtonRuntime {
  readonly #buttonBridge: NativeStyleBridge;
  readonly #contentDocument: Document;
  readonly #onClick: () => void;
  readonly #scope: LifecycleScope;
  #button: HTMLButtonElement | HTMLInputElement | undefined;
  #disposePromise: Promise<void> | undefined;
  #disposed = false;
  #observer: MutationObserver | undefined;
  #reconcileQueue: Promise<void> = Promise.resolve();
  #scheduled = false;
  #wrapper: HTMLElement | undefined;

  constructor(scope: LifecycleScope, contentDocument: Document, onClick: () => void) {
    this.#scope = scope;
    this.#contentDocument = contentDocument;
    this.#onClick = onClick;
    this.#buttonBridge = createNativeStyleBridge({
      document: contentDocument,
      moduleId: 'workflow-field-finder-button',
      css: `
        /* The wrapper is NetSuite-owned; this preserves the adjacent button rhythm. */
        [data-nsp-workflow-field-finder-button] { margin-left: 5px; }
      `,
    });
    scope.add(() => this.#buttonBridge.destroy());
    scope.add(() => this.dispose());
  }

  mount(): void {
    if (this.#disposed || this.#scope.signal.aborted || !this.#contentDocument.documentElement) return;
    const Observer = this.#contentDocument.defaultView?.MutationObserver ?? MutationObserver;
    this.#observer = new Observer(() => this.schedule());
    this.#observer.observe(this.#contentDocument.documentElement, {
      attributeFilter: ['class', 'data-testid'],
      attributes: true,
      childList: true,
      subtree: true,
    });
    this.schedule();
  }

  private schedule(): void {
    if (this.#scheduled || this.#disposed || this.#scope.signal.aborted) return;
    this.#scheduled = true;
    queueMicrotask(() => {
      this.#scheduled = false;
      if (this.#disposed || this.#scope.signal.aborted) return;
      const next = this.#reconcileQueue.then(
        () => this.reconcile(),
        () => this.reconcile(),
      );
      this.#reconcileQueue = next.catch(() => undefined);
    });
  }

  private reconcile(): void {
    if (this.#disposed || this.#scope.signal.aborted) return;
    const host = findNativeButtonHost(this.#contentDocument);
    const wrappers = Array.from(this.#contentDocument.querySelectorAll<HTMLElement>(`#${BUTTON_WRAPPER_ID}`));
    const buttons = Array.from(this.#contentDocument.querySelectorAll<HTMLElement>(`#${BUTTON_ID}`));
    if (
      host
      && this.#wrapper?.parentElement === host
      && this.#button?.parentElement === this.#wrapper
      && this.#wrapper.isConnected
      && this.#button.isConnected
      && wrappers.length === 1
      && wrappers[0] === this.#wrapper
      && buttons.length === 1
      && buttons[0] === this.#button
    ) {
      return;
    }

    this.unmount();
    wrappers.forEach((wrapper) => wrapper.remove());
    buttons.forEach((button) => button.remove());
    this.#contentDocument.getElementById('mao-workflow-searcher')?.parentElement?.remove();
    const currentHost = findNativeButtonHost(this.#contentDocument);
    if (!currentHost?.isConnected || this.#disposed || this.#scope.signal.aborted) return;

    const isTableRow = currentHost.tagName === 'TR';
    const isRedwoodWorkflowHost = Boolean(currentHost.closest('.workflow-title-button'));
    const wrapper = this.#contentDocument.createElement(isTableRow ? 'td' : 'span');
    wrapper.id = BUTTON_WRAPPER_ID;
    if (this.#contentDocument.body.dataset.pageTheme === 'redwood') wrapper.className = 'uir-button-td-redwood';
    if (isRedwoodWorkflowHost) wrapper.style.marginInlineStart = '8px';
    const button = this.#contentDocument.createElement(isTableRow ? 'input' : 'button');
    button.id = BUTTON_ID;
    button.className = isRedwoodWorkflowHost
      ? 'uir-button'
      : this.#contentDocument.body.dataset.pageTheme === 'redwood'
        ? 'btn uir-button-redwood'
        : 'pgBntG pgBntB';
    if (button.tagName === 'INPUT') {
      button.type = 'button';
      (button as HTMLInputElement).value = t('workflowExplorerButton', 'Workflow Explorer');
    } else {
      button.type = 'button';
      button.textContent = t('workflowExplorerButton', 'Workflow Explorer');
    }
    button.addEventListener('click', this.handleClick);
    wrapper.append(button);
    currentHost.append(wrapper);
    this.#wrapper = wrapper;
    this.#buttonBridge.mark(wrapper);
    this.#button = button;
  }

  readonly handleClick = (event: Event): void => {
    event.preventDefault();
    this.#onClick();
  };

  private unmount(): void {
    this.#button?.removeEventListener('click', this.handleClick);
    this.#wrapper?.remove();
    this.#button?.remove();
    this.#wrapper = undefined;
    this.#button = undefined;
  }

  dispose(): Promise<void> {
    if (this.#disposePromise) return this.#disposePromise;
    this.#disposed = true;
    this.#observer?.disconnect();
    this.#observer = undefined;
    this.unmount();
    this.#disposePromise = this.#reconcileQueue.then(() => this.unmount());
    return this.#disposePromise;
  }
}

class TransitionColourRuntime {
  readonly #contentDocument: Document;
  readonly #coloursByPath = new Map<string, string>();
  readonly #originalStrokes = new Map<SVGPathElement, {
    attribute: string | null;
    inlinePriority: string;
    inlineValue: string;
  }>();
  readonly #scope: LifecycleScope;
  #observedWrapper: HTMLElement | undefined;
  #rescheduleRequested = false;
  #rootObserver: MutationObserver | undefined;
  #scheduled = false;

  constructor(scope: LifecycleScope, contentDocument: Document) {
    this.#scope = scope;
    this.#contentDocument = contentDocument;
    scope.add(() => this.dispose());
  }

  mount(): void {
    if (!this.#contentDocument.body) return;
    const Observer = this.#contentDocument.defaultView?.MutationObserver ?? MutationObserver;
    this.#rootObserver = new Observer(() => this.schedule());
    this.#rootObserver.observe(this.#contentDocument.body, {
      attributeFilter: ['class', 'd', 'stroke', 'style'],
      attributes: true,
      childList: true,
      subtree: true,
    });
    this.#scope.add(() => this.#rootObserver?.disconnect());
    this.colourNow();
  }

  private currentWrapper(): HTMLElement | undefined {
    const wrapper = this.#contentDocument.getElementById('diagrammer-wrapper') ?? undefined;
    if (wrapper === this.#observedWrapper) return wrapper;

    this.#observedWrapper = wrapper;
    return wrapper;
  }

  private restorePathsOutside(wrapper: HTMLElement | undefined): void {
    for (const [path, originalStroke] of this.#originalStrokes) {
      if (wrapper?.contains(path)) continue;
      this.restorePath(path, originalStroke);
      this.#originalStrokes.delete(path);
    }
  }

  private restorePath(
    path: SVGPathElement,
    originalStroke: {
      attribute: string | null;
      inlinePriority: string;
      inlineValue: string;
    },
  ): void {
    if (originalStroke.attribute === null) path.removeAttribute('stroke');
    else path.setAttribute('stroke', originalStroke.attribute);
    if (originalStroke.inlineValue) {
      path.style.setProperty('stroke', originalStroke.inlineValue, originalStroke.inlinePriority);
    } else {
      path.style.removeProperty('stroke');
    }
  }

  private schedule(): void {
    if (this.#scope.signal.aborted) return;
    if (this.#scheduled) {
      this.#rescheduleRequested = true;
      return;
    }
    this.#scheduled = true;
    queueMicrotask(() => {
      if (this.#scope.signal.aborted) {
        this.#scheduled = false;
        this.#rescheduleRequested = false;
        return;
      }
      this.colourNow();
      this.#scheduled = false;
      if (this.#rescheduleRequested) {
        this.#rescheduleRequested = false;
        this.schedule();
      }
    });
  }

  private colourNow(): void {
    const wrapper = this.currentWrapper();
    this.restorePathsOutside(wrapper);
    if (!wrapper) return;
    const paths = Array.from(wrapper.querySelectorAll<SVGPathElement>('g path'))
      .slice(0, MAX_COLOURED_PATHS);
    for (const path of paths) {
      const pathData = clean(path.getAttribute('d'), 20_000);
      if (!pathData) continue;
      if (!this.#originalStrokes.has(path)) {
        this.#originalStrokes.set(path, {
          attribute: path.getAttribute('stroke'),
          inlinePriority: path.style.getPropertyPriority('stroke'),
          inlineValue: path.style.getPropertyValue('stroke'),
        });
      }
      let colour = this.#coloursByPath.get(pathData);
      if (!colour) {
        colour = TRANSITION_COLOURS[this.#coloursByPath.size % TRANSITION_COLOURS.length];
        this.#coloursByPath.set(pathData, colour);
      }
      if (path.getAttribute('stroke') !== colour) path.setAttribute('stroke', colour);
      if (
        path.style.getPropertyValue('stroke') !== colour
        || path.style.getPropertyPriority('stroke') !== 'important'
      ) {
        path.style.setProperty('stroke', colour, 'important');
      }
    }
  }

  dispose(): void {
    this.#rootObserver?.disconnect();
    this.#rootObserver = undefined;
    this.#observedWrapper = undefined;
    this.#rescheduleRequested = false;
    for (const [path, originalStroke] of this.#originalStrokes) {
      this.restorePath(path, originalStroke);
    }
    this.#originalStrokes.clear();
    this.#coloursByPath.clear();
  }
}

class WorkflowExplorerRuntime {
  readonly #contentDocument: Document;
  readonly #hostDocument: Document;
  readonly #scope = new LifecycleScope();
  readonly #source: WorkflowExplorerSource;
  readonly #url: string;
  #hasLoaded = false;
  #items: WorkflowFinderItem[] = [];
  #loadController: AbortController | undefined;
  #loadGeneration = 0;
  #loadPromise: Promise<void> | undefined;
  #modal: HTMLElement | undefined;
  #modalRoot: ShadowRoot | undefined;
  #modalLease: OverlayLease | undefined;
  #progress: ReturnType<typeof createProgressUi> | undefined;
  #renderResults: ((filter: string) => void) | undefined;
  #workflowId: string | undefined;
  readonly #closeModal = (): void => this.hideModal();

  constructor(shape: RuntimeShape) {
    this.#contentDocument = shape.contentDocument;
    this.#hostDocument = shape.hostDocument;
    this.#source = shape.source;
    this.#url = shape.url;
    this.#contentDocument.documentElement.setAttribute(OWNER_ATTRIBUTE, shape.source);
    this.#scope.add(() => {
      if (this.#contentDocument.documentElement.getAttribute(OWNER_ATTRIBUTE) === shape.source) {
        this.#contentDocument.documentElement.removeAttribute(OWNER_ATTRIBUTE);
      }
    });
    if (shape.capabilities.transitionColours) {
      new TransitionColourRuntime(this.#scope, this.#contentDocument).mount();
    }
    if (shape.capabilities.explorer) this.mountExplorer();
  }

  private mountExplorer(): void {
    const workflowId = workflowIdFromUrl(this.#url);
    if (!workflowId) return;
    this.#workflowId = workflowId;
    this.#items = collectWorkflowFinderItems(this.#contentDocument, this.#url);
    this.#progress = createProgressUi(this.#scope, this.#hostDocument);
    this.#progress.hide();
    const buttonRuntime = new WorkflowExplorerButtonRuntime(this.#scope, this.#contentDocument, () => {
      if (this.#items.length || this.#hasLoaded) this.showModal();
      if (!this.#hasLoaded && !this.#loadPromise) void this.loadCurrentWorkflow(false);
    });
    buttonRuntime.mount();
  }

  private loadCurrentWorkflow(forceRefresh: boolean): Promise<void> {
    const workflowId = this.#workflowId;
    if (!workflowId || this.#scope.signal.aborted) return Promise.resolve();
    if (!forceRefresh && this.#loadPromise) return this.#loadPromise;

    this.#loadController?.abort();
    if (forceRefresh) invalidateWorkflowExplorerCache(workflowId, this.#url);
    const controller = new AbortController();
    const generation = ++this.#loadGeneration;
    this.#loadController = controller;
    const abort = (): void => controller.abort();
    this.#scope.signal.addEventListener('abort', abort, { once: true });
    this.setRefreshBusy(true);

    const load = loadWorkflowExplorerDataCached(workflowId, undefined, {
      baseUrl: this.#url,
      onProgress: (next) => {
        if (generation === this.#loadGeneration && !controller.signal.aborted) {
          this.#progress?.show(next);
        }
      },
      signal: controller.signal,
    })
      .then((data) => {
        if (
          generation !== this.#loadGeneration
          || controller.signal.aborted
          || this.#scope.signal.aborted
        ) return;
        this.#hasLoaded = true;
        this.#items = mergeFinderItems(data.items, collectWorkflowFinderItems(this.#contentDocument, this.#url));
        this.#progress?.hide();
        this.showModal();
      })
      .catch((error: unknown) => {
        if (
          generation !== this.#loadGeneration
          || controller.signal.aborted
          || this.#scope.signal.aborted
        ) return;
        this.#progress?.hide();
        this.showModal();
        const results = this.#modalRoot?.querySelector<HTMLElement>('.nsp-workflow-explorer-results');
        if (!results) return;
        results.replaceChildren();
        const message = this.#hostDocument.createElement('p');
        message.className = 'nsp-workflow-explorer-error';
        message.textContent = error instanceof Error
          ? `${t('workflowExplorerLoadError', 'Workflow data could not be loaded')}: ${clean(error.message, 300)}`
          : t('workflowExplorerLoadError', 'Workflow data could not be loaded.');
        results.append(message);
      })
      .finally(() => {
        this.#scope.signal.removeEventListener('abort', abort);
        if (generation !== this.#loadGeneration) return;
        this.#loadController = undefined;
        this.#loadPromise = undefined;
        if (!this.#scope.signal.aborted) this.setRefreshBusy(false);
      });
    this.#loadPromise = load;
    return load;
  }

  private setRefreshBusy(busy: boolean): void {
    const refresh = this.#modalRoot?.querySelector<HTMLButtonElement>('.nsp-workflow-explorer-refresh');
    if (!refresh) return;
    refresh.disabled = busy;
    refresh.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  private ensureModal(): HTMLElement {
    if (this.#modal) return this.#modal;
    this.#hostDocument.getElementById(MODAL_ID)?.remove();
    const modal = this.#hostDocument.createElement('section');
    modal.id = MODAL_ID;
    modal.setAttribute('data-nsp-shadow-surface', 'workflow-field-finder-explorer');
    const shadow = modal.attachShadow({ mode: 'open' });
    appendShadowStyle(shadow, MODAL_STYLE);
    const surface = this.#hostDocument.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', t('workflowExplorerTitle', 'Workflow Explorer'));
    const header = this.#hostDocument.createElement('header');
    header.className = 'nsp-workflow-explorer-header';
    const title = this.#hostDocument.createElement('strong');
    title.textContent = t('workflowExplorerTitle', 'Workflow Explorer');
    const close = this.#hostDocument.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label', t('workflowExplorerClose', 'Close Workflow Explorer'));
    close.replaceChildren(createSvgIcon(this.#hostDocument, 'close', { size: 14 }));
    header.append(title, close);
    const toolbar = this.#hostDocument.createElement('div');
    toolbar.className = 'nsp-workflow-explorer-toolbar';
    const search = this.#hostDocument.createElement('input');
    search.type = 'search';
    search.autocomplete = 'off';
    search.placeholder = t(
      'workflowExplorerSearchPlaceholder',
      'Search states, transitions, actions, conditions, contexts and values…',
    );
    const copy = this.#hostDocument.createElement('button');
    copy.type = 'button';
    copy.textContent = t('workflowExplorerCopyJson', 'Copy JSON');
    const refresh = this.#hostDocument.createElement('button');
    refresh.type = 'button';
    refresh.className = 'nsp-workflow-explorer-refresh';
    refresh.textContent = t('workflowExplorerRefresh', 'Refresh workflow data');
    refresh.disabled = Boolean(this.#loadPromise);
    refresh.setAttribute('aria-busy', this.#loadPromise ? 'true' : 'false');
    toolbar.append(search, refresh, copy);
    const results = this.#hostDocument.createElement('div');
    results.className = 'nsp-workflow-explorer-results';
    surface.append(header, toolbar, results);
    shadow.append(surface);
    this.#scope.trackNode(modal);
    this.#scope.listen(close, 'click', () => {
      this.hideModal();
    });
    this.#scope.listen(search, 'input', () => this.#renderResults?.(search.value));
    this.#scope.listen(refresh, 'click', () => {
      void this.loadCurrentWorkflow(true);
    });
    this.#scope.listen(copy, 'click', () => {
      void this.#hostDocument.defaultView?.navigator.clipboard?.writeText(JSON.stringify(this.#items, null, 2)).catch(() => undefined);
    });
    this.#renderResults = (filter) => {
      const count = renderFinderItems(results, this.#items, filter);
      title.textContent = `${t('workflowExplorerTitle', 'Workflow Explorer')} · ${count}/${this.#items.length}`;
    };
    this.#modal = modal;
    this.#modalRoot = shadow;
    return modal;
  }

  private showModal(): void {
    const modal = this.ensureModal();
    this.#renderResults?.('');
    this.#modalLease ??= claimOverlay({
      document: this.#hostDocument,
      owner: OVERLAY_OWNER,
      slot: MODAL_OVERLAY_SLOT,
      layer: OVERLAY_LAYER.modal,
      lane: OVERLAY_LANE.free,
      onRequestClose: this.#closeModal,
    });
    this.#modalLease.host.append(modal);
    modal.style.display = 'flex';
    this.#modalRoot?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
  }

  private hideModal(): void {
    if (this.#modal) this.#modal.style.display = 'none';
    this.#modalLease?.release();
    this.#modalLease = undefined;
  }

  async dispose(): Promise<void> {
    this.#loadGeneration += 1;
    this.#loadController?.abort();
    this.#loadController = undefined;
    this.hideModal();
    await this.#scope.dispose();
    this.#modal = undefined;
    this.#modalRoot = undefined;
    this.#renderResults = undefined;
  }
}

const clients = new Map<symbol, WorkflowExplorerClient>();
let sequence = 0;
let runtime: WorkflowExplorerRuntime | undefined;
let runtimeShape: RuntimeShape | undefined;
let reconcileQueue: Promise<void> = Promise.resolve();

function sourcePriority(source: WorkflowExplorerSource): number {
  if (source === 'workflow-field-finder') return 4;
  if (source === 'workflow-searcher') return 3;
  if (source === 'workflow') return 2;
  return 1;
}

function wantedRuntimeShape(): RuntimeShape | undefined {
  const active = Array.from(clients.values())
    .filter((client) => isWorkflowPage(client.url))
    .sort((left, right) => (
      sourcePriority(right.source) - sourcePriority(left.source)
      || right.sequence - left.sequence
    ));
  if (!active.length) return undefined;
  const preferred = active[0];
  return {
    capabilities: {
      explorer: active.some((client) => client.capabilities.explorer),
      transitionColours: active.some((client) => client.capabilities.transitionColours),
    },
    contentDocument: preferred.contentDocument,
    hostDocument: preferred.hostDocument,
    source: preferred.source,
    url: preferred.url,
  };
}

function sameRuntimeShape(left: RuntimeShape | undefined, right: RuntimeShape | undefined): boolean {
  return Boolean(left)
    && Boolean(right)
    && left!.source === right!.source
    && left!.url === right!.url
    && left!.contentDocument === right!.contentDocument
    && left!.hostDocument === right!.hostDocument
    && left!.capabilities.explorer === right!.capabilities.explorer
    && left!.capabilities.transitionColours === right!.capabilities.transitionColours;
}

async function reconcileRuntime(): Promise<void> {
  const wanted = wantedRuntimeShape();
  if (sameRuntimeShape(runtimeShape, wanted)) return;
  await runtime?.dispose();
  runtime = undefined;
  runtimeShape = undefined;
  if (!wanted) {
    clearWorkflowExplorerCache();
    return;
  }
  runtime = new WorkflowExplorerRuntime(wanted);
  runtimeShape = wanted;
}

function enqueueReconcile(): Promise<void> {
  const result = reconcileQueue.then(reconcileRuntime, reconcileRuntime);
  reconcileQueue = result.catch(() => undefined);
  return result;
}

export async function acquireWorkflowExplorerCapabilities(
  context: FeatureContext,
  source: WorkflowExplorerSource,
  capabilities: WorkflowExplorerCapabilities,
): Promise<() => Promise<void>> {
  const adapter = context.uiAdapter ?? resolveNetSuiteUiAdapter(document);
  const contentDocument = adapter.contentDocument;
  const contentUrl = contentDocument.location?.href;
  const url = contentUrl && isWorkflowPage(contentUrl) ? contentUrl : context.url;
  const token = Symbol(source);
  clients.set(token, {
    capabilities,
    contentDocument,
    hostDocument: adapter.hostDocument,
    sequence: ++sequence,
    source,
    url,
  });
  let released = false;
  const release = async (): Promise<void> => {
    if (released) return;
    released = true;
    clients.delete(token);
    await enqueueReconcile();
  };
  context.scope?.add(release);
  await enqueueReconcile();
  return release;
}

export async function disposeWorkflowExplorerRuntimeForTests(): Promise<void> {
  clients.clear();
  await enqueueReconcile();
}

export function renderWorkflowExplorerPanel(
  container: HTMLElement,
  context?: FeatureContext,
): void {
  const ownerDocument = container.ownerDocument;
  const sourceDocument = context?.uiAdapter?.contentDocument ?? ownerDocument;
  const sourceUrl = sourceDocument.location?.href && isWorkflowPage(sourceDocument.location.href)
    ? sourceDocument.location.href
    : context?.url ?? ownerDocument.location?.href ?? 'about:blank';
  const root = ownerDocument.createElement('div');
  root.className = 'nsp-workflow-explorer-panel';
  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  let items = collectWorkflowFinderItems(sourceDocument, sourceUrl);
  summary.textContent = `${items.length} ${t('workflowExplorerVisibleItems', 'visible workflow item(s) indexed from this page.')}`;
  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  const input = ownerDocument.createElement('input');
  input.type = 'search';
  input.placeholder = t(
    'workflowExplorerSearchPlaceholder',
    'Search states, transitions, actions, conditions, contexts and values…',
  );
  const copy = ownerDocument.createElement('button');
  copy.type = 'button';
  copy.textContent = t('workflowExplorerCopyJson', 'Copy JSON');
  const load = ownerDocument.createElement('button');
  load.type = 'button';
  load.textContent = t('workflowExplorerLoadCurrent', 'Load current workflow');
  toolbar.append(input, copy, load);
  const results = ownerDocument.createElement('div');
  results.className = 'nsp-workflow-explorer-results';
  const render = (): void => {
    renderFinderItems(results, items, input.value);
  };
  input.addEventListener('input', render);
  copy.addEventListener('click', () => {
    void ownerDocument.defaultView?.navigator.clipboard?.writeText(JSON.stringify(items, null, 2)).catch(() => undefined);
  });
  load.addEventListener('click', () => {
    const baseUrl = sourceUrl;
    const workflowId = workflowIdFromUrl(baseUrl);
    if (!workflowId) {
      summary.textContent = t(
        'workflowExplorerOpenWorkflow',
        'Open a NetSuite workflow record to load its states, transitions and actions.',
      );
      return;
    }
    load.disabled = true;
    summary.textContent = t('workflowExplorerLoading', 'Loading Workflow Explorer…');
    void loadWorkflowExplorerDataCached(workflowId, undefined, {
      baseUrl,
      signal: context?.scope?.signal,
      onProgress: (progress) => {
        if (!context?.scope?.signal.aborted) summary.textContent = progress.text;
      },
    })
      .then((data) => {
        if (context?.scope?.signal.aborted) return;
        items = mergeFinderItems(data.items, collectWorkflowFinderItems(sourceDocument, sourceUrl));
        summary.textContent = `${items.length} ${t('workflowExplorerLoadedItems', 'workflow item(s) loaded read-only.')}`;
        render();
      })
      .catch((error: unknown) => {
        if (context?.scope?.signal.aborted) return;
        summary.textContent = error instanceof Error
          ? `${t('workflowExplorerLoadError', 'Workflow data could not be loaded')}: ${clean(error.message, 300)}`
          : t('workflowExplorerLoadError', 'Workflow data could not be loaded.');
      })
      .finally(() => {
        load.disabled = false;
      });
  });
  root.append(summary, toolbar, results);
  container.replaceChildren(root);
  render();
}
