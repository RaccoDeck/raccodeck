import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import {
  buildP1BrowserDomCollectorSource,
  collectP1BrowserDomSnapshot,
} from '../tools/p1-browser-dom-evidence.mjs';

function append(document, tagName, attributes = {}, parent = document.body) {
  const element = document.createElement(tagName);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }
  parent.append(element);
  return element;
}

describe('P1 read-only browser DOM evidence', () => {
  it('reports the inert Advanced PDF state without changing the document', () => {
    const window = new Window({ url: 'https://example.app.netsuite.com/app/common/custom/advancedprint/pdftemplate.nl?id=104' });
    const { document } = window;
    const portal = append(document, 'div', { 'data-nsp-overlay-portal': '1' }, document.documentElement);
    append(document, 'div', { id: 'nsp-advanced-pdf-toolbar' }, portal);
    const nativeEditor = append(document, 'div', { id: 'pdftemplate-editor' });
    nativeEditor.style.minHeight = '736px';
    nativeEditor.getBoundingClientRect = () => ({
      bottom: 1000,
      height: 736,
      left: 0,
      right: 600,
      top: 264,
      width: 600,
      x: 0,
      y: 264,
      toJSON: () => ({}),
    });
    const richTextEditor = append(document, 'div', { class: 'uir-rteditor' }, nativeEditor);
    richTextEditor.style.minHeight = '695px';
    richTextEditor.getBoundingClientRect = () => ({
      bottom: 976,
      height: 695,
      left: 0,
      right: 600,
      top: 281,
      width: 600,
      x: 0,
      y: 281,
      toJSON: () => ({}),
    });
    const sidePreview = append(document, 'aside', { id: 'nsp-advanced-pdf-side-preview' });
    append(document, 'div', { id: 'nsp-advanced-pdf-side-preview-divider' });
    append(document, 'div', { 'data-nsp-advanced-pdf-preview-placeholder': '1' }, sidePreview);
    const before = document.documentElement.outerHTML;

    const snapshot = collectP1BrowserDomSnapshot(
      document,
      window.location.href,
      '2026-08-02T12:00:00.000Z',
    );

    expect(snapshot.signals).toMatchObject({
      advancedPdfPlaceholderCount: 1,
      advancedPdfNativeEditorCount: 1,
      advancedPdfNativeRichTextEditorCount: 1,
      advancedPdfSidePreviewCount: 1,
      advancedPdfSidePreviewDividerCount: 1,
      advancedPdfSidePreviewFrameCount: 0,
      advancedPdfToolbarCount: 1,
      directOverlayPortalCount: 1,
      duplicateOwnedNodeCount: 0,
      suspectedStaleHostCount: 0,
    });
    expect(snapshot.geometry).toEqual({
      nativeEditor: {
        bottom: 1000,
        height: 736,
        inlineMinHeightPx: 736,
        top: 264,
      },
      nativeRichTextEditor: {
        bottom: 976,
        height: 695,
        inlineMinHeightPx: 695,
        top: 281,
      },
      viewportHeight: window.innerHeight,
    });
    expect(snapshot.readOnlyLimits.nativePreviewSubmissionCount)
      .toBe('operator-observation-required');
    expect(document.documentElement.outerHTML).toBe(before);
  });

  it('reports duplicate hosts and direct portals conservatively', () => {
    const window = new Window();
    const { document } = window;
    const firstPortal = append(document, 'div', { 'data-nsp-overlay-portal': '1' }, document.documentElement);
    append(document, 'div', { 'data-nsp-overlay-portal': '1' }, document.documentElement);
    append(document, 'div', { id: 'nsp-command-center' }, firstPortal);
    append(document, 'div', { id: 'nsp-command-center' });

    const snapshot = collectP1BrowserDomSnapshot(document, window.location.href);

    expect(snapshot.signals.commandCenterCount).toBe(2);
    expect(snapshot.signals.commandCenterInsidePortalCount).toBe(1);
    expect(snapshot.signals.directOverlayPortalCount).toBe(2);
    expect(snapshot.signals.duplicateOwnedNodeCount).toBe(1);
    expect(snapshot.signals.suspectedStaleHostCount).toBe(2);
  });

  it('prints a self-contained read-only expression with explicit limits', () => {
    const source = buildP1BrowserDomCollectorSource();

    expect(source).toContain("nativePreviewSubmissionCount: 'operator-observation-required'");
    expect(source).toContain('document.querySelectorAll');
    expect(source).toContain('nativeRichTextEditor: roundedRect');
    expect(source).not.toMatch(/\.append\(|\.remove\(|setAttribute\(|dispatchEvent\(|localStorage|sessionStorage|fetch\(/);

    const window = new Window({ url: 'https://example.app.netsuite.com/' });
    const execute = window.Function('document', 'location', `return ${source};`);
    const snapshot = execute(window.document, window.location);
    expect(snapshot.schemaVersion).toBe(1);
    expect(snapshot.href).toBe(window.location.href);
  });
});
