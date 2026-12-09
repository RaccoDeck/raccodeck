// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  get: vi.fn(async () => ({})),
  set: vi.fn(async (_value: unknown) => undefined),
}));

vi.mock('wxt/browser', () => ({
  browser: { storage: { local: { get: mocks.get, set: mocks.set } } },
}));

import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import {
  assignNativeUploadFile,
  appendNativeFileUploadAssistant,
  captureNativeUploadFunctionalSnapshot,
  findNativeFileUploadTarget,
  findVisibleNativeUploadProgress,
  hashNativeSelectedFile,
  hasVisibleFileNameCollision,
  isNativeFileCabinetPageUrl,
  isSameNativeUploadFunctionalSnapshot,
  isSameNativeUploadTarget,
  observeVisibleNativeUploadProgress,
  resetNativeUploadDelegationGuardsForTests,
  selectedNativeFile,
  type NativeUploadAssistantLabels,
} from '../src/core/write/native-file-upload';

let auditStorageState: Record<string, unknown> = {};
const auditStorageExecutor = new AuditStorageMutationExecutor({
  get: async () => ({ ...auditStorageState }),
  set: async (values) => {
    await mocks.set(values);
    auditStorageState = { ...auditStorageState, ...values };
  },
});
installLocalAuditStorageMutationExecutor((mutation) => auditStorageExecutor.execute(mutation));

const FILE_PAGE_URL =
  'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
const auditContext = {
  actionId: 'delegate-native-upload',
  featureId: 'file-cabinet-write-lab',
  getCurrentPageUrl: () => FILE_PAGE_URL,
};

const labels: NativeUploadAssistantLabels = {
  auditPending: 'Audit pending; do not retry',
  cancel: 'Cancel pending',
  cancelled: 'Cancelled',
  delegate: 'Delegate',
  delegating: 'Delegated',
  dropMultiple: 'One file only',
  dropPrompt: 'Drop a file',
  dropSelected: (file) => `Dropped ${file.name}`,
  dropUnavailable: 'Drop unavailable',
  fileSelected: (file) => `Selected ${file.name}`,
  noFileSelected: 'No file',
  progress: ({ current, label, maximum }) => `Progress ${label} ${current ?? ''}/${maximum ?? ''}`,
  recordFailed: 'Audit failed',
  retry: 'Retry',
  selectionChanged: 'Selection changed',
  targetChanged: 'Target changed',
  summary: 'Visible native input only',
  title: 'Native upload',
  visibleCollision: (name) => `Collision ${name}`,
};

function chooseFiles(input: HTMLInputElement, files: readonly File[]): void {
  prepareNativeUploadForms();
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: {
      length: files.length,
      item: (index: number) => files[index] ?? null,
    },
  });
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function prepareNativeUploadForms(): void {
  if (!document.head.querySelector('base[href]')) {
    const base = document.createElement('base');
    base.href = 'https://td3050000.app.netsuite.com/';
    document.head.append(base);
  }
  for (const form of Array.from(document.forms)) {
    if (!form.hasAttribute('action')) form.setAttribute('action', '/app/common/media/mediaitem.nl?folder=42');
    if (!form.hasAttribute('method')) form.setAttribute('method', 'post');
    if (!form.hasAttribute('enctype')) form.setAttribute('enctype', 'multipart/form-data');
    for (const control of Array.from(form.elements)) {
      if (control instanceof HTMLButtonElement && control.type === 'button' && /^(?:upload|add file|save)$/i.test(control.textContent?.trim() ?? '')) {
        control.type = 'submit';
      }
    }
  }
}

function chooseFile(input: HTMLInputElement, file: File): void {
  chooseFiles(input, [file]);
}

beforeEach(() => {
  vi.unstubAllGlobals();
  resetNativeUploadDelegationGuardsForTests(document);
  mocks.get.mockReset().mockResolvedValue({});
  auditStorageState = {};
  mocks.set.mockReset().mockResolvedValue(undefined);
  document.documentElement.innerHTML = '<head></head><body></body>';
});

describe('native file upload assistant without operation confirmations', () => {
  it('reads and observes only visible native upload progress indicators', async () => {
    document.body.innerHTML = '<progress id="native-progress" aria-label="Uploading report.csv" value="1" max="4"></progress><div role="progressbar" aria-hidden="true" aria-valuenow="99"></div>';
    const nativeProgress = document.querySelector<HTMLProgressElement>('#native-progress')!;
    expect(findVisibleNativeUploadProgress(document)).toEqual({ current: 1, label: 'Uploading report.csv', maximum: 4 });
    const updates: number[] = [];
    const stop = observeVisibleNativeUploadProgress(document, (progress) => updates.push(progress.current ?? -1));
    nativeProgress.setAttribute('value', '2');
    await Promise.resolve();
    stop();
    nativeProgress.setAttribute('value', '3');
    await Promise.resolve();
    expect(updates).toEqual([1, 2]);
  });

  it('recognizes only the exact native File Cabinet routes', () => {
    expect(isNativeFileCabinetPageUrl(FILE_PAGE_URL)).toBe(true);
    expect(isNativeFileCabinetPageUrl('https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=42')).toBe(true);
    expect(isNativeFileCabinetPageUrl('https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=12')).toBe(false);
    expect(isNativeFileCabinetPageUrl('https://td3050000.app.netsuite.com/app/common/media/unrelated.nl')).toBe(false);
  });

  it('detects only a visible input and a native action in the same form', () => {
    document.body.innerHTML = `
      <form style="display:none"><input type="file"><button>Save</button></form>
      <form><input id="orphan" type="file"><button type="button">Browse notes</button></form>
      <form><input id="upload" type="file"><button id="save" type="submit">Add File</button></form>
    `;
    prepareNativeUploadForms();
    const target = findNativeFileUploadTarget(document, FILE_PAGE_URL);
    expect(target?.fileInput.id).toBe('upload');
    expect(target?.saveControl.id).toBe('save');
    expect(target?.mode).toBe('create');
    expect(isSameNativeUploadTarget(
      findNativeFileUploadTarget(document, FILE_PAGE_URL),
      target!,
    )).toBe(true);
  });

  it('refuses ambiguous native file inputs and save controls', () => {
    document.body.innerHTML = [
      '<form><input id="first" type="file"><button type="button">Upload</button></form>',
      '<form><input id="second" type="file"><button type="button">Add File</button></form>',
    ].join('');
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();

    document.body.innerHTML = '<form><input type="file"><button type="button">Upload</button><button type="button">Save</button></form>';
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();
  });

  it('accepts the live NetSuite primary and secondary Save controls with an authoritative form folder', () => {
    document.head.innerHTML = '<base href="https://td3050000.app.netsuite.com/">';
    document.body.innerHTML = `
      <form id="main_form" action="/app/common/media/mediaitem.nl" method="post" enctype="multipart/form-data">
        <input name="folder" value="42">
        <input name="mediafile" type="file">
        <button id="btn_multibutton_submitter">Save</button>
        <button id="btn_secondarymultibutton_submitter">Save</button>
      </form>
    `;

    const target = findNativeFileUploadTarget(document, FILE_PAGE_URL);
    expect(target?.saveControl.id).toBe('btn_multibutton_submitter');

    const extra = document.createElement('button');
    extra.textContent = 'Save';
    document.querySelector('#main_form')?.append(extra);
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();
  });

  it('accepts only successful named target controls and rejects ambiguous submitted values', () => {
    document.head.innerHTML = '<base href="https://td3050000.app.netsuite.com/">';
    const render = (folderControl: string): void => {
      document.body.innerHTML = `
        <form action="/app/common/media/mediaitem.nl" method="post" enctype="multipart/form-data">
          ${folderControl}
          <input name="mediafile" type="file">
          <button type="submit">Save</button>
        </form>
      `;
    };

    render('<input id="folder" value="42">');
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();

    render('<input name="folder" value="42" disabled>');
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();

    render('<fieldset disabled><input name="folder" value="42"></fieldset>');
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();

    render('<input name="folder" value=""><input name="folder" value="42">');
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();

    render('<textarea name="folder">42</textarea><input name="folder" value="42">');
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();

    render('<button name="folder" type="submit" value="41">Other</button><input name="folder" value="42">');
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();

    render('<input name="memo" dirname="folder" value="note"><input name="folder" value="42">');
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();

    render('<input name="Folder" value="42">');
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();

    render('<input name="folder" value="42">');
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeDefined();
  });

  it('requires an authoritative folder or file id and exact effective submit semantics', () => {
    document.head.innerHTML = '<base href="https://td3050000.app.netsuite.com/">';
    document.body.innerHTML = '<form action="/app/common/media/mediaitem.nl" method="post" enctype="multipart/form-data"><input type="file"><button type="submit">Upload</button></form>';
    expect(findNativeFileUploadTarget(
      document,
      'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl',
    )).toBeUndefined();

    document.body.innerHTML = '<form action="/app/common/media/mediaitem.nl?folder=42" method="post" enctype="multipart/form-data"><input type="file"><button type="button">Upload</button></form>';
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();

    document.body.innerHTML = '<form action="/app/common/media/mediaitem.nl?folder=42" method="get" enctype="multipart/form-data"><input type="file"><button type="submit">Upload</button></form>';
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();

    document.body.innerHTML = '<form action="/app/common/media/mediaitem.nl?folder=42" method="post" enctype="multipart/form-data"><input type="file"><button type="submit" formaction="https://outside.example/upload">Upload</button></form>';
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();

    document.body.innerHTML = '<form action="/app/common/media/mediaitem.nl?folder=42" method=" post " enctype="multipart/form-data"><input type="file"><button type="submit">Upload</button></form>';
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();

    document.body.innerHTML = '<form action="/app/common/media/mediaitem.nl?folder=42" method="post" enctype=" multipart/form-data "><input type="file"><button type="submit">Upload</button></form>';
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();

    document.body.innerHTML = '<form action="/app/common/media/mediaitem.nl?folder=42" method="post" enctype="multipart/form-data" target=" _self "><input type="file"><button type="submit">Upload</button></form>';
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();
  });

  it('resolves relative actions and default targets against the live base element', () => {
    document.head.innerHTML = '<base href="https://outside.example/">';
    document.body.innerHTML = '<form action="app/common/media/mediaitem.nl?folder=42" method="post" enctype="multipart/form-data"><input type="file"><button type="submit">Upload</button></form>';
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();

    document.head.innerHTML = '<base href="https://td3050000.app.netsuite.com/" target="_blank">';
    document.body.innerHTML = '<form action="/app/common/media/mediaitem.nl?folder=42" method="post" enctype="multipart/form-data"><input type="file"><button type="submit">Upload</button></form>';
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeUndefined();

    document.body.innerHTML = '<form action="/app/common/media/mediaitem.nl?folder=42" method="post" enctype="multipart/form-data" target="_self"><input type="file"><button type="submit">Upload</button></form>';
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeDefined();

    document.body.innerHTML = '<iframe name="native-result"></iframe><form action="/app/common/media/mediaitem.nl?folder=42" method="post" enctype="multipart/form-data"><input type="file"><button type="submit" formtarget="native-result">Upload</button></form>';
    expect(findNativeFileUploadTarget(document, FILE_PAGE_URL)).toBeDefined();
  });

  it('rejects credentials, ports, and duplicate critical query parameters', () => {
    expect(isNativeFileCabinetPageUrl('https://user:pass@td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42')).toBe(false);
    expect(isNativeFileCabinetPageUrl('https://td3050000.app.netsuite.com:444/app/common/media/mediaitemfolders.nl?folder=42')).toBe(false);
    expect(isNativeFileCabinetPageUrl(FILE_PAGE_URL + '&folder=99')).toBe(false);
    expect(isNativeFileCabinetPageUrl('https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=42&id=43')).toBe(false);
  });

  it('captures external successful controls, base mutations, and effective disabled state', () => {
    document.head.innerHTML = '<base href="https://td3050000.app.netsuite.com/">';
    document.body.innerHTML = `
      <form id="upload-form" action="/app/common/media/mediaitem.nl?folder=42" method="post" enctype="multipart/form-data">
        <input id="upload" type="file">
        <fieldset><input id="inside" name="memo" value="before"></fieldset>
        <button id="save" type="submit">Upload</button>
      </form>
      <input id="external-folder" form="upload-form" name="folder" value="42">
      <select id="external-select" form="upload-form" name="tags" multiple><option value="a" selected>A</option><option value="b">B</option></select>
    `;
    const target = findNativeFileUploadTarget(document, FILE_PAGE_URL)!;
    const snapshot = captureNativeUploadFunctionalSnapshot(target, FILE_PAGE_URL)!;
    const folder = document.querySelector<HTMLInputElement>('#external-folder')!;
    folder.value = '43';
    expect(isSameNativeUploadFunctionalSnapshot(snapshot, target, FILE_PAGE_URL)).toBe(false);
    folder.value = '42';
    const option = document.querySelectorAll<HTMLOptionElement>('#external-select option')[0];
    option.value = 'changed';
    expect(isSameNativeUploadFunctionalSnapshot(snapshot, target, FILE_PAGE_URL)).toBe(false);
    option.value = 'a';
    document.querySelector('fieldset')!.setAttribute('disabled', '');
    expect(isSameNativeUploadFunctionalSnapshot(snapshot, target, FILE_PAGE_URL)).toBe(false);
    document.querySelector('fieldset')!.removeAttribute('disabled');
    const added = document.createElement('input');
    added.setAttribute('form', 'upload-form');
    added.name = 'external-added';
    added.value = 'new';
    document.body.append(added);
    expect(isSameNativeUploadFunctionalSnapshot(snapshot, target, FILE_PAGE_URL)).toBe(false);
    added.remove();
    document.querySelector('base')!.setAttribute('href', 'https://outside.example/');
    expect(isSameNativeUploadFunctionalSnapshot(snapshot, target, FILE_PAGE_URL)).toBe(false);
  });

  it('delegates directly after the explicit button action and writes no confirmation phrase', async () => {
    mocks.set.mockClear();
    document.body.innerHTML = `
      <table><tbody><tr><td>report.csv</td></tr></tbody></table>
      <form action="/app/common/media/mediaitem.nl">
        <input type="hidden" name="folder" value="42">
        <input id="upload" type="file">
        <button id="save" type="button">Upload</button>
      </form>
    `;
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    chooseFile(input, new File(['visible data'], 'report.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    const clicks = vi.fn();
    const intents = vi.fn();
    save.addEventListener('click', clicks);
    input.addEventListener('nsp:native-file-upload-intent', intents as EventListener);
    expect(appendNativeFileUploadAssistant(
      host,
      document,
      FILE_PAGE_URL,
      labels,
      auditContext,
    )).toBe(true);

    expect(host.querySelector('[data-testid="native-file-upload-confirmation"]')).toBeNull();
    expect(host.textContent).toContain('Collision report.csv');
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(3));
    expect(clicks).toHaveBeenCalledOnce();
    expect(intents).not.toHaveBeenCalled();
    expect(JSON.stringify(mocks.set.mock.calls)).not.toContain('confirmationPhrase');
    const persisted = mocks.set.mock.calls.at(-1)?.[0] as {
      highRiskAuditLog?: Array<Record<string, unknown>>;
    };
    expect(persisted.highRiskAuditLog?.[0]).toMatchObject({
      actionId: 'delegate-native-upload-create',
      featureId: 'file-cabinet-write-lab',
      operation: 'fileCreate',
      schemaVersion: 2,
      status: 'delegated-unobservable',
      targetLabel: expect.stringMatching(
        /^folder-id-sha256:[a-f0-9]{64}:selected-file-sha256:[a-f0-9]{64}$/,
      ),
    });
    expect(JSON.stringify(persisted.highRiskAuditLog?.[0])).not.toContain('report.csv');
    expect(JSON.stringify(persisted.highRiskAuditLog?.[0])).not.toContain('visible data');
  });

  it('blocks a blind retry after delegation and audits a newly selected file without re-confirmation', async () => {
    mocks.set.mockClear();
    document.body.innerHTML = '<form><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    chooseFile(input, new File(['first'], 'first.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    prepareNativeUploadForms();
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);
    const delegate = host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!;
    delegate.click();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(3));
    expect(delegate.disabled).toBe(true);
    delegate.click();
    await Promise.resolve();
    expect(mocks.set).toHaveBeenCalledTimes(3);
    expect(clicks).toHaveBeenCalledOnce();

    chooseFile(input, new File(['second'], 'second.csv', { type: 'text/csv' }));
    expect(delegate.disabled).toBe(false);
    delegate.click();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(6));
    expect(clicks).toHaveBeenCalledTimes(2);
  });

  it('keeps one assistant listener over ten remounts in the same lifecycle', () => {
    document.body.innerHTML = '<form><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    chooseFile(input, new File(['safe'], 'safe.csv', { type: 'text/csv' }));
    const nativeClick = vi.spyOn(input, 'click');
    const controller = new AbortController();
    const host = document.body.appendChild(document.createElement('div'));
    const zones: HTMLElement[] = [];
    for (let iteration = 0; iteration < 10; iteration += 1) {
      expect(appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, {
        ...auditContext,
        signal: controller.signal,
      })).toBe(true);
      zones.push(host.querySelector<HTMLElement>('[data-testid="native-file-upload-drop-zone"]')!);
      expect(host.querySelectorAll('[data-testid="native-file-upload-assistant"]')).toHaveLength(1);
    }
    zones.forEach((zone) => zone.click());
    expect(nativeClick).toHaveBeenCalledOnce();
    controller.abort();
    controller.abort();
    zones.forEach((zone) => zone.click());
    expect(nativeClick).toHaveBeenCalledOnce();
    expect(host.querySelector('[data-testid="native-file-upload-assistant"]')).toBeNull();
  });

  it('retains the delegated A-B-A latch across assistant remounts', async () => {
    mocks.set.mockClear();
    document.body.innerHTML = '<form><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    const host = document.body.appendChild(document.createElement('div'));

    chooseFile(input, new File(['first'], 'first.csv', { type: 'text/csv' }));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(3));

    chooseFile(input, new File(['second'], 'second.csv', { type: 'text/csv' }));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(6));

    chooseFile(input, new File(['first'], 'first.csv', { type: 'text/csv' }));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);
    const delegate = host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!;
    expect(delegate.disabled).toBe(true);
    delegate.click();
    await Promise.resolve();
    expect(mocks.set).toHaveBeenCalledTimes(6);
    expect(clicks).toHaveBeenCalledTimes(2);
  });

  it('retains the delegated latch when NetSuite replaces the form and volatile action parameters change', async () => {
    mocks.set.mockClear();
    document.head.innerHTML = '<base href="https://td3050000.app.netsuite.com/">';
    document.body.innerHTML = `
      <form action="/app/common/media/mediaitem.nl?folder=42&whence=first" method="post" enctype="multipart/form-data">
        <input id="upload-first" type="file">
        <button id="save-first" type="submit">Upload</button>
      </form>
      <div id="host"></div>
    `;
    const host = document.querySelector<HTMLElement>('#host')!;
    const firstInput = document.querySelector<HTMLInputElement>('#upload-first')!;
    chooseFile(firstInput, new File(['same'], 'same.csv', { type: 'text/csv' }));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(3));

    document.querySelector('form')!.remove();
    const replacement = document.createElement('form');
    replacement.action = '/app/common/media/mediaitem.nl?folder=42&whence=second';
    replacement.method = 'post';
    replacement.enctype = 'multipart/form-data';
    replacement.innerHTML = '<input id="upload-second" type="file"><button id="save-second" type="submit">Upload</button>';
    document.body.insertBefore(replacement, host);
    const secondInput = document.querySelector<HTMLInputElement>('#upload-second')!;
    chooseFile(secondInput, new File(['same'], 'same.csv', { type: 'text/csv' }));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);

    const delegate = host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!;
    expect(delegate.disabled).toBe(true);
    delegate.click();
    await Promise.resolve();
    expect(mocks.set).toHaveBeenCalledTimes(3);
  });

  it('assigns a dropped file and emits the native input/change selection events once', () => {
    document.body.innerHTML = '<input id="upload" type="file">';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const file = new File(['dropped'], 'dropped.csv', { type: 'text/csv' });
    const files = { length: 1, item: (index: number) => index === 0 ? file : null } as unknown as FileList;
    let assigned: FileList | undefined;
    Object.defineProperty(input, 'files', {
      configurable: true,
      get: () => assigned,
      set: (value: FileList) => { assigned = value; },
    });
    const events: string[] = [];
    input.addEventListener('input', () => events.push('input'));
    input.addEventListener('change', () => events.push('change'));
    expect(assignNativeUploadFile(input, file, () => ({ files, items: { add: vi.fn() } }))).toBe(true);
    expect(selectedNativeFile(input)?.name).toBe('dropped.csv');
    expect(events).toEqual(['input', 'change']);
  });

  it('revalidates a target mutation caused by the native dropped-file events before audit or click', async () => {
    document.body.innerHTML = '<form action="/app/common/media/mediaitem.nl?folder=42"><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const form = document.querySelector<HTMLFormElement>('form')!;
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const file = new File(['dropped'], 'dropped.csv', { type: 'text/csv' });
    vi.stubGlobal('DataTransfer', class {
      private selected: File[] = [];
      readonly items = { add: (selected: File) => { this.selected = [selected]; return selected; } };
      get files(): FileList {
        return {
          0: this.selected[0],
          length: this.selected.length,
          item: (index: number) => this.selected[index] ?? null,
        } as unknown as FileList;
      }
    });
    const events: string[] = [];
    const clicks = vi.fn();
    input.addEventListener('input', () => {
      events.push('input');
      form.action = '/app/common/media/mediaitem.nl?folder=99';
    });
    input.addEventListener('change', () => events.push('change'));
    save.addEventListener('click', clicks);
    const host = document.body.appendChild(document.createElement('div'));
    prepareNativeUploadForms();
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { files: [file] } });
    host.querySelector<HTMLElement>('[data-testid="native-file-upload-drop-zone"]')!.dispatchEvent(drop);

    expect(events).toEqual(['input', 'change']);
    expect(mocks.set).not.toHaveBeenCalled();
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await Promise.resolve();

    expect(form.action).toContain('folder=99');
    expect(mocks.set).not.toHaveBeenCalled();
    expect(clicks).not.toHaveBeenCalled();
    expect(host.textContent).toContain(labels.targetChanged);
  });

  it('still blocks delegation if the selection changes during intent audit', async () => {
    mocks.set.mockClear();
    let releaseAudit: (() => void) | undefined;
    mocks.set.mockImplementationOnce(() => new Promise<undefined>((resolve) => {
      releaseAudit = () => resolve(undefined);
    }));
    document.body.innerHTML = '<form><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const saveClick = vi.fn();
    save.addEventListener('click', saveClick);
    chooseFile(input, new File(['first'], 'first.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledOnce());
    chooseFile(input, new File(['second'], 'second.csv', { type: 'text/csv' }));
    releaseAudit?.();
    await vi.waitFor(() => expect(host.textContent).toContain('Selection changed'));
    expect(saveClick).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(2));
    const persisted = mocks.set.mock.calls.at(-1)?.[0] as {
      highRiskAuditLog?: Array<Record<string, unknown>>;
    };
    expect(persisted.highRiskAuditLog?.[0]?.status).toBe('blocked');
  });

  it('blocks a different File object even when its visible metadata is identical', async () => {
    let releaseAudit: (() => void) | undefined;
    mocks.set.mockImplementationOnce(() => new Promise<undefined>((resolve) => {
      releaseAudit = () => resolve(undefined);
    }));
    document.body.innerHTML = '<form><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    chooseFile(input, new File(['first'], 'same.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledOnce());
    chooseFile(input, new File(['other'], 'same.csv', { type: 'text/csv' }));
    releaseAudit?.();
    await vi.waitFor(() => expect(host.textContent).toContain('Selection changed'));
    expect(clicks).not.toHaveBeenCalled();
  });

  it('rejects multiple native selections before creating an intent', () => {
    document.body.innerHTML = '<form><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    chooseFiles(input, [
      new File(['first'], 'first.csv', { type: 'text/csv' }),
      new File(['second'], 'second.csv', { type: 'text/csv' }),
    ]);
    const host = document.body.appendChild(document.createElement('div'));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);
    const delegate = host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!;
    expect(delegate.disabled).toBe(true);
    expect(host.textContent).toContain('One file only');
    delegate.click();
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it('does not click when the durable intent cannot be stored', async () => {
    mocks.set.mockRejectedValueOnce(new Error('storage unavailable'));
    document.body.innerHTML = '<form><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    chooseFile(input, new File(['private'], 'private.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(host.textContent).toContain('Audit failed'));
    expect(mocks.set).toHaveBeenCalledOnce();
    expect(clicks).not.toHaveBeenCalled();
  });

  it('does not click when delegation authorization cannot be stored', async () => {
    mocks.set
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('authorization unavailable'));
    document.body.innerHTML = '<form><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    chooseFile(input, new File(['private'], 'private.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(host.textContent).toContain('Audit failed'));
    expect(mocks.set).toHaveBeenCalledTimes(3);
    expect(clicks).not.toHaveBeenCalled();
  });

  it('keeps the authorized audit pending when final outcome storage fails after the click', async () => {
    mocks.set
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('completion unavailable'));
    document.body.innerHTML = '<form><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    chooseFile(input, new File(['private'], 'private.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(host.textContent).toContain('Audit pending; do not retry'));
    expect(mocks.set).toHaveBeenCalledTimes(3);
    expect(clicks).toHaveBeenCalledOnce();
    expect(host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.disabled).toBe(true);
    const persisted = auditStorageState.highRiskAuditLog as Array<Record<string, unknown>>;
    expect(persisted[0]?.status).toBe('delegation-authorized');
  });
  it('revalidates the native target after authorization storage', async () => {
    let releaseCompletion: (() => void) | undefined;
    mocks.set
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(() => new Promise<undefined>((resolve) => {
        releaseCompletion = () => resolve(undefined);
      }));
    document.body.innerHTML = '<form><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    chooseFile(input, new File(['private'], 'private.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(2));
    save.remove();
    releaseCompletion?.();
    await vi.waitFor(() => expect(host.textContent).toContain('Target changed'));
    expect(clicks).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(3));
    const persisted = mocks.set.mock.calls.at(-1)?.[0] as {
      highRiskAuditLog?: Array<Record<string, unknown>>;
    };
    expect(persisted.highRiskAuditLog?.[0]?.status).toBe('blocked');
  });

  it('blocks when the same native form changes its action URL after intent storage', async () => {
    let releaseIntent: (() => void) | undefined;
    mocks.set.mockImplementationOnce(() => new Promise<undefined>((resolve) => {
      releaseIntent = () => resolve(undefined);
    }));
    document.body.innerHTML = '<form action="/app/common/media/mediaitem.nl?folder=42"><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const form = document.querySelector<HTMLFormElement>('form')!;
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    chooseFile(input, new File(['private'], 'private.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledOnce());
    form.action = '/app/common/media/mediaitem.nl?folder=41';
    releaseIntent?.();
    await vi.waitFor(() => expect(host.textContent).toContain('Target changed'));
    expect(clicks).not.toHaveBeenCalled();
  });

  it('blocks same-node functional mutations while intent storage is pending', async () => {
    let releaseIntent: (() => void) | undefined;
    mocks.set.mockImplementationOnce(() => new Promise<undefined>((resolve) => {
      releaseIntent = () => resolve(undefined);
    }));
    document.body.innerHTML = '<form method="post" target="_self"><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const form = document.querySelector<HTMLFormElement>('form')!;
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    chooseFile(input, new File(['private'], 'private.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledOnce());

    form.method = 'get';
    save.setAttribute('onclick', 'return false');
    releaseIntent?.();

    await vi.waitFor(() => expect(host.textContent).toContain('Target changed'));
    expect(clicks).not.toHaveBeenCalled();
    const persisted = mocks.set.mock.calls.at(-1)?.[0] as {
      highRiskAuditLog?: Array<Record<string, unknown>>;
    };
    expect(persisted.highRiskAuditLog?.[0]?.status).toBe('blocked');
  });

  it('blocks when the live page URL changes while intent storage is pending', async () => {
    let currentPageUrl = FILE_PAGE_URL;
    let releaseIntent: (() => void) | undefined;
    mocks.set.mockImplementationOnce(() => new Promise<undefined>((resolve) => {
      releaseIntent = () => resolve(undefined);
    }));
    document.body.innerHTML = '<form><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    chooseFile(input, new File(['private'], 'private.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, {
      ...auditContext,
      getCurrentPageUrl: () => currentPageUrl,
    });
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledOnce());
    currentPageUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=43';
    releaseIntent?.();
    await vi.waitFor(() => expect(host.textContent).toContain('Target changed'));
    expect(clicks).not.toHaveBeenCalled();
  });

  it('blocks a live role change after intent storage', async () => {
    let currentRole = 'Administrator';
    let releaseIntent: (() => void) | undefined;
    mocks.set.mockImplementationOnce(() => new Promise<undefined>((resolve) => {
      releaseIntent = () => resolve(undefined);
    }));
    document.body.innerHTML = '<form><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const clicks = vi.fn();
    const intents = vi.fn();
    save.addEventListener('click', clicks);
    input.addEventListener('nsp:native-file-upload-intent', intents as EventListener);
    chooseFile(input, new File(['private'], 'private.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, {
      ...auditContext,
      getCurrentRole: () => currentRole,
      role: currentRole,
    });
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledOnce());
    currentRole = 'Custom Role';
    releaseIntent?.();
    await vi.waitFor(() => expect(host.textContent).toContain('Target changed'));
    expect(mocks.set).toHaveBeenCalledTimes(2);
    expect(intents).not.toHaveBeenCalled();
    expect(clicks).not.toHaveBeenCalled();
  });

  it('blocks a live role change after authorization and before the intent event', async () => {
    let currentRole = 'Administrator';
    let releaseAuthorization: (() => void) | undefined;
    mocks.set
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(() => new Promise<undefined>((resolve) => {
        releaseAuthorization = () => resolve(undefined);
      }));
    document.body.innerHTML = '<form><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const clicks = vi.fn();
    const intents = vi.fn();
    save.addEventListener('click', clicks);
    input.addEventListener('nsp:native-file-upload-intent', intents as EventListener);
    chooseFile(input, new File(['private'], 'private.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, {
      ...auditContext,
      getCurrentRole: () => currentRole,
      role: currentRole,
    });
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(2));
    currentRole = 'Custom Role';
    releaseAuthorization?.();
    await vi.waitFor(() => expect(host.textContent).toContain('Target changed'));
    expect(mocks.set).toHaveBeenCalledTimes(3);
    expect(intents).not.toHaveBeenCalled();
    expect(clicks).not.toHaveBeenCalled();
  });
  it('does not expose a public pre-effect upload event to page listeners', async () => {
    mocks.set.mockClear();
    document.body.innerHTML = '<form method="post"><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const clicks = vi.fn();
    const intentEvents = vi.fn(() => {
      save.setAttribute('command', 'mutated-after-intent');
    });
    save.addEventListener('click', clicks);
    input.addEventListener('nsp:native-file-upload-intent', intentEvents);
    chooseFile(input, new File(['private'], 'private.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext);

    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();

    await vi.waitFor(() => expect(host.textContent).toContain('Delegated'));
    expect(intentEvents).not.toHaveBeenCalled();
    expect(clicks).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(3));
    const persisted = mocks.set.mock.calls.at(-1)?.[0] as {
      highRiskAuditLog?: Array<Record<string, unknown>>;
    };
    expect(persisted.highRiskAuditLog?.[0]?.status).toBe('delegated-unobservable');
  });

  it('records the visible role and honours cancellation while the intent is pending', async () => {
    let releaseIntent: (() => void) | undefined;
    mocks.set.mockImplementationOnce(() => new Promise<undefined>((resolve) => {
      releaseIntent = () => resolve(undefined);
    }));
    document.body.innerHTML = '<form><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    chooseFile(input, new File(['private'], 'private.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, {
      ...auditContext,
      role: 'Administrator',
    });
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledOnce());
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-cancel"]')!.click();
    releaseIntent?.();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(2));
    expect(clicks).not.toHaveBeenCalled();
    const intentWrite = mocks.set.mock.calls[0][0] as {
      highRiskAuditLog?: Array<Record<string, unknown>>;
    };
    const finalWrite = mocks.set.mock.calls[1][0] as {
      highRiskAuditLog?: Array<Record<string, unknown>>;
    };
    expect(intentWrite.highRiskAuditLog?.[0]).toMatchObject({
      role: 'Administrator',
      status: 'intent-recorded',
    });
    expect(finalWrite.highRiskAuditLog?.[0]?.status).toBe('cancelled');
  });

  it('does not delegate when the feature lifecycle ends while the intent is pending', async () => {
    let releaseIntent: (() => void) | undefined;
    mocks.set.mockImplementationOnce(() => new Promise<undefined>((resolve) => {
      releaseIntent = () => resolve(undefined);
    }));
    const controller = new AbortController();
    document.body.innerHTML = '<form><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    chooseFile(input, new File(['private'], 'private.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, {
      ...auditContext,
      signal: controller.signal,
    });
    host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')!.click();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledOnce());
    controller.abort();
    releaseIntent?.();
    await vi.waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(2));
    expect(clicks).not.toHaveBeenCalled();
    const persisted = mocks.set.mock.calls.at(-1)?.[0] as {
      highRiskAuditLog?: Array<Record<string, unknown>>;
    };
    expect(persisted.highRiskAuditLog?.[0]?.status).toBe('cancelled');
  });

  it('applies file constraints before a dropped file can replace the native selection', () => {
    document.body.innerHTML = '<form><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const original = new File(['valid'], 'valid.js', { type: 'text/javascript' });
    chooseFile(input, original);
    const host = document.body.appendChild(document.createElement('div'));
    appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, {
      ...auditContext,
      allowedExtensions: ['.js'],
      maximumBytes: 64,
      minimumBytes: 1,
    });
    const invalid = new File(['invalid'], 'invalid.txt', { type: 'text/plain' });
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { files: [invalid] } });
    host.querySelector<HTMLElement>('[data-testid="native-file-upload-drop-zone"]')!.dispatchEvent(drop);
    expect(input.files?.item(0)).toBe(original);
    expect(host.textContent).toContain('Choose a file ending in .js');
    expect(host.querySelector<HTMLButtonElement>('[data-testid="native-file-upload-delegate"]')?.disabled).toBe(true);
  });

  it('reports collisions but does not turn them into a confirmation gate', () => {
    document.body.innerHTML = '<div role="gridcell">report.csv</div>';
    expect(hasVisibleFileNameCollision(document, 'report.csv')).toBe(true);
  });

  it('uses a full SHA-256 metadata fingerprint without retaining the selected name', () => {
    const file = { name: 'private-report.csv', size: 42, type: 'text/csv' };
    const fingerprint = hashNativeSelectedFile(file);
    expect(fingerprint).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(fingerprint).not.toContain(file.name);
  });

  it('refuses a cross-origin native form action before clicking it', async () => {
    mocks.set.mockClear();
    document.body.innerHTML = '<form action="https://outside.example/upload"><input id="upload" type="file"><button id="save" type="button">Upload</button></form>';
    const input = document.querySelector<HTMLInputElement>('#upload')!;
    const save = document.querySelector<HTMLButtonElement>('#save')!;
    const clicks = vi.fn();
    save.addEventListener('click', clicks);
    chooseFile(input, new File(['private'], 'private.csv', { type: 'text/csv' }));
    const host = document.body.appendChild(document.createElement('div'));
    expect(appendNativeFileUploadAssistant(host, document, FILE_PAGE_URL, labels, auditContext)).toBe(false);
    expect(clicks).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
  });
});
