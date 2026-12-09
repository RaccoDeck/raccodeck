// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import scriptAutoName from '../src/modules/script-auto-name/lifecycle-entry';
import { scriptAutoNameManifest } from '../src/modules/script-auto-name/module.manifest';
import inSearchPreview, {
  mutationMayAffectEnvironmentContextBanner,
} from '../src/modules/in-search-preview/lifecycle-entry';
import savedSearchSplitView from '../src/modules/saved-search-split-view/lifecycle-entry';
import advancedPdfEditorEnhancements from '../src/modules/advanced-pdf-editor-enhancements/lifecycle-entry';
import workflowSearcher from '../src/modules/workflow-searcher/lifecycle-entry';

const browserMock = vi.hoisted(() => ({
  storage: {
    local: {
      get: vi.fn(async () => ({})),
      set: vi.fn(async () => undefined),
    },
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

let auditStorageState: Record<string, unknown> = {};

function dockedPreviewRoot(): ShadowRoot {
  const root = document.getElementById('nsp-isp-container')?.shadowRoot;
  if (!root) throw new Error('Docked Preview shadow root is missing.');
  return root;
}
const auditStorageExecutor = new AuditStorageMutationExecutor({
  get: async () => ({ ...auditStorageState }),
  set: async (values) => {
    auditStorageState = { ...auditStorageState, ...values };
  },
});
installLocalAuditStorageMutationExecutor((mutation) => auditStorageExecutor.execute(mutation));

async function refreshTenTimes(
  entry: { onPageLoad?: (context: { scope: LifecycleScope; url: string }) => Promise<void> | void },
  url: string,
): Promise<LifecycleScope> {
  let scope: LifecycleScope | undefined;
  for (let iteration = 0; iteration < 10; iteration += 1) {
    await scope?.dispose();
    scope = new LifecycleScope();
    await entry.onPageLoad?.({ scope, url });
  }
  return scope!;
}

describe('leak-prone feature lifecycle', () => {
  beforeEach(() => {
    auditStorageState = {};
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  it('keeps Script Auto Name singleton and disconnects its page resources', async () => {
    document.body.innerHTML = `
      <table><tbody><tr><td><input id="name"></td></tr></tbody></table>
      <input id="scriptid">
      <input id="scriptfile_display" value="UE_customer_sync.js">
    `;
    const scope = await refreshTenTimes(
      scriptAutoName,
      'https://123.app.netsuite.com/app/common/scripting/script.nl?id=42',
    );
    expect(document.querySelectorAll('#nsp-script-auto-name-button')).toHaveLength(1);
    document.getElementById('nsp-script-auto-name-button')?.click();
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLInputElement>('#name')?.value).toBe('User Event - Customer Sync');
    });
    await scope.dispose();
    expect(document.querySelectorAll('#nsp-script-auto-name-button')).toHaveLength(0);
  });

  it('mounts Script Auto Name in embedded content with an explicit conservative UI contract', async () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <table><tbody><tr><td><input id="name"></td></tr></tbody></table>
      <input id="scriptid">
      <input id="scriptfile_display" value="UE_customer_sync.js">
    `;
    const scope = new LifecycleScope();
    const context = {
      scope,
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://123.app.netsuite.com/app/common/scripting/script.nl?id=42',
    };

    await scriptAutoName.onPageLoad?.(context);

    expect(contentDocument.getElementById('nsp-script-auto-name-button')).not.toBeNull();
    expect(document.getElementById('nsp-script-auto-name-button')).toBeNull();
    expect(scriptAutoNameManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(scriptAutoNameManifest.requiredUiCapabilities).toEqual(['content-document']);
    await scope.dispose();
    expect(contentDocument.getElementById('nsp-script-auto-name-button')).toBeNull();
  });

  it('keeps Docked Preview singleton and restores page styles after disposal', async () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    document.body.style.paddingBottom = '7px';
    document.body.innerHTML = `
      <aside data-nsp-environment-context-banner="1"></aside>
      <form action="/app/common/search/search.nl" target="original">
        <input id="submitter" type="button" value="Preview">
      </form>
    `;
    document.querySelector<HTMLElement>('[data-nsp-environment-context-banner="1"]')!
      .getBoundingClientRect = () => ({
        bottom: 788,
        height: 68,
        left: 12,
        right: 320,
        top: 720,
        width: 308,
        x: 12,
        y: 720,
        toJSON: () => ({}),
      });
    const scope = await refreshTenTimes(
      inSearchPreview,
      'https://123.app.netsuite.com/app/common/search/search.nl?id=42',
    );
    expect(document.querySelectorAll('#nsp-isp-container')).toHaveLength(1);
    expect(dockedPreviewRoot().querySelector('style')?.textContent).toContain('#nsp-isp-surface');
    expect(dockedPreviewRoot().getElementById('nsp-isp-surface')?.style.bottom).toBe('92px');
    expect(document.body.style.paddingBottom).toContain('92px');

    dockedPreviewRoot().getElementById('nsp-isp-expand')?.click();
    const dragbar = dockedPreviewRoot().getElementById('nsp-isp-dragbar')!;
    dragbar.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientY: 500 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(dockedPreviewRoot().getElementById('nsp-isp-surface')?.style.height).toBe('242px');
    expect(dockedPreviewRoot().querySelector<HTMLIFrameElement>('iframe')?.style.height).toBe('203px');
    await scope.dispose();
    expect(document.getElementById('nsp-isp-container')).toBeNull();
    expect(document.body.style.paddingBottom).toBe('7px');
    expect(document.forms.item(0)?.getAttribute('target')).toBe('original');
  });

  it('filters Docked Preview clearance mutations to the environment banner', () => {
    document.body.innerHTML = `
      <aside data-nsp-environment-context-banner="1"></aside>
      <main></main>
    `;
    const banner = document.querySelector<HTMLElement>('[data-nsp-environment-context-banner="1"]')!;
    const unrelated = document.createElement('div');
    const addedBanner = document.createElement('aside');
    addedBanner.dataset.nspEnvironmentContextBanner = '1';

    expect(mutationMayAffectEnvironmentContextBanner({
      target: document.body,
      addedNodes: [unrelated],
      removedNodes: [],
    } as unknown as MutationRecord)).toBe(false);
    expect(mutationMayAffectEnvironmentContextBanner({
      target: banner,
      addedNodes: [document.createElement('span')],
      removedNodes: [],
    } as unknown as MutationRecord)).toBe(true);
    expect(mutationMayAffectEnvironmentContextBanner({
      target: document.body,
      addedNodes: [addedBanner],
      removedNodes: [],
    } as unknown as MutationRecord)).toBe(true);
    expect(mutationMayAffectEnvironmentContextBanner({
      target: document.body,
      addedNodes: [],
      removedNodes: [banner],
    } as unknown as MutationRecord)).toBe(true);
  });

  it('restores the saved-search form when a live split view is disposed', async () => {
    document.body.innerHTML = `
      <div class="uir-page-title-buttons"></div>
      <form target="native"><button id="submitter" name="preview" value="Preview"></button></form>
      <main id="owner"><section id="div__body"></section><span id="after"></span></main>
    `;
    const scope = await refreshTenTimes(
      savedSearchSplitView,
      'https://123.app.netsuite.com/app/common/search/search.nl?id=42',
    );
    expect(document.querySelectorAll('#nsp-saved-search-split-view-btn')).toHaveLength(1);
    document.getElementById('nsp-saved-search-split-view-btn')?.click();
    expect(document.getElementById('nsp-saved-search-split-container')).not.toBeNull();
    await scope.dispose();
    expect(document.getElementById('nsp-saved-search-split-container')).toBeNull();
    expect(document.querySelector('#owner > #div__body')).not.toBeNull();
    expect(document.forms.item(0)?.getAttribute('target')).toBe('native');
  });

  it('keeps one Advanced PDF control set and restores editor styles', async () => {
    document.body.innerHTML = `
      <div id="pdfeditor-top"></div>
      <div id="pdftemplate-desktop" style="display:flex">
        <div id="pdftemplate-editor" style="display:block;width:100%"></div>
      </div>
      <form id="pdftemplate-form" target="native"><input id="pdftemplate-action"></form>
      <button id="preview-btn"></button>
      <span id="pdftemplate-version-number">3</span>
    `;
    const scope = await refreshTenTimes(
      advancedPdfEditorEnhancements,
      'https://123.app.netsuite.com/app/common/custom/advancedprint/pdftemplate.nl?id=42',
    );
    expect(document.querySelectorAll('#nsp-advanced-pdf-toolbar')).toHaveLength(1);
    expect(document.querySelectorAll('#nsp-advanced-pdf-side-preview')).toHaveLength(1);
    await scope.dispose();
    expect(document.getElementById('nsp-floating-pdf-buttons')).toBeNull();
    expect(document.getElementById('nsp-advanced-pdf-toolbar')).toBeNull();
    expect(document.getElementById('pdftemplate-editor')?.style.width).toBe('100%');
    expect(document.querySelector<HTMLFormElement>('#pdftemplate-form')?.target).toContain('native');
  });

  it('keeps one Workflow Search trigger and removes all owned UI on disposal', async () => {
    document.body.innerHTML = '<div class="uir-page-title-buttons"></div>';
    const scope = await refreshTenTimes(
      workflowSearcher,
      'https://123.app.netsuite.com/app/common/workflow/setup/workflow.nl?id=42',
    );
    expect(document.querySelectorAll('#nsp-workflow-explorer-button')).toHaveLength(1);
    expect(document.querySelectorAll('#nsp-workflow-explorer-progress')).toHaveLength(1);
    await scope.dispose();
    expect(document.getElementById('nsp-workflow-explorer-button')).toBeNull();
    expect(document.getElementById('nsp-workflow-explorer-progress')).toBeNull();
  });
});

describe('Docked Preview initial layout', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  it('marks and restores native preview-frame chrome through its bridge', async () => {
    document.body.innerHTML = `
      <form action="/app/common/search/search.nl?id=42" target="native-preview">
        <button id="submitter" type="button" name="preview" value="Preview">Preview</button>
      </form>
    `;
    const scope = new LifecycleScope();
    await inSearchPreview.onPageLoad?.({ scope, url: 'https://123.app.netsuite.com/app/common/search/search.nl?id=42' });
    const iframe = dockedPreviewRoot().querySelector<HTMLIFrameElement>('iframe')!;
    iframe.contentDocument!.body.innerHTML = '<div id="div__header" style="display:block">Header</div>';
    iframe.dispatchEvent(new Event('load'));
    const header = iframe.contentDocument!.getElementById('div__header')!;
    expect(header.hasAttribute('data-nsp-in-search-preview')).toBe(true);
    expect(iframe.contentDocument!.querySelector('[data-nsp-native-bridge="in-search-preview"]')).not.toBeNull();

    await scope.dispose();

    expect(header.hasAttribute('data-nsp-in-search-preview')).toBe(false);
  });

  it('sizes the iframe immediately on first expand before any manual resize', async () => {
    document.body.innerHTML = `
      <form action="/app/common/search/search.nl?id=42" target="native-preview">
        <button id="submitter" type="button" name="preview" value="Preview">Preview</button>
      </form>
    `;
    const scope = new LifecycleScope();
    await inSearchPreview.onPageLoad?.({
      scope,
      url: 'https://123.app.netsuite.com/app/common/search/search.nl?id=42',
    });
    const container = dockedPreviewRoot().getElementById('nsp-isp-surface')!;
    Object.defineProperty(container, 'offsetHeight', { configurable: true, value: 320 });

    dockedPreviewRoot().getElementById('nsp-isp-expand')?.click();

    expect(dockedPreviewRoot().querySelector<HTMLIFrameElement>('iframe')?.style.height).toBe('281px');
    expect(dockedPreviewRoot().getElementById('nsp-isp-loading')?.style.height).toBe('281px');
    await scope.dispose();
  });
});

describe('Docked Preview first-open alignment', () => {
  it('aligns the native Redwood Saved Search scroller without constraining its height', async () => {
    document.body.innerHTML = `
      <div id="body">
        <form action="/app/common/search/search.nl?id=42" target="native-preview">
          <button id="submitter" type="button" name="preview" value="Preview">Preview</button>
        </form>
        <main id="div__body"><nav class="uir-tab-list-tabs"></nav></main>
      </div>
    `;
    const nativeScroller = document.getElementById('body')!;
    const scrollTo = vi.fn();
    Object.defineProperty(nativeScroller, 'scrollTo', { configurable: true, value: scrollTo });
    Object.defineProperty(nativeScroller, 'scrollTop', { configurable: true, value: 120 });
    nativeScroller.getBoundingClientRect = () => ({
      bottom: 900,
      height: 800,
      left: 0,
      right: 900,
      top: 100,
      width: 900,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    });
    const tabs = document.querySelector<HTMLElement>('.uir-tab-list-tabs')!;
    tabs.getBoundingClientRect = () => ({
      bottom: 310,
      height: 30,
      left: 0,
      right: 900,
      top: 280,
      width: 900,
      x: 0,
      y: 280,
      toJSON: () => ({}),
    });
    const scope = new LifecycleScope();
    await inSearchPreview.onPageLoad?.({
      scope,
      url: 'https://123.app.netsuite.com/app/common/search/search.nl?id=42',
    });

    dockedPreviewRoot().getElementById('nsp-isp-expand')?.click();

    expect(scrollTo).toHaveBeenCalledWith({ top: 300, behavior: 'auto' });
    expect(dockedPreviewRoot().querySelector<HTMLIFrameElement>('iframe')?.style.opacity).toBe('0');
    expect(dockedPreviewRoot().getElementById('nsp-isp-loading')?.style.display).toBe('flex');
    await scope.dispose();
  });
});
