// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Window as HappyDomWindow } from 'happy-dom';
import {
  createFileCabinetViewPublisher,
  getFileCabinetSiblingHost,
  readFileCabinetView,
  subscribeFileCabinetView,
} from '../src/core/netsuite/file-cabinet-view-session';

const ROOT_URL = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl';

beforeEach(() => {
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(ROOT_URL);
});

describe('File Cabinet view session', () => {
  it('publishes current folder revisions and removes only the owning publisher', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeFileCabinetView(document, listener);
    const publisher = createFileCabinetViewPublisher(document, ROOT_URL, '1');
    const first = readFileCabinetView(document, ROOT_URL);
    publisher.update(`${ROOT_URL}?folder=2`, '2');
    const second = readFileCabinetView(document, ROOT_URL);

    expect(first.folderId).toBe('1');
    expect(second.folderId).toBe('2');
    expect(second.revision).toBeGreaterThan(first.revision);
    publisher.dispose();
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(`${ROOT_URL}?folder=3`);
    expect(readFileCabinetView(document, `${ROOT_URL}?folder=3`).folderId).toBe('3');
    unsubscribe();
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it('keeps unknown folder identity unavailable instead of treating it as root', () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(`${ROOT_URL}?folder=not-a-folder`);
    const snapshot = readFileCabinetView(document, `${ROOT_URL}?folder=not-a-folder`);
    expect(snapshot.folderId).toBeUndefined();
    expect(snapshot.unavailableReason).toContain('folder');
  });

  it('provides a sibling host outside a native branch that Explorer may hide', () => {
    document.body.innerHTML = '<div id="div__body"><div id="owned"></div></div>';
    const host = getFileCabinetSiblingHost(document);
    host.append(document.getElementById('owned')!);
    document.getElementById('div__body')!.style.display = 'none';
    expect(host.parentElement).toBe(document.body);
    expect(host.contains(document.getElementById('owned'))).toBe(true);
  });

  it('uses the observable native URL and keeps an invalid publisher URL unavailable', () => {
    const pageWindow = new HappyDomWindow({ url: `${ROOT_URL}?folder=42` });
    const pageDocument = pageWindow.document as unknown as Document;
    expect(readFileCabinetView(pageDocument, `${ROOT_URL}?folder=7`).folderId).toBe('42');
    pageWindow.happyDOM.setURL(`${ROOT_URL}?folder=43`);
    expect(readFileCabinetView(pageDocument, `${ROOT_URL}?folder=7`).folderId).toBe('43');
    const publisher = createFileCabinetViewPublisher(pageDocument, 'https://example.com/bad', '43');
    const invalid = readFileCabinetView(pageDocument, ROOT_URL);
    expect(invalid.folderId).toBeUndefined();
    expect(invalid.unavailableReason).toContain('unavailable');
    publisher.dispose();
  });

  it('refuses an observable non-NetSuite or insecure URL instead of reusing a stale valid URL', () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('https://example.org/app/common/media/mediaitemfolders.nl?folder=42');
    const external = readFileCabinetView(document, `${ROOT_URL}?folder=42`);
    expect(external.folderId).toBeUndefined();
    expect(external.unavailableReason).toContain('unavailable');
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('http://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42');
    const insecure = readFileCabinetView(document, `${ROOT_URL}?folder=42`);
    expect(insecure.folderId).toBeUndefined();
    expect(insecure.unavailableReason).toContain('unavailable');
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('about:blank');
    const unobservable = readFileCabinetView(document, `${ROOT_URL}?folder=42`);
    expect(unobservable.folderId).toBeUndefined();
    expect(unobservable.unavailableReason).toContain('not observable');
  });

  it('inserts sibling host after div__header to avoid rendering above the NetSuite top bar', () => {
    document.body.innerHTML = `
      <div id="div__header">Top Nav</div>
      <div id="div__body">Main Content</div>
    `;
    const host = getFileCabinetSiblingHost(document);
    expect(host.parentElement).toBe(document.body);
    expect(document.getElementById('div__header')!.nextElementSibling).toBe(host);
  });

  it('extracts folder ID from DOM when the URL query parameter is absent', () => {
    document.body.innerHTML = `
      <div class="uir-page-title">File Cabinet</div>
      <input id="addfile" type="button" value="Add File" onclick="window.location='/app/common/media/mediaitem.nl?folder=9999'">
    `;
    const snapshot = readFileCabinetView(document, ROOT_URL);
    expect(snapshot.folderId).toBe('9999');
  });

  it('anchors below page title inside NetSuite Classic body container', () => {
    document.body.innerHTML = `
      <div id="ns_header">Logo and Global Search</div>
      <div id="body" class="ns-child-component">
        <div class="uir-page-title uir-page-title-list">
          <h1 class="uir-list-name">Folder Contents</h1>
        </div>
        <form name="footer_actions_form" class="uir-mediaitems-footer">
          <table class="uir-list-top-button-bar"><tbody><tr><td>Add File</td></tr></tbody></table>
        </form>
        <form name="body_actions" class="uir-mediaitems-body">
          <table id="div__body" class="uir-list-body"><tbody><tr><td>Files</td></tr></tbody></table>
        </form>
      </div>
    `;
    const host = getFileCabinetSiblingHost(document);
    const pageTitle = document.querySelector('.uir-page-title')!;
    const footerForm = document.querySelector('form[name="footer_actions_form"]')!;
    expect(pageTitle.nextElementSibling).toBe(host);
    expect(host.nextElementSibling).toBe(footerForm);
    expect(host.parentElement).toBe(document.getElementById('body'));
  });
});
