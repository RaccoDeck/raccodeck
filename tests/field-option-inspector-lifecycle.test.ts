// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { claimOverlay, OVERLAY_LAYER } from '../src/core/ui-kit/overlay-layer-manager';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { getObserverBusDiagnostics, resetObserverBus, subscribeDomMutations } from '../src/core/observer/observer-bus';
import { runAuditedSavedSearchDraft, savedSearchDraftOutcomeMessage, type SavedSearchDraftExecution } from '../src/core/write/saved-search-draft';
import fieldOptionInspectorEntry, {
  mountSavedSearchFieldFinderLauncher,
  renderFieldOptionInspectorPanel,
} from '../src/modules/field-option-inspector/module.entry';
import { applyFieldHighlights, clearFieldHighlights, getFieldHighlightProfile } from '../src/modules/field-highlighter/module.entry';

// Exercise the real UI, scopes and shared observer ownership. Only the audited
// writer facade is deferred: these tests do not establish receiver authorization,
// native draft validation, audit or authenticated NetSuite write behavior.
vi.mock('../src/core/write/saved-search-draft', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/core/write/saved-search-draft')>(),
  runAuditedSavedSearchDraft: vi.fn(),
}));

const SEARCH_URL = 'https://fixture.app.netsuite.com/app/common/search/search.nl?id=42&e=T';
const FILTER_ID = 'inpt_rffield_15';
const scopes: LifecycleScope[] = [];
const settlePending: Array<() => void> = [];

function scope(): LifecycleScope {
  const value = new LifecycleScope();
  scopes.push(value);
  return value;
}

async function flushContinuations(): Promise<void> {
  for (let index = 0; index < 12; index += 1) await Promise.resolve();
}

function pendingWrite() {
  type Result = Awaited<ReturnType<typeof runAuditedSavedSearchDraft>>;
  let resolve!: (result: Result) => void;
  const promise = new Promise<Result>((done) => { resolve = done; });
  const finish = (line = 0): void => resolve({
    outcome: 'applied', affectedCount: 1, line, auditPending: false,
  });
  settlePending.push(() => finish());
  vi.mocked(runAuditedSavedSearchDraft).mockReturnValueOnce(promise);
  return { finish };
}

function appendResultsFilter(): HTMLInputElement {
  const host = document.createElement('span');
  host.className = 'nldropdown';
  const filter = document.createElement('input');
  filter.type = 'text';
  filter.id = FILTER_ID;
  filter.name = 'inpt_rffield';
  filter.placeholder = 'Filter by Name or ID';
  const options = document.createElement('div');
  options.className = 'ns-dropdown';
  options.dataset.name = 'rffield';
  options.dataset.options = JSON.stringify([
    { value: 'internalid', text: 'Internal ID' },
    { value: 'email', text: 'Email' },
  ]);
  host.append(filter, options);
  document.body.append(host);
  Object.defineProperty(filter, 'offsetParent', { value: document.body });
  return filter;
}

function finderHost(): HTMLElement {
  const host = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]');
  expect(host).not.toBeNull();
  return host!;
}

function finderRoot(): ShadowRoot {
  const root = finderHost().shadowRoot;
  expect(root).not.toBeNull();
  return root!;
}

function rowNamed(name: string): HTMLElement {
  const row = Array.from(finderRoot().querySelectorAll<HTMLElement>('.nsp-field-finder-row'))
    .find((candidate) => candidate.textContent?.includes(name));
  expect(row, `Missing field row ${name}`).toBeDefined();
  return row!;
}

function openFinder(ownerScope = scope()): HTMLButtonElement {
  mountSavedSearchFieldFinderLauncher({ url: SEARCH_URL, scope: ownerScope });
  const launcher = document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"]');
  expect(launcher).not.toBeNull();
  launcher!.click();
  expect(finderHost().hidden).toBe(false);
  return launcher!;
}

function applySelectedButton(): HTMLButtonElement {
  const button = Array.from(finderRoot().querySelectorAll<HTMLButtonElement>('button'))
    .find((candidate) => candidate.textContent === 'Apply selected (2)');
  expect(button).toBeDefined();
  return button!;
}

function selectBothRows(): void {
  rowNamed('Email').querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
  rowNamed('Internal ID').querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
}

describe('Field Option Inspector lifecycle and coexistence', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(SEARCH_URL);
    document.body.innerHTML = '';
    vi.mocked(runAuditedSavedSearchDraft).mockReset();
    vi.mocked(runAuditedSavedSearchDraft).mockResolvedValue({ outcome: 'blocked', affectedCount: 0, auditPending: false });
  });

  afterEach(async () => {
    await fieldOptionInspectorEntry.onDisable?.({ url: SEARCH_URL });
    for (const ownerScope of scopes.splice(0)) await ownerScope.dispose();
    for (const settle of settlePending.splice(0)) settle();
    await flushContinuations();
    clearFieldHighlights(document);
    resetObserverBus();
    document.documentElement.innerHTML = '<head></head><body></body>';
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ['Classic', '<td><table class="machBnt"><tbody><tr><td>cap</td></tr><tr><td><input type="button" value="Move To Bottom" class="pgBntG"></td></tr><tr><td>cap</td></tr></tbody></table></td>'],
    ['Redwood', '<td class="uir-button-wrapper" data-button-id="returnfields_tobottom"><div><div><button type="button" class="uir-button">Move To Bottom</button></div></div></td>'],
  ])('retires %s Remove below, its wrapper and separator without disturbing native actions', async (_mode, nativeMarkup) => {
    appendResultsFilter();
    const bar = document.createElement('table');
    bar.innerHTML = `<tbody><tr>${nativeMarkup}</tr></tbody>`;
    document.body.append(bar);
    const originalBar = bar.innerHTML;
    const nativeButton = bar.querySelector<HTMLButtonElement | HTMLInputElement>('button, input')!;
    const nativeAction = vi.fn();
    nativeButton.addEventListener('click', nativeAction);
    const confirm = vi.fn(() => true);
    vi.stubGlobal('confirm', confirm);
    const ownerScope = scope();
    mountSavedSearchFieldFinderLauncher({ url: SEARCH_URL, scope: ownerScope });
    const retained = document.querySelector<HTMLButtonElement | HTMLInputElement>('[data-nsp-remove-results-below]')!;
    expect(retained).not.toBeNull();
    expect(document.querySelectorAll('[data-nsp-remove-results-below-host]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-nsp-remove-results-below-separator]')).toHaveLength(1);

    await fieldOptionInspectorEntry.onDisable?.({ url: SEARCH_URL });
    await ownerScope.dispose();
    expect(retained.isConnected).toBe(false);
    expect(retained.disabled).toBe(true);
    expect(document.querySelectorAll('[data-nsp-remove-results-below-host], [data-nsp-remove-results-below-separator]')).toHaveLength(0);
    expect(bar.innerHTML).toBe(originalBar);
    // A detached reference must be inert even if another caller changes disabled.
    retained.disabled = false;
    retained.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flushContinuations();
    expect(confirm).not.toHaveBeenCalled();
    expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
    nativeButton.click();
    expect(nativeAction).toHaveBeenCalledOnce();
  });

  it('cancels a queued native-control remount when its owning scope is disposed', async () => {
    const ownerScope = scope();
    mountSavedSearchFieldFinderLauncher({ url: SEARCH_URL, scope: ownerScope });
    // Registered second on the actual bus: the module queues its remount first,
    // then this consumer retires that scope during the same mutation delivery.
    const stop = subscribeDomMutations('test-field-option-retire', (records) => {
      if (records.some((record) => Array.from(record.addedNodes).some((node) =>
        node instanceof Element && Boolean(node.querySelector(`#${FILTER_ID}`))))) void ownerScope.dispose();
    }, document.documentElement);
    try {
      appendResultsFilter();
      await vi.waitFor(() => expect(ownerScope.signal.aborted).toBe(true));
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      expect(document.querySelector('[data-nsp-field-finder-launcher]')).toBeNull();
      expect(document.querySelector('[data-nsp-field-finder-palette]')).toBeNull();
      expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
    } finally { stop(); }
    await ownerScope.dispose();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it('dismisses the visible Finder from its native filter without cancelling the native row', async () => {
    const filter = appendResultsFilter();
    filter.value = 'Display Name';
    const ownerScope = scope();
    openFinder(ownerScope);
    await flushContinuations();
    filter.focus();
    const nativeEscape = vi.fn();
    filter.addEventListener('keydown', nativeEscape);
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
    filter.dispatchEvent(event);
    expect(finderHost().hidden, 'Escape from the bound native filter must dismiss Finder').toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(nativeEscape).not.toHaveBeenCalled();
    expect(filter.value).toBe('Display Name');
    expect(document.activeElement).toBe(filter);
    const peerMutation = document.createElement('div');
    document.body.append(peerMutation);
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    expect(finderHost().hidden).toBe(true);
    expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
  });

  it('dismisses Finder with Escape even when its query has no matching fields', () => {
    appendResultsFilter();
    openFinder();
    const query = finderRoot().querySelector<HTMLInputElement>('.nsp-field-finder-query')!;
    query.value = 'no possible fixture field';
    query.dispatchEvent(new Event('input'));
    expect(finderRoot().querySelectorAll('.nsp-field-finder-row')).toHaveLength(0);
    query.focus();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
    query.dispatchEvent(event);
    expect(finderHost().hidden, 'Escape must not depend on a matching field row').toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
  });

  it('keeps the focused Related expander through async rendering so Escape still dismisses', async () => {
    const filter = appendResultsFilter();
    filter.value = 'Name';
    const options = document.querySelector<HTMLElement>('.ns-dropdown')!;
    options.dataset.options = JSON.stringify([{ value: 'FOCUS190', text: 'System Notes Fields...' }]);
    let finish!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { finish = resolve; })));
    openFinder();
    await new Promise(resolve => window.setTimeout(resolve, 0));
    const expander = finderRoot().querySelector<HTMLButtonElement>('[aria-label="Expand System Notes"]')!;
    expander.focus();
    expander.click();
    expect(finderRoot().activeElement).toBe(expander);
    finish(new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"FOCUS190.date","text":"Date"}]'></div>`));
    await vi.waitFor(() => expect(finderRoot().querySelector('.nsp-field-finder-related-child')?.textContent).toContain('System Notes: Date'));
    const collapsed = finderRoot().querySelector<HTMLButtonElement>('[aria-label="Collapse System Notes"]')!;
    expect(finderRoot().activeElement, 'Async render must retain keyboard ownership on the same join').toBe(collapsed);
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
    collapsed.dispatchEvent(event);
    expect(finderHost().hidden).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(filter);
    expect(filter.value).toBe('Name');
    expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
  });

  it.each(['Escape', 'close'])('returns focus from owned %s dismissal without changing the native value', action => {
    const filter = appendResultsFilter();
    filter.value = 'Name';
    openFinder();
    const query = finderRoot().querySelector<HTMLInputElement>('.nsp-field-finder-query')!;
    query.focus();
    if (action === 'Escape') query.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }));
    else {
      const close = finderRoot().querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!;
      close.focus(); close.click();
    }
    expect(finderHost().hidden).toBe(true);
    expect(document.activeElement).toBe(filter);
    expect(filter.value).toBe('Name');
    expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
  });

  it('does not reclaim focus moved to a native field while Related is loading', async () => {
    const filter = appendResultsFilter();
    document.querySelector<HTMLElement>('.ns-dropdown')!.dataset.options = JSON.stringify([{ value: 'FOCUS190OTHER', text: 'System Notes Fields...' }]);
    let finish!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { finish = resolve; })));
    const other = document.createElement('input'); document.body.append(other);
    openFinder();
    await new Promise(resolve => window.setTimeout(resolve, 0));
    const expander = finderRoot().querySelector<HTMLButtonElement>('[aria-label="Expand System Notes"]')!;
    expander.focus(); expander.click();
    other.focus();
    finish(new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"FOCUS190OTHER.date","text":"Date"}]'></div>`));
    await vi.waitFor(() => expect(finderRoot().querySelector('.nsp-field-finder-related-child')).not.toBeNull());
    expect(document.activeElement).toBe(other);
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
    other.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(finderHost().hidden).toBe(false);
    expect(filter.value).toBe('');
    expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
  });

  it('keeps the focused selection checkbox through its own row rebuild without applying it', () => {
    appendResultsFilter(); openFinder();
    const checkbox = rowNamed('Email').querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    checkbox.focus(); checkbox.click();
    const replacement = rowNamed('Email').querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(replacement.checked).toBe(true);
    expect(finderRoot().activeElement).toBe(replacement);
    expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
  });

  it.each(['Copy internal ID email', 'Remove Results row 2'])('keeps %s bound to the same field/occurrence through read-only resync', label => {
    const filter = appendResultsFilter(); filter.value = 'Name';
    const table = document.createElement('table');
    table.innerHTML = '<tr id="returnfields_row_1"><td></td><td data-field-name="rffield">Email</td></tr><tr id="returnfields_row_2"><td></td><td data-field-name="rffield">Email</td></tr>';
    document.body.append(table);
    const original = table.outerHTML;
    openFinder();
    const focused = rowNamed('Email').querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
    expect(focused).not.toBeNull(); focused.focus();
    finderHost().dispatchEvent(new Event('nsp-field-finder-resync'));
    const replacement = rowNamed('Email').querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
    expect(replacement).not.toBe(focused);
    expect(finderRoot().activeElement).toBe(replacement);
    expect(table.outerHTML).toBe(original);
    expect(filter.value).toBe('Name');
    expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
  });

  it('returns focus on explicit unpin without editing the native value', () => {
    const filter = appendResultsFilter(); filter.value = 'Name'; openFinder();
    const pin = finderRoot().querySelector<HTMLButtonElement>('[aria-label="Keep Finder open"]')!;
    pin.focus(); pin.click();
    expect(pin.getAttribute('aria-pressed')).toBe('true');
    pin.click();
    expect(finderHost().hidden).toBe(true);
    expect(document.activeElement).toBe(filter);
    expect(filter.value).toBe('Name');
    expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
  });

  it('does not return focus from a Close callback when a peer now owns focus', () => {
    const filter = appendResultsFilter(); openFinder();
    const peer = claimOverlay({ document, owner: 'finder-close-focus-peer', slot: 'test', layer: OVERLAY_LAYER.critical, onRequestClose: () => {} });
    const peerInput = document.createElement('input'); peer.host.append(peerInput); peerInput.focus();
    const nativeFocus = vi.fn(); filter.addEventListener('focus', nativeFocus);
    try {
      finderRoot().querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click();
      expect(finderHost().hidden).toBe(true);
      expect(document.activeElement).toBe(peerInput);
      expect(nativeFocus).not.toHaveBeenCalled();
    } finally { peer.release(); }
  });

  it('does not return focus on outside pointer dismissal or after native target replacement', async () => {
    const filter = appendResultsFilter(); const launcher = openFinder();
    const other = document.createElement('input'); document.body.append(other);
    const nativeFocus = vi.fn(); filter.addEventListener('focus', nativeFocus);
    other.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    other.focus();
    expect(finderHost().hidden).toBe(true);
    expect(document.activeElement).toBe(other);
    expect(nativeFocus).not.toHaveBeenCalled();
    launcher.click();
    await new Promise(resolve => window.setTimeout(resolve, 0));
    const close = finderRoot().querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!;
    close.focus();
    const replacement = filter.cloneNode(true) as HTMLInputElement;
    const replacementFocus = vi.fn(); replacement.addEventListener('focus', replacementFocus);
    filter.replaceWith(replacement);
    close.click();
    expect(nativeFocus).not.toHaveBeenCalled();
    expect(replacementFocus).not.toHaveBeenCalled();
    expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
  });

  it('leaves Escape to a higher peer instead of dismissing Finder from its own query', () => {
    appendResultsFilter();
    openFinder();
    const query = finderRoot().querySelector<HTMLInputElement>('.nsp-field-finder-query')!;
    const peer = claimOverlay({ document, owner: 'finder-escape-peer', slot: 'test', layer: OVERLAY_LAYER.critical, onRequestClose: () => {} });
    const onPeerKey = (event: KeyboardEvent) => {
      if (peer.consumeEscape(event)) { event.preventDefault(); peer.release(); }
    };
    document.addEventListener('keydown', onPeerKey, true);
    try {
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
      query.dispatchEvent(event);
      expect(finderHost().hidden, 'A higher peer owns this event').toBe(false);
      expect(event.defaultPrevented).toBe(true);
      expect(peer.host.isConnected).toBe(false);
    } finally { document.removeEventListener('keydown', onPeerKey, true); peer.release(); }
  });

  it('leaves a modal Escape dismissal to the modal and keeps Finder open', () => {
    appendResultsFilter();
    openFinder();
    const peer = claimOverlay({ document, owner: 'finder-modal-peer', slot: 'test', layer: OVERLAY_LAYER.modal, onRequestClose: () => peer.release() });
    try {
      const button = document.createElement('button');
      peer.host.append(button);
      button.focus();
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
      button.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(peer.host.isConnected).toBe(false);
      expect(finderHost().hidden).toBe(false);
      expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
    } finally { peer.release(); }
  });

  it('reopens its actual visible surface above a same-layer peer before taking Escape ownership', () => {
    const filter = appendResultsFilter();
    const launcher = openFinder();
    launcher.click();
    const peer = claimOverlay({ document, owner: 'finder-reopen-peer', slot: 'test', layer: OVERLAY_LAYER.overlay, onRequestClose: () => {} });
    try {
      launcher.click();
      expect(finderHost().hidden).toBe(false);
      // Same z-index paint order must agree with the newest Escape owner,
      // including when the visible shadow surface was retained while hidden.
      expect(Boolean(peer.host.compareDocumentPosition(finderHost()) & Node.DOCUMENT_POSITION_FOLLOWING), 'Finder must paint after its same-layer peer on reopen').toBe(true);
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
      filter.dispatchEvent(event);
      expect(finderHost().hidden).toBe(true);
      expect(event.defaultPrevented).toBe(true);
      expect(peer.host.isConnected).toBe(true);
    } finally { peer.release(); }
  });

  it('does not consume unrelated native keys or Escape after Finder is hidden or disabled', async () => {
    const filter = appendResultsFilter();
    const launcher = openFinder();
    const other = document.createElement('input');
    document.body.append(other);
    const unrelated = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
    other.dispatchEvent(unrelated);
    expect(unrelated.defaultPrevented).toBe(false);
    expect(finderHost().hidden).toBe(false);
    const arrow = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true, cancelable: true });
    filter.dispatchEvent(arrow);
    expect(arrow.defaultPrevented).toBe(false);
    launcher.click();
    expect(finderHost().hidden).toBe(true);
    const hidden = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
    filter.dispatchEvent(hidden);
    expect(hidden.defaultPrevented).toBe(false);
    await fieldOptionInspectorEntry.onDisable?.({ url: SEARCH_URL });
    const disabled = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
    filter.dispatchEvent(disabled);
    expect(disabled.defaultPrevented).toBe(false);
    expect(document.querySelector('[data-nsp-overlay-owner="field-option-inspector"]')).toBeNull();
  });

  it('stops a pending batch on close and never dispatches its second field', async () => {
    appendResultsFilter();
    openFinder();
    selectBothRows();
    const pending = pendingWrite();
    applySelectedButton().click();
    expect(runAuditedSavedSearchDraft).toHaveBeenCalledOnce();
    const gesture = vi.mocked(runAuditedSavedSearchDraft).mock.calls[0][0];
    expect(gesture.isCurrent()).toBe(true);
    expect(gesture.signal?.aborted).toBe(false);
    finderRoot().querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click();
    expect(gesture.isCurrent()).toBe(false);
    expect(gesture.signal?.aborted).toBe(true);
    const statusAfterClose = finderRoot().querySelector('.nsp-field-finder-status')!.textContent;
    pending.finish();
    await flushContinuations();
    expect(runAuditedSavedSearchDraft).toHaveBeenCalledOnce();
    expect(finderHost().hidden).toBe(true);
    expect(finderRoot().querySelector('.nsp-field-finder-status')!.textContent).toBe(statusAfterClose);
    expect(document.getElementById('nsp-field-finder-toast')).toBeNull();
  });

  it.each([
    { outcome: 'blocked', affectedCount: 0, auditPending: false },
    { outcome: 'partial', affectedCount: 1, auditPending: false },
    { outcome: 'unknown', affectedCount: 0, auditPending: false },
    { outcome: 'delegated', affectedCount: 0, auditPending: false },
    { outcome: 'applied', affectedCount: 1, line: 0, auditPending: true },
  ] satisfies SavedSearchDraftExecution[])('stops a batch after $outcome (pending audit: $auditPending) without retrying or dispatching the next field', async (result) => {
    const filter = appendResultsFilter();
    const nativeInput = vi.fn();
    const nativeChange = vi.fn();
    filter.addEventListener('input', nativeInput);
    filter.addEventListener('change', nativeChange);
    openFinder();
    selectBothRows();
    vi.mocked(runAuditedSavedSearchDraft).mockResolvedValueOnce(result);

    applySelectedButton().click();
    await flushContinuations();

    expect(runAuditedSavedSearchDraft).toHaveBeenCalledOnce();
    expect(finderHost().hidden).toBe(false);
    expect(finderRoot().querySelector('.nsp-field-finder-status')!.textContent).toBe(savedSearchDraftOutcomeMessage(result));
    expect(finderRoot().querySelectorAll('input[type="checkbox"]:checked')).toHaveLength(2);
    expect(applySelectedButton().disabled).toBe(false);
    expect(filter.value).toBe('');
    expect(nativeInput).not.toHaveBeenCalled();
    expect(nativeChange).not.toHaveBeenCalled();
    expect(document.getElementById('nsp-field-finder-toast')).toBeNull();
  });

  it('retains unprocessed selections after a verified field followed by an unknown outcome', async () => {
    appendResultsFilter();
    openFinder();
    selectBothRows();
    const unknown = { outcome: 'unknown', affectedCount: 0, auditPending: false } as const;
    vi.mocked(runAuditedSavedSearchDraft)
      .mockResolvedValueOnce({ outcome: 'applied', affectedCount: 1, line: 0, auditPending: false })
      .mockResolvedValueOnce(unknown);

    applySelectedButton().click();
    await flushContinuations();

    expect(runAuditedSavedSearchDraft).toHaveBeenCalledTimes(2);
    expect(finderHost().hidden).toBe(false);
    const [first, second] = vi.mocked(runAuditedSavedSearchDraft).mock.calls.map(([{ request }]) => request.fieldValues![0]);
    const checkboxFor = (id: string): HTMLInputElement => Array.from(finderRoot().querySelectorAll<HTMLElement>('.nsp-field-finder-row'))
      .find((row) => row.querySelector('.nsp-field-finder-id')!.textContent === id)!
      .querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(checkboxFor(first).checked).toBe(false);
    expect(checkboxFor(second).checked).toBe(true);
    expect(finderRoot().querySelector('.nsp-field-finder-status')!.textContent).toBe(savedSearchDraftOutcomeMessage(unknown));
  });

  it('keeps a reopened Finder independent of an old unresolved gesture', async () => {
    appendResultsFilter();
    const launcher = openFinder();
    const pending = pendingWrite();
    rowNamed('Email').click();
    expect(runAuditedSavedSearchDraft).toHaveBeenCalledOnce();
    finderRoot().querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click();
    launcher.click();
    const root = finderRoot();
    const query = root.querySelector<HTMLInputElement>('.nsp-field-finder-query')!;
    query.value = 'Internal';
    query.dispatchEvent(new Event('input'));
    const visibleBefore = root.querySelector('.nsp-field-finder-grid')!.textContent;
    const statusBefore = root.querySelector('.nsp-field-finder-status')!.textContent;
    pending.finish(8);
    await flushContinuations();
    expect(finderHost().hidden).toBe(false);
    expect(query.value).toBe('Internal');
    expect(root.querySelector('.nsp-field-finder-grid')!.textContent).toBe(visibleBefore);
    expect(root.querySelector('.nsp-field-finder-status')!.textContent).toBe(statusBefore);
    expect(document.getElementById('nsp-field-finder-toast')).toBeNull();
    expect(runAuditedSavedSearchDraft).toHaveBeenCalledOnce();
  });

  it('serializes mouse, keyboard and auxiliary native gestures while a write is pending', async () => {
    appendResultsFilter();
    const bar = document.createElement('div');
    bar.innerHTML = '<button type="button">Move To Bottom</button>';
    document.body.append(bar);
    openFinder();
    const pending = pendingWrite();
    const row = rowNamed('Email');
    row.click();
    row.click();
    finderRoot().querySelector<HTMLInputElement>('.nsp-field-finder-query')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const confirm = vi.fn(() => true);
    vi.stubGlobal('confirm', confirm);
    document.querySelector<HTMLButtonElement>('[data-nsp-remove-results-below]')!.click();
    expect(runAuditedSavedSearchDraft).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
    pending.finish();
    await flushContinuations();
    expect(runAuditedSavedSearchDraft).toHaveBeenCalledOnce();
  });

  it('rejects a retained gesture when the native filter is replaced by a same-ID element', async () => {
    const filter = appendResultsFilter();
    openFinder();
    const retained = rowNamed('Email');
    const replacement = filter.cloneNode(true) as HTMLInputElement;
    filter.replaceWith(replacement);
    // Invoke before observer delivery: ID equality must not authorize the old node.
    retained.click();
    expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
    await flushContinuations();
    expect(replacement.value).toBe('');
  });

  it('rebinds a same-ID replacement to fresh controls without reviving retained gestures', async () => {
    const filter = appendResultsFilter();
    const ownerScope = scope();
    const oldLauncher = openFinder(ownerScope);
    const oldHost = finderHost();
    const oldRow = rowNamed('Email');
    const replacement = filter.cloneNode(true) as HTMLInputElement;
    Object.defineProperty(replacement, 'offsetParent', { value: document.body });
    filter.replaceWith(replacement);
    // Explicit page lifecycle is also allowed to reconcile before bus delivery.
    mountSavedSearchFieldFinderLauncher({ url: SEARCH_URL, scope: ownerScope });
    const newLauncher = document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"]')!;
    expect(newLauncher).not.toBe(oldLauncher);
    expect(oldLauncher.isConnected).toBe(false);
    expect(oldHost.isConnected).toBe(false);
    newLauncher.click();
    expect(finderHost()).not.toBe(oldHost);
    oldLauncher.disabled = false;
    oldLauncher.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    oldRow.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
    const pending = pendingWrite();
    rowNamed('Email').click();
    expect(runAuditedSavedSearchDraft).toHaveBeenCalledOnce();
    expect(runAuditedSavedSearchDraft).toHaveBeenCalledWith(expect.objectContaining({
      request: { inputId: replacement.id, action: 'add', dropdownName: 'rffield', fieldValues: ['email'] },
      target: replacement, isCurrent: expect.any(Function), signal: expect.any(AbortSignal),
    }));
    pending.finish();
    await flushContinuations();
  });

  it('keeps the Go highlight briefly after panel close, but retires it on feature disable', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Email" data-field-name="email">
        <label id="email_fs_lbl" for="email">Email</label><input id="email" name="email" value="sample@example.test">
      </div>`;
    const target = document.getElementById('email')!;
    const scroll = vi.fn();
    Object.defineProperty(target, 'scrollIntoView', { configurable: true, value: scroll });
    const panel = document.createElement('section');
    document.body.append(panel);
    const ownerScope = scope();
    const close = vi.fn(() => {
      void ownerScope.dispose();
      panel.remove();
    });
    renderFieldOptionInspectorPanel(panel, {
      url: SEARCH_URL, scope: ownerScope, uiAdapter: resolveNetSuiteUiAdapter(document),
    }, {
      close, openFeature: vi.fn(async () => undefined), setBusy: vi.fn(), setStatus: vi.fn(),
    });
    const go = Array.from(panel.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Go')!;
    expect(go).toBeDefined();
    go.click();
    await flushContinuations();
    expect(close).toHaveBeenCalledOnce();
    expect(scroll).toHaveBeenCalledOnce();
    const isMarked = () => target.getAttributeNames().some((name) => name.startsWith('data-nsp-field-option-highlight-'));
    expect(isMarked()).toBe(true);
    await fieldOptionInspectorEntry.onDisable?.({ url: SEARCH_URL });
    await flushContinuations();
    expect(isMarked()).toBe(false);
    // The detached Go cannot schedule another native scroll after disposal.
    go.disabled = false;
    go.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flushContinuations();
    expect(scroll).toHaveBeenCalledOnce();
  });

  it('preserves real Field Highlighter ownership when inspection highlights clear or disable', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Email" data-field-name="email">
        <label id="email_fs_lbl" for="email">Email</label><input id="email" name="email" value="sample@example.test">
      </div>`;
    const fields = resolveNetSuiteUiAdapter(document).collectFields();
    expect(fields.some((field) => field.id === 'email')).toBe(true);
    applyFieldHighlights(fields, getFieldHighlightProfile('warning'));
    const ownedBySibling = Array.from(document.querySelectorAll<HTMLElement>('[data-nsp-field-highlight="1"]'));
    expect(ownedBySibling.length).toBeGreaterThan(0);
    const siblingStyles = ownedBySibling.map((element) => element.getAttribute('style'));
    const panel = document.createElement('section');
    document.body.append(panel);
    renderFieldOptionInspectorPanel(panel, { url: SEARCH_URL, scope: scope(), uiAdapter: resolveNetSuiteUiAdapter(document) });
    const query = panel.querySelector<HTMLInputElement>('input[type="search"]')!;
    expect(query).not.toBeNull();
    query.value = 'email';
    query.dispatchEvent(new Event('input'));
    const inspectorMarked = () => ownedBySibling.some((element) => element.getAttributeNames()
      .some((name) => name.startsWith('data-nsp-field-option-highlight-')));
    expect(inspectorMarked()).toBe(true);
    query.value = '';
    query.dispatchEvent(new Event('input'));
    expect(inspectorMarked()).toBe(false);
    expect(ownedBySibling.map((element) => element.getAttribute('style'))).toEqual(siblingStyles);
    query.value = 'email';
    query.dispatchEvent(new Event('input'));
    expect(inspectorMarked()).toBe(true);
    await fieldOptionInspectorEntry.onDisable?.({ url: SEARCH_URL });
    await flushContinuations();
    expect(inspectorMarked()).toBe(false);
    expect(ownedBySibling.every((element) => element.getAttribute('data-nsp-field-highlight') === '1')).toBe(true);
    expect(ownedBySibling.map((element) => element.getAttribute('style'))).toEqual(siblingStyles);
  });

  it('retires palette row listeners on each filter render instead of retaining old rows', async () => {
    appendResultsFilter();
    openFinder();
    const oldCopy = rowNamed('Internal ID').querySelector<HTMLButtonElement>('.nsp-field-finder-copy')!;
    const removed = vi.spyOn(oldCopy, 'removeEventListener');
    const query = finderRoot().querySelector<HTMLInputElement>('.nsp-field-finder-query')!;
    query.value = 'email';
    query.dispatchEvent(new Event('input'));
    expect(oldCopy.isConnected).toBe(false);
    await flushContinuations();
    expect(removed).toHaveBeenCalledWith('click', expect.any(Function), undefined);
  });

  it('retires panel row listeners and immediately rejects a reattached old Go after filtering', async () => {
    document.body.innerHTML = `<div class="uir-field-wrapper" data-nsps-label="Email" data-field-name="email">
      <label id="email_fs_lbl" for="email">Email</label><input id="email" name="email" value="sample@example.test">
    </div>`;
    const scroll = vi.fn();
    Object.defineProperty(document.getElementById('email')!, 'scrollIntoView', { configurable: true, value: scroll });
    const panel = document.createElement('section');
    document.body.append(panel);
    renderFieldOptionInspectorPanel(panel, { url: SEARCH_URL, scope: scope(), uiAdapter: resolveNetSuiteUiAdapter(document) });
    const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>('button'));
    const oldCopy = buttons.find((button) => button.textContent === 'Copy ID')!;
    const oldGo = buttons.find((button) => button.textContent === 'Go')!;
    const copyRemoved = vi.spyOn(oldCopy, 'removeEventListener');
    const goRemoved = vi.spyOn(oldGo, 'removeEventListener');
    const query = panel.querySelector<HTMLInputElement>('input[type="search"]')!;
    query.value = 'no matching field';
    query.dispatchEvent(new Event('input'));
    // The old render is aborted synchronously, before async disposal reaches
    // its second handler. Reattaching an old button must not revive the Go.
    panel.append(oldGo);
    oldGo.click();
    expect(scroll).not.toHaveBeenCalled();
    await flushContinuations();
    expect(copyRemoved).toHaveBeenCalledWith('click', expect.any(Function), undefined);
    expect(goRemoved).toHaveBeenCalledWith('click', expect.any(Function), undefined);
  });
});
