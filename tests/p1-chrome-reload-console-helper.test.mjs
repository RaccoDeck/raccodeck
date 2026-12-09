import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import {
  buildP1ChromeReloadConsoleHelperSource,
  P1_CHROME_RELOAD_HELPER_GLOBAL,
} from '../tools/p1-chrome-reload-console-helper.mjs';

function createFixture() {
  const window = new Window({
    url: 'https://example.app.netsuite.com/app/common/custom/advancedprint/pdftemplate.nl?id=104',
  });
  const { document } = window;
  const portal = document.createElement('div');
  portal.setAttribute('data-nsp-overlay-portal', '1');
  document.documentElement.append(portal);
  const toolbar = document.createElement('div');
  toolbar.id = 'nsp-advanced-pdf-toolbar';
  portal.append(toolbar);
  const editor = document.createElement('div');
  editor.id = 'pdftemplate-editor';
  editor.style.minHeight = '736px';
  editor.getBoundingClientRect = () => ({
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
  document.body.append(editor);
  const richEditor = document.createElement('div');
  richEditor.className = 'uir-rteditor';
  richEditor.style.minHeight = '695px';
  richEditor.getBoundingClientRect = () => ({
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
  editor.append(richEditor);
  const sidePreview = document.createElement('aside');
  sidePreview.id = 'nsp-advanced-pdf-side-preview';
  document.body.append(sidePreview);
  const divider = document.createElement('div');
  divider.id = 'nsp-advanced-pdf-side-preview-divider';
  document.body.append(divider);
  const placeholder = document.createElement('div');
  placeholder.setAttribute('data-nsp-advanced-pdf-preview-placeholder', '1');
  sidePreview.append(placeholder);
  return window;
}

function installHelper(window) {
  const source = buildP1ChromeReloadConsoleHelperSource();
  const execute = window.Function('globalThis', 'document', 'location', `return ${source};`);
  return execute(window, window.document, window.location);
}

describe('P1 Chrome reload DevTools helper', () => {
  it('captures all four phases in order and exports the validator template', () => {
    const window = createFixture();
    const installed = installHelper(window);
    expect(installed).toMatchObject({
      complete: false,
      nextPhase: 'preReload',
    });
    const helper = window[P1_CHROME_RELOAD_HELPER_GLOBAL];
    expect(helper).toBeDefined();

    helper.capture('preReload');
    window.document.getElementById('nsp-command-center')?.remove();
    helper.capture('postReload');
    const commandCenter = window.document.createElement('div');
    commandCenter.id = 'nsp-command-center';
    window.document.body.append(commandCenter);
    helper.capture('commandCenterOpen');
    commandCenter.remove();
    const finalCapture = helper.capture('afterEscape');

    expect(finalCapture.status).toMatchObject({
      complete: true,
      nextPhase: null,
    });
    const output = helper.exportTemplate();
    expect(output.scenarioId).toBe('chrome-exact-build-and-open-reload');
    expect(output.captures.preReload.signals.commandCenterCount).toBe(0);
    expect(output.captures.commandCenterOpen.signals.commandCenterCount).toBe(1);
    expect(output.captures.afterEscape.geometry.nativeRichTextEditor.inlineMinHeightPx)
      .toBe(695);
    expect(output.operatorObservations.consoleErrorCount).toBeNull();
  });

  it('does not overwrite prior captures when pasted twice', () => {
    const window = createFixture();
    installHelper(window);
    window[P1_CHROME_RELOAD_HELPER_GLOBAL].capture('preReload');

    const status = installHelper(window);

    expect(status.capturedPhases).toEqual(['preReload']);
    expect(status.nextPhase).toBe('postReload');
  });

  it('fails closed on out-of-order or duplicate phases', () => {
    const window = createFixture();
    installHelper(window);
    const helper = window[P1_CHROME_RELOAD_HELPER_GLOBAL];

    expect(() => helper.capture('postReload')).toThrow(/Expected P1 reload phase preReload/);
    helper.capture('preReload');
    expect(() => helper.capture('preReload')).toThrow(/Expected P1 reload phase postReload/);
    expect(() => helper.exportTemplate()).toThrow(/Capture every P1 reload phase/);
  });
});
