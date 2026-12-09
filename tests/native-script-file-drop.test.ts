// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  findNativeScriptFileInputForUrl,
  findVisibleNativeScriptFileInput,
  isScriptFileUploadUrl,
  isScriptRecordUrl,
  MAX_SCRIPT_UPLOAD_BYTES,
  mountNativeScriptFileDropZone,
  SCRIPT_DROP_ZONE_ID,
  validateDroppedScriptFile,
} from '../src/core/write/native-script-file-drop';

const SCRIPT_URL = 'https://123.app.netsuite.com/app/common/scripting/script.nl?id=42';
const SCRIPT_UPLOAD_URL = 'https://123.app.netsuite.com/app/common/media/mediaitem.nl?restricttype=JAVASCRIPT&uploadrectype=script&folder=-15&restrictfolder=-15,-16,-19&target=scripts:scriptfile';

function installNativeScriptField(expectedName = ''): HTMLInputElement {
  document.body.innerHTML = `
    <form>
      <table><tbody><tr><td>
        <label for="scriptfile_upload">Script File</label>
        <input id="scriptfile_upload" name="scriptfile_upload" type="file">
        <input id="scriptfile_display" value="${expectedName}">
      </td></tr></tbody></table>
    </form>
  `;
  return document.querySelector<HTMLInputElement>('#scriptfile_upload')!;
}

function installNativeScriptUploadField(): HTMLInputElement {
  document.body.innerHTML = `
    <form><table><tbody><tr><td>
      <label for="script_upload">Select File</label>
      <input id="script_upload" type="file">
      <button type="button">Choose File</button>
    </td></tr></tbody></table></form>
  `;
  return document.querySelector<HTMLInputElement>('#script_upload')!;
}

function drop(zone: HTMLElement, files: File[]): void {
  const event = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(event, 'dataTransfer', { value: { files } });
  zone.dispatchEvent(event);
}

describe('native script file drop zone', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    history.replaceState({}, '', '/app/common/scripting/script.nl?id=42');
  });

  it('matches only the exact Script record or its contextualized native upload page', () => {
    installNativeScriptField();
    expect(isScriptRecordUrl('https://123.app.netsuite.com/app/common/scripting/script.nl?id=42')).toBe(true);
    expect(isScriptRecordUrl('https://123.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=42')).toBe(false);
    expect(isScriptRecordUrl('https://evil.example/app/common/scripting/script.nl?id=42')).toBe(false);
    expect(isScriptRecordUrl('http://123.app.netsuite.com/app/common/scripting/script.nl?id=42')).toBe(false);
    expect(isScriptFileUploadUrl(SCRIPT_UPLOAD_URL)).toBe(true);
    expect(isScriptFileUploadUrl(`${SCRIPT_UPLOAD_URL}&id=42`)).toBe(false);
    expect(isScriptFileUploadUrl(`${SCRIPT_UPLOAD_URL}&folder=43`)).toBe(false);
    expect(isScriptFileUploadUrl(SCRIPT_UPLOAD_URL.replace('https://', 'https://user:pass@'))).toBe(false);
    expect(isScriptFileUploadUrl('https://123.app.netsuite.com/app/common/media/mediaitem.nl?folder=-15')).toBe(false);
    expect(isScriptFileUploadUrl('https://123.app.netsuite.com/app/common/media/mediaitem.nl?restricttype=JAVASCRIPT&uploadrectype=script&folder=abc&restrictfolder=abc&target=scripts:scriptfile')).toBe(false);
    expect(isScriptFileUploadUrl('https://123.app.netsuite.com/app/common/media/mediaitem.nl?restricttype=JAVASCRIPT&uploadrectype=script&folder=-15&restrictfolder=-15,abc&target=scripts:scriptfile')).toBe(false);
    expect(isScriptFileUploadUrl('https://123.app.netsuite.com/app/common/media/mediaitem.nl?restricttype=JAVASCRIPT&uploadrectype=script&folder=-15&restrictfolder=-16,-19&target=scripts:scriptfile')).toBe(false);
    expect(isScriptFileUploadUrl('https://123.app.netsuite.com/app/common/media/mediaitem.nl?restricttype=JAVASCRIPT&uploadrectype=script&restrictfolder=-15&target=scripts:scriptfile')).toBe(false);
    expect(findVisibleNativeScriptFileInput(document)?.id).toBe('scriptfile_upload');
    expect(findNativeScriptFileInputForUrl(document, SCRIPT_URL)?.id).toBe('scriptfile_upload');
    expect(findNativeScriptFileInputForUrl(
      document,
      'https://123.app.netsuite.com/app/common/media/mediaitem.nl?folder=-15',
    )).toBeUndefined();

    document.body.innerHTML = '<input id="attachment" aria-label="Attachment" type="file">';
    expect(findVisibleNativeScriptFileInput(document)).toBeUndefined();
  });

  it('refuses ambiguous Script File fields and chooser controls', () => {
    installNativeScriptField();
    document.querySelector('form')!.insertAdjacentHTML(
      'beforeend',
      '<label for="other_scriptfile">Script File</label><input id="other_scriptfile" type="file">',
    );
    expect(findVisibleNativeScriptFileInput(document)).toBeUndefined();
    expect(mountNativeScriptFileDropZone(document, SCRIPT_URL)).toBe(false);

    document.body.innerHTML = [
      '<form>',
      '<input id="first" type="file" style="display:none">',
      '<input id="second" type="file" style="display:none">',
      '<button type="button">Choose File</button>',
      '</form>',
    ].join('');
    expect(findNativeScriptFileInputForUrl(document, SCRIPT_UPLOAD_URL)).toBeUndefined();

    document.body.innerHTML = [
      '<form>',
      '<input id="only" type="file" style="display:none">',
      '<button type="button">Choose File</button>',
      '<button type="button">Choose File</button>',
      '</form>',
    ].join('');
    expect(findNativeScriptFileInputForUrl(document, SCRIPT_UPLOAD_URL)).toBeUndefined();
    expect(mountNativeScriptFileDropZone(document, SCRIPT_UPLOAD_URL)).toBe(false);
  });

  it('remains a singleton over ten refresh scopes and is removed by cleanup', async () => {
    installNativeScriptField();
    let previous: LifecycleScope | undefined;
    for (let iteration = 0; iteration < 10; iteration += 1) {
      await previous?.dispose();
      previous = new LifecycleScope();
      expect(mountNativeScriptFileDropZone(
        document,
        'https://123.app.netsuite.com/app/common/scripting/script.nl?id=42',
        previous,
      )).toBe(true);
      expect(document.querySelectorAll(`#${SCRIPT_DROP_ZONE_ID}`)).toHaveLength(1);
    }
    await previous?.dispose();
    expect(document.querySelectorAll(`#${SCRIPT_DROP_ZONE_ID}`)).toHaveLength(0);
  });

  it('cleans replaced zones over ten mounts in the same scope and leaves stale references inert', async () => {
    const input = installNativeScriptField();
    const nativeClick = vi.spyOn(input, 'click');
    const scope = new LifecycleScope();
    const zones: HTMLElement[] = [];
    for (let iteration = 0; iteration < 10; iteration += 1) {
      expect(mountNativeScriptFileDropZone(document, SCRIPT_URL, scope, undefined, () => SCRIPT_URL)).toBe(true);
      zones.push(document.getElementById(SCRIPT_DROP_ZONE_ID)!);
      expect(document.querySelectorAll(`#${SCRIPT_DROP_ZONE_ID}`)).toHaveLength(1);
    }
    zones.forEach((zone) => zone.click());
    expect(nativeClick).toHaveBeenCalledOnce();
    await scope.dispose();
    await scope.dispose();
    zones.forEach((zone) => zone.click());
    expect(nativeClick).toHaveBeenCalledOnce();
    expect(document.getElementById(SCRIPT_DROP_ZONE_ID)).toBeNull();
  });

  it('never renders outside the Script page or without a visible native input', () => {
    installNativeScriptField();
    expect(mountNativeScriptFileDropZone(
      document,
      'https://123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42',
    )).toBe(false);
    expect(document.getElementById(SCRIPT_DROP_ZONE_ID)).toBeNull();

    document.querySelector<HTMLInputElement>('#scriptfile_upload')!.style.display = 'none';
    expect(mountNativeScriptFileDropZone(
      document,
      'https://123.app.netsuite.com/app/common/scripting/script.nl?id=42',
    )).toBe(false);
  });

  it('mounts once beside the native File Cabinet picker opened from Script File', () => {
    const input = installNativeScriptUploadField();
    expect(findNativeScriptFileInputForUrl(document, SCRIPT_UPLOAD_URL)).toBe(input);
    expect(mountNativeScriptFileDropZone(document, SCRIPT_UPLOAD_URL)).toBe(true);
    expect(document.querySelectorAll(`#${SCRIPT_DROP_ZONE_ID}`)).toHaveLength(1);
    expect(document.getElementById(SCRIPT_DROP_ZONE_ID)?.parentElement?.textContent).toContain('Choose File');
  });

  it('delegates one valid matching JavaScript file to the native field without reading or submitting it', () => {
    const input = installNativeScriptField('UE_customer.js');
    let assigned: FileList | undefined;
    const nativeEvents: string[] = [];
    const nativeClick = vi.spyOn(input, 'click');
    Object.defineProperty(input, 'files', {
      configurable: true,
      get: () => assigned,
      set: (files: FileList) => { assigned = files; },
    });
    input.addEventListener('input', () => nativeEvents.push('input'));
    input.addEventListener('change', () => nativeEvents.push('change'));
    const transferred = new File(['define([], () => ({}));'], 'UE_customer.js', { type: 'text/javascript' });
    const transferFiles = { item: (index: number) => index === 0 ? transferred : null } as unknown as FileList;
    const originalDataTransfer = globalThis.DataTransfer;
    class TestDataTransfer {
      files = transferFiles;
      items = { add: vi.fn() };
    }
    Object.defineProperty(globalThis, 'DataTransfer', { configurable: true, value: TestDataTransfer });

    mountNativeScriptFileDropZone(document, SCRIPT_URL, undefined, undefined, () => SCRIPT_URL);
    const zone = document.getElementById(SCRIPT_DROP_ZONE_ID)!;
    drop(zone, [transferred]);

    expect(input.files?.item(0)).toBe(transferred);
    expect(nativeEvents).toEqual(['input', 'change']);
    expect(nativeClick).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLParagraphElement>('[data-testid="script-file-native-drop-status"]')?.textContent)
      .toContain('selected in the native NetSuite file field');
    Object.defineProperty(globalThis, 'DataTransfer', { configurable: true, value: originalDataTransfer });
  });


  it('makes the mounted zone inert after SPA navigation changes the exact page URL', () => {
    const input = installNativeScriptField();
    const nativeClick = vi.spyOn(input, 'click');
    let liveUrl = SCRIPT_URL;
    expect(mountNativeScriptFileDropZone(document, SCRIPT_URL, undefined, undefined, () => liveUrl)).toBe(true);
    const zone = document.getElementById(SCRIPT_DROP_ZONE_ID)!;
    liveUrl = 'https://123.app.netsuite.com/app/common/scripting/script.nl?id=43';
    zone.click();
    drop(zone, [new File(['x'], 'script.js', { type: 'text/javascript' })]);
    expect(nativeClick).not.toHaveBeenCalled();
    expect(zone.textContent).toContain('NetSuite did not accept this file');
  });

  it('does not delegate to a disconnected or replaced native input', () => {
    const input = installNativeScriptField();
    const originalClick = vi.spyOn(input, 'click');
    expect(mountNativeScriptFileDropZone(document, SCRIPT_URL, undefined, undefined, () => SCRIPT_URL)).toBe(true);
    const zone = document.getElementById(SCRIPT_DROP_ZONE_ID)!;
    const replacement = input.cloneNode() as HTMLInputElement;
    const replacementClick = vi.spyOn(replacement, 'click');
    input.replaceWith(replacement);
    zone.click();
    drop(zone, [new File(['x'], 'script.js', { type: 'text/javascript' })]);
    expect(originalClick).not.toHaveBeenCalled();
    expect(replacementClick).not.toHaveBeenCalled();
    expect(zone.textContent).toContain('NetSuite did not accept this file');
  });

  it('removes listeners with lifecycle cleanup so stale zone references stay inert', async () => {
    const input = installNativeScriptField();
    const nativeClick = vi.spyOn(input, 'click');
    const scope = new LifecycleScope();
    expect(mountNativeScriptFileDropZone(document, SCRIPT_URL, scope, undefined, () => SCRIPT_URL)).toBe(true);
    const zone = document.getElementById(SCRIPT_DROP_ZONE_ID)!;
    await scope.dispose();
    zone.click();
    drop(zone, [new File(['x'], 'script.js', { type: 'text/javascript' })]);
    expect(nativeClick).not.toHaveBeenCalled();
    expect(zone.isConnected).toBe(false);
  });

  it('enforces count, non-empty, JavaScript type, size, and existing target name', () => {
    expect(validateDroppedScriptFile(new File([], 'script.js'))).toBe('empty');
    expect(validateDroppedScriptFile(new File(['x'], 'script.html'))).toBe('invalidType');
    expect(validateDroppedScriptFile(
      new File([new Uint8Array(MAX_SCRIPT_UPLOAD_BYTES + 1)], 'script.js'),
    )).toBe('tooLarge');
    expect(validateDroppedScriptFile(new File(['x'], '</script>.js'), 'expected.js')).toBe('mismatch');
    expect(validateDroppedScriptFile(new File(['x'], 'expected.js'), 'expected.js')).toBeUndefined();

    installNativeScriptField('expected.js');
    mountNativeScriptFileDropZone(document, SCRIPT_URL, undefined, undefined, () => SCRIPT_URL);
    const zone = document.getElementById(SCRIPT_DROP_ZONE_ID)!;
    drop(zone, [
      new File(['x'], 'first.js'),
      new File(['y'], 'second.js'),
    ]);
    expect(zone.textContent).toContain('exactly one');
    drop(zone, [new File(['x'], '</script>.js')]);
    expect(zone.textContent).toContain('does not match');
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('iframe')).toBeNull();
  });
});
