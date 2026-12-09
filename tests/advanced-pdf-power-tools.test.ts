// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Window as HappyDomWindow } from 'happy-dom';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { advancedPdfEditorContentHash } from '../src/core/page-bridge/advanced-pdf-editor';
import {
  NETSUITE_MENU_SAFE_Z_INDEX_MAX,
  Z_INDEX,
} from '../src/core/ui-kit/z-index';

const localStorage = vi.hoisted(() => ({
  get: vi.fn(async () => ({})),
  set: vi.fn(async () => undefined),
}));
const auditMocks = vi.hoisted(() => {
  const begin = vi.fn(async (input: any) => ({
    ...input,
    account: '3050000',
    environment: 'test-drive',
    id: 'advanced-pdf-intent',
    profile: 'production',
    resultPreview: input.result,
    schemaVersion: 2,
    status: 'intent-recorded',
    targetLabel: input.target,
    timestamp: '2026-07-31T12:00:00.000Z',
  }));
  const authorize = vi.fn(async (intent: any, authorization: any) => ({
    ...intent,
    resultPreview: authorization?.result ?? intent.resultPreview,
    status: 'delegation-authorized',
  }));
  const complete = vi.fn(async (intent: any, outcome: any) => ({
    ...intent,
    resultPreview: outcome.result,
    status: outcome.status,
  }));
  return { authorize, begin, complete };
});
const bridgeMocks = vi.hoisted(() => ({
  read: vi.fn(),
  write: vi.fn(),
}));

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '' }, storage: { local: localStorage } } }));
vi.mock('../src/core/storage/write-power-mode', () => ({
  authorizeHighRiskDelegation: auditMocks.authorize,
  beginHighRiskAction: auditMocks.begin,
  completeHighRiskAction: auditMocks.complete,
}));
vi.mock('../src/core/page-bridge/page-bridge', () => ({
  readAdvancedPdfEditorSnapshots: bridgeMocks.read,
}));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({
  runAdvancedPdfWriteOperation: bridgeMocks.write,
}));

import {
  ADVANCED_PDF_PREVIEW_BOOTSTRAP_DOCUMENT,
  ADVANCED_PDF_PREVIEW_SANDBOX,
  ADVANCED_PDF_SIDE_PREVIEW_TIMEOUT_MS,
  advancedPdfEditors,
  advancedPdfVersionUrl,
  cleanupAdvancedPdfRaccoDeck,
  findNativeSaveEditControl,
  findSameOriginPreviewUrl,
  findVisibleNativeControl,
  getAdvancedPdfSuggestions,
  insertAdvancedPdfSuggestion,
  installAdvancedPdfRaccoDeck,
  resolveAdvancedPdfRuntimeSettings,
  isAdvancedPdfEditor,
  readAdvancedPdfVersion,
} from '../src/modules/advanced-pdf-template-documenter/advanced-pdf-power-tools';

import legacyAdvancedPdf from '../src/modules/advanced-pdf-editor-enhancements/lifecycle-entry';
const url = 'https://td3050000.app.netsuite.com/app/common/custom/advancedprint/pdftemplate.nl?id=104';

function fixture(extra = ''): void {
  document.body.innerHTML = `<h1>Advanced PDF/HTML Template</h1><textarea id="source"><pdf><body><#list record.item as item>${'${record.tranid}'}</#list></body></pdf></textarea><button>Preview</button><button>Save</button><select aria-label="Template versions"><option value="v1">Version 1</option><option value="v2">Version 2</option></select>${extra}`;
}


function nativeFixture(): {
  action: HTMLInputElement;
  editor: HTMLTextAreaElement;
  form: HTMLFormElement;
  requestSubmit: ReturnType<typeof vi.fn>;
  submit: ReturnType<typeof vi.fn>;
} {
  document.body.innerHTML = `
    <div id="pdfeditor-top"></div>
    <div id="pdftemplate-desktop" style="display:flex">
      <div id="pdftemplate-editor" style="display:block;width:100%">
        <textarea id="source"><pdf>${'${record.id}'}</pdf></textarea>
      </div>
    </div>
    <form id="pdftemplate-form" action="/app/common/custom/advancedprint/pdftemplate.nl?id=104" target="native">
      <input id="pdftemplate-action" value="EDIT">
    </form>
    <button id="preview-btn">Preview</button><button type="button" form="pdftemplate-form">Save</button>
    <span id="spn_multibutton_pdfsubmit"></span><span id="pdftemplate-version-number">3</span>`;
  const form = document.querySelector<HTMLFormElement>('#pdftemplate-form')!;
  const requestSubmit = vi.fn(); Object.defineProperty(form, 'requestSubmit', { configurable: true, value: requestSubmit });
  const submit = vi.fn(); Object.defineProperty(form, 'submit', { configurable: true, value: submit });
  return { action: document.querySelector<HTMLInputElement>('#pdftemplate-action')!, editor: document.querySelector<HTMLTextAreaElement>('#source')!, form, requestSubmit, submit };
}

function completeSidePreviewLoad(frame: HTMLIFrameElement): void {
  delete frame.dataset.nspAwaitingInitialLoad;
  frame.dispatchEvent(new Event('load'));
}

function sidePreviewToggle(): HTMLInputElement {
  return Array.from(document.querySelectorAll<HTMLLabelElement>(
    '#nsp-advanced-pdf-toolbar label',
  ))
    .find((label) => label.textContent?.includes('Side Preview'))!
    .querySelector<HTMLInputElement>('input')!;
}

function clickToolbarPreview(): void {
  Array.from(document.querySelectorAll<HTMLButtonElement>(
    '#nsp-advanced-pdf-toolbar button',
  ))
    .find((button) => button.textContent === 'Preview')!
    .click();
}

function startSidePreviewSubmission(): HTMLIFrameElement {
  const toggle = sidePreviewToggle();
  if (!toggle.checked) toggle.click();
  clickToolbarPreview();
  const frame = document.querySelector<HTMLIFrameElement>(
    '#nsp-advanced-pdf-side-preview-frame',
  )!;
  frame.dispatchEvent(new Event('load'));
  return frame;
}
describe('Advanced PDF RaccoDeck', () => {
  beforeEach(() => {
    cleanupAdvancedPdfRaccoDeck();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    vi.spyOn(HTMLIFrameElement.prototype, 'src', 'set').mockImplementation(
      () => undefined,
    );
    localStorage.get.mockReset();
    localStorage.set.mockReset();
    auditMocks.authorize.mockClear();
    auditMocks.begin.mockClear();
    auditMocks.complete.mockClear();
    bridgeMocks.read.mockReset();
    bridgeMocks.write.mockReset();
    localStorage.get.mockResolvedValue({});
    localStorage.set.mockResolvedValue(undefined);
    bridgeMocks.read.mockResolvedValue({
      data: { snapshots: [], templateId: '104' },
      ok: true,
    });
    bridgeMocks.write.mockImplementation(async (operation: any) => ({
      data: operation.kind === 'advancedPdfEditorInsert'
        ? {
            adapter: operation.editorKey.split(':')[0],
            afterHash: 'b'.repeat(16),
            beforeHash: operation.currentHash,
            editorInstanceId: operation.editorInstanceId,
            editorKey: operation.editorKey,
            insertedHash: 'c'.repeat(16),
            insertedLength: 1,
            kind: operation.kind,
            outcome: 'verified',
            templateId: operation.templateId,
          }
        : {
            controlFingerprint: operation.controlFingerprint,
            delegated: true,
            kind: operation.kind,
            templateId: operation.templateId,
          },
      ok: true,
    }));
  });

  it('detects only visible Advanced PDF editors and cleans up idempotently', () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div hidden><textarea><pdf/></textarea></div>';
    expect(advancedPdfEditors(document)).toEqual([]);
    expect(isAdvancedPdfEditor(document, url)).toBe(false);
    fixture();
    expect(installAdvancedPdfRaccoDeck(document, url)).toBe(true);
    expect(installAdvancedPdfRaccoDeck(document, url)).toBe(true);
    expect(document.querySelectorAll('#nsp-advanced-pdf-toolbar')).toHaveLength(1);
    cleanupAdvancedPdfRaccoDeck();
    expect(document.querySelector('#nsp-advanced-pdf-toolbar, #nsp-advanced-pdf-preview, #nsp-advanced-pdf-suggestions')).toBeNull();
  });

  it('supports Redwood and Refreshed editor fixtures and removes autocomplete listeners on cleanup', () => {
    document.body.innerHTML = '<main data-ui="redwood"><h1>Advanced PDF/HTML Template</h1><textarea name="templateSource"><pdf>${record.id}</pdf></textarea></main>';
    const redwoodEditor = document.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(installAdvancedPdfRaccoDeck(document, url)).toBe(true);
    cleanupAdvancedPdfRaccoDeck();
    redwoodEditor.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: ' ' }));
    expect(document.getElementById('nsp-advanced-pdf-suggestions')).toBeNull();

    document.body.innerHTML = '<section data-ui="refreshed"><h2>PDF Template</h2><div class="template-editor"><textarea id="source"><#if record.id??>${record.id}</#if></textarea></div></section>';
    expect(isAdvancedPdfEditor(document, 'https://td3050000.app.netsuite.com/app/common/custom/advancedprint/pdftemplate.nl?id=105')).toBe(true);
    expect(installAdvancedPdfRaccoDeck(document, url)).toBe(true);
    expect(document.querySelector('#nsp-advanced-pdf-toolbar')).not.toBeNull();
  });
  it('exposes only the visible current version as read-only without hidden lookups', () => {
    document.body.innerHTML = '<h1>Advanced PDF/HTML Template</h1><span id="pdftemplate-version-number">3</span><textarea><pdf>${record.id}</pdf></textarea><button>Preview</button><button>Save</button>';
    expect(readAdvancedPdfVersion(document)).toBe(3);
    expect(advancedPdfVersionUrl(url, 2, 3)).toBe('https://td3050000.app.netsuite.com/app/common/custom/advancedprint/pdftemplate.nl?id=104&version=2');
    expect(advancedPdfVersionUrl(`${url}&version=2`, 3, 3)).toBe(url);
    expect(advancedPdfVersionUrl(url, 0, 3)).toBeUndefined();
    installAdvancedPdfRaccoDeck(document, url);
    const picker = document.querySelector<HTMLSelectElement>('#nsp-advanced-pdf-toolbar select')!;
    expect(Array.from(picker.options).map((option) => option.value)).toEqual(['3']);
    expect(picker.disabled).toBe(true);
    expect(picker.dataset.nspReadOnly).toBe('current-version');
  });
  it('delegates preview natively and only embeds same-origin URLs', () => {
    fixture('<a href="https://outside.example/preview">Preview link</a>');
    const native = vi.fn(); document.querySelector<HTMLButtonElement>('button')!.addEventListener('click', native);
    installAdvancedPdfRaccoDeck(document, url);
    Array.from(document.querySelectorAll<HTMLButtonElement>('section button')).find((button) => button.textContent === 'Preview')!.click();
    expect(native).toHaveBeenCalledOnce(); expect(document.querySelector('iframe')).toBeNull(); expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent).toContain('Native Preview opened');
    expect(findSameOriginPreviewUrl(document, 'https://td3050000.app.netsuite.com')).toBeUndefined();
  });

  it('does not claim native Preview when no visible native Preview control exists', () => {
    document.body.innerHTML = '<h1>Advanced PDF/HTML Template</h1><textarea><pdf>${record.id}</pdf></textarea><button>Save</button>';
    installAdvancedPdfRaccoDeck(document, url);

    Array.from(document.querySelectorAll<HTMLButtonElement>('section button')).find((button) => button.textContent === 'Preview')!.click();

    expect(document.querySelector('iframe')).toBeNull();
    expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent).toContain('does not expose a visible Preview control');
  });

  it('uses the owned native form preview when Classic exposes no separate Preview control', () => {
    const { action, form, requestSubmit } = nativeFixture();
    document.getElementById('preview-btn')?.remove();
    installAdvancedPdfRaccoDeck(document, url);

    Array.from(document.querySelectorAll<HTMLButtonElement>('section button')).find((button) => button.textContent === 'Preview')!.click();
    document.querySelector<HTMLIFrameElement>('#nsp-advanced-pdf-side-preview-frame')!
      .dispatchEvent(new Event('load'));

    expect(requestSubmit).toHaveBeenCalledOnce();
    expect(action.value).toBe('EDIT');
    expect(form.target).toBe('native');
    expect(document.querySelector<HTMLElement>('#nsp-advanced-pdf-side-preview')?.style.display).toBe('inline-block');
  });
  it('falls back to the native Preview flow when the side-by-side iframe errors', () => {
    fixture('<a href="/app/site/preview.nl?id=1">Preview link</a>');
    vi.spyOn(HTMLIFrameElement.prototype, 'src', 'set').mockImplementation(() => undefined);
    const native = vi.fn();
    document.querySelector<HTMLButtonElement>('button')!.addEventListener('click', native);
    installAdvancedPdfRaccoDeck(document, url);

    Array.from(document.querySelectorAll<HTMLButtonElement>('section button')).find((button) => button.textContent === 'Preview')!.click();
    const frame = document.querySelector<HTMLIFrameElement>('#nsp-advanced-pdf-preview iframe')!;
    frame.dispatchEvent(new Event('error'));

    expect(native).toHaveBeenCalledOnce();
    expect(document.querySelector('#nsp-advanced-pdf-preview')).toBeNull();
    expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent).toContain('cannot be displayed side by side');
  });
  it('never treats a RaccoDeck Workbench action as a native control', () => {
    document.body.innerHTML = '<h1>Advanced PDF/HTML Template</h1><textarea><pdf></pdf></textarea><div id="nsp-command-center"><button>Preview</button><button>Save</button></div>';

    expect(findVisibleNativeControl('preview', document)).toBeUndefined();
    expect(findVisibleNativeControl('save', document)).toBeUndefined();
  });
  it('delegates the unique exact Save & Edit action from a collapsed native split menu', async () => {
    document.body.innerHTML = `
      <h1>Advanced PDF/HTML Template</h1>
      <textarea><pdf>${'${record.id}'}</pdf></textarea>
      <button>Save</button>
      <div hidden>
        <a id="native-save-edit" href="javascript:NLMultiButton_doAction('multibutton_pdfsubmit', 'submitedit');return false;">Save &amp; Edit</a>
      </div>`;
    const native = vi.fn((event: Event) => event.preventDefault());
    document.getElementById('native-save-edit')!.addEventListener('click', native);

    expect(findVisibleNativeControl('save-edit', document)).toBeUndefined();
    expect(findNativeSaveEditControl(document)?.id).toBe('native-save-edit');
    installAdvancedPdfRaccoDeck(document, url);
    const powerToysSaveEdit = Array.from(
      document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-toolbar button'),
    ).find((button) => button.textContent === 'Save & Edit')!;
    expect(powerToysSaveEdit.hidden).toBe(false);
    powerToysSaveEdit.click();

    await vi.waitFor(() => expect(native).toHaveBeenCalledOnce());
    expect(bridgeMocks.write).not.toHaveBeenCalled();
  });

  it('exposes Save & Edit when NetSuite adds its native split-button after mount', async () => {
    document.body.innerHTML = '<h1>Advanced PDF/HTML Template</h1><textarea><pdf>&#36;{record.id}</pdf></textarea><button>Save</button>';
    installAdvancedPdfRaccoDeck(document, url);
    const powerToysSaveEdit = Array.from(
      document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-toolbar button'),
    ).find((button) => button.textContent === 'Save & Edit')!;
    expect(powerToysSaveEdit.hidden).toBe(true);

    const nativeSplitButton = document.createElement('div');
    nativeSplitButton.id = 'spn_multibutton_pdfsubmit';
    nativeSplitButton.className = 'uir-multibutton';
    nativeSplitButton.innerHTML = `
      <button id="btn_multibutton_pdfsubmit" class="uir-multibutton-button uir-multibutton-button--primary"
        onclick="getNLMultiButtonByName('multibutton_pdfsubmit').onMainButtonClick(this);return false;">Save</button>
      <div id="child_multibutton_pdfsubmit" class="uir-multibutton-arrow uir-multibutton-arrow--primary"
        onclick="getNLMultiButtonByName('multibutton_pdfsubmit').onDropDownClick(this, event);"></div>
    `;
    document.body.append(nativeSplitButton);

    await vi.waitFor(() => expect(powerToysSaveEdit.hidden).toBe(false));
    powerToysSaveEdit.click();
    await vi.waitFor(() => expect(bridgeMocks.write).toHaveBeenCalledOnce());
  });

  it('rejects ambiguous, altered and RaccoDeck-owned collapsed Save & Edit actions', () => {
    const exactHref = "javascript:NLMultiButton_doAction('multibutton_pdfsubmit', 'submitedit');return false;";
    document.body.innerHTML = `
      <div hidden><a href="${exactHref}">Save &amp; Edit</a></div>
      <div hidden><a href="${exactHref}">Save &amp; Edit</a></div>`;
    expect(findNativeSaveEditControl(document)).toBeUndefined();

    document.body.innerHTML = `
      <div hidden><a href="javascript:NLMultiButton_doAction('other_button', 'submitedit');return false;">Save &amp; Edit</a></div>
      <div id="nsp-command-center" hidden><a href="${exactHref}">Save &amp; Edit</a></div>`;
    expect(findNativeSaveEditControl(document)).toBeUndefined();
  });

  it('delegates an exact visible native Preview link', () => {
    document.body.innerHTML = '<h1>Advanced PDF/HTML Template</h1><textarea><pdf>${record.id}</pdf></textarea><a href="/app/site/native-action.nl?id=1">Preview</a><a href="/app/site/save.nl?id=1">Save</a>';
    const native = vi.fn();
    document.querySelector<HTMLAnchorElement>('a[href*="native-action"]')!.addEventListener('click', native);

    expect(findVisibleNativeControl('preview', document)?.tagName).toBe('A');
    installAdvancedPdfRaccoDeck(document, url);
    Array.from(document.querySelectorAll<HTMLButtonElement>('section button')).find((button) => button.textContent === 'Preview')!.click();

    expect(native).toHaveBeenCalledOnce();
  });
  it('accepts an exposed same-origin preview URL for the side-by-side panel', () => {
    fixture('<a href="/app/site/preview.nl?id=1">Preview link</a>');
    expect(findSameOriginPreviewUrl(document, 'https://td3050000.app.netsuite.com')).toBe('https://td3050000.app.netsuite.com/app/site/preview.nl?id=1');
  });

  it('ignores hidden same-origin preview URLs', () => {
    fixture('<a hidden href="/app/site/preview.nl?id=hidden">Hidden preview</a><a href="https://outside.example/preview">External preview</a>');

    expect(findSameOriginPreviewUrl(document, 'https://td3050000.app.netsuite.com')).toBeUndefined();
  });
  it('uses a later same-origin preview URL when an earlier visible candidate is external', () => {
    fixture('<a href="https://outside.example/preview">External preview</a><a href="/app/site/preview.nl?id=2">Native preview</a>');

    expect(findSameOriginPreviewUrl(document, 'https://td3050000.app.netsuite.com')).toBe('https://td3050000.app.netsuite.com/app/site/preview.nl?id=2');
  });

  it('sandboxes both preview iframe contracts in an opaque origin for hostile markup corpus', () => {
    vi.spyOn(HTMLIFrameElement.prototype, 'src', 'set').mockImplementation(
      () => undefined,
    );
    const payloads = [
      '<script>top.__nspOwned=true</script>',
      '<img src=x onerror="top.__nspOwned=true">',
      '<svg onload="top.__nspOwned=true"></svg>',
      '<form><button formaction="javascript:top.__nspOwned=true">go</button></form>',
    ];
    for (const payload of payloads) {
      fixture(`<a data-preview-url="/app/site/preview.nl?payload=${encodeURIComponent(payload)}">Preview link</a>`);
      installAdvancedPdfRaccoDeck(document, url);
      Array.from(document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-toolbar button'))
        .find((candidate) => candidate.textContent === 'Preview')!
        .click();
      const frame = document.querySelector<HTMLIFrameElement>('#nsp-advanced-pdf-preview iframe')!;
      expect(frame.getAttribute('sandbox')).toBe(ADVANCED_PDF_PREVIEW_SANDBOX);
      expect(frame.sandbox.contains('allow-scripts')).toBe(true);
      expect(frame.sandbox.contains('allow-downloads')).toBe(true);
      expect(frame.sandbox.contains('allow-same-origin')).toBe(false);
      expect(frame.sandbox.contains('allow-forms')).toBe(false);
      expect(frame.sandbox.contains('allow-popups')).toBe(false);
      expect(frame.sandbox.contains('allow-top-navigation')).toBe(false);
      cleanupAdvancedPdfRaccoDeck();
    }

    nativeFixture();
    installAdvancedPdfRaccoDeck(document, url);
    expect(document.querySelector('#nsp-advanced-pdf-side-preview-frame')).toBeNull();
    sidePreviewToggle().click();
    expect(document.querySelector('#nsp-advanced-pdf-side-preview-frame')).toBeNull();
    clickToolbarPreview();
    const sideFrame = document.querySelector<HTMLIFrameElement>(
      '#nsp-advanced-pdf-side-preview-frame',
    )!;
    expect(sideFrame.getAttribute('srcdoc')).toBe(ADVANCED_PDF_PREVIEW_BOOTSTRAP_DOCUMENT);
    expect(sideFrame.getAttribute('src')).toBeNull();
    expect(sideFrame.getAttribute('sandbox')).toBe(ADVANCED_PDF_PREVIEW_SANDBOX);
    expect(sideFrame.sandbox.contains('allow-scripts')).toBe(true);
    expect(sideFrame.sandbox.contains('allow-downloads')).toBe(true);
    expect(sideFrame.sandbox.contains('allow-same-origin')).toBe(false);
    expect(sideFrame.sandbox.contains('allow-forms')).toBe(false);
    expect(sideFrame.sandbox.contains('allow-popups')).toBe(false);
    expect(sideFrame.sandbox.contains('allow-top-navigation')).toBe(false);
  });

  it('keeps lifecycle reload recovery inert until an explicit native preview request', async () => {
    const { form, requestSubmit, submit } = nativeFixture();
    const createElement = vi.spyOn(document, 'createElement');
    const firstScope = new LifecycleScope();
    installAdvancedPdfRaccoDeck(document, url, {
      scope: firstScope,
      settings: {
        livePreviewByDefault: true,
        sidePreviewByDefault: true,
      },
    });

    const sidePreview = document.querySelector<HTMLElement>(
      '#nsp-advanced-pdf-side-preview',
    )!;
    expect(sidePreview.style.display).toBe('inline-block');
    expect(
      sidePreview.querySelector('[data-nsp-advanced-pdf-preview-placeholder="1"]'),
    ).not.toBeNull();
    expect(document.querySelector('#nsp-advanced-pdf-side-preview-frame')).toBeNull();
    expect(requestSubmit).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(createElement.mock.calls.some(([tagName]) => tagName === 'iframe')).toBe(false);

    await firstScope.dispose();
    expect(document.querySelector('#nsp-advanced-pdf-toolbar')).toBeNull();

    createElement.mockClear();
    requestSubmit.mockClear();
    submit.mockClear();
    Object.defineProperty(form, 'requestSubmit', { configurable: true, value: undefined });
    const secondScope = new LifecycleScope();
    installAdvancedPdfRaccoDeck(document, url, {
      scope: secondScope,
      settings: {
        livePreviewByDefault: true,
        sidePreviewByDefault: true,
      },
    });

    expect(document.querySelector('#nsp-advanced-pdf-side-preview-frame')).toBeNull();
    expect(requestSubmit).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(createElement.mock.calls.some(([tagName]) => tagName === 'iframe')).toBe(false);

    Array.from(document.querySelectorAll<HTMLButtonElement>(
      '#nsp-advanced-pdf-toolbar button',
    ))
      .find((button) => button.textContent === 'Preview')!
      .click();

    expect(createElement.mock.calls.filter(([tagName]) => tagName === 'iframe')).toHaveLength(1);
    const frame = document.querySelector<HTMLIFrameElement>(
      '#nsp-advanced-pdf-side-preview-frame',
    )!;
    expect(frame.getAttribute('srcdoc')).toBe(ADVANCED_PDF_PREVIEW_BOOTSTRAP_DOCUMENT);
    expect(frame.getAttribute('src')).toBeNull();
    frame.dispatchEvent(new Event('load'));
    expect(submit).toHaveBeenCalledOnce();
    expect(frame.getAttribute('sandbox')).toBe(ADVANCED_PDF_PREVIEW_SANDBOX);
    expect(frame.sandbox.contains('allow-scripts')).toBe(true);
    expect(frame.sandbox.contains('allow-downloads')).toBe(true);
    expect(frame.sandbox.contains('allow-same-origin')).toBe(false);
    await secondScope.dispose();
  });
  it('delegates Save immediately without a per-operation confirmation', async () => {
    fixture(); const native = vi.fn(); const audit = vi.fn(); const events: string[] = [];
    const source = document.querySelector<HTMLTextAreaElement>('#source')!;
    auditMocks.begin.mockImplementationOnce(async (input: any) => {
      events.push('begin');
      return { ...input, id: 'ordered-intent', status: 'intent-recorded' } as any;
    });
    auditMocks.authorize.mockImplementationOnce(async (intent: any) => {
      events.push('authorize');
      return { ...intent, status: 'delegation-authorized' };
    });
    auditMocks.complete.mockImplementationOnce(async (intent: any, outcome: any) => {
      events.push('complete');
      return { ...intent, status: outcome.status };
    });
    document.querySelectorAll<HTMLButtonElement>('button')[1].addEventListener('click', () => {
      events.push('click');
      native();
    });
    window.addEventListener('nsp:advanced-pdf-save-intent', (event) => {
      events.push('event');
      audit(event);
    }, { once: true });
    const confirm = vi.fn(); Object.defineProperty(window, 'confirm', { configurable: true, value: confirm }); installAdvancedPdfRaccoDeck(document, url);
    const initialLength = source.value.length; source.value += '\n<!-- local change -->';
    const save = Array.from(document.querySelectorAll<HTMLButtonElement>('section button')).find((button) => button.textContent === 'Save')!; save.click(); await new Promise((resolve) => window.setTimeout(resolve, 0));
    expect(confirm).not.toHaveBeenCalled(); expect(localStorage.set).not.toHaveBeenCalled(); expect(native).toHaveBeenCalledOnce(); expect(audit).toHaveBeenCalledOnce();
    expect(auditMocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      actionId: 'save-template',
      featureId: 'advanced-pdf-template-documenter',
      operation: 'advancedPdfSave',
      targetUrl: url,
    }));
    expect(auditMocks.begin.mock.calls[0][0].safeguards).toMatchObject({
      backup: { hash: 'not-applicable', state: 'not-created' },
      dryRun: false,
      payload: { marker: 'advanced-pdf-template:104' },
    });
    expect(auditMocks.authorize).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'intent-recorded' }),
      expect.objectContaining({ result: expect.stringContaining('authorized') }),
    );
    expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'delegation-authorized' }),
      expect.objectContaining({ status: 'delegated-unobservable' }),
    );
    expect(events).toEqual(['begin', 'authorize', 'click', 'complete', 'event']);
    expect((audit.mock.calls[0][0] as CustomEvent).detail).toMatchObject({ changed: true, characterCount: source.value.length, initialCharacterCount: initialLength, mode: 'save' });
    expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent).not.toContain('Confirm');
  });

  it('does not delegate native Save when durable intent storage is unavailable', async () => {
    fixture();
    const native = vi.fn();
    document.querySelectorAll<HTMLButtonElement>('button')[1].addEventListener('click', native);
    const confirm = vi.fn(); Object.defineProperty(window, 'confirm', { configurable: true, value: confirm });
    localStorage.set.mockRejectedValueOnce(new Error('storage unavailable'));
    auditMocks.begin.mockRejectedValueOnce(new Error('storage unavailable'));
    installAdvancedPdfRaccoDeck(document, url);

    Array.from(document.querySelectorAll<HTMLButtonElement>('section button')).find((button) => button.textContent === 'Save')!.click();
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    expect(localStorage.set).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(native).not.toHaveBeenCalled();
    expect(auditMocks.authorize).not.toHaveBeenCalled();
    expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent)
      .toContain('was not delegated');
  });

  it('does not delegate native Save when durable authorization storage is unavailable', async () => {
    fixture();
    const native = vi.fn();
    document.querySelectorAll<HTMLButtonElement>('button')[1].addEventListener('click', native);
    auditMocks.authorize.mockRejectedValueOnce(new Error('storage unavailable'));
    installAdvancedPdfRaccoDeck(document, url);

    Array.from(document.querySelectorAll<HTMLButtonElement>('section button'))
      .find((button) => button.textContent === 'Save')!
      .click();

    await vi.waitFor(() => expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'intent-recorded' }),
      expect.objectContaining({ status: 'blocked' }),
    ));
    expect(native).not.toHaveBeenCalled();
    expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent)
      .toContain('authorization could not be recorded');
  });

  it('blocks native Save when the control is replaced while intent storage is pending', async () => {
    fixture();
    const original = document.querySelectorAll<HTMLButtonElement>('button')[1];
    const originalClick = vi.fn();
    const replacementClick = vi.fn();
    original.addEventListener('click', originalClick);
    let resolveIntent!: (value: any) => void;
    auditMocks.begin.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveIntent = resolve;
      }),
    );
    installAdvancedPdfRaccoDeck(document, url);

    Array.from(document.querySelectorAll<HTMLButtonElement>('section button'))
      .find((button) => button.textContent === 'Save')!
      .click();
    await vi.waitFor(() => expect(auditMocks.begin).toHaveBeenCalledOnce());
    const input = auditMocks.begin.mock.calls[0][0];
    const replacement = document.createElement('button');
    replacement.textContent = 'Save';
    replacement.addEventListener('click', replacementClick);
    original.replaceWith(replacement);
    resolveIntent({
      ...input,
      id: 'advanced-pdf-stale-intent',
      resultPreview: input.result,
      status: 'intent-recorded',
      targetLabel: input.target,
      timestamp: '2026-07-31T12:00:00.000Z',
    });

    await vi.waitFor(() => expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'advanced-pdf-stale-intent' }),
      expect.objectContaining({ status: 'blocked' }),
    ));
    expect(originalClick).not.toHaveBeenCalled();
    expect(replacementClick).not.toHaveBeenCalled();
  });

  it('revalidates the native target immediately after durable authorization', async () => {
    fixture();
    const native = document.querySelectorAll<HTMLButtonElement>('button')[1];
    const nativeClick = vi.fn();
    native.addEventListener('click', nativeClick);
    let resolveAuthorization!: (value: any) => void;
    auditMocks.authorize.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveAuthorization = resolve;
      }),
    );
    installAdvancedPdfRaccoDeck(document, url);

    Array.from(document.querySelectorAll<HTMLButtonElement>('section button'))
      .find((button) => button.textContent === 'Save')!
      .click();
    await vi.waitFor(() => expect(auditMocks.authorize).toHaveBeenCalledOnce());
    const intent = auditMocks.authorize.mock.calls[0][0];
    native.setAttribute('formaction', '/app/common/custom/advancedprint/other.nl');
    expect(nativeClick).not.toHaveBeenCalled();
    resolveAuthorization({ ...intent, status: 'delegation-authorized' });

    await vi.waitFor(() => expect(auditMocks.complete).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'delegation-authorized' }),
      expect.objectContaining({ status: 'blocked' }),
    ));
    expect(nativeClick).not.toHaveBeenCalled();
  });

  it('records one error terminal when the authorized native Save click throws', async () => {
    fixture();
    const native = document.querySelectorAll<HTMLButtonElement>('button')[1];
    vi.spyOn(native, 'click').mockImplementation(() => {
      throw new Error('native click failed');
    });
    installAdvancedPdfRaccoDeck(document, url);

    Array.from(document.querySelectorAll<HTMLButtonElement>('section button'))
      .find((button) => button.textContent === 'Save')!
      .click();

    await vi.waitFor(() => expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'delegation-authorized' }),
      expect.objectContaining({ status: 'error' }),
    ));
    expect(auditMocks.complete).toHaveBeenCalledTimes(1);
  });

  it('keeps the Advanced PDF native Save effect when terminal audit persistence fails', async () => {
    fixture();
    const native = vi.fn();
    const publicIntent = vi.fn();
    document.querySelectorAll<HTMLButtonElement>('button')[1].addEventListener('click', native);
    window.addEventListener('nsp:advanced-pdf-save-intent', publicIntent, { once: true });
    auditMocks.complete.mockRejectedValueOnce(new Error('storage unavailable'));
    installAdvancedPdfRaccoDeck(document, url);

    Array.from(document.querySelectorAll<HTMLButtonElement>('section button'))
      .find((button) => button.textContent === 'Save')!
      .click();

    await vi.waitFor(() => expect(native).toHaveBeenCalledOnce());
    expect(auditMocks.complete).toHaveBeenCalledTimes(1);
    expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'delegation-authorized' }),
      expect.objectContaining({ status: 'delegated-unobservable' }),
    );
    expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent)
      .toContain('terminal audit could not be recorded');
    expect(publicIntent).toHaveBeenCalledOnce();
  });

  it('reads and revalidates an isolated Ace value through MAIN before native Save', async () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="ace" class="ace_editor"><textarea></textarea></div><button>Save</button>';
    const initialValue = '<pdf>${record.id}</pdf>';
    const currentValue = `${initialValue}<#if record.memo??></#if>`;
    const snapshot = (value: string) => ({
      data: {
        snapshots: [{
          adapter: 'ace',
          editorInstanceId: 'a'.repeat(32),
          editorKey: 'ace:0',
          value,
        }],
        templateId: '104',
      },
      ok: true,
    });
    bridgeMocks.read
      .mockResolvedValueOnce(snapshot(initialValue))
      .mockResolvedValue(snapshot(currentValue));
    const intent = vi.fn(); window.addEventListener('nsp:advanced-pdf-save-intent', intent, { once: true });
    installAdvancedPdfRaccoDeck(document, url);
    Array.from(document.querySelectorAll<HTMLButtonElement>('section button')).find((button) => button.textContent === 'Save')!.click();
    await vi.waitFor(() => expect(intent).toHaveBeenCalledOnce());
    expect((intent.mock.calls[0][0] as CustomEvent).detail).toMatchObject({
      changed: true,
      characterCount: currentValue.length,
      initialCharacterCount: initialValue.length,
    });
    expect(bridgeMocks.read).toHaveBeenCalledTimes(4);
    expect(bridgeMocks.write).not.toHaveBeenCalled();
  });

  it('uses visible version controls and local autocomplete without saving', () => {
    fixture(); const version = document.querySelector<HTMLSelectElement>('select')!; const changed = vi.fn(); const nativeChange = vi.fn(); const saved = vi.fn(); version.addEventListener('click', changed); version.addEventListener('change', nativeChange); document.querySelectorAll<HTMLButtonElement>('button')[1].addEventListener('click', saved);
    installAdvancedPdfRaccoDeck(document, url); Array.from(document.querySelectorAll<HTMLButtonElement>('section button')).find((button) => button.textContent === 'Versions')!.click(); expect(changed).toHaveBeenCalledOnce(); const picker = document.querySelector<HTMLSelectElement>('#nsp-advanced-pdf-toolbar select')!; expect(Array.from(picker.options).map((option) => option.value)).toEqual(['v1', 'v2']); expect(picker.disabled).toBe(false); picker.value = 'v2'; picker.dispatchEvent(new Event('change', { bubbles: true })); expect(nativeChange).toHaveBeenCalledOnce();
    const target = document.querySelector<HTMLTextAreaElement>('#source')!; const input = vi.fn(); target.addEventListener('input', input); target.setSelectionRange(target.value.length, target.value.length);
    expect(getAdvancedPdfSuggestions(document)).toContain('${record.tranid}'); insertAdvancedPdfSuggestion(target, '${record.entity}'); expect(target.value).toContain('${record.entity}'); expect(input).toHaveBeenCalledOnce(); expect(saved).not.toHaveBeenCalled();
  });
  it('routes visible Ace and CodeMirror suggestions exclusively through typed MAIN writes', async () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="ace" class="ace_editor"><textarea></textarea></div><div id="cm" class="CodeMirror"><textarea></textarea></div><div id="cm6" class="cm-content" contenteditable="true"></div><button>Save</button>';
    const aceHost = document.querySelector<HTMLElement>('#ace')!;
    const codeMirrorHost = document.querySelector<HTMLElement>('#cm')!;
    const codeMirror6Host = document.querySelector<HTMLElement>('#cm6')!;
    const snapshots = {
      data: {
        snapshots: [
          { adapter: 'ace', editorInstanceId: 'a'.repeat(32), editorKey: 'ace:0', value: '<pdf>${record.ace}</pdf>' },
          { adapter: 'codemirror', editorInstanceId: 'b'.repeat(32), editorKey: 'codemirror:0', value: '<pdf>${record.cm}</pdf>' },
          { adapter: 'codemirror6', editorInstanceId: 'c'.repeat(32), editorKey: 'codemirror6:0', value: '<pdf>${record.cm6}</pdf>' },
        ],
        templateId: '104',
      },
      ok: true,
    };
    bridgeMocks.read.mockResolvedValue(snapshots);
    const aceInput = vi.fn(); const cmInput = vi.fn(); const cm6Input = vi.fn();
    aceHost.querySelector('textarea')!.addEventListener('input', aceInput);
    codeMirrorHost.querySelector('textarea')!.addEventListener('input', cmInput);
    codeMirror6Host.addEventListener('input', cm6Input);
    const cm6NativeKeydown = vi.fn();
    codeMirror6Host.addEventListener('keydown', (event) => {
      cm6NativeKeydown();
      event.stopPropagation();
    });

    expect(advancedPdfEditors(document)).toEqual(expect.arrayContaining([
      aceHost,
      codeMirrorHost,
      codeMirror6Host,
    ]));
    expect(insertAdvancedPdfSuggestion(aceHost, '${record.entity}')).toBe(false);
    expect(insertAdvancedPdfSuggestion(codeMirrorHost, '${record.tranid}')).toBe(false);
    expect(insertAdvancedPdfSuggestion(codeMirror6Host, '${record.cm6}')).toBe(false);
    installAdvancedPdfRaccoDeck(document, url);

    for (const target of [aceHost, codeMirrorHost, codeMirror6Host]) {
      (target.querySelector('textarea') ?? target).dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: ' ' }),
      );
      await vi.waitFor(() => expect(document.querySelector('#nsp-advanced-pdf-suggestions')).not.toBeNull());
      Array.from(document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-suggestions button'))
        .find((item) => item.textContent === '<#if condition>')!
        .click();
      await vi.waitFor(() => expect(bridgeMocks.write).toHaveBeenCalledTimes(
        target === aceHost ? 1 : target === codeMirrorHost ? 2 : 3,
      ));
    }

    expect(bridgeMocks.write.mock.calls.map(([operation]) => operation)).toEqual([
      expect.objectContaining({
        editorInstanceId: 'a'.repeat(32),
        editorKey: 'ace:0',
        suggestion: { snippetId: 'freemarker-if-open', type: 'snippet' },
      }),
      expect.objectContaining({
        editorInstanceId: 'b'.repeat(32),
        editorKey: 'codemirror:0',
        suggestion: { snippetId: 'freemarker-if-open', type: 'snippet' },
      }),
      expect.objectContaining({
        editorInstanceId: 'c'.repeat(32),
        editorKey: 'codemirror6:0',
        suggestion: { snippetId: 'freemarker-if-open', type: 'snippet' },
      }),
    ]);
    expect(aceInput).not.toHaveBeenCalled();
    expect(cmInput).not.toHaveBeenCalled();
    expect(cm6Input).not.toHaveBeenCalled();
    expect(cm6NativeKeydown).not.toHaveBeenCalled();
  });

  it('opens RaccoDeck snippets for CM6 from the toolbar without invoking native autocomplete', async () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="cm6" class="cm-content" contenteditable="true"></div><button>Save</button>';
    const codeMirror6Host = document.querySelector<HTMLElement>('#cm6')!;
    bridgeMocks.read.mockResolvedValue({
      data: {
        snapshots: [{
          adapter: 'codemirror6',
          editorInstanceId: 'c'.repeat(32),
          editorKey: 'codemirror6:0',
          value: '<pdf></pdf>',
        }],
        templateId: '104',
      },
      ok: true,
    });
    const nativeKeydown = vi.fn();
    codeMirror6Host.addEventListener('keydown', nativeKeydown);
    installAdvancedPdfRaccoDeck(document, url);

    Array.from(document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-toolbar button'))
      .find((candidate) => candidate.textContent === 'Snippets')!
      .click();
    await vi.waitFor(() => expect(document.querySelector('#nsp-advanced-pdf-suggestions')).not.toBeNull());
    expect(nativeKeydown).not.toHaveBeenCalled();

    Array.from(document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-suggestions button'))
      .find((candidate) => candidate.textContent === '<#if condition>')!
      .click();
    await vi.waitFor(() => expect(bridgeMocks.write).toHaveBeenCalledOnce());
    expect(bridgeMocks.write).toHaveBeenCalledWith(expect.objectContaining({
      editorInstanceId: 'c'.repeat(32),
      editorKey: 'codemirror6:0',
      suggestion: { snippetId: 'freemarker-if-open', type: 'snippet' },
    }));
  });
  it('accepts CM6 when NetSuite CSS overrides stale inline visibility on an ancestor', async () => {
    document.head.innerHTML = '<style>.netsuite-source-editor { visibility: visible !important; }</style>';
    document.body.innerHTML = '<h1>Advanced PDF</h1><div class="netsuite-source-editor" style="visibility: hidden"><div id="cm6" class="cm-content" contenteditable="true"></div></div><button>Save</button>';
    bridgeMocks.read.mockResolvedValue({
      data: {
        snapshots: [{
          adapter: 'codemirror6',
          editorInstanceId: 'c'.repeat(32),
          editorKey: 'codemirror6:0',
          value: '<pdf></pdf>',
        }],
        templateId: '49',
      },
      ok: true,
    });
    installAdvancedPdfRaccoDeck(document, url);

    Array.from(document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-toolbar button'))
      .find((candidate) => candidate.textContent === 'Snippets')!
      .click();

    await vi.waitFor(() => expect(document.querySelector('#nsp-advanced-pdf-suggestions')).not.toBeNull());
  });
  it('clamps the CM6 snippets menu inside the viewport when the editor is taller than the page', async () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="cm6" class="cm-content" contenteditable="true"></div><button>Save</button>';
    const codeMirror6Host = document.querySelector<HTMLElement>('#cm6')!;
    vi.spyOn(codeMirror6Host, 'getBoundingClientRect').mockReturnValue({
      bottom: 5_300,
      height: 5_000,
      left: 60,
      right: 1_800,
      top: 300,
      width: 1_740,
      x: 60,
      y: 300,
      toJSON: () => ({}),
    });
    bridgeMocks.read.mockResolvedValue({
      data: {
        snapshots: [{
          adapter: 'codemirror6',
          editorInstanceId: 'c'.repeat(32),
          editorKey: 'codemirror6:0',
          value: '<pdf></pdf>',
        }],
        templateId: '49',
      },
      ok: true,
    });
    installAdvancedPdfRaccoDeck(document, url);

    Array.from(document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-toolbar button'))
      .find((candidate) => candidate.textContent === 'Snippets')!
      .click();

    await vi.waitFor(() => expect(document.querySelector('#nsp-advanced-pdf-suggestions')).not.toBeNull());
    const menu = document.querySelector<HTMLElement>('#nsp-advanced-pdf-suggestions')!;
    expect(menu.style.position).toBe('fixed');
    expect(Number.parseFloat(menu.style.top)).toBeLessThan(window.innerHeight);
    expect(Number.parseFloat(menu.style.left)).toBeLessThan(window.innerWidth);
  });
  it('keeps all seven historical snippets and eight bounded tokens in a large MAIN corpus', async () => {
    fixture();
    const pageTokens = Array.from(
      { length: 12 },
      (_, index) => `\${record.token${index}}`,
    );
    const suggestions = getAdvancedPdfSuggestions(
      document,
      [`<pdf>${pageTokens.join('')}</pdf>`],
    );
    expect(suggestions.slice(0, 7)).toEqual([
      '<#assign name = value>',
      '<#if condition>',
      '<#list collection as item>',
      '<#macro name>',
      '</#if>',
      '</#list>',
      '</#macro>',
    ]);
    expect(suggestions).toEqual(expect.arrayContaining(pageTokens));

    cleanupAdvancedPdfRaccoDeck();
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="ace" class="ace_editor"><textarea></textarea></div><button>Save</button>';
    bridgeMocks.read.mockResolvedValue({
      data: {
        snapshots: [{
          adapter: 'ace',
          editorInstanceId: 'a'.repeat(32),
          editorKey: 'ace:0',
          value: `<pdf>${pageTokens.join('')}</pdf>`,
        }],
        templateId: '104',
      },
      ok: true,
    });
    installAdvancedPdfRaccoDeck(document, url);
    document.querySelector<HTMLElement>('#ace textarea')!.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: ' ' }),
    );
    await vi.waitFor(() => expect(document.querySelector('#nsp-advanced-pdf-suggestions')).not.toBeNull());
    const labels = Array.from(
      document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-suggestions button'),
      (item) => item.textContent ?? '',
    );
    expect(labels.slice(0, 7)).toEqual(suggestions.slice(0, 7));
    expect(labels.filter((label) => label.startsWith('${'))).toHaveLength(8);
  });

  it('converts every historical snippet to its exact allowlisted MAIN identifier', async () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="ace" class="ace_editor"><textarea></textarea></div><button>Save</button>';
    const snapshot = {
      data: {
        snapshots: [{
          adapter: 'ace',
          editorInstanceId: 'a'.repeat(32),
          editorKey: 'ace:0',
          value: '<pdf>${record.id}</pdf>',
        }],
        templateId: '104',
      },
      ok: true,
    };
    bridgeMocks.read.mockResolvedValue(snapshot);
    installAdvancedPdfRaccoDeck(document, url);
    const input = document.querySelector<HTMLElement>('#ace textarea')!;
    const expected = [
      ['<#assign name = value>', 'freemarker-assign'],
      ['<#if condition>', 'freemarker-if-open'],
      ['<#list collection as item>', 'freemarker-list-open'],
      ['<#macro name>', 'freemarker-macro-open'],
      ['</#if>', 'freemarker-if-close'],
      ['</#list>', 'freemarker-list-close'],
      ['</#macro>', 'freemarker-macro-close'],
    ] as const;

    for (const [index, [label]] of expected.entries()) {
      input.dispatchEvent(new KeyboardEvent('keydown', {
        bubbles: true,
        ctrlKey: true,
        key: ' ',
      }));
      await vi.waitFor(() => expect(document.querySelector('#nsp-advanced-pdf-suggestions')).not.toBeNull());
      Array.from(document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-suggestions button'))
        .find((item) => item.textContent === label)!
        .click();
      await vi.waitFor(() => expect(bridgeMocks.write).toHaveBeenCalledTimes(index + 1));
      await vi.waitFor(() => expect(bridgeMocks.read).toHaveBeenCalledTimes(4 + index * 3));
    }

    expect(bridgeMocks.write.mock.calls.map(([operation]) => operation.suggestion)).toEqual(
      expected.map(([, snippetId]) => ({ snippetId, type: 'snippet' })),
    );
  });

  it('uses a fresh target hash and correlated source provenance for a page-wide token', async () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="target" class="ace_editor"><textarea></textarea></div><div id="source-editor" class="ace_editor"><textarea></textarea></div><button>Save</button>';
    const targetValue = '<pdf>target</pdf>';
    const sourceValue = '<pdf>${record.shared}</pdf>';
    bridgeMocks.read.mockResolvedValue({
      data: {
        snapshots: [
          { adapter: 'ace', editorInstanceId: 'a'.repeat(32), editorKey: 'ace:0', value: targetValue },
          { adapter: 'ace', editorInstanceId: 'b'.repeat(32), editorKey: 'ace:1', value: sourceValue },
        ],
        templateId: '104',
      },
      ok: true,
    });
    installAdvancedPdfRaccoDeck(document, url);
    document.querySelector<HTMLElement>('#target textarea')!.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: ' ' }),
    );
    await vi.waitFor(() => expect(document.querySelector('#nsp-advanced-pdf-suggestions')).not.toBeNull());
    Array.from(document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-suggestions button'))
      .find((item) => item.textContent === '${record.shared}')!
      .click();
    await vi.waitFor(() => expect(bridgeMocks.write).toHaveBeenCalledOnce());

    expect(bridgeMocks.write).toHaveBeenCalledWith(expect.objectContaining({
      currentHash: advancedPdfEditorContentHash(targetValue),
      editorInstanceId: 'a'.repeat(32),
      editorKey: 'ace:0',
      suggestion: {
        sourceEditorInstanceId: 'b'.repeat(32),
        sourceEditorKey: 'ace:1',
        sourceHash: advancedPdfEditorContentHash(sourceValue),
        token: '${record.shared}',
        type: 'existingToken',
      },
    }));
  });

  it('refreshes page-world tokens between two explicit Ctrl+Space openings', async () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="ace" class="ace_editor"><textarea></textarea></div><button>Save</button>';
    let value = '<pdf>${record.initial}</pdf>';
    bridgeMocks.read.mockImplementation(async () => ({
      data: {
        snapshots: [{
          adapter: 'ace',
          editorInstanceId: 'a'.repeat(32),
          editorKey: 'ace:0',
          value,
        }],
        templateId: '104',
      },
      ok: true,
    }));
    installAdvancedPdfRaccoDeck(document, url);
    const input = document.querySelector<HTMLElement>('#ace textarea')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: ' ' }));
    await vi.waitFor(() => expect(document.querySelector('#nsp-advanced-pdf-suggestions')).not.toBeNull());
    expect(document.getElementById('nsp-advanced-pdf-suggestions')?.textContent)
      .not.toContain('${record.addedLater}');
    input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));

    value = '<pdf>${record.initial}${record.addedLater}</pdf>';
    input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: ' ' }));
    await vi.waitFor(() => expect(document.getElementById('nsp-advanced-pdf-suggestions')?.textContent)
      .toContain('${record.addedLater}'));
    expect(bridgeMocks.read).toHaveBeenCalledTimes(3);
  });

  it('fails closed when an Ace host changes ordinal during the fresh pre-write read', async () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="target" class="ace_editor"><textarea></textarea></div><div id="other" class="ace_editor"><textarea></textarea></div><button>Save</button>';
    const snapshot = {
      data: {
        snapshots: [
          { adapter: 'ace', editorInstanceId: 'a'.repeat(32), editorKey: 'ace:0', value: '<pdf>target</pdf>' },
          { adapter: 'ace', editorInstanceId: 'b'.repeat(32), editorKey: 'ace:1', value: '<pdf>other</pdf>' },
        ],
        templateId: '104',
      },
      ok: true,
    };
    bridgeMocks.read.mockResolvedValue(snapshot);
    installAdvancedPdfRaccoDeck(document, url);
    const input = document.querySelector<HTMLElement>('#target textarea')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: ' ' }));
    await vi.waitFor(() => expect(document.querySelector('#nsp-advanced-pdf-suggestions')).not.toBeNull());
    bridgeMocks.read.mockImplementationOnce(async () => {
      document.querySelector('#other')!.after(document.querySelector('#target')!);
      return snapshot;
    });
    Array.from(document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-suggestions button'))
      .find((item) => item.textContent === '<#if condition>')!
      .click();
    await vi.waitFor(() => expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent)
      .toContain('editor order changed'));
    expect(bridgeMocks.write).not.toHaveBeenCalled();
  });

  it('does not render or write after cleanup resolves a pending MAIN baseline read', async () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="ace" class="ace_editor"><textarea></textarea></div><button>Save</button>';
    let resolveRead!: (value: any) => void;
    bridgeMocks.read.mockReturnValueOnce(new Promise((resolve) => { resolveRead = resolve; }));
    installAdvancedPdfRaccoDeck(document, url);
    document.querySelector<HTMLElement>('#ace textarea')!.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: ' ' }),
    );
    await vi.waitFor(() => expect(bridgeMocks.read).toHaveBeenCalledOnce());
    cleanupAdvancedPdfRaccoDeck();
    resolveRead({
      data: {
        snapshots: [{ adapter: 'ace', editorInstanceId: 'a'.repeat(32), editorKey: 'ace:0', value: '<pdf />' }],
        templateId: '104',
      },
      ok: true,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(document.querySelector('#nsp-advanced-pdf-toolbar, #nsp-advanced-pdf-suggestions')).toBeNull();
    expect(bridgeMocks.write).not.toHaveBeenCalled();
  });

  it('keeps a failed lazy baseline failed instead of adopting later edited Ace content', async () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="ace" class="ace_editor"><textarea></textarea></div><button>Save</button>';
    bridgeMocks.read.mockResolvedValueOnce({ error: 'bridge unavailable', ok: false });
    installAdvancedPdfRaccoDeck(document, url);
    const input = document.querySelector<HTMLElement>('#ace textarea')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: ' ' }));
    await vi.waitFor(() => expect(document.querySelector('#nsp-advanced-pdf-suggestions')).not.toBeNull());
    Array.from(document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-suggestions button'))
      .find((item) => item.textContent === '<#if condition>')!
      .click();
    await vi.waitFor(() => expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent)
      .toContain('baseline is unavailable'));
    expect(bridgeMocks.read).toHaveBeenCalledOnce();
    expect(bridgeMocks.write).not.toHaveBeenCalled();
  });

  it('keeps MAIN reads lazy until an explicit Advanced PDF action', async () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="ace" class="ace_editor"><textarea></textarea></div><button>Save</button>';
    installAdvancedPdfRaccoDeck(document, url);
    await Promise.resolve();
    await Promise.resolve();
    expect(bridgeMocks.read).not.toHaveBeenCalled();

    document.querySelector<HTMLElement>('#ace textarea')!.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: ' ' }),
    );
    await vi.waitFor(() => expect(bridgeMocks.read).toHaveBeenCalledOnce());
  });

  it('reports a typed MAIN insertion failure once without attempting a local retry', async () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="ace" class="ace_editor"><textarea></textarea></div><button>Save</button>';
    const input = document.querySelector<HTMLElement>('#ace textarea')!;
    const localInput = vi.fn();
    input.addEventListener('input', localInput);
    bridgeMocks.read.mockResolvedValue({
      data: {
        snapshots: [{ adapter: 'ace', editorInstanceId: 'a'.repeat(32), editorKey: 'ace:0', value: '<pdf />' }],
        templateId: '104',
      },
      ok: true,
    });
    bridgeMocks.write.mockResolvedValueOnce({ error: 'hash mismatch', ok: false });
    installAdvancedPdfRaccoDeck(document, url);
    input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: ' ' }));
    await vi.waitFor(() => expect(document.querySelector('#nsp-advanced-pdf-suggestions')).not.toBeNull());
    Array.from(document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-suggestions button'))
      .find((item) => item.textContent === '<#if condition>')!
      .click();
    await vi.waitFor(() => expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent)
      .toContain('hash mismatch'));
    expect(bridgeMocks.write).toHaveBeenCalledOnce();
    expect(localInput).not.toHaveBeenCalled();
  });

  it('treats a mutation-unverified result as terminal for that editor instance', async () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="ace" class="ace_editor"><textarea></textarea></div><button>Save</button>';
    const value = '<pdf />';
    let reordered = false;
    bridgeMocks.read.mockImplementation(async () => ({
      data: {
        snapshots: reordered
          ? [
              { adapter: 'ace', editorInstanceId: 'b'.repeat(32), editorKey: 'ace:0', value: '<pdf>other</pdf>' },
              { adapter: 'ace', editorInstanceId: 'a'.repeat(32), editorKey: 'ace:1', value },
            ]
          : [{ adapter: 'ace', editorInstanceId: 'a'.repeat(32), editorKey: 'ace:0', value }],
        templateId: '104',
      },
      ok: true,
    }));
    bridgeMocks.write.mockResolvedValueOnce({
      data: {
        adapter: 'ace',
        beforeHash: advancedPdfEditorContentHash(value),
        editorInstanceId: 'a'.repeat(32),
        editorKey: 'ace:0',
        insertedHash: 'c'.repeat(16),
        insertedLength: '<#if condition>'.length,
        kind: 'advancedPdfEditorInsert',
        outcome: 'mutation-unverified',
        templateId: '104',
      },
      ok: true,
    });
    installAdvancedPdfRaccoDeck(document, url);
    const input = document.querySelector<HTMLElement>('#ace textarea')!;
    const chooseIfSnippet = async (): Promise<void> => {
      input.dispatchEvent(new KeyboardEvent('keydown', {
        bubbles: true,
        ctrlKey: true,
        key: ' ',
      }));
      await vi.waitFor(() => expect(document.querySelector('#nsp-advanced-pdf-suggestions')).not.toBeNull());
      Array.from(document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-suggestions button'))
        .find((item) => item.textContent === '<#if condition>')!
        .click();
    };

    await chooseIfSnippet();
    await vi.waitFor(() => expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent)
      .toContain('may have been applied'));
    expect(bridgeMocks.read).toHaveBeenCalledTimes(3);
    expect(bridgeMocks.write).toHaveBeenCalledOnce();

    const other = document.createElement('div');
    other.className = 'ace_editor';
    other.innerHTML = '<textarea></textarea>';
    document.getElementById('ace')!.before(other);
    reordered = true;
    await Promise.resolve();
    await Promise.resolve();
    await chooseIfSnippet();
    await vi.waitFor(() => expect(bridgeMocks.read).toHaveBeenCalledTimes(5));
    await vi.waitFor(() => expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent)
      .toMatch(/previous insertion may have been applied/i));
    expect(bridgeMocks.write).toHaveBeenCalledOnce();
  });

  it('keeps an in-flight write locked to the same host after its editorKey changes', async () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="ace" class="ace_editor"><textarea></textarea></div><div id="other" class="ace_editor"><textarea></textarea></div><button>Save</button>';
    const value = '<pdf />';
    let reordered = false;
    bridgeMocks.read.mockImplementation(async () => ({
      data: {
        snapshots: reordered
          ? [
              { adapter: 'ace', editorInstanceId: 'b'.repeat(32), editorKey: 'ace:0', value: '<pdf>other</pdf>' },
              { adapter: 'ace', editorInstanceId: 'a'.repeat(32), editorKey: 'ace:1', value },
            ]
          : [
              { adapter: 'ace', editorInstanceId: 'a'.repeat(32), editorKey: 'ace:0', value },
              { adapter: 'ace', editorInstanceId: 'b'.repeat(32), editorKey: 'ace:1', value: '<pdf>other</pdf>' },
            ],
        templateId: '104',
      },
      ok: true,
    }));
    let resolveWrite!: (value: any) => void;
    bridgeMocks.write.mockReturnValueOnce(new Promise((resolve) => { resolveWrite = resolve; }));
    installAdvancedPdfRaccoDeck(document, url);
    const host = document.getElementById('ace')!;
    const input = host.querySelector<HTMLElement>('textarea')!;
    const chooseIfSnippet = async (): Promise<void> => {
      input.dispatchEvent(new KeyboardEvent('keydown', {
        bubbles: true,
        ctrlKey: true,
        key: ' ',
      }));
      await vi.waitFor(() => expect(document.querySelector('#nsp-advanced-pdf-suggestions')).not.toBeNull());
      Array.from(document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-suggestions button'))
        .find((item) => item.textContent === '<#if condition>')!
        .click();
    };

    await chooseIfSnippet();
    await vi.waitFor(() => expect(bridgeMocks.write).toHaveBeenCalledOnce());
    document.getElementById('other')!.before(host);
    reordered = true;
    await Promise.resolve();
    await Promise.resolve();
    await chooseIfSnippet();
    await Promise.resolve();
    expect(bridgeMocks.write).toHaveBeenCalledOnce();

    resolveWrite({
      data: {
        adapter: 'ace',
        afterHash: 'b'.repeat(16),
        beforeHash: advancedPdfEditorContentHash(value),
        editorInstanceId: 'a'.repeat(32),
        editorKey: 'ace:0',
        insertedHash: 'c'.repeat(16),
        insertedLength: '<#if condition>'.length,
        kind: 'advancedPdfEditorInsert',
        outcome: 'verified',
        templateId: '104',
      },
      ok: true,
    });
    await vi.waitFor(() => expect(bridgeMocks.read.mock.calls.length).toBeGreaterThanOrEqual(5));
    expect(bridgeMocks.write).toHaveBeenCalledOnce();
  });

  it('delegates fallback Save & Edit through MAIN with a freshly revalidated Ace identity', async () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="ace" class="ace_editor"><textarea></textarea></div><span id="spn_multibutton_pdfsubmit"></span>';
    const initialValue = '<pdf>${record.id}</pdf>';
    const currentValue = `${initialValue}<#-- changed -->`;
    const snapshot = (value: string) => ({
      data: {
        snapshots: [{
          adapter: 'ace',
          editorInstanceId: 'a'.repeat(32),
          editorKey: 'ace:0',
          value,
        }],
        templateId: '104',
      },
      ok: true,
    });
    bridgeMocks.read
      .mockResolvedValueOnce(snapshot(initialValue))
      .mockResolvedValue(snapshot(currentValue));
    installAdvancedPdfRaccoDeck(document, url);
    Array.from(document.querySelectorAll<HTMLButtonElement>('section button'))
      .find((button) => button.textContent === 'Save & Edit')!
      .click();
    await vi.waitFor(() => expect(bridgeMocks.write).toHaveBeenCalledWith(
      expect.objectContaining({
        currentHash: advancedPdfEditorContentHash(currentValue),
        editorInstanceId: 'a'.repeat(32),
        editorKey: 'ace:0',
        kind: 'advancedPdfSaveEdit',
        templateId: '104',
      }),
    ));
    expect(bridgeMocks.read).toHaveBeenCalledTimes(4);
    expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'delegated-unobservable' }),
    );
  });

  it('blocks native Save when the page-world Ace hash becomes stale after authorization', async () => {
    document.body.innerHTML = '<h1>Advanced PDF</h1><div id="ace" class="ace_editor"><textarea></textarea></div><button>Save</button>';
    const nativeSave = vi.fn();
    document.querySelector('button')!.addEventListener('click', nativeSave);
    const snapshot = (value: string) => ({
      data: {
        snapshots: [{
          adapter: 'ace',
          editorInstanceId: 'a'.repeat(32),
          editorKey: 'ace:0',
          value,
        }],
        templateId: '104',
      },
      ok: true,
    });
    bridgeMocks.read
      .mockResolvedValueOnce(snapshot('<pdf>baseline</pdf>'))
      .mockResolvedValueOnce(snapshot('<pdf>current</pdf>'))
      .mockResolvedValueOnce(snapshot('<pdf>current</pdf>'))
      .mockResolvedValueOnce(snapshot('<pdf>stale</pdf>'));
    installAdvancedPdfRaccoDeck(document, url);
    Array.from(document.querySelectorAll<HTMLButtonElement>('section button'))
      .find((button) => button.textContent === 'Save')!
      .click();
    await vi.waitFor(() => expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'blocked' }),
    ));
    expect(nativeSave).not.toHaveBeenCalled();
    expect(bridgeMocks.write).not.toHaveBeenCalled();
  });

  it('does not start a fallback Save & Edit write after cleanup wins the audit race', async () => {
    nativeFixture();
    let resolveIntent!: (value: any) => void;
    let intentInput: any;
    auditMocks.begin.mockImplementationOnce((input: any) => {
      intentInput = input;
      return new Promise((resolve) => { resolveIntent = resolve; });
    });
    installAdvancedPdfRaccoDeck(document, url);
    Array.from(document.querySelectorAll<HTMLButtonElement>('section button'))
      .find((button) => button.textContent === 'Save & Edit')!
      .click();
    await vi.waitFor(() => expect(auditMocks.begin).toHaveBeenCalledOnce());
    cleanupAdvancedPdfRaccoDeck();
    resolveIntent({ ...intentInput, id: 'late-intent', status: 'intent-recorded' });
    await vi.waitFor(() => expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'blocked' }),
    ));
    expect(bridgeMocks.write).not.toHaveBeenCalled();
    expect(document.querySelector('#nsp-advanced-pdf-toolbar, #nsp-advanced-pdf-preview-status'))
      .toBeNull();
  });

  it('blocks delegation when a non-id query parameter changes after audit starts', async () => {
    const initialUrl = `${url}&whence=initial`;
    const pageWindow = new HappyDomWindow({ url: initialUrl });
    const pageDocument = pageWindow.document as unknown as Document;
    pageDocument.body.innerHTML = '<h1>Advanced PDF</h1><textarea id="source"><pdf /></textarea><button>Save</button>';
    const nativeSave = vi.fn();
    pageDocument.querySelector('button')!.addEventListener('click', nativeSave);
    let resolveIntent!: (value: any) => void;
    let intentInput: any;
    auditMocks.begin.mockImplementationOnce((input: any) => {
      intentInput = input;
      return new Promise((resolve) => { resolveIntent = resolve; });
    });

    expect(installAdvancedPdfRaccoDeck(pageDocument, initialUrl)).toBe(true);
    Array.from(pageDocument.querySelectorAll<HTMLButtonElement>('section button'))
      .find((button) => button.textContent === 'Save')!
      .click();
    await vi.waitFor(() => expect(auditMocks.begin).toHaveBeenCalledOnce());
    pageWindow.history.replaceState({}, '', `${url}&whence=changed`);
    resolveIntent({ ...intentInput, id: 'query-change', status: 'intent-recorded' });
    await vi.waitFor(() => expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'blocked' }),
    ));
    expect(nativeSave).not.toHaveBeenCalled();
    expect(bridgeMocks.write).not.toHaveBeenCalled();
    cleanupAdvancedPdfRaccoDeck(pageDocument);
    pageWindow.close();
  });
  it('opens autocomplete with Ctrl+Space and inserts the selected suggestion with keyboard navigation', async () => {
    fixture(); installAdvancedPdfRaccoDeck(document, url);
    const target = document.querySelector<HTMLTextAreaElement>('#source')!;
    target.setSelectionRange(target.value.length, target.value.length);
    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: ' ' }));
    await vi.waitFor(() => expect(document.querySelectorAll('#nsp-advanced-pdf-suggestions button')).not.toHaveLength(0));
    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }));
    target.setSelectionRange(target.value.length, target.value.length);
    const before = target.value;
    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
    expect(document.getElementById('nsp-advanced-pdf-suggestions')).toBeNull();
    expect(target.value).toContain(before);
  });

  it('preserves the legacy native form-to-iframe preview and restores the page exactly', () => {
    const { action, editor, form, requestSubmit } = nativeFixture();
    const desktop = document.getElementById('pdftemplate-desktop')!;
    expect(installAdvancedPdfRaccoDeck(document, url)).toBe(true);
    const sideToggle = sidePreviewToggle();
    sideToggle.click();

    const sidePreview = document.querySelector<HTMLElement>('#nsp-advanced-pdf-side-preview')!;
    expect(requestSubmit).not.toHaveBeenCalled();
    expect(document.querySelector('#nsp-advanced-pdf-side-preview-frame')).toBeNull();
    const frame = startSidePreviewSubmission();
    expect(requestSubmit).toHaveBeenCalledOnce();
    expect(form.target).toBe('native');
    expect(action.value).toBe('EDIT');
    expect(sidePreview.style.position).toBe('sticky');
    expect(sidePreview.style.zIndex).toBe(String(Z_INDEX.sticky));
    expect(sidePreview.style.resize).toBe('');
    expect(document.getElementById('nsp-advanced-pdf-side-preview-divider')?.getAttribute('role')).toBe('separator');
    expect(desktop.style.display).toBe('block');
    expect(editor.closest<HTMLElement>('#pdftemplate-editor')?.style.display).toBe('inline-block');
    expect(editor.closest<HTMLElement>('#pdftemplate-editor')?.style.verticalAlign).toBe('top');
    expect(sidePreview.style.display).toBe('inline-block');
    expect(document.getElementById('nsp-advanced-pdf-side-preview-divider')?.style.display)
      .toBe('inline-block');
    expect(editor.closest<HTMLElement>('#pdftemplate-editor')?.style.width).not.toBe('100%');
    expect(
      document.querySelector<HTMLIFrameElement>('#nsp-advanced-pdf-side-preview-frame')?.style.height,
    ).toBe('320px');
    completeSidePreviewLoad(frame);
    expect(action.value).toBe('EDIT');

    cleanupAdvancedPdfRaccoDeck();
    expect(form.getAttribute('target')).toBe('native');
    expect(desktop.style.display).toBe('flex');
    expect(editor.closest<HTMLElement>('#pdftemplate-editor')?.style.display).toBe('block');
    expect(editor.closest<HTMLElement>('#pdftemplate-editor')?.style.verticalAlign).toBe('');
    expect(editor.closest<HTMLElement>('#pdftemplate-editor')?.style.width).toBe('100%');
    expect(document.querySelector('#nsp-advanced-pdf-toolbar, #nsp-advanced-pdf-side-preview')).toBeNull();
  });

  it('uses an inert srcdoc bootstrap for native preview submission', () => {
    const { requestSubmit } = nativeFixture();
    const setFrameSrcdoc = vi.spyOn(HTMLIFrameElement.prototype, 'srcdoc', 'set')
      .mockImplementation(() => undefined);
    const abortSpy = vi.spyOn(AbortController.prototype, 'abort');
    installAdvancedPdfRaccoDeck(document, url);
    sidePreviewToggle().click();
    clickToolbarPreview();

    const frame = document.querySelector<HTMLIFrameElement>('#nsp-advanced-pdf-side-preview-frame')!;
    const loading = document.querySelector<HTMLElement>('#nsp-advanced-pdf-side-preview > div')!;
    expect(setFrameSrcdoc).toHaveBeenCalledWith(ADVANCED_PDF_PREVIEW_BOOTSTRAP_DOCUMENT);
    expect(ADVANCED_PDF_PREVIEW_BOOTSTRAP_DOCUMENT).toBe('<!doctype html>');
    expect(frame.getAttribute('src')).toBeNull();
    expect(frame.dataset.nspAwaitingInitialLoad).toBe('1');
    expect(loading.style.display).toBe('flex');
    expect(requestSubmit).not.toHaveBeenCalled();

    Object.defineProperty(frame, 'contentWindow', {
      configurable: true,
      get: () => {
        throw new DOMException('Blocked by opaque sandbox', 'SecurityError');
      },
    });
    frame.dispatchEvent(new Event('load'));
    expect(frame.dataset.nspAwaitingInitialLoad).toBeUndefined();
    expect(loading.style.display).toBe('flex');
    expect(requestSubmit).toHaveBeenCalledOnce();

    frame.dispatchEvent(new Event('load'));
    expect(loading.style.display).toBe('none');
    expect(abortSpy).toHaveBeenCalled();
  });

  it('renders only a MIME- and signature-verified fetched PDF as a local Blob', async () => {
    const { requestSubmit } = nativeFixture();
    const previewFetch = vi.fn(async () => new Response(
      new TextEncoder().encode('%PDF-1.7\nverified preview'),
      { headers: { 'content-type': 'application/pdf' }, status: 200 },
    ));
    const createObjectURL = vi.fn(() => 'blob:https://td3050000.app.netsuite.com/verified');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(window.URL, 'createObjectURL', {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(window.URL, 'revokeObjectURL', {
      configurable: true,
      value: revokeObjectURL,
    });
    installAdvancedPdfRaccoDeck(document, url, { previewFetch });
    sidePreviewToggle().click();
    clickToolbarPreview();
    const frame = document.querySelector<HTMLIFrameElement>(
      '#nsp-advanced-pdf-side-preview-frame',
    )!;

    frame.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(createObjectURL).toHaveBeenCalledOnce());

    expect(previewFetch).toHaveBeenCalledWith(
      expect.stringContaining('/app/common/custom/advancedprint/pdftemplate.nl?id=104'),
      expect.objectContaining({
        credentials: 'same-origin',
        method: 'POST',
        redirect: 'follow',
      }),
    );
    expect(requestSubmit).not.toHaveBeenCalled();
    expect(frame.hasAttribute('sandbox')).toBe(false);
    expect(frame.hasAttribute('srcdoc')).toBe(false);
    cleanupAdvancedPdfRaccoDeck();
    expect(revokeObjectURL).toHaveBeenCalledWith(
      'blob:https://td3050000.app.netsuite.com/verified',
    );
  });

  it('keeps fetched NetSuite JSON errors sandboxed and renders them as inert text', async () => {
    const { requestSubmit } = nativeFixture();
    const previewFetch = vi.fn(async () => new Response(JSON.stringify({
      errorMessage: '<b>Error on line 294.</b><script>window.top.location="https://evil.example"</script>',
    }), {
      headers: { 'content-type': 'application/json' },
      status: 200,
    }));
    installAdvancedPdfRaccoDeck(document, url, { previewFetch });
    sidePreviewToggle().click();
    clickToolbarPreview();
    const frame = document.querySelector<HTMLIFrameElement>(
      '#nsp-advanced-pdf-side-preview-frame',
    )!;

    frame.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(frame.srcdoc).toContain('NetSuite PDF preview error'));

    expect(requestSubmit).not.toHaveBeenCalled();
    expect(frame.getAttribute('sandbox')).toBe(ADVANCED_PDF_PREVIEW_SANDBOX);
    expect(frame.srcdoc).toContain('Error on line 294.');
    expect(frame.srcdoc).not.toContain('<script>');
    expect(frame.srcdoc).toContain('window.top.location=');
  });

  it.each([
    '/app/common/custom/advancedprint/other.nl?id=104',
    '/app/common/custom/advancedprint/pdftemplate.nl?id=105',
    '/app/common/custom/advancedprint/pdftemplate.nl?id=104&id=105',
  ])('rejects an uncorrelated native preview form action: %s', (invalidAction) => {
    const { action, form, requestSubmit } = nativeFixture();
    form.setAttribute('action', invalidAction);
    installAdvancedPdfRaccoDeck(document, url);

    sidePreviewToggle().click();
    clickToolbarPreview();

    expect(requestSubmit).not.toHaveBeenCalled();
    expect(form.getAttribute('action')).toBe(invalidAction);
    expect(form.getAttribute('target')).toBe('native');
    expect(action.value).toBe('EDIT');
    expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent)
      .toContain('invalid');
  });

  it('cancels a submit-time target mutation and restores the transaction-local form state', () => {
    const { action, form, requestSubmit } = nativeFixture();
    const transactionAction = '/app/common/custom/advancedprint/pdftemplate.nl?id=104&transaction=T';
    form.setAttribute('action', transactionAction);
    form.setAttribute('target', 'updated-native-target');
    action.value = 'UPDATED';
    let prevented = false;
    form.addEventListener('submit', () => {
      form.setAttribute('action', '/app/common/custom/advancedprint/other.nl?id=104');
    });
    requestSubmit.mockImplementation(() => {
      const submit = new Event('submit', { bubbles: true, cancelable: true });
      form.dispatchEvent(submit);
      prevented = submit.defaultPrevented;
    });
    installAdvancedPdfRaccoDeck(document, url);

    startSidePreviewSubmission();

    expect(requestSubmit).toHaveBeenCalledOnce();
    expect(prevented).toBe(true);
    expect(form.getAttribute('action')).toBe(transactionAction);
    expect(form.getAttribute('target')).toBe('updated-native-target');
    expect(action.value).toBe('UPDATED');
    expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent)
      .toContain('invalid');

    cleanupAdvancedPdfRaccoDeck();
    expect(form.getAttribute('action')).toBe(transactionAction);
    expect(form.getAttribute('target')).toBe('updated-native-target');
    expect(action.value).toBe('UPDATED');
  });

  it('restores the expected native form target and still saves while Side Preview is active', async () => {
    const { form } = nativeFixture();
    const nativeSave = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Save')!;
    const nativeClick = vi.fn();
    nativeSave.addEventListener('click', nativeClick);
    installAdvancedPdfRaccoDeck(document, url);
    sidePreviewToggle().click();
    expect(form.target).toBe('native');

    Array.from(document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-toolbar button'))
      .find((button) => button.textContent === 'Save')!
      .click();

    await vi.waitFor(() => expect(nativeClick).toHaveBeenCalledOnce());
    expect(form.getAttribute('target')).toBe('native');
    expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'delegation-authorized' }),
      expect.objectContaining({ status: 'delegated-unobservable' }),
    );
  });

  it('terminates a cancelled native preview submission and restores target and action', () => {
    const { action, form, requestSubmit } = nativeFixture();
    const originalFormAction = form.getAttribute('action');
    form.addEventListener('submit', (event) => event.preventDefault());
    requestSubmit.mockImplementation(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    installAdvancedPdfRaccoDeck(document, url);

    startSidePreviewSubmission();

    expect(requestSubmit).toHaveBeenCalledOnce();
    expect(form.getAttribute('target')).toBe('native');
    expect(form.getAttribute('action')).toBe(originalFormAction);
    expect(action.value).toBe('EDIT');
    expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent)
      .toContain('cancelled');
    expect(document.querySelector<HTMLElement>('#nsp-advanced-pdf-side-preview > div')?.style.display)
      .toBe('none');
  });

  it('times out a pending preview within the lifecycle and leaves native form state restored', async () => {
    vi.useFakeTimers();
    try {
      const { action, form, requestSubmit } = nativeFixture();
      const originalFormAction = form.getAttribute('action');
      installAdvancedPdfRaccoDeck(document, url);
      const toggle = sidePreviewToggle();
      if (!toggle.checked) toggle.click();
      clickToolbarPreview();

      expect(requestSubmit).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(ADVANCED_PDF_SIDE_PREVIEW_TIMEOUT_MS);

      expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent)
        .toContain('timed out');
      expect(form.getAttribute('target')).toBe('native');
      expect(form.getAttribute('action')).toBe(originalFormAction);
      expect(action.value).toBe('EDIT');
      expect(document.querySelector('#nsp-advanced-pdf-side-preview-frame')).toBeNull();
      expect(
        document.querySelector('[data-nsp-advanced-pdf-preview-placeholder="1"]'),
      ).not.toBeNull();
    } finally {
      cleanupAdvancedPdfRaccoDeck();
      vi.useRealTimers();
    }
  });

  it('coalesces rapid live edits into one dirty follow-up preview', async () => {
    vi.useFakeTimers();
    try {
      const { editor, requestSubmit } = nativeFixture();
      installAdvancedPdfRaccoDeck(document, url, {
        settings: {
          livePreviewByDefault: true,
          livePreviewDelayMs: 250,
          sidePreviewByDefault: true,
        },
      });
      expect(requestSubmit).not.toHaveBeenCalled();
      expect(document.querySelector('#nsp-advanced-pdf-side-preview-frame')).toBeNull();
      Array.from(document.querySelectorAll<HTMLButtonElement>(
        '#nsp-advanced-pdf-toolbar button',
      ))
        .find((button) => button.textContent === 'Preview')!
        .click();
      const firstFrame = document.querySelector<HTMLIFrameElement>(
        '#nsp-advanced-pdf-side-preview-frame',
      )!;
      firstFrame.dispatchEvent(new Event('load'));
      expect(requestSubmit).toHaveBeenCalledOnce();

      for (let edit = 0; edit < 5; edit += 1) {
        editor.value += `<!-- edit-${edit} -->`;
        editor.dispatchEvent(new Event('input', { bubbles: true }));
      }
      await vi.advanceTimersByTimeAsync(250);
      const submittedBeforeExplicitCompletion = requestSubmit.mock.calls.length;
      expect([1, 2]).toContain(submittedBeforeExplicitCompletion);

      completeSidePreviewLoad(firstFrame);
      await vi.advanceTimersByTimeAsync(0);
      const secondFrame = document.querySelector<HTMLIFrameElement>(
        '#nsp-advanced-pdf-side-preview-frame',
      )!;
      expect(secondFrame).not.toBe(firstFrame);
      if (submittedBeforeExplicitCompletion === 1) {
        secondFrame.dispatchEvent(new Event('load'));
      }
      expect(requestSubmit).toHaveBeenCalledTimes(2);
    } finally {
      cleanupAdvancedPdfRaccoDeck();
      vi.useRealTimers();
    }
  });

  it('ignores a stale iframe load after timeout while the correlated retry is pending', async () => {
    vi.useFakeTimers();
    try {
      const { editor, requestSubmit } = nativeFixture();
      installAdvancedPdfRaccoDeck(document, url, {
        settings: {
          livePreviewByDefault: true,
          livePreviewDelayMs: 250,
          sidePreviewByDefault: true,
        },
      });
      expect(requestSubmit).not.toHaveBeenCalled();
      expect(document.querySelector('#nsp-advanced-pdf-side-preview-frame')).toBeNull();
      Array.from(document.querySelectorAll<HTMLButtonElement>(
        '#nsp-advanced-pdf-toolbar button',
      ))
        .find((button) => button.textContent === 'Preview')!
        .click();
      const firstFrame = document.querySelector<HTMLIFrameElement>(
        '#nsp-advanced-pdf-side-preview-frame',
      )!;
      editor.value += '<!-- dirty retry -->';
      editor.dispatchEvent(new Event('input', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(250);
      expect(requestSubmit).toHaveBeenCalledOnce();

      await vi.advanceTimersByTimeAsync(ADVANCED_PDF_SIDE_PREVIEW_TIMEOUT_MS);
      await vi.advanceTimersByTimeAsync(0);
      const secondFrame = document.querySelector<HTMLIFrameElement>(
        '#nsp-advanced-pdf-side-preview-frame',
      )!;
      expect(secondFrame).not.toBe(firstFrame);
      expect(requestSubmit).toHaveBeenCalledTimes(2);

      completeSidePreviewLoad(firstFrame);
      expect(document.querySelector<HTMLElement>('#nsp-advanced-pdf-side-preview > div')?.style.display)
        .toBe('flex');
      completeSidePreviewLoad(secondFrame);
      expect(document.querySelector<HTMLElement>('#nsp-advanced-pdf-side-preview > div')?.style.display)
        .toBe('none');
    } finally {
      cleanupAdvancedPdfRaccoDeck();
      vi.useRealTimers();
    }
  });

  it('treats iframe error as terminal and cancels pending work on cleanup', async () => {
    vi.useFakeTimers();
    try {
      const { action, form, requestSubmit } = nativeFixture();
      installAdvancedPdfRaccoDeck(document, url);
      const frame = startSidePreviewSubmission();
      frame.dispatchEvent(new Event('error'));
      expect(document.getElementById('nsp-advanced-pdf-preview-status')?.textContent)
        .toContain('could not load');
      expect(form.getAttribute('target')).toBe('native');
      expect(action.value).toBe('EDIT');
      expect(document.querySelector('#nsp-advanced-pdf-side-preview-frame')).toBeNull();
      expect(
        document.querySelector('[data-nsp-advanced-pdf-preview-placeholder="1"]'),
      ).not.toBeNull();

      Array.from(document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-toolbar button'))
        .find((candidate) => candidate.textContent === 'Preview')!
        .click();
      document.querySelector<HTMLIFrameElement>('#nsp-advanced-pdf-side-preview-frame')!
        .dispatchEvent(new Event('load'));
      expect(requestSubmit).toHaveBeenCalledTimes(2);
      cleanupAdvancedPdfRaccoDeck();
      await vi.advanceTimersByTimeAsync(ADVANCED_PDF_SIDE_PREVIEW_TIMEOUT_MS * 2);
      completeSidePreviewLoad(frame);
      expect(requestSubmit).toHaveBeenCalledTimes(2);
      expect(form.getAttribute('target')).toBe('native');
      expect(action.value).toBe('EDIT');
      expect(document.querySelector('#nsp-advanced-pdf-toolbar, #nsp-advanced-pdf-side-preview'))
        .toBeNull();
    } finally {
      cleanupAdvancedPdfRaccoDeck();
      vi.useRealTimers();
    }
  });

  it('ignores a native save control hidden by computed CSS', () => {
    document.body.innerHTML = `
      <h1>Advanced PDF</h1>
      <textarea><pdf/></textarea>
      <style>.hidden-native-save { display: none; }</style>
      <button class="hidden-native-save">Save</button>
      <button id="visible-native-save">Save</button>`;

    expect(findVisibleNativeControl('save', document)?.id).toBe('visible-native-save');
  });

  it('sizes the Classic side preview to a measurable native editor canvas', () => {
    nativeFixture();
    const nativeCanvas = document.querySelector<HTMLElement>('#pdftemplate-editor')!;
    vi.spyOn(nativeCanvas, 'getBoundingClientRect').mockReturnValue({
      bottom: 520,
      height: 520,
      left: 0,
      right: 700,
      top: 0,
      width: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);

    installAdvancedPdfRaccoDeck(document, url);
    const sideToggle = Array.from(document.querySelectorAll<HTMLLabelElement>('#nsp-advanced-pdf-toolbar label'))
      .find((label) => label.textContent?.includes('Side Preview'))!
      .querySelector<HTMLInputElement>('input')!;
    sideToggle.click();
    clickToolbarPreview();

    expect(document.querySelector<HTMLIFrameElement>('#nsp-advanced-pdf-side-preview-frame')?.style.height)
      .toBe('520px');
  });

  it('fills the viewport when NetSuite creates a temporarily unmeasurable TinyMCE late', async () => {
    nativeFixture();
    const nativeCanvas = document.querySelector<HTMLElement>('#pdftemplate-editor')!;
    const richTextEditor = document.createElement('div');
    richTextEditor.className = 'tox-tinymce uir-rteditor';
    richTextEditor.style.height = '400px';
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(1000);
    vi.spyOn(nativeCanvas, 'getBoundingClientRect').mockReturnValue({
      bottom: 650,
      height: 410,
      left: 0,
      right: 700,
      top: 240,
      width: 700,
      x: 0,
      y: 240,
      toJSON: () => ({}),
    } as DOMRect);
    vi.spyOn(richTextEditor, 'getBoundingClientRect').mockReturnValue({
      bottom: 0,
      height: 0,
      left: 0,
      right: 0,
      top: 281,
      width: 0,
      x: 0,
      y: 281,
      toJSON: () => ({}),
    } as DOMRect);

    installAdvancedPdfRaccoDeck(document, url);
    const toggle = sidePreviewToggle();
    toggle.click();
    clickToolbarPreview();
    // NetSuite creates TinyMCE asynchronously after the extension has already
    // installed and activated on the native editor host. Its inline 400px
    // height is available before its first measurable layout box.
    nativeCanvas.append(richTextEditor);
    await vi.waitFor(() => expect(richTextEditor.style.minHeight).toBe('695px'));

    expect(nativeCanvas.style.minHeight).toBe('736px');
    expect(richTextEditor.style.height).toBe('400px');
    expect(document.querySelector<HTMLElement>('#nsp-advanced-pdf-side-preview-divider')?.style.height)
      .toBe('736px');
    expect(document.querySelector<HTMLIFrameElement>('#nsp-advanced-pdf-side-preview-frame')?.style.height)
      .toBe('736px');

    toggle.click();
    expect(nativeCanvas.style.minHeight).toBe('');
    expect(richTextEditor.style.height).toBe('400px');
    expect(richTextEditor.style.minHeight).toBe('');
  });

  it('recalculates the native editor and TinyMCE heights after a viewport resize', () => {
    nativeFixture();
    const nativeCanvas = document.querySelector<HTMLElement>('#pdftemplate-editor')!;
    const richTextEditor = document.createElement('div');
    richTextEditor.className = 'tox-tinymce uir-rteditor';
    richTextEditor.style.height = '400px';
    nativeCanvas.append(richTextEditor);
    let viewportHeight = 1000;
    vi.spyOn(window, 'innerHeight', 'get').mockImplementation(() => viewportHeight);
    vi.spyOn(nativeCanvas, 'getBoundingClientRect').mockReturnValue({
      bottom: 650,
      height: 410,
      left: 0,
      right: 700,
      top: 240,
      width: 700,
      x: 0,
      y: 240,
      toJSON: () => ({}),
    } as DOMRect);
    vi.spyOn(richTextEditor, 'getBoundingClientRect').mockReturnValue({
      bottom: 681,
      height: 400,
      left: 0,
      right: 700,
      top: 281,
      width: 700,
      x: 0,
      y: 281,
      toJSON: () => ({}),
    } as DOMRect);

    installAdvancedPdfRaccoDeck(document, url);
    sidePreviewToggle().click();

    expect(nativeCanvas.style.minHeight).toBe('736px');
    expect(richTextEditor.style.minHeight).toBe('695px');

    viewportHeight = 800;
    window.dispatchEvent(new Event('resize'));

    expect(nativeCanvas.style.minHeight).toBe('536px');
    expect(richTextEditor.style.minHeight).toBe('495px');
    expect(document.querySelector<HTMLElement>('#nsp-advanced-pdf-side-preview-divider')?.style.height)
      .toBe('536px');
  });

  it('drags an explicit parent-relative vertical separator and clamps it to 25-75 percent', () => {
    const { editor } = nativeFixture();
    const desktop = document.getElementById('pdftemplate-desktop')!;
    vi.spyOn(desktop, 'getBoundingClientRect').mockReturnValue({
      bottom: 600,
      height: 500,
      left: 100,
      right: 1100,
      top: 100,
      width: 1000,
      x: 100,
      y: 100,
      toJSON: () => ({}),
    } as DOMRect);
    installAdvancedPdfRaccoDeck(document, url);
    Array.from(document.querySelectorAll<HTMLLabelElement>('#nsp-advanced-pdf-toolbar label'))
      .find((label) => label.textContent?.includes('Side Preview'))!
      .querySelector<HTMLInputElement>('input')!
      .click();
    const divider = document.getElementById('nsp-advanced-pdf-side-preview-divider')!;
    const preview = document.getElementById('nsp-advanced-pdf-side-preview')!;

    divider.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true,
      clientX: 650,
      pointerId: 1,
    }));
    window.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true,
      clientX: 1000,
      pointerId: 1,
    }));
    expect(preview.style.width).toBe('250px');
    expect(divider.getAttribute('aria-valuenow')).toBe('25');

    window.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true,
      clientX: 150,
      pointerId: 1,
    }));
    expect(preview.style.width).toBe('750px');
    expect(divider.getAttribute('aria-valuenow')).toBe('75');
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }));

    cleanupAdvancedPdfRaccoDeck();
    expect(editor.closest<HTMLElement>('#pdftemplate-editor')?.style.width).toBe('100%');
    expect(document.getElementById('nsp-advanced-pdf-side-preview-divider')).toBeNull();
  });

  it('preserves live preview, Preview, Save, Save & Edit and keyboard shortcuts without confirmations', async () => {
    const { requestSubmit } = nativeFixture();
    const nativePreview = vi.fn();
    const nativeSave = vi.fn();
    const confirm = vi.fn();
    document.getElementById('preview-btn')!.addEventListener('click', nativePreview);
    Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((candidate) => candidate.textContent === 'Save')!.addEventListener('click', nativeSave);
    Object.defineProperty(window, 'confirm', { configurable: true, value: confirm });
    installAdvancedPdfRaccoDeck(document, url);

    window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: 'p' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: 's' }));
    await vi.waitFor(() => expect(bridgeMocks.write).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'advancedPdfSaveEdit', templateId: '104' }),
    ));
    window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, shiftKey: true, key: 's' }));
    await vi.waitFor(() => expect(nativeSave).toHaveBeenCalledOnce());
    expect(nativePreview).toHaveBeenCalledOnce();
    expect(nativeSave).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
    expect(auditMocks.begin.mock.calls.map(([entry]) => entry.actionId)).toEqual([
      'save-edit-template',
      'save-template',
    ]);
    expect(auditMocks.complete.mock.calls.every(([, outcome]) => outcome.status === 'delegated-unobservable')).toBe(true);

    const labels = Array.from(document.querySelectorAll<HTMLLabelElement>('#nsp-advanced-pdf-toolbar label'));
    labels.find((label) => label.textContent?.includes('Side Preview'))!.querySelector<HTMLInputElement>('input')!.click();
    const firstFrame = document.querySelector<HTMLIFrameElement>('#nsp-advanced-pdf-side-preview-frame');
    expect(firstFrame).toBeNull();
    clickToolbarPreview();
    const submittedFrame = document.querySelector<HTMLIFrameElement>('#nsp-advanced-pdf-side-preview-frame')!;
    submittedFrame.dispatchEvent(new Event('load'));
    completeSidePreviewLoad(submittedFrame);
    labels.find((label) => label.textContent?.includes('Live Preview'))!.querySelector<HTMLInputElement>('input')!.click();
    document.querySelector<HTMLIFrameElement>('#nsp-advanced-pdf-side-preview-frame')!
      .dispatchEvent(new Event('load'));
    expect(requestSubmit).toHaveBeenCalledTimes(2);
  });

  it('keeps canonical and legacy IDs as one claimed installation without duplicate DOM', async () => {
    nativeFixture();
    const legacyNode = document.createElement('div');
    legacyNode.id = 'nsp-floating-pdf-buttons';
    document.body.append(legacyNode);
    const canonicalScope = new LifecycleScope();
    const legacyScope = new LifecycleScope();
    installAdvancedPdfRaccoDeck(document, url, { scope: canonicalScope });
    await legacyAdvancedPdf.onPageLoad?.({ scope: legacyScope, url });
    expect(document.querySelectorAll('#nsp-advanced-pdf-toolbar')).toHaveLength(1);
    expect(document.querySelectorAll('#nsp-advanced-pdf-side-preview')).toHaveLength(1);
    expect(document.getElementById('nsp-floating-pdf-buttons')).toBeNull();

    await legacyScope.dispose();
    expect(document.querySelectorAll('#nsp-advanced-pdf-toolbar')).toHaveLength(1);
    await canonicalScope.dispose();
    expect(document.querySelector('#nsp-advanced-pdf-toolbar')).toBeNull();
  });

  it('survives ten inert lifecycle refreshes without listeners, frames, styles or DOM duplication', async () => {
    const { form, requestSubmit, submit } = nativeFixture();
    const createElement = vi.spyOn(document, 'createElement');
    let scope: LifecycleScope | undefined;
    for (let cycle = 0; cycle < 10; cycle += 1) {
      await scope?.dispose();
      scope = new LifecycleScope();
      expect(installAdvancedPdfRaccoDeck(document, url, {
        scope,
        settings: {
          livePreviewByDefault: true,
          sidePreviewByDefault: true,
        },
      })).toBe(true);
      expect(document.querySelectorAll('#nsp-advanced-pdf-toolbar')).toHaveLength(1);
      expect(document.querySelectorAll('#nsp-advanced-pdf-side-preview')).toHaveLength(1);
      expect(document.querySelector('#nsp-advanced-pdf-side-preview-frame')).toBeNull();
      expect(document.querySelectorAll('[data-nsp-overlay-portal="1"]')).toHaveLength(1);
    }
    expect(requestSubmit).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(createElement.mock.calls.some(([tagName]) => tagName === 'iframe')).toBe(false);
    await scope?.dispose();
    expect(document.querySelector('#nsp-advanced-pdf-toolbar, #nsp-advanced-pdf-side-preview')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
    expect(form.getAttribute('target')).toBe('native');
  });

  it('serializes editor replacement rescans across ten WYSIWYG/source cycles and cleans listeners', async () => {
    fixture();
    const scope = new LifecycleScope();
    installAdvancedPdfRaccoDeck(document, url, { scope });
    let previous = document.querySelector<HTMLTextAreaElement>('#source')!;

    for (let cycle = 0; cycle < 10; cycle += 1) {
      const next = document.createElement('textarea');
      next.id = 'source';
      next.value = `<pdf>${'${record.id}'}<!-- cycle-${cycle} --></pdf>`;
      previous.replaceWith(next);
      await Promise.resolve();
      await Promise.resolve();

      await vi.waitFor(() => {
        if (!document.getElementById('nsp-advanced-pdf-suggestions')) {
          next.dispatchEvent(new KeyboardEvent('keydown', {
            bubbles: true,
            ctrlKey: true,
            key: ' ',
          }));
        }
        expect(
          document.querySelectorAll('#nsp-advanced-pdf-suggestions'),
          `autocomplete did not bind replacement cycle ${cycle}`,
        ).toHaveLength(1);
      }, { timeout: 2_000 });
      next.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
      expect(document.getElementById('nsp-advanced-pdf-suggestions')).toBeNull();

      previous.dispatchEvent(new KeyboardEvent('keydown', {
        bubbles: true,
        ctrlKey: true,
        key: ' ',
      }));
      expect(document.getElementById('nsp-advanced-pdf-suggestions')).toBeNull();
      previous = next;
    }

    await scope.dispose();
    previous.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true,
      ctrlKey: true,
      key: ' ',
    }));
    expect(document.getElementById('nsp-advanced-pdf-suggestions')).toBeNull();
    expect(document.querySelector('#nsp-advanced-pdf-toolbar, [data-nsp-overlay-portal]'))
      .toBeNull();
  });

  it('mounts inside an editor frame and keeps the top document untouched', () => {
    const frame = document.createElement('iframe'); document.body.append(frame);
    const framed = frame.contentDocument!;
    framed.body.innerHTML = '<h1>Advanced PDF/HTML Template</h1><textarea><pdf>${record.id}</pdf></textarea><button>Preview</button><button>Save</button>';
    expect(installAdvancedPdfRaccoDeck(framed, url)).toBe(true);
    expect(framed.querySelector('#nsp-advanced-pdf-toolbar')).not.toBeNull();
    expect(framed.querySelector('[data-nsp-overlay-portal="1"]')).not.toBeNull();
    expect(document.querySelector('#nsp-advanced-pdf-toolbar')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
    cleanupAdvancedPdfRaccoDeck(framed);
    expect(framed.querySelector('[data-nsp-overlay-portal="1"]')).toBeNull();
  });

  it('keeps NetSuite data as text and rejects unsafe preview/version URLs', async () => {
    fixture('<a data-preview-url="javascript:alert(1)">Preview payload</a>');
    const source = document.querySelector<HTMLTextAreaElement>('#source')!;
    source.value += '${<img src=x onerror=alert(1)>}';
    expect(findSameOriginPreviewUrl(document, 'https://td3050000.app.netsuite.com')).toBeUndefined();
    expect(advancedPdfVersionUrl('javascript:alert(1)', 1, 2)).toBeUndefined();
    expect(isAdvancedPdfEditor(document, 'https://evil.example/app/common/custom/advancedprint/pdftemplate.nl')).toBe(false);
    installAdvancedPdfRaccoDeck(document, url);
    source.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: ' ' }));
    await vi.waitFor(() => {
      expect(document.getElementById('nsp-advanced-pdf-suggestions')).not.toBeNull();
    });
    const menu = document.getElementById('nsp-advanced-pdf-suggestions')!;
    expect(menu.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(menu.querySelector('img, script')).toBeNull();
  });

  it.each([
    'https://td3050000.app.netsuite.com/app/common/custom/advancedprint/pdftemplate.nl',
    'https://td3050000.app.netsuite.com/app/common/custom/advancedprint/pdftemplate.nl?id=104&id=105',
    'https://td3050000.app.netsuite.com/app/common/custom/advancedprint/other.nl?id=104',
    'https://evil.example/app/common/custom/advancedprint/pdftemplate.nl?id=104',
  ])('does not install or read MAIN without one exact correlated template id: %s', async (invalidUrl) => {
    fixture();
    expect(installAdvancedPdfRaccoDeck(document, invalidUrl)).toBe(false);
    await Promise.resolve();
    expect(bridgeMocks.read).not.toHaveBeenCalled();
    expect(document.getElementById('nsp-advanced-pdf-toolbar')).toBeNull();
  });

  it('claims the toolbar and autocomplete through menu-safe overlay contracts', async () => {
    fixture('<nav id="native-menu" style="position:fixed;z-index:100">Menu</nav>');
    installAdvancedPdfRaccoDeck(document, url);

    const toolbarHost = document.querySelector<HTMLElement>(
      '[data-nsp-overlay-owner="advanced-pdf-template-documenter"][data-nsp-overlay-slot="toolbar"]',
    )!;
    expect(toolbarHost.dataset.nspOverlayLayer).toBe('panel');
    expect(toolbarHost.dataset.nspOverlayLane).toBe('bottom-end');
    expect(toolbarHost.querySelector(`#${'nsp-advanced-pdf-toolbar'}`)).not.toBeNull();
    expect(document.getElementById('nsp-advanced-pdf-toolbar')?.style.zIndex).toBe('');

    const target = document.querySelector<HTMLTextAreaElement>('#source')!;
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        ctrlKey: true,
        key: ' ',
      }),
    );
    await vi.waitFor(() => {
      expect(document.getElementById('nsp-advanced-pdf-suggestions')).not.toBeNull();
    });
    const autocompleteHost = document.querySelector<HTMLElement>(
      '[data-nsp-overlay-owner="advanced-pdf-template-documenter"][data-nsp-overlay-slot="autocomplete"]',
    )!;
    expect(autocompleteHost.dataset.nspOverlayLayer).toBe('panel');
    expect(autocompleteHost.dataset.nspOverlayLane).toBe('free');
    expect(document.getElementById('nsp-advanced-pdf-suggestions')?.style.zIndex).toBe('');

    const portal = document.querySelector<HTMLElement>('[data-nsp-overlay-portal]')!;
    const nativeMenu = document.getElementById('native-menu')!;
    expect(Number(portal.dataset.nspOverlayCeiling)).toBe(
      NETSUITE_MENU_SAFE_Z_INDEX_MAX,
    );
    expect(Number(portal.style.zIndex)).toBeLessThan(
      Number(nativeMenu.style.zIndex),
    );
    for (const host of portal.querySelectorAll<HTMLElement>(
      '[data-nsp-overlay-layer]',
    )) {
      expect(Number(host.style.zIndex)).toBeLessThanOrEqual(
        NETSUITE_MENU_SAFE_Z_INDEX_MAX,
      );
    }

    target.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }),
    );
    expect(document.getElementById('nsp-advanced-pdf-suggestions')).toBeNull();
    expect(
      document.querySelector(
        '[data-nsp-overlay-owner="advanced-pdf-template-documenter"][data-nsp-overlay-slot="autocomplete"]',
      ),
    ).toBeNull();
    expect(document.getElementById('nsp-advanced-pdf-toolbar')).not.toBeNull();

    cleanupAdvancedPdfRaccoDeck();
    cleanupAdvancedPdfRaccoDeck();
    expect(document.querySelector('[data-nsp-overlay-portal]')).toBeNull();
  });

  it('uses an overlay/free lease for floating preview and cleans it on close and error', () => {
    fixture('<a href="/app/site/preview.nl?id=1">Preview link</a>');
    vi.spyOn(HTMLIFrameElement.prototype, 'src', 'set').mockImplementation(
      () => undefined,
    );
    installAdvancedPdfRaccoDeck(document, url);
    const preview = Array.from(
      document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-toolbar button'),
    ).find((candidate) => candidate.textContent === 'Preview')!;

    preview.click();
    let previewHost = document.querySelector<HTMLElement>(
      '[data-nsp-overlay-owner="advanced-pdf-template-documenter"][data-nsp-overlay-slot="floating-preview"]',
    )!;
    expect(previewHost.dataset.nspOverlayLayer).toBe('overlay');
    expect(previewHost.dataset.nspOverlayLane).toBe('free');
    expect(document.getElementById('nsp-advanced-pdf-preview')?.style.zIndex).toBe('');

    Array.from(
      document.querySelectorAll<HTMLButtonElement>('#nsp-advanced-pdf-preview button'),
    ).find((candidate) => candidate.textContent === 'Close')!.click();
    expect(document.getElementById('nsp-advanced-pdf-preview')).toBeNull();
    expect(
      document.querySelector(
        '[data-nsp-overlay-owner="advanced-pdf-template-documenter"][data-nsp-overlay-slot="floating-preview"]',
      ),
    ).toBeNull();

    preview.click();
    previewHost = document.querySelector<HTMLElement>(
      '[data-nsp-overlay-owner="advanced-pdf-template-documenter"][data-nsp-overlay-slot="floating-preview"]',
    )!;
    previewHost.querySelector('iframe')!.dispatchEvent(new Event('error'));
    expect(document.getElementById('nsp-advanced-pdf-preview')).toBeNull();
    expect(previewHost.isConnected).toBe(false);
  });

  it('keeps side preview in native layout with a reversible sticky marker', () => {
    nativeFixture();
    installAdvancedPdfRaccoDeck(document, url);

    const sidePreview = document.getElementById('nsp-advanced-pdf-side-preview')!;
    expect(sidePreview.parentElement?.id).toBe('pdftemplate-desktop');
    expect(sidePreview.dataset.nspOverlayLayer).toBe('sticky');
    expect(sidePreview.dataset.nspOverlayDepth).toBe('0');
    expect(sidePreview.style.zIndex).toBe(String(Z_INDEX.sticky));
    expect(sidePreview.closest('[data-nsp-overlay-portal]')).toBeNull();

    cleanupAdvancedPdfRaccoDeck();
    expect(document.querySelector('[data-nsp-overlay-portal]')).toBeNull();
  });
  it('reuses migrated legacy settings with canonical precedence and bounded dimensions', () => {
    expect(resolveAdvancedPdfRuntimeSettings({
      livePreview: true,
      livePreviewDelay: 10,
      previewWidth: 99,
      sidePreviewByDefault: false,
      sidePreviewEnabled: true,
    })).toEqual({
      livePreviewByDefault: true,
      livePreviewDelayMs: 250,
      previewWidthPercent: 75,
      sidePreviewByDefault: false,
    });
  });
});
