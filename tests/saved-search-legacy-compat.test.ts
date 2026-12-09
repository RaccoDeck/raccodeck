// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import legacySplitView from '../src/modules/saved-search-split-view/legacy-compat-entry';

const SEARCH_URL = 'https://123.app.netsuite.com/app/common/search/search.nl?id=42';

function renderPage(): void {
  document.body.innerHTML = `
    <div class="uir-page-title-buttons"></div>
    <form><button id="submitter" name="preview" value="Preview"></button></form>
    <main><section id="div__body"></section></main>
  `;
}

describe('Saved Search legacy compatibility window', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-nsp-saved-search-preview-owner');
    renderPage();
  });

  it('does not mount duplicate legacy controls when the canonical owner is active', async () => {
    document.documentElement.setAttribute('data-nsp-saved-search-preview-owner', 'in-search-preview');
    const scope = new LifecycleScope();
    await legacySplitView.onPageLoad?.({ scope, url: SEARCH_URL });
    expect(document.getElementById('nsp-saved-search-split-view-btn')).toBeNull();
    expect(document.getElementById('nsp-saved-search-live-preview-btn')).toBeNull();
    await scope.dispose();
  });

  it('retains the complete legacy Split Preview while the canonical owner is off', async () => {
    const scope = new LifecycleScope();
    await legacySplitView.onPageLoad?.({ scope, url: SEARCH_URL });
    expect(document.getElementById('nsp-saved-search-split-view-btn')).toBeTruthy();
    expect(document.getElementById('nsp-saved-search-live-preview-btn')).toBeTruthy();
    await scope.dispose();
    expect(document.getElementById('nsp-saved-search-split-view-btn')).toBeNull();
  });
});
