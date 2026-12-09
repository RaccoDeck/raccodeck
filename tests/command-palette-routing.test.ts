// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const launchFeatureMock = vi.hoisted(() => vi.fn());

vi.mock('../src/core/content-orchestrator', () => ({
  launchFeature: launchFeatureMock,
}));

import { LifecycleScope } from '../src/core/lifecycle-scope';
import type { FeaturePanelHelpers } from '../src/core/feature-contract';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import commandPaletteEntry, {
  getCommandPaletteDescriptors,
} from '../src/modules/command-palette/module.entry';
import { commandPaletteManifest } from '../src/modules/command-palette/module.manifest';

const PAGE_URL = 'https://td3050000.app.netsuite.com/app/accounting/customer/customer.nl?id=12';
const activeScopes = new Set<LifecycleScope>();

function makeHelpers(): FeaturePanelHelpers {
  return {
    close: vi.fn(),
    openFeature: vi.fn(),
    setBusy: vi.fn(),
    setStatus: vi.fn(),
  };
}

function renderPalette() {
  const host = document.createElement('div');
  const shadow = host.attachShadow({ mode: 'open' });
  const container = document.createElement('div');
  const helpers = makeHelpers();
  const scope = new LifecycleScope();
  activeScopes.add(scope);
  shadow.appendChild(container);
  document.body.appendChild(host);
  commandPaletteEntry.renderPanel?.(container, {
    frame: { isTopFrame: true },
    scope,
    url: PAGE_URL,
  }, helpers);
  return { container, helpers, host, scope, shadow };
}

function search(container: ParentNode, value: string): void {
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Search commands"]');
  if (!input) throw new Error('Command search input is missing.');
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function autosuggestResponse(title: string, key: string): Response {
  return {
    json: async () => ({ autofill: [{ descr: 'Customer', key, sname: title }] }),
    ok: true,
  } as Response;
}

async function flushPromises(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('Command Palette central routing', () => {
  beforeEach(() => {
    launchFeatureMock.mockReset();
    launchFeatureMock.mockResolvedValue({ ok: true });
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  afterEach(async () => {
    try {
      await Promise.all(
        [...activeScopes].map((scope) => scope.dispose()),
      );
    } finally {
      activeScopes.clear();
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      document.documentElement.innerHTML = '';
    }
  });

  it('keeps legacy command IDs technical while active Command Center copy stays mode-free', () => {
    const { shadow } = renderPalette();

    expect(shadow.textContent).toContain('Use search to discover features');
    expect(shadow.textContent).not.toMatch(/\b(?:Power|God)[ -]?(?:user|mode)\b/i);

    search(shadow, 'record editor');
    const legacyCommand = shadow.querySelector<HTMLButtonElement>(
      '[data-command-id="open-record-editor-power-mode"]',
    );
    expect(legacyCommand?.dataset.commandId).toBe('open-record-editor-power-mode');
    expect(shadow.textContent).not.toMatch(/\b(?:Power|God)[ -]?(?:user|mode)\b/i);
  });

  it('renders panel UI in its owner document while reading an embedded Classic document in Next', () => {
    expect(commandPaletteManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(commandPaletteManifest.requiredUiCapabilities).toEqual([
      'host-document',
      'content-document',
      'route-lifecycle',
    ]);

    document.body.dataset.pageTheme = 'next';
    const classicFrame = document.createElement('iframe');
    classicFrame.id = 'classicIframe';
    const panelFrame = document.createElement('iframe');
    panelFrame.id = 'command-center-frame';
    document.body.append(classicFrame, panelFrame);

    const contentDocument = classicFrame.contentDocument!;
    contentDocument.body.dataset.pageTheme = 'redwood-content';
    contentDocument.body.innerHTML = '<div data-field-name="entity"><input value="Acme"></div>';
    const panelDocument = panelFrame.contentDocument!;
    const container = panelDocument.createElement('div');
    panelDocument.body.append(container);
    const scope = new LifecycleScope();
    activeScopes.add(scope);
    const adapter = resolveNetSuiteUiAdapter(document);

    commandPaletteEntry.renderPanel?.(container, {
      frame: { isTopFrame: true },
      scope,
      uiAdapter: adapter,
      url: PAGE_URL,
    }, makeHelpers());

    expect(adapter.mode).toBe('next');
    expect(adapter.contentDocument).toBe(contentDocument);
    expect(container.querySelector('input[aria-label="Search commands"]')?.ownerDocument)
      .toBe(panelDocument);
    expect(contentDocument.querySelector('[data-command-id]')).toBeNull();
    expect(document.querySelector('[data-command-id]')).toBeNull();
    expect(getCommandPaletteDescriptors(PAGE_URL, contentDocument)
      .find((command) => command.id === 'copy-page-context')?.description)
      .toContain('redwood-content');
  });

  it('launches feature commands through launchFeature with activation and consent', async () => {
    const confirm = vi.fn(() => true);
    Object.defineProperty(window, 'confirm', {
      configurable: true,
      value: confirm,
    });
    const { shadow } = renderPalette();

    search(shadow, 'record editor');
    const button = shadow.querySelector<HTMLButtonElement>(
      '[data-command-id="open-record-editor-power-mode"]',
    );
    expect(button).toBeTruthy();
    button!.click();
    await flushPromises();

    expect(launchFeatureMock).toHaveBeenCalledOnce();
    expect(launchFeatureMock).toHaveBeenCalledWith(
      'record-editor-power-mode',
      PAGE_URL,
      { isTopFrame: true },
      expect.objectContaining({
        activateIfDisabled: true,
        confirmActivation: expect.any(Function),
      }),
    );
    const options = launchFeatureMock.mock.calls[0]![3];
    expect(options.confirmActivation('Enable this feature?')).toBe(true);
    expect(confirm).toHaveBeenCalledWith('Enable this feature?');
  });

  it('does not let a completed command update helpers after panel abort', async () => {
    let resolveLaunch!: (value: { ok: boolean }) => void;
    launchFeatureMock.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveLaunch = resolve;
      }),
    );
    const { helpers, scope, shadow } = renderPalette();

    search(shadow, 'record editor');
    shadow.querySelector<HTMLButtonElement>(
      '[data-command-id="open-record-editor-power-mode"]',
    )?.click();
    await Promise.resolve();
    expect(helpers.setBusy).toHaveBeenCalledTimes(1);
    expect(helpers.setStatus).toHaveBeenCalledTimes(1);

    await scope.dispose();
    resolveLaunch({ ok: true });
    await flushPromises();

    expect(helpers.setBusy).toHaveBeenCalledTimes(1);
    expect(helpers.setStatus).toHaveBeenCalledTimes(1);
  });
  it('debounces autosuggest and renders the latest result inside a ShadowRoot', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (_input: string, _init?: RequestInit) =>
      autosuggestResponse('Customer One', '/app/common/entity/custjob.nl?id=1'));
    vi.stubGlobal('fetch', fetchMock);
    const { shadow } = renderPalette();

    search(shadow, 'cu');
    search(shadow, 'customer');
    await vi.advanceTimersByTimeAsync(299);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]![0]).toContain('cur_val=customer');
    expect(shadow.textContent).toContain('Global Search (Autosuggest)');
    expect(shadow.textContent).toContain('Customer One');
    expect(document.getElementById('nsp-autosuggest-container')).toBeNull();
  });

  it('ignores stale autosuggest responses and aborts the active request on scope cleanup', async () => {
    vi.useFakeTimers();
    let resolveFirst!: (response: Response) => void;
    let resolveSecond!: (response: Response) => void;
    let resolveThird!: (response: Response) => void;
    const fetchMock = vi.fn((_input: string, _init?: RequestInit) => Promise.resolve(autosuggestResponse('', '')))
      .mockImplementationOnce((_input: string, _init?: RequestInit) =>
        new Promise<Response>((resolve) => { resolveFirst = resolve; }))
      .mockImplementationOnce((_input: string, _init?: RequestInit) =>
        new Promise<Response>((resolve) => { resolveSecond = resolve; }))
      .mockImplementationOnce((_input: string, _init?: RequestInit) =>
        new Promise<Response>((resolve) => { resolveThird = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    const { scope, shadow } = renderPalette();

    search(shadow, 'first');
    await vi.advanceTimersByTimeAsync(300);
    const firstSignal = fetchMock.mock.calls[0]![1]?.signal as AbortSignal;

    search(shadow, 'second');
    expect(firstSignal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(300);

    resolveSecond(autosuggestResponse('Second result', '/app/common/entity/custjob.nl?id=2'));
    await flushPromises();
    expect(shadow.textContent).toContain('Second result');

    resolveFirst(autosuggestResponse('Stale first result', '/app/common/entity/custjob.nl?id=1'));
    await flushPromises();
    expect(shadow.textContent).not.toContain('Stale first result');

    search(shadow, 'third');
    await vi.advanceTimersByTimeAsync(300);
    const thirdSignal = fetchMock.mock.calls[2]![1]?.signal as AbortSignal;

    await scope.dispose();
    expect(thirdSignal.aborted).toBe(true);
    resolveThird(autosuggestResponse('Disposed result', '/app/common/entity/custjob.nl?id=3'));
    await flushPromises();
    expect(shadow.textContent).not.toContain('Disposed result');
  });

  it('exposes Edit and Save and Copy ID in Command Palette on NetSuite Next record routes', () => {
    const descriptors = getCommandPaletteDescriptors(
      'https://td3050000.app.netsuite.com/next/sales-order/6606',
      document,
    );
    const editAndSave = descriptors.find((d) => d.id === 'execute-edit-and-save-record');
    const copyId = descriptors.find((d) => d.id === 'copy-record-id');

    expect(editAndSave).toBeDefined();
    expect(editAndSave?.title).toBe('Edit and Save Record');
    expect(copyId).toBeDefined();
    expect(copyId?.description).toBe('6606');
  });

  it.each([
    '/app/common/search/search.nl?id=12',
    '/app/common/scripting/script.nl?id=12',
    '/app/setup/role.nl?id=12',
  ])('does not treat an ID on %s as eligibility for a record submission', (path) => {
    expect(getCommandPaletteDescriptors(`https://1234.app.netsuite.com${path}`, document)
      .some(command => command.id === 'execute-edit-and-save-record')).toBe(false);
  });
});
