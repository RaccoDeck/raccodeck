// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { moduleParityLedger } from '../src/core/registry/module-parity-ledger';
import { migrateFeatureStorageState } from '../src/core/storage/feature-toggles';
import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../src/core/ui-kit/overlay-layer-manager';
import canonicalEntry, {
  loadWorkflowFinderItems,
  renderWorkflowFieldFinderPanel,
} from '../src/modules/workflow-field-finder/module.entry';
import { workflowFieldFinderManifest } from '../src/modules/workflow-field-finder/module.manifest';
import {
  clearWorkflowExplorerCache,
  disposeWorkflowExplorerRuntimeForTests,
  invalidateWorkflowExplorerCache,
  loadWorkflowExplorerData,
  loadWorkflowExplorerDataCached,
  safeWorkflowUrl,
  workflowIdFromUrl,
  type WorkflowFinderFetch,
} from '../src/modules/workflow-field-finder/workflow-explorer';
import workflowLegacyEntry from '../src/modules/workflow/module.entry';
import { workflowManifest } from '../src/modules/workflow/module.manifest';
import workflowSearcherEntry from '../src/modules/workflow-searcher/module.entry';
import { workflowSearcherManifest } from '../src/modules/workflow-searcher/module.manifest';
import colouredTransitionsEntry from '../src/modules/wf-coloured-transitions/module.entry';
import { wfColouredTransitionsManifest } from '../src/modules/wf-coloured-transitions/module.manifest';

const WORKFLOW_URL = 'https://td3050000.app.netsuite.com/app/common/workflow/setup/workflow.nl?id=9';
const STRUCTURE_URL = '/app/common/workflow/setup/nextgen/data/workflowdesktopdata.nl?id=9&path=structure&e=T';
const STATE_URL = '/app/common/workflow/setup/workflowstate.nl?workflow=9&id=3&xml=T';
const ACTION_URL = 'https://td3050000.app.netsuite.com/app/common/workflow/setup/workflowaction.nl?workflow=9&id=11&xml=T';
const MALICIOUS = '<img src=x onerror=alert(1)>';

function fixtureFetcher(): {
  fetcher: WorkflowFinderFetch;
  requests: string[];
} {
  const requests: string[] = [];
  const responses = new Map<string, { json?: unknown; ok?: boolean; text?: string }>([
    [STRUCTURE_URL, {
      json: {
        states: [{
          actionname: 'On Entry',
          key: '3',
          name: `Pending ${MALICIOUS}`,
          recordtype: 'salesorder',
        }],
        transition: [{
          conditionformula: `{status} = '${MALICIOUS}'`,
          fromstate: '3',
          key: '7',
          name: `Approve ${MALICIOUS}`,
          tostate: '4',
        }],
      },
    }],
    [STATE_URL, {
      text: [
        '<record>',
        '<startstate>T</startstate><actionname>On Entry</actionname>',
        '<machine type="list" name="actions"><line>',
        '<actionid>11</actionid>',
        `<actionname>Set status ${MALICIOUS.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</actionname>`,
        '<actiontypename>Set Field Value</actiontypename>',
        '<actionurl>/app/common/workflow/setup/workflowaction.nl?workflow=9</actionurl>',
        '</line></machine>',
        '</record>',
      ].join(''),
    }],
    [ACTION_URL, {
      text: [
        '<record>',
        '<actiontypename>Set Field Value</actiontypename>',
        '<actiontype>SETFIELDVALUE</actiontype>',
        '<conditionformula>{memo} = &quot;&lt;script&gt;alert(1)&lt;/script&gt;&quot;</conditionformula>',
        '<conditiontext>Only pending orders</conditiontext>',
        '<contexttypes>USERINTERFACE</contexttypes><contexttypes>WEBSERVICES</contexttypes>',
        '<field>STDBODYstatus</field><fieldtype>SELECT</fieldtype>',
        '<valueselect>SalesOrd:B</valueselect>',
        '<isinactive>F</isinactive><scriptid>custworkflowaction_status</scriptid>',
        '<triggertype>ONENTRY</triggertype><customdetail>Preserved detail</customdetail>',
        '</record>',
      ].join(''),
    }],
  ]);
  const fetcher: WorkflowFinderFetch = async (input) => {
    requests.push(input);
    const response = responses.get(input);
    return {
      ok: response?.ok ?? Boolean(response),
      json: async () => response?.json,
      text: async () => response?.text ?? '',
    };
  };
  return { fetcher, requests };
}

function setWorkflowDom(): SVGPathElement {
  document.head.replaceChildren();
  document.body.replaceChildren();
  const buttons = document.createElement('div');
  buttons.className = 'uir-page-title-buttons';
  const wrapper = document.createElement('div');
  wrapper.id = 'diagrammer-wrapper';
  wrapper.append(document.createRange().createContextualFragment(
    '<svg><g><path id="workflow-path" d="M0 0 L1 1" stroke="#111111"></path></g></svg>',
  ));
  document.body.append(buttons, wrapper);
  return document.getElementById('workflow-path') as unknown as SVGPathElement;
}

function setRedwoodWorkflowDom(): HTMLElement {
  document.head.replaceChildren();
  document.body.replaceChildren();
  const titleButtons = document.createElement('div');
  titleButtons.className = 'workflow-title-button';
  const table = document.createElement('div');
  table.id = 'tbl_changestatus';
  const row = document.createElement('div');
  row.id = 'tr_changestatus';
  const editButton = document.createElement('button');
  editButton.id = 'changestatus';
  editButton.className = 'uir-button';
  editButton.textContent = 'Edit';
  row.append(editButton);
  table.append(row);
  titleButtons.append(table);
  document.body.append(titleButtons);
  return row;
}

async function waitFor(condition: () => boolean): Promise<void> {
  await vi.waitFor(() => expect(condition()).toBe(true), { timeout: 2_000 });
}

function explorerShadow(): ShadowRoot | undefined {
  return document.getElementById('nsp-workflow-explorer-modal')?.shadowRoot ?? undefined;
}

afterEach(async () => {
  await canonicalEntry.onDisable?.();
  await workflowLegacyEntry.onDisable?.();
  await workflowSearcherEntry.onDisable?.();
  await colouredTransitionsEntry.onDisable?.();
  await disposeWorkflowExplorerRuntimeForTests();
  clearWorkflowExplorerCache();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-nsp-workflow-explorer-owner');
  document.head.replaceChildren();
  document.body.replaceChildren();
});

describe('Workflow Explorer upward fusion', () => {
  it('declares explicit support for every public Workflow façade', () => {
    for (const manifest of [workflowFieldFinderManifest, workflowManifest, workflowSearcherManifest]) {
      expect(manifest.uiSupport).toEqual({
        classic: 'needs-uat',
        next: 'needs-uat',
        redwood: 'needs-uat',
      });
      expect(manifest.requiredUiCapabilities).toEqual([
        'content-document',
        'host-document',
        'overlay-host',
        'record-fields-read',
        'route-lifecycle',
      ]);
    }
    expect(wfColouredTransitionsManifest.uiSupport).toEqual({
      classic: 'needs-uat',
      next: 'needs-uat',
      redwood: 'needs-uat',
    });
    expect(wfColouredTransitionsManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'route-lifecycle',
    ]);
  });

  it('splits native Workflow DOM from host overlays in a Next-style shell', async () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="content"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#content')!.contentDocument!;
    const nativeHost = contentDocument.createElement('div');
    nativeHost.className = 'uir-page-title-buttons';
    const diagram = contentDocument.createElement('div');
    diagram.id = 'diagrammer-wrapper';
    diagram.append(contentDocument.createRange().createContextualFragment(
      '<svg><g><path id="next-workflow-path" d="M0 0 L1 1" stroke="#111111"></path></g></svg>',
    ));
    contentDocument.body.append(nativeHost, diagram);
    const scope = new LifecycleScope();
    const uiAdapter = {
      capabilities: new Set(['content-document', 'host-document', 'overlay-host', 'record-fields-read', 'route-lifecycle']),
      collectFields: () => [],
      collectSublists: () => [],
      contentDocument,
      contentMode: 'classic',
      contentRoot: contentDocument,
      createContentElement: (tagName: string) => contentDocument.createElement(tagName),
      hostDocument: document,
      mode: 'next',
      queryContent: (selector: string) => contentDocument.querySelector(selector),
      queryContentAll: (selector: string) => Array.from(contentDocument.querySelectorAll(selector)),
      supports: (capability: string) => capability !== 'embedded-classic-document',
    } as any;

    await canonicalEntry.onPageLoad?.({ scope, uiAdapter, url: WORKFLOW_URL });
    await waitFor(() => Boolean(contentDocument.getElementById('nsp-workflow-explorer-button')));

    expect(contentDocument.getElementById('nsp-workflow-explorer-button')).toBeTruthy();
    expect(contentDocument.getElementById('nsp-workflow-explorer-style')).toBeNull();
    expect(document.getElementById('nsp-workflow-explorer-progress')).toBeTruthy();
    expect(document.getElementById('nsp-workflow-explorer-progress')?.shadowRoot?.querySelector('style')).toBeTruthy();
    expect(contentDocument.getElementById('next-workflow-path')?.getAttribute('stroke')).not.toBe('#111111');

    await scope.dispose();
    expect(contentDocument.getElementById('nsp-workflow-explorer-button')).toBeNull();
    expect(contentDocument.getElementById('next-workflow-path')?.getAttribute('stroke')).toBe('#111111');
  });

  it('renders its workbench panel in the panel owner document while scanning content DOM', () => {
    document.documentElement.innerHTML = '<head></head><body><iframe id="content"></iframe><iframe id="panel"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#content')!.contentDocument!;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panel')!.contentDocument!;
    const state = contentDocument.createElement('a');
    state.id = 'workflow-state-3';
    state.textContent = 'Pending approval';
    state.href = '/app/common/workflow/setup/workflowstate.nl?workflow=9&id=3';
    contentDocument.body.append(state);
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);

    renderWorkflowFieldFinderPanel(container, {
      uiAdapter: {
        contentDocument,
        hostDocument: document,
      } as any,
      url: WORKFLOW_URL,
    });

    expect(panelDocument.querySelector('.nsp-workflow-explorer-panel')).toBeTruthy();
    expect(container.textContent).toContain('Pending approval');
    expect(contentDocument.querySelector('.nsp-workflow-explorer-panel')).toBeNull();
    expect(Array.from(container.querySelectorAll('*')).every((node) => node.ownerDocument === panelDocument)).toBe(true);
  });

  it('mounts beside the native action on the Redwood workflow desktop', async () => {
    const nativeActionHost = setRedwoodWorkflowDom();
    const scope = new LifecycleScope();
    await canonicalEntry.onPageLoad?.({
      scope,
      url: 'https://td3050000.app.netsuite.com/app/common/workflow/setup/nextgen/workflowdesktop.nl?id=9&whence=',
    });

    await waitFor(() => Boolean(document.getElementById('nsp-workflow-explorer-button')));
    const wrapper = document.getElementById('nsp-workflow-explorer-button-wrapper');
    const button = document.getElementById('nsp-workflow-explorer-button');
    expect(wrapper?.parentElement).toBe(nativeActionHost);
    expect(wrapper?.style.marginInlineStart).toBe('8px');
    expect(button?.className).toBe('uir-button');

    await scope.dispose();
    expect(document.getElementById('nsp-workflow-explorer-button-wrapper')).toBeNull();
    expect(document.getElementById('changestatus')).not.toBeNull();
  });

  it('loads the union of states, transitions, actions, conditions, contexts, values and raw details', async () => {
    const { fetcher, requests } = fixtureFetcher();
    const progress: string[] = [];
    const data = await loadWorkflowExplorerData('9', fetcher, {
      baseUrl: WORKFLOW_URL,
      onProgress: (event) => progress.push(`${event.stage}:${event.current}/${event.total}`),
    });

    expect(data.states).toHaveLength(1);
    expect(data.transitions).toHaveLength(1);
    expect(data.states[0]).toMatchObject({
      actionName: 'On Entry',
      id: '3',
      label: `Pending ${MALICIOUS}`,
      startState: true,
    });
    expect(data.transitions[0]).toMatchObject({
      fromState: '3',
      id: '7',
      label: `Approve ${MALICIOUS}`,
      toState: '4',
    });
    expect(data.transitions[0].details.conditionformula).toContain(MALICIOUS);
    expect(data.states[0].actions[0]).toMatchObject({
      actionId: '11',
      actionType: 'Set Field Value',
      conditionText: 'Only pending orders',
      executionContexts: ['USERINTERFACE', 'WEBSERVICES'],
      field: 'status',
      fieldType: 'SELECT',
      scriptId: 'custworkflowaction_status',
      triggerType: 'ONENTRY',
      value: 'SalesOrd:B',
    });
    expect(data.states[0].actions[0].conditionFormula).toContain('<script>alert(1)</script>');
    expect(data.states[0].actions[0].details.customdetail).toBe('Preserved detail');
    expect(data.items.map((item) => item.kind)).toEqual(
      expect.arrayContaining(['state', 'transition', 'action']),
    );
    expect(requests).toEqual([STRUCTURE_URL, STATE_URL, ACTION_URL]);
    expect(progress).toEqual(expect.arrayContaining([
      'structure:0/1',
      'states:0/1',
      'states:1/1',
      'actions:1/1',
    ]));
  });

  it('accepts the plural transitions collection returned by Redwood workflow data', async () => {
    const fetcher: WorkflowFinderFetch = async (input) => ({
      ok: input === STRUCTURE_URL,
      json: async () => ({
        states: [],
        transitions: [{
          fromstate: '3',
          key: 'plural-7',
          name: 'Approve',
          tostate: '4',
        }],
      }),
      text: async () => '',
    });

    const data = await loadWorkflowExplorerData('9', fetcher, {
      baseUrl: WORKFLOW_URL,
    });

    expect(data.transitions).toEqual([
      expect.objectContaining({
        fromState: '3',
        id: 'plural-7',
        label: 'Approve',
        toState: '4',
      }),
    ]);
    expect(data.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'plural-7', kind: 'transition' }),
    ]));
  });

  it('preserves the historical loadWorkflowFinderItems contract while returning the enriched union', async () => {
    const { fetcher } = fixtureFetcher();
    const items = await loadWorkflowFinderItems('9', fetcher, { baseUrl: WORKFLOW_URL });

    expect(items).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'state', id: '3' }),
      expect.objectContaining({ kind: 'transition', id: '7' }),
      expect.objectContaining({
        kind: 'action',
        id: '11',
        details: expect.objectContaining({
          conditionText: 'Only pending orders',
          executionContexts: 'USERINTERFACE, WEBSERVICES',
          value: 'SalesOrd:B',
        }),
      }),
    ]));
  });

  it('validates NetSuite workflow IDs and same-account workflow URLs', () => {
    expect(workflowIdFromUrl(WORKFLOW_URL)).toBe('9');
    expect(workflowIdFromUrl('https://td3050000.app.netsuite.com/app/common/workflow/setup/workflowmanager.nl?id=9')).toBe('9');
    expect(workflowIdFromUrl('https://td3050000.app.netsuite.com/app/common/workflow/setup/nextgen/workflowdesktop.nl?id=9&whence=')).toBe('9');
    expect(workflowIdFromUrl('https://td3050000.app.netsuite.com/app/common/workflow/setup/workflowstate.nl?workflow=9&id=3')).toBe('9');
    expect(workflowIdFromUrl('https://td3050000.app.netsuite.com/app/common/workflow/setup/workflowaction.nl?workflow=9&id=11')).toBe('9');
    expect(workflowIdFromUrl('http://td3050000.app.netsuite.com/app/common/workflow/setup/workflow.nl?id=9')).toBeUndefined();
    expect(workflowIdFromUrl('https://netsuite.com.evil.example/app/common/workflow/setup/workflow.nl?id=9')).toBeUndefined();
    expect(workflowIdFromUrl('https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=9')).toBeUndefined();
    expect(workflowIdFromUrl('https://td3050000.app.netsuite.com/app/common/workflow/setup/workflowstate.nl?id=3')).toBeUndefined();
    expect(workflowIdFromUrl('https://td3050000.app.netsuite.com/app/common/workflow/setup/workflowaction.nl?id=11')).toBeUndefined();
    expect(workflowIdFromUrl('https://td3050000.app.netsuite.com/app/common/workflow/setup/nextgen/data/workflowdesktopdata.nl?id=9')).toBeUndefined();
    expect(workflowIdFromUrl('https://td3050000.app.netsuite.com/app/common/workflow/setup/workflowlist.nl?id=9')).toBeUndefined();
    expect(workflowIdFromUrl('https://td3050000.app.netsuite.com/app/common/workflow/setup/workflow.nl?id=9%3Cscript%3E')).toBeUndefined();

    expect(safeWorkflowUrl('/app/common/workflow/setup/workflowstate.nl?id=3', WORKFLOW_URL))
      .toBe('https://td3050000.app.netsuite.com/app/common/workflow/setup/workflowstate.nl?id=3');
    expect(safeWorkflowUrl('javascript:alert(1)', WORKFLOW_URL)).toBeUndefined();
    expect(safeWorkflowUrl('https://user:pass@td3050000.app.netsuite.com/app/common/workflow/setup/workflowstate.nl?id=3', WORKFLOW_URL))
      .toBeUndefined();
    expect(safeWorkflowUrl('https://evil.example/app/common/workflow/setup/workflowstate.nl?id=3', WORKFLOW_URL))
      .toBeUndefined();
    expect(safeWorkflowUrl('/app/common/entity/custjob.nl?id=3', WORKFLOW_URL)).toBeUndefined();
  });

  it('renders NetSuite and XML payloads only as text', async () => {
    const { fetcher } = fixtureFetcher();
    vi.stubGlobal('fetch', fetcher);
    document.body.replaceChildren();
    const visible = document.createElement('a');
    visible.id = 'state_payload';
    visible.textContent = `State ${MALICIOUS}`;
    visible.setAttribute('href', '/app/common/workflow/setup/workflowstate.nl?id=3');
    const container = document.createElement('div');
    document.body.append(visible, container);
    const scope = new LifecycleScope();

    renderWorkflowFieldFinderPanel(container, { scope, url: WORKFLOW_URL });
    const load = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent?.includes('Load current workflow'));
    load?.click();
    await waitFor(() => Boolean(container.textContent?.includes('Preserved detail')));

    expect(container.textContent).toContain(MALICIOUS);
    expect(container.textContent).toContain('<script>alert(1)</script>');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
    await scope.dispose();
  });

  it('deduplicates concurrent reads through a bounded in-memory cache', async () => {
    const { fetcher, requests } = fixtureFetcher();
    const first = loadWorkflowExplorerDataCached('9', fetcher, { baseUrl: WORKFLOW_URL });
    const second = loadWorkflowExplorerDataCached('9', fetcher, { baseUrl: WORKFLOW_URL });

    expect(second).toBe(first);
    await expect(Promise.all([first, second])).resolves.toHaveLength(2);
    expect(requests.filter((request) => request === STRUCTURE_URL)).toHaveLength(1);
    expect(requests).toEqual([STRUCTURE_URL, STATE_URL, ACTION_URL]);
  });

  it('invalidates only the current workflow cache entry', async () => {
    const requests: string[] = [];
    const fetcher: WorkflowFinderFetch = async (input) => {
      requests.push(input);
      return {
        ok: true,
        json: async () => ({ states: [], transition: [] }),
        text: async () => '',
      };
    };
    const workflowTenUrl = 'https://td3050000.app.netsuite.com/app/common/workflow/setup/workflow.nl?id=10';
    const firstNine = loadWorkflowExplorerDataCached('9', fetcher, { baseUrl: WORKFLOW_URL });
    const firstTen = loadWorkflowExplorerDataCached('10', fetcher, { baseUrl: workflowTenUrl });
    await Promise.all([firstNine, firstTen]);

    expect(invalidateWorkflowExplorerCache('9', WORKFLOW_URL)).toBe(true);
    const secondNine = loadWorkflowExplorerDataCached('9', fetcher, { baseUrl: WORKFLOW_URL });
    const secondTen = loadWorkflowExplorerDataCached('10', fetcher, { baseUrl: workflowTenUrl });

    expect(secondNine).not.toBe(firstNine);
    expect(secondTen).toBe(firstTen);
    await Promise.all([secondNine, secondTen]);
    expect(requests.filter((request) => request.includes('id=9&path=structure'))).toHaveLength(2);
    expect(requests.filter((request) => request.includes('id=10&path=structure'))).toHaveLength(1);
  });

  it('does not let an invalidated aborted request evict its replacement cache entry', async () => {
    const controller = new AbortController();
    const staleFetcher: WorkflowFinderFetch = (_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), {
        once: true,
      });
    });
    const freshFetcher = vi.fn<WorkflowFinderFetch>(async () => ({
      ok: true,
      json: async () => ({ states: [], transition: [] }),
      text: async () => '',
    }));
    const stale = loadWorkflowExplorerDataCached('9', staleFetcher, {
      baseUrl: WORKFLOW_URL,
      signal: controller.signal,
    });
    expect(invalidateWorkflowExplorerCache('9', WORKFLOW_URL)).toBe(true);
    const fresh = loadWorkflowExplorerDataCached('9', freshFetcher, { baseUrl: WORKFLOW_URL });

    controller.abort();
    await expect(stale).rejects.toMatchObject({ name: 'AbortError' });
    expect(loadWorkflowExplorerDataCached('9', freshFetcher, { baseUrl: WORKFLOW_URL })).toBe(fresh);
    await fresh;
    expect(freshFetcher).toHaveBeenCalledOnce();
  });

  it('aborts navigation-concurrent reads without a late DOM write', async () => {
    const controller = new AbortController();
    const fetcher: WorkflowFinderFetch = (_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), {
        once: true,
      });
    });
    const pending = loadWorkflowExplorerData('9', fetcher, {
      baseUrl: WORKFLOW_URL,
      signal: controller.signal,
    });

    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('survives ten lifecycle reconciliations as one native trigger/style/progress instance', async () => {
    const path = setWorkflowDom();
    let scope: LifecycleScope | undefined;
    for (let cycle = 0; cycle < 10; cycle += 1) {
      await scope?.dispose();
      scope = new LifecycleScope();
      await canonicalEntry.onPageLoad?.({ scope, url: WORKFLOW_URL });
      expect(document.querySelectorAll('#nsp-workflow-explorer-button')).toHaveLength(1);
      expect(document.querySelectorAll('#nsp-workflow-explorer-progress')).toHaveLength(1);
      expect(path.getAttribute('stroke')).not.toBe('#111111');
    }

    await scope?.dispose();
    expect(document.getElementById('nsp-workflow-explorer-button')).toBeNull();
    expect(document.getElementById('nsp-workflow-explorer-progress')).toBeNull();
    expect(path.getAttribute('stroke')).toBe('#111111');
  });

  it('rebinds transition colours after diagram replacement and restores native strokes on cleanup', async () => {
    const firstPath = setWorkflowDom();
    const scope = new LifecycleScope();
    await canonicalEntry.onPageLoad?.({ scope, url: WORKFLOW_URL });
    const extensionColour = firstPath.getAttribute('stroke');
    expect(extensionColour).not.toBe('#111111');

    const replacement = document.createElement('div');
    replacement.id = 'diagrammer-wrapper';
    replacement.append(document.createRange().createContextualFragment(
      '<svg><g><path id="replacement-workflow-path" d="M0 0 L1 1" stroke="#222222"></path></g></svg>',
    ));
    document.getElementById('diagrammer-wrapper')?.replaceWith(replacement);
    const replacementPath = document.getElementById('replacement-workflow-path') as unknown as SVGPathElement;

    await vi.waitFor(
      () => expect(replacementPath.getAttribute('stroke')).toBe(extensionColour),
      { timeout: 2_000 },
    );
    expect(firstPath.getAttribute('stroke')).toBe('#111111');

    replacementPath.setAttribute('stroke', '#333333');
    await vi.waitFor(
      () => expect(replacementPath.style.getPropertyValue('stroke')).toBe(extensionColour),
      { timeout: 2_000 },
    );
    expect(replacementPath.style.getPropertyPriority('stroke')).toBe('important');

    await scope.dispose();
    expect(replacementPath.getAttribute('stroke')).toBe('#222222');
    expect(replacementPath.style.getPropertyValue('stroke')).toBe('');

    replacementPath.setAttribute('stroke', '#444444');
    const postCleanup = document.createElement('div');
    postCleanup.id = 'diagrammer-wrapper';
    postCleanup.innerHTML = '<svg><g><path id="post-cleanup-path" d="M2 2 L3 3" stroke="#555555"></path></g></svg>';
    replacement.replaceWith(postCleanup);
    await Promise.resolve();
    await Promise.resolve();
    expect(document.getElementById('post-cleanup-path')?.getAttribute('stroke')).toBe('#555555');
  });

  it('mounts on a late Redwood host, remounts once after host replacement, and stops after cleanup', async () => {
    document.head.replaceChildren();
    document.body.replaceChildren();
    document.body.dataset.pageTheme = 'redwood';
    const fetcher = vi.fn<WorkflowFinderFetch>();
    vi.stubGlobal('fetch', fetcher);
    const scope = new LifecycleScope();
    await canonicalEntry.onPageLoad?.({ scope, url: WORKFLOW_URL });
    expect(document.getElementById('nsp-workflow-explorer-button')).toBeNull();

    const firstHost = document.createElement('div');
    document.body.append(firstHost);
    await Promise.resolve();
    expect(document.getElementById('nsp-workflow-explorer-button')).toBeNull();
    firstHost.setAttribute('data-testid', 'page-header-actions');
    await waitFor(() => document.querySelectorAll('#nsp-workflow-explorer-button').length === 1);
    const firstButton = document.getElementById('nsp-workflow-explorer-button') as HTMLButtonElement;
    expect(firstButton.closest('[data-testid="page-header-actions"]')).toBe(firstHost);

    const secondHost = document.createElement('div');
    secondHost.setAttribute('data-testid', 'page-header-actions');
    firstHost.replaceWith(secondHost);
    await waitFor(() => document.getElementById('nsp-workflow-explorer-button')?.parentElement?.parentElement === secondHost);
    expect(document.querySelectorAll('#nsp-workflow-explorer-button')).toHaveLength(1);
    firstButton.click();
    expect(fetcher).not.toHaveBeenCalled();

    const unrelated = document.createElement('div');
    unrelated.append(...Array.from({ length: 20 }, () => document.createElement('span')));
    document.body.append(unrelated);
    await Promise.resolve();
    await Promise.resolve();
    expect(document.querySelectorAll('#nsp-workflow-explorer-button')).toHaveLength(1);

    const mountedButton = document.getElementById('nsp-workflow-explorer-button') as HTMLButtonElement;
    await scope.dispose();
    expect(document.getElementById('nsp-workflow-explorer-button')).toBeNull();
    mountedButton.click();
    const thirdHost = document.createElement('div');
    thirdHost.setAttribute('data-testid', 'page-header-actions');
    secondHost.replaceWith(thirdHost);
    await Promise.resolve();
    await Promise.resolve();
    expect(document.getElementById('nsp-workflow-explorer-button')).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('refreshes the current workflow explicitly from the modal without duplicating UI', async () => {
    const { fetcher, requests } = fixtureFetcher();
    vi.stubGlobal('fetch', fetcher);
    setWorkflowDom();
    const scope = new LifecycleScope();
    await canonicalEntry.onPageLoad?.({ scope, url: WORKFLOW_URL });
    (document.getElementById('nsp-workflow-explorer-button') as HTMLButtonElement).click();
    await waitFor(() => requests.filter((request) => request === STRUCTURE_URL).length === 1);
    await waitFor(() => Boolean(explorerShadow()?.querySelector('.nsp-workflow-explorer-refresh')));
    const refresh = explorerShadow()?.querySelector<HTMLButtonElement>('.nsp-workflow-explorer-refresh')!;
    await waitFor(() => !refresh.disabled);

    refresh.click();
    await waitFor(() => requests.filter((request) => request === STRUCTURE_URL).length === 2);
    await waitFor(() => !refresh.disabled);

    expect(requests.filter((request) => request === STATE_URL)).toHaveLength(2);
    expect(requests.filter((request) => request === ACTION_URL)).toHaveLength(2);
    expect(document.querySelectorAll('#nsp-workflow-explorer-modal')).toHaveLength(1);
    expect(document.querySelectorAll('#nsp-workflow-explorer-button')).toHaveLength(1);
    await scope.dispose();
  });

  it('does not write modal or progress DOM after its lifecycle ends during a load', async () => {
    let resolveStructure: (() => void) | undefined;
    const fetcher: WorkflowFinderFetch = () => new Promise((resolve) => {
      resolveStructure = () => resolve({
        ok: true,
        json: async () => ({ states: [], transition: [] }),
        text: async () => '',
      });
    });
    vi.stubGlobal('fetch', fetcher);
    setWorkflowDom();
    const scope = new LifecycleScope();
    await canonicalEntry.onPageLoad?.({ scope, url: WORKFLOW_URL });
    (document.getElementById('nsp-workflow-explorer-button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(resolveStructure));

    await scope.dispose();
    resolveStructure?.();
    await Promise.resolve();
    await Promise.resolve();

    expect(document.getElementById('nsp-workflow-explorer-modal')).toBeNull();
    expect(document.getElementById('nsp-workflow-explorer-progress')).toBeNull();
    expect(document.getElementById('nsp-workflow-explorer-button')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
  });

  it('claims managed progress and modal overlays only while visible and cleans every cycle', async () => {
    setWorkflowDom();
    let resolveStructure: (() => void) | undefined;
    const fetcher: WorkflowFinderFetch = () => new Promise((resolve) => {
      resolveStructure = () => resolve({
        ok: true,
        json: async () => ({ states: [], transition: [] }),
        text: async () => '',
      });
    });
    vi.stubGlobal('fetch', fetcher);
    const scope = new LifecycleScope();
    await canonicalEntry.onPageLoad?.({ scope, url: WORKFLOW_URL });

    expect(document.getElementById('nsp-workflow-explorer-progress')).not.toBeNull();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
    const button = document.getElementById('nsp-workflow-explorer-button') as HTMLElement;
    button.click();

    await waitFor(() => Boolean(document.querySelector(
      '[data-nsp-overlay-owner="workflow-field-finder"][data-nsp-overlay-slot="progress"]',
    )));
    const progressHost = document.querySelector<HTMLElement>(
      '[data-nsp-overlay-owner="workflow-field-finder"][data-nsp-overlay-slot="progress"]',
    )!;
    expect(progressHost.getAttribute('data-nsp-overlay-layer')).toBe('panel');
    expect(progressHost.getAttribute('data-nsp-overlay-lane')).toBe('bottom-center');
    expect(progressHost.querySelector('#nsp-workflow-explorer-progress')).not.toBeNull();

    resolveStructure?.();
    await waitFor(() => Boolean(document.querySelector(
      '[data-nsp-overlay-owner="workflow-field-finder"][data-nsp-overlay-slot="explorer"]',
    )));
    expect(document.querySelector(
      '[data-nsp-overlay-owner="workflow-field-finder"][data-nsp-overlay-slot="progress"]',
    )).toBeNull();
    const modalHost = document.querySelector<HTMLElement>(
      '[data-nsp-overlay-owner="workflow-field-finder"][data-nsp-overlay-slot="explorer"]',
    )!;
    expect(modalHost.getAttribute('data-nsp-overlay-layer')).toBe('modal');
    expect(modalHost.getAttribute('data-nsp-overlay-lane')).toBe('free');
    expect(modalHost.querySelector('#nsp-workflow-explorer-modal')).not.toBeNull();

    let topLease: OverlayLease;
    const closeTop = vi.fn(() => topLease.release());
    topLease = claimOverlay({
      document,
      owner: 'workflow-overlay-test',
      slot: 'top-modal',
      layer: OVERLAY_LAYER.modal,
      lane: OVERLAY_LANE.free,
      onRequestClose: closeTop,
    });
    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    }));
    expect(closeTop).toHaveBeenCalledOnce();
    expect(document.getElementById('nsp-workflow-explorer-modal')).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    }));
    expect(document.getElementById('nsp-workflow-explorer-modal')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();

    for (let cycle = 0; cycle < 3; cycle += 1) {
      button.click();
      await waitFor(() => Boolean(document.querySelector(
        '[data-nsp-overlay-owner="workflow-field-finder"][data-nsp-overlay-slot="explorer"]',
      )));
      document.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }));
      await waitFor(() => !document.querySelector(
        '[data-nsp-overlay-owner="workflow-field-finder"][data-nsp-overlay-slot="explorer"]',
      ));
      expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
    }

    await scope.dispose();
    await scope.dispose();
    expect(document.getElementById('nsp-workflow-explorer-progress')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
  });

  it.each([
    ['legacy-first', ['colours', 'searcher', 'canonical', 'workflow']],
    ['canonical-first', ['canonical', 'workflow', 'searcher', 'colours']],
  ])('keeps one union runtime for simultaneous activation in %s order', async (_label, order) => {
    const path = setWorkflowDom();
    const scopes = new Map<string, LifecycleScope>();
    const entries = {
      canonical: canonicalEntry,
      colours: colouredTransitionsEntry,
      searcher: workflowSearcherEntry,
      workflow: workflowLegacyEntry,
    };
    for (const key of order) {
      const scope = new LifecycleScope();
      scopes.set(key, scope);
      await entries[key as keyof typeof entries].onPageLoad?.({ scope, url: WORKFLOW_URL });
    }

    expect(document.querySelectorAll('#nsp-workflow-explorer-button')).toHaveLength(1);
    expect(document.querySelectorAll('#nsp-workflow-explorer-progress')).toHaveLength(1);
    expect(document.documentElement.getAttribute('data-nsp-workflow-explorer-owner'))
      .toBe('workflow-field-finder');
    expect(path.getAttribute('stroke')).not.toBe('#111111');

    await scopes.get('canonical')?.dispose();
    expect(document.querySelectorAll('#nsp-workflow-explorer-button')).toHaveLength(1);
    expect(path.getAttribute('stroke')).not.toBe('#111111');

    for (const [key, scope] of scopes) {
      if (key !== 'canonical') await scope.dispose();
    }
    expect(document.getElementById('nsp-workflow-explorer-button')).toBeNull();
    expect(path.getAttribute('stroke')).toBe('#111111');
  });

  it('migrates all explicit Workflow legacy toggles without overriding the canonical choice', () => {
    expect(migrateFeatureStorageState({ 'wf-coloured-transitions': true }).toggles).toMatchObject({
      'wf-coloured-transitions': false,
      'workflow-field-finder': true,
    });
    expect(migrateFeatureStorageState({
      'workflow-field-finder': false,
      'workflow-searcher': true,
      'wf-coloured-transitions': true,
      workflow: true,
    }).toggles).toMatchObject({
      'workflow-field-finder': false,
      'workflow-searcher': false,
      'wf-coloured-transitions': false,
      workflow: false,
    });
  });

  it('records local Workflow fusion evidence without authorizing retirement before live UAT', () => {
    for (const id of ['workflow', 'wf-coloured-transitions'] as const) {
      expect(moduleParityLedger[id]).toMatchObject({
        catalogState: 'hidden-by-owner',
        ownerId: 'workflow-field-finder',
        requiredUat: 'workflow-authenticated-live-parity',
        retirementStatus: 'retirement-blocked',
        status: 'uat-pending',
        validationTests: ['workflow-explorer-fusion'],
      });
    }
  });

  it('renames the canonical auto feature in English and French', () => {
    const english = JSON.parse(readFileSync(join('public', '_locales', 'en', 'messages.json'), 'utf8'));
    const french = JSON.parse(readFileSync(join('public', '_locales', 'fr', 'messages.json'), 'utf8'));

    expect(workflowFieldFinderManifest.type).toBe('auto');
    expect(workflowFieldFinderManifest.defaultEnabled).toBe(false);
    expect(english.featureWorkflowFieldFinderName.message).toBe('Workflow Explorer');
    expect(french.featureWorkflowFieldFinderName.message).toBe('Explorateur de workflows');
  });

  it('keeps all four public source façades free of string-parsing DOM sinks and polling', () => {
    const files = [
      join('src', 'modules', 'workflow-field-finder', 'module.entry.ts'),
      join('src', 'modules', 'workflow-field-finder', 'workflow-explorer.ts'),
      join('src', 'modules', 'workflow-searcher', 'module.entry.ts'),
      join('src', 'modules', 'workflow', 'module.entry.ts'),
      join('src', 'modules', 'wf-coloured-transitions', 'module.entry.ts'),
    ];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).not.toMatch(/\binnerHTML\b/);
      expect(source, file).not.toMatch(/\binsertAdjacentHTML\b/);
      expect(source, file).not.toMatch(/\bouterHTML\b/);
      expect(source, file).not.toMatch(/\bdocument\.write\b/);
      expect(source, file).not.toMatch(/\bsetInterval\b/);
    }
  });
});
