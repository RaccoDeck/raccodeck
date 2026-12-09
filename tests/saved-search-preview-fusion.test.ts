// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import inSearchPreview, {
  resolveSavedSearchPreviewMode,
} from '../src/modules/in-search-preview/module.entry';
import { inSearchPreviewManifest } from '../src/modules/in-search-preview/module.manifest';
import {
  createSavedSearchWorkspaceIdentity,
} from '../src/modules/in-search-preview/workspace-state';
import savedSearchSplitView from '../src/modules/saved-search-split-view/module.entry';

const SEARCH_URL = 'https://123.app.netsuite.com/app/common/search/search.nl?id=42';

function dockedPreviewRoot(): ShadowRoot {
  const root = document.getElementById('nsp-isp-container')?.shadowRoot;
  if (!root) throw new Error('Docked Preview shadow root is missing.');
  return root;
}

function renderSavedSearchForm(): void {
  document.body.innerHTML = `
    <div class="uir-page-title-buttons"></div>
    <form action="/app/common/search/search.nl?existing=T" target="native-preview">
      <button id="submitter" type="button" name="preview" value="Preview">Preview</button>
    </form>
    <main id="owner">
      <section id="div__body"><input id="criteria" value="Customer"></section>
      <span id="after">after</span>
    </main>
  `;
}

describe('Saved Search upward fusion', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    window.sessionStorage.clear();
    document.documentElement.removeAttribute('data-nsp-saved-search-preview-owner');
  });

  it('keeps Docked Preview as the default and exposes Split Preview as the migrated mode', () => {
    expect(resolveSavedSearchPreviewMode(undefined)).toBe('docked');
    expect(resolveSavedSearchPreviewMode({ previewMode: 'docked' })).toBe('docked');
    expect(resolveSavedSearchPreviewMode({ previewMode: 'split' })).toBe('split');
    expect(resolveSavedSearchPreviewMode({ previewMode: '<img src=x onerror=alert(1)>' })).toBe('docked');
    expect(inSearchPreviewManifest.settings?.[0]).toMatchObject({
      key: 'previewMode',
      defaultValue: 'docked',
    });
  });

  it('keeps the legacy Split View toggle from duplicating canonical Split Preview controls', async () => {
    renderSavedSearchForm();
    const canonicalScope = new LifecycleScope();
    const legacyScope = new LifecycleScope();

    await inSearchPreview.onPageLoad?.({
      scope: canonicalScope,
      settings: { previewMode: 'split' },
      url: SEARCH_URL,
    });
    await savedSearchSplitView.onPageLoad?.({ scope: legacyScope, url: SEARCH_URL });

    expect(document.querySelectorAll('#nsp-saved-search-split-view-btn')).toHaveLength(1);
    expect(document.querySelectorAll('#nsp-saved-search-live-preview-btn')).toHaveLength(1);

    await canonicalScope.dispose();
    await legacyScope.dispose();
  });
  it('keeps one docked preview through ten reconciliations and restores the exact form/page state', async () => {
    renderSavedSearchForm();
    document.body.style.setProperty('padding-bottom', '7px');
    document.body.style.setProperty('margin-bottom', '9px');

    let scope: LifecycleScope | undefined;
    for (let iteration = 0; iteration < 10; iteration += 1) {
      await scope?.dispose();
      scope = new LifecycleScope();
      await inSearchPreview.onPageLoad?.({
        scope,
        settings: { previewMode: 'docked' },
        url: SEARCH_URL,
      });
    }

    expect(document.querySelectorAll('#nsp-isp-container')).toHaveLength(1);
    expect(dockedPreviewRoot().querySelector('style')?.textContent).toContain('#nsp-isp-surface');
    const workspace = createSavedSearchWorkspaceIdentity(SEARCH_URL)!;
    expect(dockedPreviewRoot().getElementById('nsp-isp-surface')?.dataset.nspSavedSearchWorkspace)
      .toBe(workspace.token);
    expect(dockedPreviewRoot().querySelector<HTMLIFrameElement>('iframe')
      ?.dataset.nspSavedSearchWorkspace).toBe(workspace.token);
    expect(document.getElementById('nsp-saved-search-split-view-btn')).toBeNull();
    const previewHost = document.getElementById('nsp-isp-container');
    expect(previewHost?.dataset.nspOverlaySlot).toBe('docked-preview');
    expect(previewHost?.dataset.nspOverlayLayer).toBe('panel');
    expect(previewHost?.dataset.nspOverlayDepth).toBe('2');
    expect(previewHost?.dataset.nspOverlayLane).toBe('free');

    await scope!.dispose();

    expect(document.getElementById('nsp-isp-container')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
    expect(document.forms.item(0)?.getAttribute('target')).toBe('native-preview');
    expect(document.forms.item(0)?.getAttribute('action')).toBe('/app/common/search/search.nl?existing=T');
    expect(document.body.style.paddingBottom).toBe('7px');
    expect(document.body.style.marginBottom).toBe('9px');
    expect(document.documentElement.hasAttribute('data-nsp-saved-search-preview-owner')).toBe(false);
  });

  it('integrates Split Preview commands, bounded ratio and exact layout restoration', async () => {
    renderSavedSearchForm();
    document.body.style.cursor = 'crosshair';
    const scope = new LifecycleScope();
    await inSearchPreview.onPageLoad?.({
      scope,
      settings: { previewMode: 'split' },
      url: SEARCH_URL,
    });

    expect(document.querySelectorAll('#nsp-saved-search-split-view-btn')).toHaveLength(1);
    expect(document.querySelectorAll('#nsp-saved-search-live-preview-btn')).toHaveLength(1);
    expect(document.querySelector('[data-nsp-overlay-owner="in-search-preview"]')).toBeNull();

    const toggleShortcut = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      key: 'p',
      shiftKey: true,
    });
    document.dispatchEvent(toggleShortcut);

    const splitContainer = document.getElementById('nsp-saved-search-split-container')!;
    const workspace = createSavedSearchWorkspaceIdentity(SEARCH_URL)!;
    expect(toggleShortcut.defaultPrevented).toBe(true);
    expect(splitContainer).toBeTruthy();
    expect(splitContainer.dataset.nspSavedSearchWorkspace).toBe(workspace.token);
    expect(splitContainer.querySelector('iframe')?.dataset.nspSavedSearchWorkspace)
      .toBe(workspace.token);
    expect(document.getElementById('nsp-saved-search-live-preview-btn')?.style.display).toBe('inline-block');
    expect(document.querySelector('#nsp-saved-search-split-container #div__body')).toBeTruthy();

    splitContainer.getBoundingClientRect = () => ({
      bottom: 400,
      height: 400,
      left: 0,
      right: 900,
      top: 0,
      width: 900,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const resizer = document.querySelector<HTMLElement>('[data-testid="saved-search-split-resizer"]')!;
    resizer.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientY: 300 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(splitContainer.style.gridTemplateRows).toBe('75% 12px 1fr');

    await scope.dispose();

    expect(document.getElementById('nsp-saved-search-split-container')).toBeNull();
    expect(document.querySelector('#owner > #div__body')).toBeTruthy();
    expect(document.querySelector('#owner > #div__body + #after')).toBeTruthy();
    expect(document.forms.item(0)?.getAttribute('target')).toBe('native-preview');
    expect(document.forms.item(0)?.getAttribute('action')).toBe('/app/common/search/search.nl?existing=T');
    expect(document.body.style.cursor).toBe('crosshair');
  });

  it('mounts Split Preview in the Classic native action host when no modern title row exists', async () => {
    document.body.innerHTML = `
      <form target="native-preview"><span class="uir-button"><button id="submitter" type="button" name="preview" value="Preview">Preview</button></span></form>
      <main><section id="div__body"></section></main>
    `;
    const scope = new LifecycleScope();

    await inSearchPreview.onPageLoad?.({
      scope,
      settings: { previewMode: 'split' },
      url: SEARCH_URL,
    });

    const actionHost = document.querySelector('.uir-button')!;
    expect(actionHost.querySelectorAll('#nsp-saved-search-split-view-btn')).toHaveLength(1);
    expect(actionHost.querySelectorAll('#nsp-saved-search-live-preview-btn')).toHaveLength(1);

    await scope.dispose();
  });

  it('visibly refuses a stale split refresh after the tab leaves its Saved Search', async () => {
    location.href = SEARCH_URL;
    renderSavedSearchForm();
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => undefined);
    const scope = new LifecycleScope();

    try {
      await inSearchPreview.onPageLoad?.({
        scope,
        settings: { previewMode: 'split' },
        url: SEARCH_URL,
      });
      document.getElementById('nsp-saved-search-split-view-btn')?.click();
      location.href = 'https://123.app.netsuite.com/app/common/scripting/scriptstatus.nl?id=7';
      document.getElementById('nsp-saved-search-live-preview-btn')?.click();

      const status = document.getElementById('nsp-saved-search-workspace-status');
      expect(submit).not.toHaveBeenCalled();
      expect(status?.hidden).toBe(false);
      expect(status?.textContent).toContain('no longer shows the same Saved Search');
    } finally {
      submit.mockRestore();
      await scope.dispose();
      location.href = 'about:blank';
    }
  });
});

it('clicks native Saved Search Preview into Split View when a global form comes first', async () => {
  document.body.innerHTML = `
    <form id="global-search" action="/app/common/search/search.nl?global=T" target="global-target">
      <input name="q" value="unrelated">
    </form>
    <div class="uir-page-title-buttons"></div>
    <form id="saved-search" action="/app/common/search/search.nl?existing=T" target="native-preview">
      <button id="submitter" type="button" name="preview" value="Preview">Preview</button>
    </form>
    <main><section id="div__body"></section></main>
  `;
  const savedSearchForm = document.getElementById('saved-search') as HTMLFormElement;
  const nativePreviewClick = vi.fn();
  document.getElementById('submitter')?.addEventListener('click', () => {
    nativePreviewClick();
    const workspace = createSavedSearchWorkspaceIdentity(SEARCH_URL)!;
    expect(savedSearchForm.getAttribute('target')).toMatch(
      new RegExp(`^nsp-saved-search-split-${workspace.token}-[a-z0-9]+$`),
    );
    expect(savedSearchForm.getAttribute('action')).toBe('/app/common/search/search.nl?existing=T');
  });
  const scope = new LifecycleScope();

  await inSearchPreview.onPageLoad?.({
    scope,
    settings: { previewMode: 'split' },
    url: SEARCH_URL,
  });

  document.getElementById('nsp-saved-search-split-view-btn')?.click();
  document.getElementById('nsp-saved-search-live-preview-btn')?.click();

  expect(nativePreviewClick).toHaveBeenCalledOnce();
  expect(document.getElementById('global-search')?.getAttribute('target')).toBe('global-target');
  await scope.dispose();
});

it('clicks native Saved Search Preview into Docked Preview when a global form comes first', async () => {
  document.body.innerHTML = `
    <form id="global-search" action="/app/common/search/search.nl?global=T" target="global-target"><input name="q"></form>
    <form id="saved-search" action="/app/common/search/search.nl?existing=T" target="native-preview">
      <button id="submitter" type="button" name="preview" value="Preview">Preview</button>
    </form>
  `;
  const savedSearchForm = document.getElementById('saved-search') as HTMLFormElement;
  const nativePreviewClick = vi.fn();
  document.getElementById('submitter')?.addEventListener('click', () => {
    nativePreviewClick();
    const workspace = createSavedSearchWorkspaceIdentity(SEARCH_URL)!;
    expect(savedSearchForm.getAttribute('target')).toMatch(
      new RegExp(`^nsp-saved-search-docked-${workspace.token}-[a-z0-9]+$`),
    );
    expect(savedSearchForm.getAttribute('action')).toBe('/app/common/search/search.nl?existing=T');
  });
  vi.useFakeTimers();
  const scope = new LifecycleScope();

  await inSearchPreview.onPageLoad?.({
    scope,
    settings: { previewMode: 'docked' },
    url: SEARCH_URL,
  });
  dockedPreviewRoot().getElementById('nsp-isp-expand')?.click();
  await vi.advanceTimersByTimeAsync(100);

  expect(nativePreviewClick).toHaveBeenCalledOnce();
  expect(document.getElementById('global-search')?.getAttribute('target')).toBe('global-target');
  vi.useRealTimers();
  await scope.dispose();
});

it('never nests Split Preview controls inside the native Preview button', async () => {
  document.body.innerHTML = `
    <button id="submitter" class="uir-page-title-buttons" type="button" name="preview" value="Preview">Preview</button>
    <main><section id="div__body"></section></main>
  `;
  const nativePreview = document.getElementById('submitter')!;
  const nativePreviewClick = vi.fn();
  nativePreview.addEventListener('click', nativePreviewClick);
  const scope = new LifecycleScope();

  await inSearchPreview.onPageLoad?.({
    scope,
    settings: { previewMode: 'split' },
    url: SEARCH_URL,
  });

  const splitButton = document.getElementById('nsp-saved-search-split-view-btn')!;
  expect(nativePreview.contains(splitButton)).toBe(false);
  splitButton.click();
  expect(nativePreviewClick).not.toHaveBeenCalled();

  await scope.dispose();
});
