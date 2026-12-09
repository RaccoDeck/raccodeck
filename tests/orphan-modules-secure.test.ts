// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { requestFileCabinetUpload } from '../src/core/write/filing-cabinet-upload-session';

const filingAuditMocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  begin: vi.fn(),
  complete: vi.fn(),
}));

vi.mock('../src/core/storage/write-power-mode', async () => {
  const actual = await vi.importActual<typeof import('../src/core/storage/write-power-mode')>(
    '../src/core/storage/write-power-mode',
  );
  return {
    ...actual,
    authorizeHighRiskDelegation: filingAuditMocks.authorize,
    beginHighRiskAction: filingAuditMocks.begin,
    completeHighRiskAction: filingAuditMocks.complete,
  };
});

import filingCabinetUploadEntry, {
  buildFilingBatchInterruptionMessage,
  buildNativeFilingUploadAuditInput,
  buildFilingCabinetUploadUrl,
  delegateNativeFilingUploadAudited,
  getFilingCabinetBatchFingerprint,
  hasExactNativeFilingUploadTarget,
  markFilingCabinetBatchUnresolved,
  MAX_FILING_CABINET_BATCH_FILES,
  MAX_FILING_CABINET_FILE_BYTES,
  releaseFilingCabinetBatch,
  reserveFilingCabinetBatch,
  resetFilingCabinetBatchGuardsForTests,
  validateFilingCabinetUploadBatch,
} from '../src/modules/filing-cabinet-upload/secured-entry';
import filingCabinetUploadPublicEntry from '../src/modules/filing-cabinet-upload/module.entry';
import { filingCabinetUploadManifest } from '../src/modules/filing-cabinet-upload/module.manifest';
import quickSearchCreationEntry from '../src/modules/quick-search-creation/module.entry';
import searchFormulaAutocompleteEntry from '../src/modules/search-formula-autocomplete/module.entry';
import wfColouredTransitionsEntry from '../src/modules/wf-coloured-transitions/module.entry';

const SEARCH_URL = 'https://td3050000.app.netsuite.com/app/common/search/search.nl?cu=T&searchtype=Transaction';
const WORKFLOW_URL = 'https://td3050000.app.netsuite.com/app/common/workflow/setup/workflow.nl?id=9';
let restoreIFrameNavigation: (() => void) | undefined;
let stubbedIFrameUrls = new WeakMap<HTMLIFrameElement, string>();
let filingIntentSequence = 0;

function asFileList(files: readonly File[]): FileList {
  return {
    0: files[0],
    length: files.length,
    item: (index: number) => files[index] ?? null,
  } as unknown as FileList;
}

function installNativeTransferStub(): void {
  vi.stubGlobal('DataTransfer', class {
    private selected: File[] = [];

    readonly items = {
      add: (file: File) => {
        this.selected = [file];
        return file;
      },
    };

    get files(): FileList {
      return asFileList(this.selected);
    }
  });
}

function setFilingUploadFixture(folderId = '42'): {
  form: HTMLFormElement;
  input: HTMLInputElement;
  save: HTMLButtonElement;
  setSelection(file: File): void;
} {
  document.head.innerHTML = '<base href="https://td3050000.app.netsuite.com/">';
  document.body.innerHTML = `
    <form action="/app/common/media/mediaitem.nl?folder=${folderId}" method="post" enctype="multipart/form-data">
      <input id="upload" type="file" name="mediafile">
      <button id="save" type="submit">Add File</button>
    </form>
  `;
  installNativeTransferStub();
  const form = document.querySelector<HTMLFormElement>('form')!;
  const input = document.querySelector<HTMLInputElement>('#upload')!;
  const save = document.querySelector<HTMLButtonElement>('#save')!;
  let selection: FileList | undefined;
  Object.defineProperty(input, 'files', {
    configurable: true,
    get: () => selection,
    set: (value: FileList) => { selection = value; },
  });
  return {
    form,
    input,
    save,
    setSelection(file: File) {
      selection = asFileList([file]);
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
  };
}

beforeEach(() => {
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(
    'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42',
  );
  resetFilingCabinetBatchGuardsForTests(document);
  filingIntentSequence = 0;
  filingAuditMocks.begin.mockReset().mockImplementation(async (input) => ({
    ...input,
    account: '3050000',
    environment: 'test-drive',
    id: `filing-intent-${++filingIntentSequence}`,
    profile: 'classic',
    resultPreview: input.result ?? 'Intent recorded.',
    role: input.role ?? 'unknown',
    schemaVersion: 2,
    status: 'intent-recorded',
    targetLabel: input.target,
    timestamp: new Date().toISOString(),
  }));
  filingAuditMocks.authorize.mockReset().mockImplementation(async (intent, authorization) => ({
    ...intent,
    resultPreview: authorization.result,
    status: 'delegation-authorized',
  }));
  filingAuditMocks.complete.mockReset().mockImplementation(async (intent, outcome) => ({
    ...intent,
    resultPreview: outcome.result,
    status: outcome.status,
  }));
});

function stubIFrameNavigation(): void {
  restoreIFrameNavigation?.();
  const descriptor = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src');
  stubbedIFrameUrls = new WeakMap<HTMLIFrameElement, string>();
  Object.defineProperty(HTMLIFrameElement.prototype, 'src', {
    configurable: true,
    get(this: HTMLIFrameElement) {
      return 'about:blank';
    },
    set(this: HTMLIFrameElement, value: string) {
      stubbedIFrameUrls.set(this, new URL(value, location.href).toString());
    },
  });
  restoreIFrameNavigation = () => {
    if (descriptor) Object.defineProperty(HTMLIFrameElement.prototype, 'src', descriptor);
    else delete (HTMLIFrameElement.prototype as Partial<HTMLIFrameElement>).src;
    restoreIFrameNavigation = undefined;
  };
}

function stubbedIFrameUrl(frame: HTMLIFrameElement): string | undefined {
  return stubbedIFrameUrls.get(frame);
}

function addSearchType(name: string, href: string): HTMLAnchorElement {
  const anchor = document.createElement('a');
  anchor.textContent = name;
  anchor.href = href;
  document.getElementById('__tab')?.appendChild(anchor);
  return anchor;
}

function setQuickSearchFixture(): void {
  document.body.replaceChildren();
  const title = document.createElement('div');
  title.id = 'div__pt_title';
  const pageTitle = document.createElement('span');
  pageTitle.className = 'pt_title';
  pageTitle.textContent = 'Search';
  title.appendChild(pageTitle);
  const tab = document.createElement('div');
  tab.id = '__tab';
  document.body.append(title, tab);
}

function setFormulaFixture(options: unknown[]): HTMLTextAreaElement {
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(SEARCH_URL);
  document.body.replaceChildren();
  const table = document.createElement('table');
  const row = document.createElement('tr');
  const cell = document.createElement('td');
  const formula = document.createElement('textarea');
  formula.id = 'formula';
  cell.appendChild(formula);
  row.appendChild(cell);
  table.appendChild(row);

  const select = document.createElement('div');
  select.className = 'ns-dropdown';
  select.dataset.name = 'field';
  select.dataset.options = JSON.stringify(options);
  document.body.append(table, select);
  return formula;
}

afterEach(async () => {
  await filingCabinetUploadEntry.onDisable?.();
  restoreIFrameNavigation?.();
  await quickSearchCreationEntry.onDisable?.();
  await searchFormulaAutocompleteEntry.onDisable?.();
  await wfColouredTransitionsEntry.onDisable?.();
  vi.unstubAllGlobals();
  document.documentElement.innerHTML = '<head></head><body></body>';
});

describe('secured orphan modules', () => {
  it('keeps File Cabinet batch upload disabled by default and activation-gated as a write feature', () => {
    expect(filingCabinetUploadManifest.defaultEnabled).toBe(false);
    expect(filingCabinetUploadManifest.riskLevel).toBe('write');
  });

  it('bounds the File Cabinet native upload target to the exact authenticated folder page', () => {
    document.body.innerHTML = `
      <div id="medialisthdr_t">
        <a href="/app/common/media/mediaitemfolders.nl?folder=-15">SuiteScripts</a>
      </div>
    `;
    expect(buildFilingCabinetUploadUrl(
      'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?sc=-63',
      document,
    )).toBe(
      'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=-15',
    );
    expect(buildFilingCabinetUploadUrl(
      'https://outside.example/app/common/media/mediaitemfolders.nl?folder=2',
      document,
    )).toBeUndefined();
    expect(buildFilingCabinetUploadUrl(
      'http://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=2',
      document,
    )).toBeUndefined();
    expect(buildFilingCabinetUploadUrl(
      'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=2',
      document,
    )).toBeUndefined();
    document.body.innerHTML = '';
    expect(buildFilingCabinetUploadUrl(
      'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?sc=-63',
      document,
    )).toBe('https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=0');
    expect(buildFilingCabinetUploadUrl(
      'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl',
      document,
    )).toBe('https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=0');
    expect(buildFilingCabinetUploadUrl(
      'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=0',
      document,
    )).toBe('https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=0');
    expect(buildFilingCabinetUploadUrl(
      'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=not-a-folder',
      document,
    )).toBeUndefined();
  });

  it('accepts a bounded multi-file batch and rejects path-like names, oversized files, and unbounded drops', () => {
    const first = new File(['one'], 'first.js', { type: 'text/javascript' });
    const second = new File(['two'], 'second.xml', { type: 'application/xml' });
    expect(validateFilingCabinetUploadBatch([first, second])).toEqual({
      ok: true,
      files: [first, second],
    });
    expect(validateFilingCabinetUploadBatch([
      { name: '../escape.js', size: 1, type: 'text/javascript' } as File,
    ])).toEqual({ ok: false, reason: 'invalid-file-name' });
    for (const name of ['   ', '.', '..', '  ..  ']) {
      expect(validateFilingCabinetUploadBatch([
        { name, size: 1, type: 'text/plain' } as File,
      ])).toEqual({ ok: false, reason: 'invalid-file-name' });
    }
    expect(validateFilingCabinetUploadBatch([
      {
        name: 'large.bin',
        size: MAX_FILING_CABINET_FILE_BYTES + 1,
        type: 'application/octet-stream',
      } as File,
    ])).toEqual({ ok: false, reason: 'file-too-large' });
    expect(validateFilingCabinetUploadBatch(
      Array.from(
        { length: MAX_FILING_CABINET_BATCH_FILES + 1 },
        (_value, index) => ({ name: `${index}.txt`, size: 1, type: 'text/plain' }) as File,
      ),
    )).toEqual({ ok: false, reason: 'too-many-files' });
  });

  it('builds a complete V2 audit intent without retaining file contents or names', () => {
    const pageUrl =
      'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
    const uploadUrl =
      'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=42';
    const file = new File(['private contents'], 'private-report.csv', { type: 'text/csv' });
    const audit = buildNativeFilingUploadAuditInput(file, pageUrl, uploadUrl, 'Administrator');

    expect(audit).toMatchObject({
      actionId: 'delegate-native-upload-create',
      featureId: 'filing-cabinet-upload',
      operation: 'fileCreate',
      pageUrl: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl',
      role: 'Administrator',
      target: expect.stringMatching(/^folder-id-sha256:[a-f0-9]{64}$/),
      targetUrl: 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl',
      safeguards: {
        dryRun: false,
        payload: { marker: 'native-filing-upload' },
      },
    });
    expect(audit).not.toHaveProperty('status');
    expect(audit.safeguards.payload.hash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(JSON.stringify(audit)).not.toContain(file.name);
    expect(JSON.stringify(audit)).not.toContain('private contents');
  });

  it('delegates through the exact native input only after durable intent and outcome audit', async () => {
    const uploadUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=42';
    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
    const { input, save } = setFilingUploadFixture();
    const role = document.createElement('div');
    role.dataset.roleName = 'Administrator';
    document.body.append(role);
    const file = new File(['safe'], 'safe.js', { type: 'text/javascript' });
    const events: string[] = [];
    input.addEventListener('input', () => events.push('input'));
    input.addEventListener('change', () => events.push('change'));
    save.addEventListener('click', () => events.push('click'));
    filingAuditMocks.begin.mockImplementationOnce(async (inputAudit) => {
      events.push('audit-intent');
      return {
        ...inputAudit,
        id: 'filing-intent-success',
        resultPreview: inputAudit.result,
        schemaVersion: 2,
        status: 'intent-recorded',
        targetLabel: inputAudit.target,
        timestamp: new Date().toISOString(),
      };
    });
    filingAuditMocks.authorize.mockImplementationOnce(async (intent, authorization) => {
      events.push('audit-authorized');
      return { ...intent, resultPreview: authorization.result, status: 'delegation-authorized' };
    });
    filingAuditMocks.complete.mockImplementationOnce(async (intent, outcome) => {
      events.push('audit-delegated');
      return { ...intent, resultPreview: outcome.result, status: outcome.status };
    });

    expect(hasExactNativeFilingUploadTarget(document, uploadUrl)).toBe(true);
    await delegateNativeFilingUploadAudited(
      file,
      document,
      pageUrl,
      uploadUrl,
      new AbortController().signal,
      () => true,
    );
    expect(events).toEqual([
      'input',
      'change',
      'audit-intent',
      'audit-authorized',
      'click',
      'audit-delegated',
    ]);
    expect(filingAuditMocks.complete).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'delegated-unobservable' }),
    );
    expect(filingAuditMocks.begin).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'Administrator' }),
    );
  });

  it('recognizes and delegates the exact native target inside an iframe document realm', async () => {
    const uploadUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=42';
    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const frameDocument = frame.contentDocument!;
    frameDocument.head.innerHTML = '<base href="https://td3050000.app.netsuite.com/">';
    frameDocument.body.innerHTML = `
      <form action="/app/common/media/mediaitem.nl?folder=42" method="post" enctype="multipart/form-data">
        <input id="frame-upload" type="file" name="mediafile">
        <button id="frame-save" type="submit">Add File</button>
      </form>
    `;
    installNativeTransferStub();
    const input = frameDocument.querySelector<HTMLInputElement>('#frame-upload')!;
    vi.stubGlobal('HTMLElement', class ForeignHTMLElement {});
    vi.stubGlobal('HTMLInputElement', class ForeignHTMLInputElement {});
    vi.stubGlobal('HTMLButtonElement', class ForeignHTMLButtonElement {});
    vi.stubGlobal('HTMLFormElement', class ForeignHTMLFormElement {});
    expect(input).not.toBeInstanceOf(globalThis.HTMLInputElement);
    const save = frameDocument.querySelector<HTMLButtonElement>('#frame-save')!;
    const clicks = vi.fn();
    save.addEventListener('click', (event) => {
      event.preventDefault();
      clicks();
    });
    expect(hasExactNativeFilingUploadTarget(frameDocument, uploadUrl)).toBe(true);
    await delegateNativeFilingUploadAudited(
      new File(['safe'], 'safe.js', { type: 'text/javascript' }),
      frameDocument,
      pageUrl,
      uploadUrl,
      new AbortController().signal,
      () => true,
    );
    expect(clicks).toHaveBeenCalledOnce();
  });

  it('blocks Filing when a native selection event mutates the functional target', async () => {
    const uploadUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=42';
    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
    const { form, input, save } = setFilingUploadFixture();
    const events: string[] = [];
    const clicks = vi.fn(() => events.push('click'));
    input.addEventListener('input', () => {
      events.push('input');
      form.action = '/app/common/media/mediaitem.nl?folder=99';
    });
    input.addEventListener('change', () => events.push('change'));
    save.addEventListener('click', clicks);
    filingAuditMocks.begin.mockImplementationOnce(async (auditInput) => {
      events.push('audit-intent');
      return { ...auditInput, id: 'filing-input-mutation', status: 'intent-recorded' };
    });
    filingAuditMocks.authorize.mockImplementationOnce(async (intent, authorization) => {
      events.push('audit-authorized');
      return { ...intent, resultPreview: authorization.result, status: 'delegation-authorized' };
    });

    await expect(delegateNativeFilingUploadAudited(
      new File(['safe'], 'safe.js', { type: 'text/javascript' }),
      document,
      pageUrl,
      uploadUrl,
      new AbortController().signal,
      () => true,
    )).rejects.toThrow('exact native NetSuite upload target is unavailable');

    expect(events).toEqual(['input', 'change']);
    expect(form.action).toContain('folder=99');
    expect(clicks).not.toHaveBeenCalled();
    expect(filingAuditMocks.begin).not.toHaveBeenCalled();
  });

  it('keeps an interrupted Filing batch locked until reload and gives precise anti-retry guidance', async () => {
    const message = buildFilingBatchInterruptionMessage({
      currentEffectStarted: true,
      currentFileIndex: 1,
      currentFileName: 'second.js',
      delegatedCount: 1,
      reason: 'The native upload navigation timed out.',
      totalCount: 3,
    });
    expect(message).toContain('1/3 file(s) were delegated');
    expect(message).toContain('"second.js" may already have been submitted');
    expect(message).toContain('1 file(s) were not attempted');
    expect(message).toContain('Do not drop this batch again');

    const status = document.createElement('p');
    const frame = document.createElement('iframe');
    const files = [new File(['safe'], 'second.js')];
    const uploadUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=42';
    const fingerprint = getFilingCabinetBatchFingerprint(uploadUrl, files)!;
    expect(reserveFilingCabinetBatch(document, fingerprint)).toEqual({ state: 'reserved' });
    markFilingCabinetBatchUnresolved(document, fingerprint, message);
    const entry = filingCabinetUploadEntry as unknown as {
      iframe?: HTMLIFrameElement;
      pageDocument?: Document;
      status?: HTMLParagraphElement;
      uploadBatch(request: {
        document: Document;
        files: readonly File[];
        folderId: string;
        isCurrent: () => boolean;
        pageUrl: string;
        signal: AbortSignal;
      }): Promise<unknown>;
    };
    entry.status = status;
    entry.iframe = frame;
    entry.pageDocument = document;
    await entry.uploadBatch({
      document,
      files,
      folderId: '42',
      isCurrent: () => true,
      pageUrl: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42',
      signal: new AbortController().signal,
    });
    expect(status.textContent).toBe(message);
    expect(filingAuditMocks.begin).not.toHaveBeenCalled();
  });

  it('keeps Filing in-flight and unknown batch guards across disable/remount', async () => {
    const uploadUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=42';
    const firstFiles = [new File(['first'], 'first.js', { type: 'text/javascript' })];
    const first = getFilingCabinetBatchFingerprint(uploadUrl, firstFiles)!;
    expect(reserveFilingCabinetBatch(document, first)).toEqual({ state: 'reserved' });

    await filingCabinetUploadEntry.onDisable?.();
    expect(reserveFilingCabinetBatch(document, first)).toEqual({ state: 'in-flight' });

    const unknownMessage = 'Outcome unknown; verify File Cabinet before retry.';
    markFilingCabinetBatchUnresolved(document, first, unknownMessage);
    await filingCabinetUploadEntry.onDisable?.();
    expect(reserveFilingCabinetBatch(document, first)).toEqual({
      message: unknownMessage,
      state: 'unresolved',
    });

    const second = getFilingCabinetBatchFingerprint(
      uploadUrl,
      [new File(['second'], 'second.js', { type: 'text/javascript' })],
    )!;
    expect(reserveFilingCabinetBatch(document, second)).toEqual({ state: 'reserved' });
    releaseFilingCabinetBatch(document, second);
  });

  it('rejects altered, external, script, hidden, or ambiguous native upload forms', () => {
    const uploadUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=42';
    for (const action of [
      'https://outside.example/app/common/media/mediaitem.nl',
      'javascript:alert(1)',
      '/app/common/media/other.nl',
      '/app/common/media/mediaitem.nl?folder=41',
      '/app/common/media/mediaitem.nl',
    ]) {
      document.body.innerHTML = `<form action="${action}"><input type="file" name="mediafile"><button>Add File</button></form>`;
      expect(hasExactNativeFilingUploadTarget(document, uploadUrl)).toBe(false);
    }
    document.body.innerHTML = '<form style="display:none"><input type="file" name="mediafile"><button>Add File</button></form>';
    expect(hasExactNativeFilingUploadTarget(document, uploadUrl)).toBe(false);
    document.body.innerHTML = '<form><input type="file" name="mediafile"><button>Add File</button><button>Save</button></form>';
    expect(hasExactNativeFilingUploadTarget(document, uploadUrl)).toBe(false);
    document.body.innerHTML = '<form><input type="file" name="mediafile"><input type="file"><button>Add File</button></form>';
    expect(hasExactNativeFilingUploadTarget(document, uploadUrl)).toBe(false);
  });

  it('accepts the live File Cabinet form shape with a hidden folder and equivalent primary and secondary Save controls', () => {
    const uploadUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=42';
    document.head.innerHTML = '<base href="https://td3050000.app.netsuite.com/">';
    document.body.innerHTML = `
      <form id="main_form" action="/app/common/media/mediaitem.nl" method="post" enctype="multipart/form-data">
        <input name="folder" value="42">
        <input type="file" name="mediafile">
        <button id="btn_multibutton_submitter">Save</button>
        <button id="btn_secondarymultibutton_submitter">Save</button>
      </form>
    `;

    const folder = document.querySelector<HTMLInputElement>('input[name="folder"]')!;
    const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(hasExactNativeFilingUploadTarget(document, uploadUrl)).toBe(true);
    fileInput.name = '';
    expect(hasExactNativeFilingUploadTarget(document, uploadUrl)).toBe(false);
    fileInput.name = 'other';
    expect(hasExactNativeFilingUploadTarget(document, uploadUrl)).toBe(false);
    fileInput.name = 'mediafile';
    folder.value = '41';
    expect(hasExactNativeFilingUploadTarget(document, uploadUrl)).toBe(false);
    folder.value = '42';
    folder.name = '';
    folder.id = 'folder';
    expect(hasExactNativeFilingUploadTarget(document, uploadUrl)).toBe(false);
    folder.name = 'folder';
    folder.disabled = true;
    expect(hasExactNativeFilingUploadTarget(document, uploadUrl)).toBe(false);
  });

  it('aborts after intent storage and never clicks the native upload control', async () => {
    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
    const uploadUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=42';
    const { save } = setFilingUploadFixture();
    const file = new File(['safe'], 'safe.js', { type: 'text/javascript' });
    const controller = new AbortController();
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    let releaseIntent: (() => void) | undefined;
    filingAuditMocks.begin.mockImplementationOnce((inputAudit) => new Promise((resolve) => {
      releaseIntent = () => resolve({
        ...inputAudit,
        id: 'filing-intent-abort',
        status: 'intent-recorded',
      });
    }));

    const delegation = delegateNativeFilingUploadAudited(
      file,
      document,
      pageUrl,
      uploadUrl,
      controller.signal,
      () => true,
    );
    await vi.waitFor(() => expect(filingAuditMocks.begin).toHaveBeenCalledOnce());
    controller.abort();
    releaseIntent?.();

    await expect(delegation).rejects.toMatchObject({ name: 'AbortError' });
    expect(clicks).not.toHaveBeenCalled();
    expect(filingAuditMocks.complete).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'cancelled' }),
    );
  });

  it('blocks when the exact folder target changes while intent storage is pending', async () => {
    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
    const uploadUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=42';
    const { form, save } = setFilingUploadFixture();
    const file = new File(['safe'], 'safe.js', { type: 'text/javascript' });
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    let releaseIntent: (() => void) | undefined;
    filingAuditMocks.begin.mockImplementationOnce((inputAudit) => new Promise((resolve) => {
      releaseIntent = () => resolve({
        ...inputAudit,
        id: 'filing-intent-target-change',
        status: 'intent-recorded',
      });
    }));

    const delegation = delegateNativeFilingUploadAudited(
      file,
      document,
      pageUrl,
      uploadUrl,
      new AbortController().signal,
      () => true,
    );
    await vi.waitFor(() => expect(filingAuditMocks.begin).toHaveBeenCalledOnce());
    form.action = '/app/common/media/mediaitem.nl?folder=41';
    releaseIntent?.();

    await expect(delegation).rejects.toThrow('exact native NetSuite upload target changed');
    expect(clicks).not.toHaveBeenCalled();
    expect(filingAuditMocks.complete).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'blocked' }),
    );
  });

  it('revalidates the selected File object after authorization storage', async () => {
    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
    const uploadUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=42';
    const fixture = setFilingUploadFixture();
    const file = new File(['safe'], 'safe.js', { type: 'text/javascript' });
    const replacement = new File(['other'], 'other.js', { type: 'text/javascript' });
    const clicks = vi.fn();
    fixture.save.addEventListener('click', clicks);
    let releaseAuthorization: (() => void) | undefined;
    filingAuditMocks.authorize.mockImplementationOnce((intent, authorization) => new Promise((resolve) => {
      releaseAuthorization = () => resolve({
        ...intent,
        resultPreview: authorization.result,
        status: 'delegation-authorized',
      });
    }));

    const delegation = delegateNativeFilingUploadAudited(
      file,
      document,
      pageUrl,
      uploadUrl,
      new AbortController().signal,
      () => true,
    );
    await vi.waitFor(() => expect(filingAuditMocks.authorize).toHaveBeenCalledOnce());
    fixture.setSelection(replacement);
    releaseAuthorization?.();

    await expect(delegation).rejects.toThrow('exact native NetSuite upload target changed');
    expect(clicks).not.toHaveBeenCalled();
    expect(filingAuditMocks.complete).toHaveBeenCalledOnce();
    expect(filingAuditMocks.complete).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'blocked' }),
    );
  });

  it('blocks when the active page or iframe document changes during authorization storage', async () => {
    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
    const uploadUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=42';
    const { save } = setFilingUploadFixture();
    const file = new File(['safe'], 'safe.js', { type: 'text/javascript' });
    const clicks = vi.fn();
    let contextCurrent = true;
    let releaseAuthorization: (() => void) | undefined;
    save.addEventListener('click', clicks);
    filingAuditMocks.authorize.mockImplementationOnce((intent, authorization) => new Promise((resolve) => {
      releaseAuthorization = () => resolve({
        ...intent,
        resultPreview: authorization.result,
        status: 'delegation-authorized',
      });
    }));

    const delegation = delegateNativeFilingUploadAudited(
      file,
      document,
      pageUrl,
      uploadUrl,
      new AbortController().signal,
      () => contextCurrent,
    );
    await vi.waitFor(() => expect(filingAuditMocks.authorize).toHaveBeenCalledOnce());
    contextCurrent = false;
    releaseAuthorization?.();

    await expect(delegation).rejects.toThrow('exact native NetSuite upload target changed');
    expect(clicks).not.toHaveBeenCalled();
    expect(filingAuditMocks.complete).toHaveBeenCalledOnce();
    expect(filingAuditMocks.complete).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'blocked' }),
    );
  });

  it('blocks same-node functional target mutation after Filing authorization', async () => {
    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
    const uploadUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=42';
    const { form, input, save } = setFilingUploadFixture();
    const file = new File(['safe'], 'safe.js', { type: 'text/javascript' });
    const clicks = vi.fn();
    const intents = vi.fn();
    let releaseAuthorization: (() => void) | undefined;
    save.addEventListener('click', clicks);
    input.addEventListener('nsp:native-file-upload-intent', intents);
    filingAuditMocks.authorize.mockImplementationOnce((intent, authorization) => new Promise((resolve) => {
      releaseAuthorization = () => resolve({
        ...intent,
        resultPreview: authorization.result,
        status: 'delegation-authorized',
      });
    }));

    const delegation = delegateNativeFilingUploadAudited(
      file, document, pageUrl, uploadUrl, new AbortController().signal, () => true,
    );
    await vi.waitFor(() => expect(filingAuditMocks.authorize).toHaveBeenCalledOnce());
    form.method = 'get';
    releaseAuthorization?.();

    await expect(delegation).rejects.toThrow('exact native NetSuite upload target changed');
    expect(intents).not.toHaveBeenCalled();
    expect(clicks).not.toHaveBeenCalled();
    expect(filingAuditMocks.complete).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'blocked' }),
    );
  });

  it('blocks a live Filing role change after authorization and before its intent event', async () => {
    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
    const uploadUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=42';
    const { input, save } = setFilingUploadFixture();
    const file = new File(['safe'], 'safe.js', { type: 'text/javascript' });
    let currentRole = 'Administrator';
    const clicks = vi.fn();
    const intents = vi.fn();
    let releaseAuthorization: (() => void) | undefined;
    save.addEventListener('click', clicks);
    input.addEventListener('nsp:native-file-upload-intent', intents);
    filingAuditMocks.authorize.mockImplementationOnce((intent, authorization) => new Promise((resolve) => {
      releaseAuthorization = () => resolve({
        ...intent,
        resultPreview: authorization.result,
        status: 'delegation-authorized',
      });
    }));

    const delegation = delegateNativeFilingUploadAudited(
      file, document, pageUrl, uploadUrl, new AbortController().signal, () => true, () => currentRole,
    );
    await vi.waitFor(() => expect(filingAuditMocks.authorize).toHaveBeenCalledOnce());
    currentRole = 'Custom Role';
    releaseAuthorization?.();

    await expect(delegation).rejects.toThrow('exact native NetSuite upload target changed');
    expect(filingAuditMocks.begin).toHaveBeenCalledWith(expect.objectContaining({ role: 'Administrator' }));
    expect(intents).not.toHaveBeenCalled();
    expect(clicks).not.toHaveBeenCalled();
    expect(filingAuditMocks.complete).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'blocked' }),
    );
  });
  it('never clicks when delegation authorization storage fails', async () => {
    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
    const uploadUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=42';
    const { save } = setFilingUploadFixture();
    const file = new File(['safe'], 'safe.js', { type: 'text/javascript' });
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    filingAuditMocks.authorize.mockRejectedValueOnce(new Error('audit authorization unavailable'));

    await expect(delegateNativeFilingUploadAudited(
      file,
      document,
      pageUrl,
      uploadUrl,
      new AbortController().signal,
      () => true,
    )).rejects.toThrow('authorization could not be persisted');
    expect(clicks).not.toHaveBeenCalled();
    expect(filingAuditMocks.complete).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'error' }),
    );
  });

  it('clicks once and leaves the authorized state pending when final outcome storage fails', async () => {
    const pageUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
    const uploadUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?folder=42';
    const { save } = setFilingUploadFixture();
    const file = new File(['safe'], 'safe.js', { type: 'text/javascript' });
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    filingAuditMocks.complete.mockRejectedValueOnce(new Error('audit completion unavailable'));

    await expect(delegateNativeFilingUploadAudited(
      file,
      document,
      pageUrl,
      uploadUrl,
      new AbortController().signal,
      () => true,
    )).resolves.toBeUndefined();
    expect(clicks).toHaveBeenCalledOnce();
    expect(filingAuditMocks.authorize).toHaveBeenCalledOnce();
    expect(filingAuditMocks.complete).toHaveBeenCalledOnce();
  });
  it('mounts File Cabinet upload as a singleton but creates its iframe only for an explicit request', async () => {
    stubIFrameNavigation();
    document.body.innerHTML = '<div class="uir-list-name">File Cabinet</div>';
    const context = {
      frame: { isTopFrame: true },
      url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42',
    };
    for (let cycle = 0; cycle < 10; cycle += 1) {
      await filingCabinetUploadEntry.onPageLoad?.(context);
    }
    expect(document.querySelectorAll('#filing-cabinet-drop-zone')).toHaveLength(1);
    expect(document.querySelector('#filing-cabinet-upload-iframe')).toBeNull();
    const request = requestFileCabinetUpload({
      document,
      pageUrl: context.url,
      folderId: '42',
      files: [new File(['one'], 'one.txt', { type: 'text/plain' })],
      signal: new AbortController().signal,
      isCurrent: () => true,
    });
    await Promise.resolve();
    expect(document.querySelectorAll('#filing-cabinet-upload-iframe')).toHaveLength(1);
    const uploadFrame = document.querySelector<HTMLIFrameElement>('#filing-cabinet-upload-iframe')!;
    expect(uploadFrame.hidden).toBe(false);
    expect(uploadFrame.style.display).not.toBe('none');
    expect(uploadFrame.style.position).toBe('absolute');
    expect(uploadFrame.style.width).toBe('1px');
    expect(uploadFrame.style.height).toBe('1px');
    expect(uploadFrame.style.clipPath).toBe('inset(50%)');
    expect(uploadFrame.style.overflow).toBe('hidden');
    expect(uploadFrame.style.pointerEvents).toBe('none');
    expect(uploadFrame.tabIndex).toBe(-1);
    expect(uploadFrame.getAttribute('aria-hidden')).toBe('true');
    expect(uploadFrame.referrerPolicy).toBe('same-origin');
    expect(uploadFrame.getAttribute('sandbox')).toBe('allow-forms allow-same-origin allow-scripts');
    await filingCabinetUploadEntry.onDisable?.();
    await expect(request).resolves.toMatchObject({ state: 'cancelled' });
    expect(document.querySelector('#filing-cabinet-drop-zone')).toBeNull();
    expect(document.querySelector('#filing-cabinet-upload-iframe')).toBeNull();
  });

  it('uses the secured canonical entry and mounts in embedded File Cabinet content', async () => {
    stubIFrameNavigation();
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = '<div class="uir-list-name">File Cabinet</div>';
    const uiAdapter = resolveNetSuiteUiAdapter(document);

    expect(filingCabinetUploadPublicEntry).toBe(filingCabinetUploadEntry);
    await filingCabinetUploadEntry.onPageLoad?.({
      frame: { isTopFrame: true },
      uiAdapter,
      url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42',
    });

    expect(contentDocument.querySelector('#filing-cabinet-drop-zone')).not.toBeNull();
    expect(contentDocument.querySelector('#filing-cabinet-upload-iframe')).toBeNull();
    expect(document.querySelector('#filing-cabinet-drop-zone')).toBeNull();
    expect(filingCabinetUploadManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(filingCabinetUploadManifest.requiredUiCapabilities).toEqual(['content-document']);
  });

  it('aborts the old batch and remounts the singleton when SPA navigation changes folders', async () => {
    stubIFrameNavigation();
    document.body.innerHTML = '<div class="uir-list-name">File Cabinet</div>';
    const firstContext = {
      frame: { isTopFrame: true },
      url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=1',
    };
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(firstContext.url);
    await filingCabinetUploadEntry.onPageLoad?.(firstContext);
    const oldZone = document.querySelector<HTMLDivElement>('#filing-cabinet-drop-zone')!;
    const oldStatus = oldZone.querySelector<HTMLElement>('[role="status"]')!;
    const intent = vi.fn();
    document.addEventListener('nsp:native-file-upload-intent', intent);
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', {
      value: { files: [new File(['one'], 'one.txt', { type: 'text/plain' })] },
    });
    oldZone.dispatchEvent(drop);
    await Promise.resolve();
    expect(oldStatus.textContent).toContain('Delegating 1/1');
    const oldFrame = document.querySelector<HTMLIFrameElement>('#filing-cabinet-upload-iframe')!;
    expect(oldFrame).not.toBeNull();

    const nextContext = {
      ...firstContext,
      url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=2',
    };
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(nextContext.url);
    await filingCabinetUploadEntry.onPageLoad?.(nextContext);
    expect(document.querySelectorAll('#filing-cabinet-drop-zone')).toHaveLength(1);
    expect(document.querySelector('#filing-cabinet-upload-iframe')).toBeNull();
    expect(oldZone.isConnected).toBe(false);
    oldFrame.dispatchEvent(new Event('load'));
    await Promise.resolve();
    expect(intent).not.toHaveBeenCalled();
    document.removeEventListener('nsp:native-file-upload-intent', intent);
    await filingCabinetUploadEntry.onDisable?.();
  });

  it('builds quick-search UI as text, rejects unsafe URLs, stays singleton, and cleans up', async () => {
    setQuickSearchFixture();
    addSearchType('Customer', '/app/common/search/search.nl?searchtype=Customer');
    const payload = '"><img src=x onerror=alert(1)>';
    addSearchType(payload, '/app/common/search/search.nl?searchtype=Safe');
    addSearchType('Unsafe', 'javascript:alert(1)');

    for (let cycle = 0; cycle < 10; cycle += 1) {
      await quickSearchCreationEntry.onPageLoad?.({ url: SEARCH_URL });
    }

    expect(document.querySelectorAll('#nsp-quick-search-container')).toHaveLength(1);
    expect(document.querySelectorAll('.nsp-qsc-star')).toHaveLength(2);
    expect(document.querySelector('[data-name="Unsafe"]')).toBeNull();

    const payloadStar = Array.from(document.querySelectorAll<HTMLElement>('.nsp-qsc-star'))
      .find((star) => star.dataset.name === payload);
    payloadStar?.click();

    const payloadLink = Array.from(document.querySelectorAll<HTMLAnchorElement>('.nsp-quick-search-link'))
      .find((link) => link.dataset.name === payload);
    expect(payloadLink?.textContent).toBe(payload);
    expect(document.querySelector('#nsp-quick-search-container img')).toBeNull();

    await quickSearchCreationEntry.onDisable?.();
    expect(document.querySelector('#nsp-quick-search-container')).toBeNull();
    expect(document.querySelectorAll('.nsp-qsc-star')).toHaveLength(0);
  });

  it('renders formula options as text, audits the chosen draft token, and removes listeners on disable', async () => {
    const payload = '<img src=x onerror=alert(1)>';
    const formula = setFormulaFixture([{ value: 'entity', text: payload }]);
    await searchFormulaAutocompleteEntry.onPageLoad?.({ url: SEARCH_URL });

    formula.value = '{enti';
    formula.setSelectionRange(formula.value.length, formula.value.length);
    formula.dispatchEvent(new Event('input', { bubbles: true }));

    const dropdown = document.getElementById('nsp-formula-autocomplete-dropdown');
    expect(dropdown?.textContent).toContain('{entity}');
    expect(dropdown?.textContent).toContain(payload);
    expect(dropdown?.querySelector('img')).toBeNull();

    dropdown?.firstElementChild?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await vi.waitFor(() => expect(formula.value).toBe('{entity}'));
    expect(filingAuditMocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      actionId: 'formula-autocomplete.insert',
      featureId: 'search-formula-autocomplete',
      operation: 'formulaDraftInsert',
      riskLevel: 'write',
    }));
    expect(filingAuditMocks.complete).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'success' }),
    );
    expect(document.getElementById('nsp-formula-autocomplete-status')?.textContent)
      .toContain('active unsaved draft and audited');

    await searchFormulaAutocompleteEntry.onDisable?.();
    formula.value = '{enti';
    formula.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.getElementById('nsp-formula-autocomplete-dropdown')).toBeNull();
  });

  it('bounds join loading to validated same-origin requests and aborts it on disable', async () => {
    setFormulaFixture([
      { value: '_entity', text: 'Entity join' },
      { value: 'tranid', text: 'Document Number' },
    ]);

    let requestSignal: AbortSignal | undefined;
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      requestSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        requestSignal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const loading = searchFormulaAutocompleteEntry.onPageLoad?.({ url: SEARCH_URL });
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestedUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(requestedUrl.origin).toBe('https://td3050000.app.netsuite.com');
    expect(requestedUrl.pathname).toBe('/app/common/search/search.nl');
    expect(requestedUrl.searchParams.get('formulajoin')).toBe('entity');
    expect(requestedUrl.searchParams.get('searchtype')).toBe('Transaction');

    await searchFormulaAutocompleteEntry.onDisable?.();
    await loading;
    expect(requestSignal?.aborted).toBe(true);
    expect(document.getElementById('nsp-formula-autocomplete-status')).toBeNull();
  });

  it('colours workflow SVG transitions with a bounded observer and restores original strokes', async () => {
    document.body.innerHTML = [
      '<div id="diagrammer-wrapper"><svg><g>',
      '<path id="first" d="M0 0 L1 1" stroke="#111111"></path>',
      '<path id="same" d="M0 0 L1 1"></path>',
      '</g></svg></div>',
    ].join('');
    const first = document.getElementById('first') as unknown as SVGPathElement;
    const same = document.getElementById('same') as unknown as SVGPathElement;

    for (let cycle = 0; cycle < 10; cycle += 1) {
      await wfColouredTransitionsEntry.onPageLoad?.({ url: WORKFLOW_URL });
    }
    expect(first.getAttribute('stroke')).not.toBe('#111111');
    expect(same.getAttribute('stroke')).toBe(first.getAttribute('stroke'));

    await wfColouredTransitionsEntry.onDisable?.();
    expect(first.getAttribute('stroke')).toBe('#111111');
    expect(same.hasAttribute('stroke')).toBe(false);
  });

  it('contains no string-parsing DOM sinks and no workflow polling loop', () => {
    const quickSearchSource = readFileSync(
      join('src', 'modules', 'quick-search-creation', 'module.entry.ts'),
      'utf8',
    );
    const formulaSource = readFileSync(
      join('src', 'modules', 'search-formula-autocomplete', 'module.entry.ts'),
      'utf8',
    );
    const workflowSource = readFileSync(
      join('src', 'modules', 'wf-coloured-transitions', 'module.entry.ts'),
      'utf8',
    );
    const filingSource = readFileSync(
      join('src', 'modules', 'filing-cabinet-upload', 'secured-entry.ts'),
      'utf8',
    );

    for (const source of [filingSource, quickSearchSource, formulaSource, workflowSource]) {
      expect(source).not.toMatch(/\binnerHTML\b/);
      expect(source).not.toMatch(/\binsertAdjacentHTML\b/);
    }
    expect(filingSource).not.toMatch(/\bfetch\s*\(/);
    expect(filingSource).not.toMatch(/\bFormData\b/);
    expect(workflowSource).not.toMatch(/\bsetInterval\b/);
  });
});
