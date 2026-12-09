// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import inSearchPreview from '../src/modules/in-search-preview/module.entry';
import { inSearchPreviewManifest } from '../src/modules/in-search-preview/module.manifest';
import savedSearchSplitView from '../src/modules/saved-search-split-view/module.entry';
import { savedSearchSplitViewManifest } from '../src/modules/saved-search-split-view/module.manifest';

const SEARCH_URL = 'https://123.app.netsuite.com/app/common/search/search.nl?id=42';

function createEmbeddedSavedSearch() {
  document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
  const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
  contentDocument.body.innerHTML = `
    <div class="uir-page-title-buttons"></div>
    <form action="/app/common/search/search.nl?existing=T" target="native-preview">
      <button id="submitter" type="button" name="preview" value="Preview">Preview</button>
    </form>
    <main id="owner"><section id="div__body"></section><span id="after"></span></main>
  `;
  return {
    contentDocument,
    context: {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: SEARCH_URL,
    },
  };
}

describe('Saved Search Preview UI adapters', () => {
  afterEach(async () => {
    await inSearchPreview.onDisable?.({ url: SEARCH_URL });
    await savedSearchSplitView.onDisable?.({ url: SEARCH_URL });
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it('keeps docked preview, overlay ownership and cleanup inside embedded content', async () => {
    const { contentDocument, context } = createEmbeddedSavedSearch();
    const scope = new LifecycleScope();

    await inSearchPreview.onPageLoad?.({ ...context, scope, settings: { previewMode: 'docked' } });

    expect(document.getElementById('nsp-isp-container')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
    expect(contentDocument.getElementById('nsp-isp-container')).toBeTruthy();
    expect(contentDocument.querySelector('[data-nsp-overlay-owner="in-search-preview"]')).toBeTruthy();
    expect(contentDocument.documentElement.getAttribute('data-nsp-saved-search-preview-owner')).toBe('in-search-preview');

    await scope.dispose();
    expect(contentDocument.getElementById('nsp-isp-container')).toBeNull();
    expect(contentDocument.documentElement.hasAttribute('data-nsp-saved-search-preview-owner')).toBe(false);
  });

  it('keeps split controls, shortcut handling and layout restoration inside embedded content', async () => {
    const { contentDocument, context } = createEmbeddedSavedSearch();
    const scope = new LifecycleScope();

    await inSearchPreview.onPageLoad?.({ ...context, scope, settings: { previewMode: 'split' } });
    expect(document.getElementById('nsp-saved-search-split-view-btn')).toBeNull();
    expect(contentDocument.getElementById('nsp-saved-search-split-view-btn')).toBeTruthy();

    document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: 'p', shiftKey: true }));
    expect(contentDocument.getElementById('nsp-saved-search-split-container')).toBeNull();

    const KeyboardEventConstructor = contentDocument.defaultView!.KeyboardEvent;
    contentDocument.dispatchEvent(new KeyboardEventConstructor('keydown', {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      key: 'p',
      shiftKey: true,
    }));
    expect(contentDocument.getElementById('nsp-saved-search-split-container')).toBeTruthy();
    expect(contentDocument.querySelector('#nsp-saved-search-split-container #div__body')).toBeTruthy();

    await scope.dispose();
    expect(contentDocument.getElementById('nsp-saved-search-split-container')).toBeNull();
    expect(contentDocument.querySelector('#owner > #div__body + #after')).toBeTruthy();
    expect(inSearchPreviewManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(savedSearchSplitViewManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(inSearchPreviewManifest.requiredUiCapabilities).toEqual(['content-document']);
    expect(savedSearchSplitViewManifest.requiredUiCapabilities).toEqual(['content-document']);
  });
});
