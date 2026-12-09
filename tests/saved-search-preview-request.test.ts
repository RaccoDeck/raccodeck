// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  findSavedSearchNativePreviewControl,
  getSavedSearchPreviewUrl,
  submitSavedSearchPreviewForm,
} from '../src/modules/in-search-preview/preview-request';

const CURRENT_URL = 'https://123.app.netsuite.com/app/common/search/search.nl?id=42';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('Saved Search CSP-safe preview request', () => {
  it('finds a modern native Preview button without relying on the legacy submitter id', () => {
    document.body.innerHTML = `
      <form><button type="button" data-action="preview">Preview current draft</button></form>
      <button id="submitter" type="button">Save</button>
    `;
    const form = document.forms.item(0)!;
    expect(findSavedSearchNativePreviewControl(form)).toBe(form.querySelector('button'));
  });

  it('finds a Redwood Preview button identified only by its visible text', () => {
    document.body.innerHTML = `
      <form id="search-form"><button type="button"><span>Preview</span></button></form>
      <button type="button">Save</button>
    `;
    const form = document.getElementById('search-form') as HTMLFormElement;
    expect(findSavedSearchNativePreviewControl(form)).toBe(form.querySelector('button'));
  });

  it('targets the owned frame and delegates the visible draft to native Preview', () => {
    document.body.innerHTML = `
      <form action="/app/common/search/search.nl?existing=T" target="native-preview">
        <input name="criteria" value="Customer">
        <button id="submitter" type="button" name="preview" value="Preview">Preview</button>
      </form>
    `;
    const form = document.forms.item(0)!;
    const nativePreview = document.getElementById('submitter')!;
    const nativeClick = vi.fn();
    nativePreview.addEventListener('click', () => {
      nativeClick();
      expect(form.getAttribute('target')).toBe('nsp-preview-frame');
      expect((form.querySelector('input[name="criteria"]') as HTMLInputElement).value).toBe('Customer');
    });
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit');

    expect(submitSavedSearchPreviewForm(form, 'nsp-preview-frame', CURRENT_URL, nativePreview)).toBe(true);
    expect(nativeClick).toHaveBeenCalledOnce();
    expect(submit).not.toHaveBeenCalled();
    expect(form.getAttribute('target')).toBe('native-preview');
    expect(form.getAttribute('action')).toBe('/app/common/search/search.nl?existing=T');
    expect(form.querySelector('input[type="hidden"]')).toBeNull();
  });

  it('clears only NetSuite’s client-only submitted guard before each iframe Preview', () => {
    document.body.innerHTML = `
      <form action="/app/common/search/search.nl?existing=T">
        <input id="submitted" name="submitted" type="hidden" value="T">
        <button id="submitter" type="button">Preview</button>
      </form>
    `;
    const form = document.forms.item(0)!;
    const nativePreview = document.getElementById('submitter')!;
    const observed = vi.fn(() => expect((document.getElementById('submitted') as HTMLInputElement).value).toBe('F'));
    nativePreview.addEventListener('click', observed);

    expect(submitSavedSearchPreviewForm(form, 'nsp-preview-frame', CURRENT_URL, nativePreview)).toBe(true);
    expect(submitSavedSearchPreviewForm(form, 'nsp-preview-frame', CURRENT_URL, nativePreview)).toBe(true);
    expect(observed).toHaveBeenCalledTimes(2);
  });

  it('supports a Redwood Preview button associated with its form by attribute', () => {
    document.body.innerHTML = `
      <form id="saved-search-form" action="/app/common/search/search.nl?existing=T"><input name="criteria" value="Draft value"></form>
      <button type="button" form="saved-search-form">Preview</button>
    `;
    const form = document.getElementById('saved-search-form') as HTMLFormElement;
    const nativePreview = document.querySelector<HTMLButtonElement>('button')!;
    nativePreview.addEventListener('click', () => {
      expect(form.getAttribute('target')).toBe('nsp-preview-frame');
      expect(form.querySelector<HTMLInputElement>('[name="criteria"]')?.value).toBe('Draft value');
    });

    expect(submitSavedSearchPreviewForm(form, 'nsp-preview-frame', CURRENT_URL, nativePreview)).toBe(true);
  });

  it('targets the form actually owned by Preview when it differs from the draft-listening form', () => {
    document.body.innerHTML = `
      <form id="draft-form" action="/app/common/search/search.nl?existing=T"><input name="criteria" value="Draft value"></form>
      <form id="preview-form" action="/app/common/search/search.nl?existing=T"><input name="command" value="preview"></form>
      <button type="button" form="preview-form">Preview</button>
    `;
    const draftForm = document.getElementById('draft-form') as HTMLFormElement;
    const previewForm = document.getElementById('preview-form') as HTMLFormElement;
    const nativePreview = document.querySelector<HTMLButtonElement>('button')!;
    nativePreview.addEventListener('click', () => {
      expect(previewForm.getAttribute('target')).toBe('nsp-preview-frame');
      expect(draftForm.getAttribute('target')).toBeNull();
    });

    expect(submitSavedSearchPreviewForm(draftForm, 'nsp-preview-frame', CURRENT_URL, nativePreview)).toBe(true);
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'https://evil.example/app/common/search/search.nl?id=42',
  ])('rejects an unsafe page context: %s', (unsafeUrl) => {
    document.body.innerHTML = '<form><button id="submitter" type="button">Preview</button></form>';
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit');

    expect(submitSavedSearchPreviewForm(document.forms.item(0)!, 'nsp-preview-frame', unsafeUrl, document.getElementById('submitter'))).toBe(false);
    expect(submit).not.toHaveBeenCalled();
  });

  it('targets the same-origin Saved Search results route when an id is available', () => {
    expect(getSavedSearchPreviewUrl(CURRENT_URL, CURRENT_URL)).toBe(
      'https://123.app.netsuite.com/app/common/search/searchresults.nl?searchid=42',
    );
    expect(getSavedSearchPreviewUrl('javascript:alert(1)', CURRENT_URL)).toBeUndefined();
  });
});
