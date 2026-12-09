// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import { buildScriptExecutionLogUrl } from '../src/core/netsuite/script-pages';
import { binFormOrganizerManifest } from '../src/modules/bin-form-organizer/module.manifest';
import binFormOrganizerEntry, { organizeBinForm } from '../src/modules/bin-form-organizer/module.entry';
import { bundleDropdownEnhancerManifest } from '../src/modules/bundle-dropdown-enhancer/module.manifest';
import bundleDropdownEnhancerEntry, { enhanceBundleDropdown } from '../src/modules/bundle-dropdown-enhancer/module.entry';
import { editRecordHotkeyManifest } from '../src/modules/edit-record-hotkey/module.manifest';
import editRecordHotkeyEntry, { buildEditModeUrl } from '../src/modules/edit-record-hotkey/module.entry';
import { fileCabinetEditorLayoutManifest } from '../src/modules/file-cabinet-editor-layout/module.manifest';
import fileCabinetEditorLayoutEntry, {
  applyFileCabinetEditorLayout,
  isFileCabinetScriptEditorPage,
} from '../src/modules/file-cabinet-editor-layout/module.entry';
import { textEnhanceToolbarDetacherManifest } from '../src/modules/text-enhance-toolbar-detacher/module.manifest';
import textEnhanceToolbarDetacherEntry, {
  detachTextEnhanceToolbars,
} from '../src/modules/text-enhance-toolbar-detacher/module.entry';
import { multiselectResizerManifest } from '../src/modules/multiselect-resizer/module.manifest';
import multiselectResizerEntry, {
  attachMultiselectResizers,
  resizeMultiselect,
} from '../src/modules/multiselect-resizer/module.entry';
import { jsonPrettyViewerManifest } from '../src/modules/json-pretty-viewer/module.manifest';
import jsonPrettyViewerEntry, { beautifyDebuggingJson } from '../src/modules/json-pretty-viewer/module.entry';
import { scriptExecutionLogShortcutManifest } from '../src/modules/script-execution-log-shortcut/module.manifest';
import scriptLogControlsFixture from './fixtures/script-log-controls.html?raw';
import scriptExecutionLogShortcutEntry, {
  insertScriptExecutionLogButton,
} from '../src/modules/script-execution-log-shortcut/module.entry';
import { scriptNoteRangeStickyControlManifest } from '../src/modules/script-note-range-sticky-control/module.manifest';
import scriptNoteRangeStickyControlEntry, {
  ensureScriptNoteRangeStickyControl,
} from '../src/modules/script-note-range-sticky-control/module.entry';
import { customRecordListEnhancerManifest } from '../src/modules/custom-record-list-enhancer/module.manifest';
import customRecordListEnhancerEntry, {
  enhanceCustomRecordList,
} from '../src/modules/custom-record-list-enhancer/module.entry';
import { printTemplateOpenHelperManifest } from '../src/modules/print-template-open-helper/module.manifest';
import printTemplateOpenHelperEntry, {
  buildPrintTemplateUrl,
  getPrintTemplateId,
  insertPrintTemplateOpenButton,
} from '../src/modules/print-template-open-helper/module.entry';

const SCRIPT_RECORD_URL =
  'https://td3050000.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=777&_csrf=url-token';
const CUSTOM_RECORD_LIST_URL = 'https://td3050000.app.netsuite.com/app/common/custom/custrecords.nl';
const CUSTOM_FORM_URL =
  'https://td3050000.app.netsuite.com/app/common/custom/custform.nl?id=99&tt=SalesOrd&ft=TRANSACTION';
const BIN_FORM_URL = 'https://td3050000.app.netsuite.com/app/common/inventory/bin.nl?id=1';
const BIN_NUMBER_RECORD_URL = 'https://td3050000.app.netsuite.com/app/common/inventory/binnumberrecord.nl?id=1';
const FILE_CABINET_URL = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=88&e=T';
const SCRIPT_EDITOR_URL = 'https://td3050000.app.netsuite.com/app/common/record/edittextmediaitem.nl?id=88&e=T&l=T&target=filesize&syntaxHighlighting=T';
const MEDIA_SCRIPT_EDITOR_URL = 'https://td3050000.app.netsuite.com/app/common/media/edittextmediaitem.nl?id=88&e=T&syntaxHighlighting=T';
const SCRIPTING_SCRIPT_EDITOR_URL = 'https://td3050000.app.netsuite.com/app/common/scripting/edittextmediaitem.nl?id=88&e=T&syntaxHighlighting=T';
const SCRIPT_EDITOR_PLAIN_URL = 'https://td3050000.app.netsuite.com/app/common/record/edittextmediaitem.nl?id=88&e=T&l=T&target=filesize';
const NEXT_SHELL_URL = 'https://td3050000.app.netsuite.com/next/shell?target=script-editor';
const REDWOOD_CODE_BRIDGE_STYLE =
  'position: relative; width: 100%; height: auto; display: inline-block;';

function loadFixture(name: string): void {
  document.documentElement.innerHTML = readFileSync(join('tests', 'fixtures', name), 'utf8');
}

function cellTexts(): string[] {
  return Array.from(document.querySelectorAll<HTMLTableCellElement>('thead tr th')).map((cell) =>
    (cell.textContent ?? '').trim(),
  );
}

describe('Tampermonkey clean-room migrations', () => {
  afterEach(() => {
    editRecordHotkeyEntry.onDisable?.({ url: 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312' });
    jsonPrettyViewerEntry.onDisable?.({ url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=1' });
    scriptExecutionLogShortcutEntry.onDisable?.({ url: SCRIPT_RECORD_URL });
    scriptNoteRangeStickyControlEntry.onDisable?.({ url: SCRIPT_RECORD_URL });
    customRecordListEnhancerEntry.onDisable?.({ url: CUSTOM_RECORD_LIST_URL });
    printTemplateOpenHelperEntry.onDisable?.({ url: CUSTOM_FORM_URL });
    multiselectResizerEntry.onDisable?.({ url: 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312' });
    bundleDropdownEnhancerEntry.onDisable?.({ url: 'https://td3050000.app.netsuite.com/app/bundler/list.nl' });
    binFormOrganizerEntry.onDisable?.({ url: BIN_FORM_URL });
    fileCabinetEditorLayoutEntry.onDisable?.({ url: FILE_CABINET_URL });
    textEnhanceToolbarDetacherEntry.onDisable?.({ url: 'https://td3050000.app.netsuite.com/app/accounting/account/account.nl?id=2181&e=T' });
    resetObserverBus();
    document.documentElement.innerHTML = '';
  });

  it('clicks Edit from a plain hotkey and ignores editable fields', () => {
    loadFixture('netsuite-edit-record.html');
    let clicks = 0;
    document.getElementById('edit')?.addEventListener('click', () => {
      clicks += 1;
    });

    editRecordHotkeyEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312',
      settings: { shortcutKey: 'e' },
    });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }));
    document.querySelector('input')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', ctrlKey: true, bubbles: true }));

    expect(clicks).toBe(1);

    editRecordHotkeyEntry.onDisable?.({ url: 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312' });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }));

    expect(clicks).toBe(1);
    expect(buildEditModeUrl('https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312')).toContain(
      'e=T',
    );
  });

  it('renders visible JSON read-only and restores the original text on disable', () => {
    loadFixture('netsuite-media-json.html');
    const target = document.querySelector<HTMLElement>('.debuggingText');
    expect(target).not.toBeNull();
    const original = target!.textContent;

    expect(beautifyDebuggingJson(target!)).toBe(true);
    expect(target!.getAttribute('data-nsp-json-pretty-viewer')).toBe('1');
    expect(target!.textContent).toContain('Copy pretty JSON');
    expect(target!.textContent).toContain('Alpha');

    jsonPrettyViewerEntry.onDisable?.({ url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=1' });
    expect(target!.textContent).toBe(original);
  });

  it('renders visible XML read-only and restores the original text on disable', () => {
    document.body.innerHTML = '<pre class="debuggingText"></pre>';
    const target = document.querySelector<HTMLElement>('.debuggingText')!;
    target.textContent = '<root><item id="1">Alpha</item></root>';
    const original = target.textContent;

    expect(beautifyDebuggingJson(target)).toBe(true);
    expect(target.getAttribute('data-nsp-json-pretty-viewer')).toBe('1');
    expect(target.textContent).toContain('Copy pretty XML');
    expect(target.textContent).toContain('<root>');
    expect(target.textContent).toContain('<item id="1">Alpha</item>');
    expect(target.querySelector('[data-nsp-xml-pretty-viewer]')).not.toBeNull();

    jsonPrettyViewerEntry.onDisable?.({ url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=1' });
    expect(target.textContent).toBe(original);
  });

  it('renders JSON Lines, scalar JSON, and base64 JSON raw responses read-only', () => {
    document.body.innerHTML = `
      <pre id="jsonl" class="debuggingText">{"record":"salesorder","id":6606}
{"record":"invoice","id":1001}</pre>
      <pre id="scalar">false</pre>
      <pre id="encoded">eyJzdGF0dXMiOiJvayIsImNvdW50IjoyfQ==</pre>
    `;

    const jsonl = document.querySelector<HTMLElement>('#jsonl')!;
    const scalar = document.querySelector<HTMLElement>('#scalar')!;
    const encoded = document.querySelector<HTMLElement>('#encoded')!;

    expect(beautifyDebuggingJson(jsonl)).toBe(true);
    expect(beautifyDebuggingJson(scalar)).toBe(true);
    expect(beautifyDebuggingJson(encoded)).toBe(true);
    expect(jsonl.textContent).toContain('Copy normalized JSONL');
    expect(jsonl.textContent).toContain('Download normalized .jsonl');
    expect(jsonl.querySelector('[data-nsp-jsonl-pretty-viewer]')).not.toBeNull();
    expect(scalar.textContent).toContain('Copy pretty JSON');
    expect(scalar.textContent).toContain('false');
    expect(encoded.textContent).toContain('Copy decoded JSON');
    expect(encoded.textContent).toContain('Download decoded .json');
    expect(encoded.textContent).toContain('status');

    jsonPrettyViewerEntry.onDisable?.({ url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=1' });

    expect(jsonl.textContent).toContain('"record":"salesorder"');
    expect(scalar.textContent).toBe('false');
    expect(encoded.textContent).toBe('eyJzdGF0dXMiOiJvayIsImNvdW50IjoyfQ==');
  });

  it('does not replace invalid JSON content', () => {
    document.body.innerHTML = '<pre class="debuggingText">{bad</pre>';
    const target = document.querySelector<HTMLElement>('.debuggingText')!;

    expect(beautifyDebuggingJson(target)).toBe(false);
    expect(target.textContent).toBe('{bad');
    expect(target.getAttribute('data-nsp-json-pretty-viewer-error')).toBeTruthy();
  });

  it('builds script execution log URLs and inserts one shortcut button', () => {
    loadFixture('netsuite-script-record.html');

    const result = buildScriptExecutionLogUrl(SCRIPT_RECORD_URL, document);

    expect(result.context).toMatchObject({
      csrfToken: 'url-token',
      logLevel: 'ERROR',
      scriptId: '123',
      scriptRecordId: '777',
    });
    expect(result.url).toContain('/app/common/scripting/scriptnotearchive.nl');
    expect(result.url).toContain('scriptId=123');
    expect(result.url).toContain('scriptRecordId=777');
    expect(result.url).toContain('_csrf=url-token');

    // Preserve the script/URL evidence while replacing the formerly empty
    // Script-note host with the observed native Refresh structure.
    document.getElementById('scriptnote_main_form')!.remove();
    document.body.insertAdjacentHTML('beforeend', scriptLogControlsFixture);
    expect(insertScriptExecutionLogButton(document, SCRIPT_RECORD_URL)).toBe(true);
    expect(insertScriptExecutionLogButton(document, SCRIPT_RECORD_URL)).toBe(true);
    expect(document.querySelectorAll('#nsp-script-execution-log-shortcut')).toHaveLength(1);
  });

  it('keeps the shortcut disabled when the native anchor exists but no script record id is available', () => {
    const deploymentUrl = 'https://td3050000.app.netsuite.com/app/common/scripting/scriptdeployment.nl?id=777';
    document.body.innerHTML = scriptLogControlsFixture;

    expect(insertScriptExecutionLogButton(document, deploymentUrl)).toBe(true);
    const button = document.querySelector<HTMLButtonElement>('#nsp-script-execution-log-shortcut')!;
    expect(button.disabled).toBe(true);
    expect(button.title).toBe('Script ID not found on this page');
  });

  it('adds a sticky script note range proxy without cloning NetSuite element ids', () => {
    loadFixture('netsuite-script-record.html');

    expect(ensureScriptNoteRangeStickyControl(document, SCRIPT_RECORD_URL)).toBe(true);
    const host = document.getElementById('nsp-script-note-range-sticky-control')!;
    const proxy = host.querySelector<HTMLSelectElement>('select')!;
    const original = document.querySelector<HTMLSelectElement>('#ScriptNote_RANGE')!;

    expect(document.querySelectorAll('#scriptnote_scriptnoterange_fs')).toHaveLength(1);
    expect(proxy.id).toBe('');
    expect(ensureScriptNoteRangeStickyControl(document, SCRIPT_RECORD_URL)).toBe(true);
    expect(document.querySelectorAll('#nsp-script-note-range-sticky-control')).toHaveLength(1);

    proxy.value = 'TODAY';
    proxy.dispatchEvent(new Event('change', { bubbles: true }));

    expect(original.value).toBe('TODAY');

    scriptNoteRangeStickyControlEntry.onDisable?.({ url: SCRIPT_RECORD_URL });

    expect(document.querySelector('#nsp-script-note-range-sticky-control')).toBeNull();
    expect(document.querySelector('#ScriptNote_RANGE')).toBe(original);
  });

  it('moves and styles custom record List links idempotently, then restores column order', () => {
    loadFixture('netsuite-custom-record-list.html');

    expect(enhanceCustomRecordList(document, CUSTOM_RECORD_LIST_URL, 3)).toBe(true);
    expect(enhanceCustomRecordList(document, CUSTOM_RECORD_LIST_URL, 3)).toBe(true);
    expect(cellTexts()).toEqual(['Name', 'Description', 'List', 'Owner', 'Internal ID']);
    expect(document.querySelectorAll('[data-nsp-custom-record-list-button="1"]')).toHaveLength(1);

    customRecordListEnhancerEntry.onDisable?.({ url: CUSTOM_RECORD_LIST_URL });

    expect(cellTexts()).toEqual(['Name', 'Description', 'Owner', 'List', 'Internal ID']);
    expect(document.querySelectorAll('[data-nsp-custom-record-list-button="1"]')).toHaveLength(0);
  });

  it('finds the selected print template and inserts one Open helper', () => {
    loadFixture('netsuite-custom-form.html');

    expect(getPrintTemplateId(document)).toBe('456');
    const url = buildPrintTemplateUrl(CUSTOM_FORM_URL, '456');

    expect(url).toContain('/app/common/custom/advancedprint/pdftemplate.nl');
    expect(url).toContain('id=456');
    expect(url).toContain('tt=SalesOrd');
    expect(url).toContain('pt=TRANSACTION');
    expect(url).toContain('e=T');

    expect(insertPrintTemplateOpenButton(document, CUSTOM_FORM_URL)).toBe(true);
    expect(insertPrintTemplateOpenButton(document, CUSTOM_FORM_URL)).toBe(true);
    expect(document.querySelectorAll('#nsp-print-template-open-helper')).toHaveLength(1);
  });

  it('does not insert the print template helper into hidden template wrappers', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-field-name="advformlayout" style="display: none;">
        <span class="uir-field-widget">
          <input id="hddn_advformlayout" name="advformlayout" value="1" />
        </span>
      </div>
    `;

    expect(getPrintTemplateId(document)).toBe('1');
    expect(insertPrintTemplateOpenButton(document, CUSTOM_FORM_URL)).toBe(false);
    expect(document.querySelectorAll('#nsp-print-template-open-helper')).toHaveLength(0);
  });

  it('adds manual multiselect resize handles and restores original styles', () => {
    loadFixture('netsuite-multiselect.html');
    const multiselect = document.querySelector<HTMLElement>('.dropdownDiv[role="listbox"]')!;

    expect(attachMultiselectResizers(document, 220, 100)).toBe(1);
    expect(document.querySelectorAll('[data-nsp-multiselect-resizer-handle="1"]')).toHaveLength(1);
    const handle = document.querySelector<HTMLElement>('[data-nsp-multiselect-resizer-handle="1"]')!;
    expect(handle.tagName).toBe('DIV');
    expect(handle.classList.contains('nsp-multiselect-resizer-grip')).toBe(true);
    expect(handle.getAttribute('data-resize')).toBe('both');
    expect(handle.style.position).toBe('relative');
    expect(handle.querySelector<HTMLElement>('span')?.style.backgroundImage).toContain('/uirefresh/img/drag-corner.svg');
    expect(multiselect.style.minWidth).toBe('220px');
    expect(multiselect.style.minHeight).toBe('100px');

    resizeMultiselect(multiselect, 320, 180, 220, 100);
    expect(multiselect.style.width).toBe('320px');
    expect(multiselect.style.height).toBe('180px');

    multiselectResizerEntry.onDisable?.({ url: 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312' });
    expect(document.querySelectorAll('[data-nsp-multiselect-resizer-handle="1"]')).toHaveLength(0);
    expect(multiselect.style.width).toBe('280px');
    expect(multiselect.style.height).toBe('122px');
    expect(multiselect.style.minWidth).toBe('');
    expect(multiselect.style.minHeight).toBe('');
    expect(multiselect.getAttribute('data-nsp-multiselect-resizer-original-position')).toBeNull();
  });

  it('does not resize readonly, disabled, or hidden multiselect widgets', () => {
    document.body.innerHTML = `
      <span class="inputreadonly" data-fieldtype="multiselect">
        <span class="dropdownDiv" role="listbox">Readonly option</span>
      </span>
      <select id="disabled-multiselect" multiple disabled><option>Disabled</option></select>
      <div class="uir-multiselect" hidden>
        <div class="dropdownDiv" role="listbox">Hidden option</div>
      </div>
    `;

    expect(attachMultiselectResizers(document, 220, 100)).toBe(0);
    expect(document.querySelectorAll('[data-nsp-multiselect-resizer-handle="1"]')).toHaveLength(0);
    expect(document.querySelector('[data-nsp-multiselect-resizer="1"]')).toBeNull();
  });

  it('sorts bundle filter options, preserves selection, and restores original order', () => {
    loadFixture('netsuite-bundle-dropdown.html');
    const select = document.querySelector<HTMLSelectElement>('#bundlefilter')!;
    select.value = '100';

    expect(enhanceBundleDropdown(document)).toBe(1);
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual([
      'All bundles',
      'Alpha Bundle',
      'Beta Bundle',
      'Zeta Bundle',
    ]);
    expect(select.value).toBe('100');
    expect(select.options[1].title).toBe('Alpha Bundle (100)');
    expect(select.getAttribute('data-nsp-bundle-dropdown-enhancer')).toBe('1');
    expect(enhanceBundleDropdown(document)).toBe(0);
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual([
      'All bundles',
      'Alpha Bundle',
      'Beta Bundle',
      'Zeta Bundle',
    ]);

    bundleDropdownEnhancerEntry.onDisable?.({ url: 'https://td3050000.app.netsuite.com/app/bundler/list.nl' });
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual([
      'All bundles',
      'Zeta Bundle',
      'Alpha Bundle',
      'Beta Bundle',
    ]);
    expect(select.value).toBe('100');
    expect(select.getAttribute('data-nsp-bundle-dropdown-enhancer')).toBeNull();
    expect(select.options[1].title).toBe('');
  });

  it('adds visual grouping headers to bin fields without changing field values', () => {
    loadFixture('netsuite-bin-form.html');
    const fieldOrderBefore = Array.from(document.querySelectorAll<HTMLElement>('.uir-field-wrapper')).map((field) =>
      field.getAttribute('data-field-name'),
    );

    expect(organizeBinForm(document, BIN_FORM_URL)).toBe(true);
    expect(document.querySelectorAll('[data-nsp-bin-form-organizer-header]')).toHaveLength(4);
    expect(organizeBinForm(document, BIN_FORM_URL)).toBe(true);
    expect(document.querySelectorAll('[data-nsp-bin-form-organizer-header]')).toHaveLength(4);
    expect(Array.from(document.querySelectorAll<HTMLElement>('.uir-field-wrapper')).map((field) =>
      field.getAttribute('data-field-name'),
    )).toEqual(fieldOrderBefore);
    expect((document.querySelector<HTMLInputElement>('#binnumber')?.value)).toBe('A-01');
    expect((document.querySelector<HTMLSelectElement>('#location')?.value)).toBe('Main Warehouse');
    expect((document.querySelector<HTMLInputElement>('#custrecord_wms_zone')?.value)).toBe('Zone 1');

    binFormOrganizerEntry.onDisable?.({ url: BIN_FORM_URL });
    expect(document.querySelectorAll('[data-nsp-bin-form-organizer-header]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-nsp-bin-form-organizer-field]')).toHaveLength(0);
    expect((document.querySelector<HTMLInputElement>('#binnumber')?.value)).toBe('A-01');
    expect((document.querySelector<HTMLSelectElement>('#location')?.value)).toBe('Main Warehouse');
    expect((document.querySelector<HTMLInputElement>('#custrecord_wms_zone')?.value)).toBe('Zone 1');
  });

  it('limits bin grouping to Bin record URLs', () => {
    loadFixture('netsuite-bin-form.html');

    expect(organizeBinForm(document, BIN_NUMBER_RECORD_URL)).toBe(true);
    expect(document.querySelectorAll('[data-nsp-bin-form-organizer-header]')).toHaveLength(4);

    binFormOrganizerEntry.onDisable?.({ url: BIN_FORM_URL });
    expect(organizeBinForm(document, 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1')).toBe(false);
    expect(document.querySelectorAll('[data-nsp-bin-form-organizer-header]')).toHaveLength(0);
  });

  it('recognizes every supported Classic text media editor route', () => {
    expect(isFileCabinetScriptEditorPage(FILE_CABINET_URL)).toBe(true);
    expect(isFileCabinetScriptEditorPage(SCRIPT_EDITOR_URL)).toBe(true);
    expect(isFileCabinetScriptEditorPage(MEDIA_SCRIPT_EDITOR_URL)).toBe(true);
    expect(isFileCabinetScriptEditorPage(SCRIPTING_SCRIPT_EDITOR_URL)).toBe(true);
    expect(isFileCabinetScriptEditorPage(NEXT_SHELL_URL)).toBe(false);
  });

  it('applies the File Cabinet page layout around native CM6 without mutating its DOM', () => {
    loadFixture('netsuite-file-cabinet-editor.html');
    const field = document.querySelector<HTMLElement>('.uir-field-wrapper')!;
    const input = document.querySelector<HTMLElement>('[data-nsps-type="field_input"]')!;
    const host = document.querySelector<HTMLElement>('#mCharData_fs')!;
    const wrapper = host.querySelector<HTMLElement>('.uir-text-area-wrapper')!;
    const widget = wrapper.querySelector<HTMLElement>('[data-widget="Code"]')!;
    const codeMirror = widget.querySelector<HTMLElement>('.cm-editor')!;
    const resizer = wrapper.querySelector<HTMLElement>('.uir-resizable-element-resizer')!;
    const form = document.querySelector<HTMLFormElement>('#main_form')!;
    const bottomButtons = document.querySelector<HTMLElement>('.uir-buttons-bottom')!;
    const nativeCodeMirrorMarkup = codeMirror.outerHTML;
    const nativeWidgetStyle = widget.getAttribute('style');
    const nativeBottomButtonsMarkup = bottomButtons.outerHTML;

    expect(applyFileCabinetEditorLayout(document, SCRIPT_EDITOR_URL)).toBe(true);

    expect(field.classList.contains('nsp-file-cabinet-editor-field')).toBe(true);
    expect(input.classList.contains('nsp-file-cabinet-editor-input')).toBe(true);
    expect(host.classList.contains('nsp-file-cabinet-editor-workspace')).toBe(true);
    expect(wrapper.classList.contains('nsp-file-cabinet-editor-wrapper')).toBe(true);
    expect(widget.classList.contains('nsp-file-cabinet-editor-code-widget')).toBe(true);
    for (const element of [field, input, host, wrapper, widget]) {
      expect(element.getAttribute('data-nsp-file-cabinet-layout')).toBe('page');
    }

    const styleText = document.querySelector('style[data-nsp-native-bridge="file-cabinet-editor-layout"]')?.textContent ?? '';
    expect(styleText).toMatch(
      /\.nsp-file-cabinet-editor-wrapper\[data-nsp-file-cabinet-layout=["']page["']\][^{]*\{[^}]*(?:^|;)\s*width:\s*100%/ms,
    );
    expect(styleText).toMatch(
      /\.nsp-file-cabinet-editor-wrapper\[data-nsp-file-cabinet-layout=["']page["']\][^{]*\{[^}]*(?:^|;)\s*height:\s*650px\s*!important/ms,
    );
    expect(styleText).toMatch(
      /\.nsp-file-cabinet-editor-wrapper\[data-nsp-file-cabinet-layout=["']tall["']\][^{]*\{[^}]*(?:^|;)\s*height:\s*clamp\(650px,\s*78dvh,\s*900px\)\s*!important/ms,
    );
    expect(styleText).toMatch(
      /\.nsp-file-cabinet-editor-code-widget\[data-nsp-file-cabinet-layout=["']page["']\][^{]*\{[^}]*(?:^|;)\s*width:\s*100%\s*!important/ms,
    );
    expect(styleText).toMatch(
      /\.nsp-file-cabinet-editor-code-widget\[data-nsp-file-cabinet-layout=["']page["']\][^{]*\{[^}]*(?:^|;)\s*height:\s*100%\s*!important/ms,
    );
    expect(styleText).not.toMatch(
      /\[data-nsp-file-cabinet-layout=["']native["']\][^{]*\{[^}]*(?:width|height)\s*:/s,
    );
    expect(styleText).toContain(
      '.nsp-file-cabinet-editor-code-widget[data-nsp-file-cabinet-layout="page"] > .cm-editor',
    );
    expect(styleText).toContain(
      '.nsp-file-cabinet-editor-code-widget[data-nsp-file-cabinet-layout="tall"] > .cm-editor',
    );
    expect(styleText).toMatch(
      /> \.cm-editor\s*\{[^}]*(?:^|;)\s*height:\s*100%\s*!important[^}]*(?:^|;)\s*min-height:\s*0\s*!important/ms,
    );
    expect(styleText).toContain('.nsp-file-cabinet-editor-code-widget > .cm-editor');
    expect(styleText).toContain(
      '.nsp-file-cabinet-editor-code-widget > .cm-editor > .cm-scroller',
    );
    expect(styleText).toMatch(
      /> \.cm-editor > \.cm-scroller\s*\{[^}]*overflow-anchor:\s*none\s*!important/ms,
    );
    expect(styleText).not.toMatch(
      /> \.cm-editor > \.cm-scroller\s*\{[^}]*(?:^|;)\s*(?:height|min-height|max-height|overflow|overflow-x|overflow-y|scroll-behavior)\s*:/ms,
    );
    expect(styleText).not.toContain('.cm-content');
    expect(styleText).toMatch(
      /#nsp-file-cabinet-editor-panel\s*\{[^}]*(?:^|;)\s*box-sizing:\s*border-box/ms,
    );
    expect(styleText).toMatch(
      /\.nsp-file-cabinet-editor-utility-action\s*\{[^}]*(?:^|;)\s*border-color:\s*var\(--nsp-fce-line-strong\)[^}]*(?:^|;)\s*background:\s*var\(--nsp-fce-bg\)/ms,
    );

    expect(wrapper.parentElement).toBe(host);
    expect(widget.parentElement).toBe(wrapper);
    expect(resizer.nextElementSibling).toBe(widget);
    expect(widget.getAttribute('style')).toBe(nativeWidgetStyle);
    expect(widget.style.height).toBe('650px');
    expect(codeMirror.outerHTML).toBe(nativeCodeMirrorMarkup);
    expect(document.querySelectorAll('#nsp-file-cabinet-editor-panel')).toHaveLength(1);
    expect(document.querySelectorAll('#nsp-file-cabinet-editor-layout-toolbar')).toHaveLength(1);
    const panel = document.getElementById('nsp-file-cabinet-editor-panel')!;
    expect(panel.parentElement).toBe(host);
    expect(panel.nextElementSibling).toBe(wrapper);
    expect(form.nextElementSibling).toBe(bottomButtons);
    expect(bottomButtons.outerHTML).toBe(nativeBottomButtonsMarkup);
  });

  it('switches Native, Page, and Tall idempotently while preserving Ctrl+F and listing dependencies', () => {
    loadFixture('netsuite-file-cabinet-editor.html');
    const host = document.querySelector<HTMLElement>('#mCharData_fs')!;
    const wrapper = host.querySelector<HTMLElement>('.uir-text-area-wrapper')!;
    const widget = wrapper.querySelector<HTMLElement>('[data-widget="Code"]')!;
    const codeMirror = widget.querySelector<HTMLElement>('.cm-editor')!;
    const scroller = codeMirror.querySelector<HTMLElement>('.cm-scroller')!;
    const nativeCodeMirrorMarkup = codeMirror.outerHTML;
    const nativeWidgetStyle = widget.getAttribute('style');
    scroller.scrollTop = 420;

    const expectNativeScrollState = (): void => {
      expect(codeMirror.querySelector('.cm-scroller')).toBe(scroller);
      expect(scroller.scrollTop).toBe(420);
    };

    expect(applyFileCabinetEditorLayout(document, SCRIPT_EDITOR_URL, 'tall')).toBe(true);
    expect(applyFileCabinetEditorLayout(document, SCRIPT_EDITOR_URL, 'tall')).toBe(true);
    expectNativeScrollState();
    expect(document.querySelectorAll('#nsp-file-cabinet-editor-panel')).toHaveLength(1);
    expect(document.querySelectorAll('style[data-nsp-native-bridge="file-cabinet-editor-layout"]')).toHaveLength(1);
    expect(host.getAttribute('data-nsp-file-cabinet-layout')).toBe('tall');

    const panel = document.getElementById('nsp-file-cabinet-editor-panel')!;
    const clickPanelButton = (label: string): void => {
      const button = Array.from(panel.querySelectorAll<HTMLButtonElement>('button'))
        .find((candidate) => candidate.textContent?.trim() === label);
      expect(button, label).toBeDefined();
      button!.click();
    };

    expect(Array.from(panel.querySelectorAll('button')).map((button) => button.textContent?.trim()))
      .toEqual(expect.arrayContaining(['Native', 'Page', 'Tall', 'Dependencies']));

    clickPanelButton('Native');
    expect(host.getAttribute('data-nsp-file-cabinet-layout')).toBe('native');
    expect(wrapper.getAttribute('data-nsp-file-cabinet-layout')).toBe('native');
    expect(widget.getAttribute('data-nsp-file-cabinet-layout')).toBe('native');
    expect(widget.getAttribute('style')).toBe(nativeWidgetStyle);
    expect(widget.style.height).toBe('650px');
    expect(getComputedStyle(codeMirror).overflowAnchor).toBe('none');
    expect(getComputedStyle(scroller).overflowAnchor).toBe('none');
    expectNativeScrollState();

    clickPanelButton('Page');
    expect(host.getAttribute('data-nsp-file-cabinet-layout')).toBe('page');
    expectNativeScrollState();
    clickPanelButton('Native');
    expect(host.getAttribute('data-nsp-file-cabinet-layout')).toBe('native');
    expect(widget.getAttribute('style')).toBe(nativeWidgetStyle);
    expect(getComputedStyle(codeMirror).overflowAnchor).toBe('none');
    expect(getComputedStyle(scroller).overflowAnchor).toBe('none');
    expectNativeScrollState();
    clickPanelButton('Page');
    expect(host.getAttribute('data-nsp-file-cabinet-layout')).toBe('page');
    expectNativeScrollState();
    clickPanelButton('Tall');
    expect(host.getAttribute('data-nsp-file-cabinet-layout')).toBe('tall');
    expectNativeScrollState();

    clickPanelButton('Dependencies');
    expectNativeScrollState();
    const dependencies = document.getElementById('nsp-file-cabinet-editor-dependencies');
    expect(dependencies).not.toBeNull();
    expect(dependencies?.hidden).toBe(false);
    expect(dependencies?.querySelector('.nsp-file-cabinet-editor-dependency-list')?.textContent)
      .toContain('N/record');
    expect(dependencies?.querySelector('.nsp-file-cabinet-editor-dependency-list')?.textContent)
      .toContain('SuiteScripts/shared/example');
    const utilityActions = Array.from(
      dependencies?.querySelectorAll<HTMLButtonElement>('button') ?? [],
    ).filter((button) => ['Refresh', 'Copy APIs'].includes(button.textContent?.trim() ?? ''));
    expect(utilityActions.map((button) => button.textContent?.trim())).toEqual([
      'Refresh',
      'Copy APIs',
    ]);
    expect(utilityActions.every((button) => (
      button.classList.contains('nsp-file-cabinet-editor-utility-action')
    ))).toBe(true);

    const ctrlFListener = vi.fn();
    document.addEventListener('keydown', ctrlFListener, { once: true });
    const ctrlF = new KeyboardEvent('keydown', {
      key: 'f',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    widget.querySelector('.cm-content')?.dispatchEvent(ctrlF);
    expect(ctrlFListener).toHaveBeenCalledOnce();
    expect(ctrlF.defaultPrevented).toBe(false);

    expect(widget.getAttribute('style')).toBe(nativeWidgetStyle);
    expect(codeMirror.outerHTML).toBe(nativeCodeMirrorMarkup);
  });

  it('bridges the Redwood editor height without overriding the native bridge display', () => {
    loadFixture('netsuite-file-cabinet-editor-redwood.html');
    const wrapper = document.querySelector<HTMLElement>('.uir-text-area-wrapper')!;
    const widget = wrapper.querySelector<HTMLElement>('[data-widget="Code"]')!;
    const bridge = widget.parentElement!;
    const resizer = wrapper.querySelector<HTMLElement>('.uir-resizable-element-resizer')!;
    const nativeWidgetStyle = widget.getAttribute('style');

    expect(bridge.getAttribute('style')).toBe(REDWOOD_CODE_BRIDGE_STYLE);
    expect(applyFileCabinetEditorLayout(document, SCRIPT_EDITOR_URL, 'page')).toBe(true);

    expect(bridge.parentElement).toBe(wrapper);
    expect(widget.parentElement).toBe(bridge);
    expect(wrapper.firstElementChild).toBe(bridge);
    expect(resizer.parentElement).toBe(wrapper);
    expect(Array.from(bridge.children).map((child) => child.tagName)).toEqual([
      'TEXTAREA',
      'PRE',
      'DIV',
    ]);
    expect(bridge.classList.contains('nsp-file-cabinet-editor-height-bridge')).toBe(true);
    expect(bridge.getAttribute('data-nsp-file-cabinet-layout')).toBe('page');
    expect(bridge.getAttribute('data-nsp-file-cabinet-runtime')).not.toBeNull();
    expect(bridge.getAttribute('style')).toBe(REDWOOD_CODE_BRIDGE_STYLE);
    expect(widget.getAttribute('style')).toBe(nativeWidgetStyle);

    const styleText = document.querySelector('style[data-nsp-native-bridge="file-cabinet-editor-layout"]')?.textContent ?? '';
    const bridgeLayoutRule = styleText.match(
      /\.nsp-file-cabinet-editor-height-bridge\[data-nsp-file-cabinet-layout=["']page["']\][^{]*\{([^}]*)\}/s,
    )?.[1] ?? '';
    expect(bridgeLayoutRule).toMatch(/(?:^|;)\s*box-sizing:\s*border-box\s*!important/ms);
    expect(bridgeLayoutRule).toMatch(/(?:^|;)\s*height:\s*100%\s*!important/ms);
    expect(bridgeLayoutRule).toMatch(/(?:^|;)\s*min-height:\s*0\s*!important/ms);
    expect(bridgeLayoutRule).toMatch(/(?:^|;)\s*vertical-align:\s*top\s*!important/ms);
    expect(bridgeLayoutRule).not.toMatch(/(?:^|;)\s*display\s*:/ms);

    const widgetLayoutRule = styleText.match(
      /\.nsp-file-cabinet-editor-code-widget\[data-nsp-file-cabinet-layout=["']page["']\][^{]*\{([^}]*)\}/s,
    )?.[1] ?? '';
    expect(widgetLayoutRule).toMatch(/(?:^|;)\s*height:\s*100%\s*!important/ms);
    expect(widgetLayoutRule).toMatch(/(?:^|;)\s*margin-block:\s*0\s*!important/ms);
    expect(styleText).not.toMatch(
      /\.(?:nsp-file-cabinet-editor-height-bridge|nsp-file-cabinet-editor-code-widget)\[data-nsp-file-cabinet-layout=["']native["']\][^{]*\{[^}]*(?:^|;)\s*(?:width|min-width|max-width|height|min-height|max-height)\s*:/ms,
    );
  });

  it('switches Redwood layouts without replacing its bridge, widget, or CM6 scroll state', () => {
    loadFixture('netsuite-file-cabinet-editor-redwood.html');
    const wrapper = document.querySelector<HTMLElement>('.uir-text-area-wrapper')!;
    const widget = wrapper.querySelector<HTMLElement>('[data-widget="Code"]')!;
    const bridge = widget.parentElement!;
    const scroller = widget.querySelector<HTMLElement>('.cm-scroller')!;
    const nativeBridgeMarkup = bridge.outerHTML;
    const nativeBridgeClass = bridge.getAttribute('class');
    const nativeBridgeStyle = bridge.getAttribute('style');
    const nativeWidgetStyle = widget.getAttribute('style');
    scroller.scrollTop = 420;

    const expectPreservedSurface = (layout: 'native' | 'page' | 'tall'): void => {
      expect(wrapper.querySelector('[data-widget="Code"]')).toBe(widget);
      expect(widget.parentElement).toBe(bridge);
      expect(bridge.parentElement).toBe(wrapper);
      expect(widget.querySelector('.cm-scroller')).toBe(scroller);
      expect(scroller.scrollTop).toBe(420);
      expect(bridge.classList.contains('nsp-file-cabinet-editor-height-bridge')).toBe(true);
      expect(bridge.getAttribute('data-nsp-file-cabinet-layout')).toBe(layout);
      expect(bridge.getAttribute('data-nsp-file-cabinet-runtime')).not.toBeNull();
      expect(bridge.getAttribute('style')).toBe(REDWOOD_CODE_BRIDGE_STYLE);
      expect(widget.getAttribute('style')).toBe(nativeWidgetStyle);
    };

    expect(applyFileCabinetEditorLayout(document, SCRIPT_EDITOR_URL, 'tall')).toBe(true);
    expect(applyFileCabinetEditorLayout(document, SCRIPT_EDITOR_URL, 'tall')).toBe(true);
    expectPreservedSurface('tall');

    const panel = document.getElementById('nsp-file-cabinet-editor-panel')!;
    const clickLayout = (label: 'Native' | 'Page' | 'Tall'): void => {
      const button = Array.from(panel.querySelectorAll<HTMLButtonElement>('button'))
        .find((candidate) => candidate.textContent?.trim() === label);
      expect(button, label).toBeDefined();
      button!.click();
    };

    clickLayout('Native');
    expectPreservedSurface('native');
    clickLayout('Page');
    expectPreservedSurface('page');
    clickLayout('Tall');
    expectPreservedSurface('tall');
    clickLayout('Native');
    expectPreservedSurface('native');

    fileCabinetEditorLayoutEntry.onDisable?.({ url: SCRIPT_EDITOR_URL });
    expect(bridge.outerHTML).toBe(nativeBridgeMarkup);
    expect(bridge.getAttribute('class')).toBe(nativeBridgeClass);
    expect(bridge.getAttribute('style')).toBe(nativeBridgeStyle);
    expect(bridge.getAttribute('data-nsp-file-cabinet-layout')).toBeNull();
    expect(bridge.getAttribute('data-nsp-file-cabinet-runtime')).toBeNull();
    expect(widget.parentElement).toBe(bridge);
    expect(widget.querySelector('.cm-scroller')).toBe(scroller);
    expect(scroller.scrollTop).toBe(420);
  });

  it('preopens a neutral tab synchronously and redirects it after SuiteQL resolution', async () => {
    const replace = vi.fn();
    const close = vi.fn();
    const preparedTab = {
      close,
      closed: false,
      location: { replace },
      opener: window,
    } as unknown as Window;
    const fetchMock = vi.fn().mockResolvedValue({
      json: vi.fn().mockResolvedValue({
        items: [
          { id: 42, name: 'example.js', url: '/SuiteScripts/shared/example.js' },
        ],
      }),
      ok: true,
      status: 200,
      statusText: 'OK',
      text: vi.fn().mockResolvedValue(''),
    });
    vi.stubGlobal('fetch', fetchMock);
    const openMock = vi.spyOn(window, 'open').mockImplementation(() => {
      expect(fetchMock).not.toHaveBeenCalled();
      return preparedTab;
    });

    try {
      loadFixture('netsuite-file-cabinet-editor.html');
      expect(applyFileCabinetEditorLayout(document, SCRIPT_EDITOR_URL)).toBe(true);
      const dependenciesButton = Array.from(
        document.querySelectorAll<HTMLButtonElement>('#nsp-file-cabinet-editor-panel button'),
      ).find((button) => button.textContent?.trim() === 'Dependencies')!;
      dependenciesButton.click();
      const dependencyRow = Array.from(
        document.querySelectorAll<HTMLElement>('.nsp-file-cabinet-editor-dependency-row'),
      ).find((row) => row.textContent?.includes('SuiteScripts/shared/example'))!;
      const openDependency = Array.from(dependencyRow.querySelectorAll<HTMLButtonElement>('button'))
        .find((button) => button.textContent?.trim() === 'Open')!;

      openDependency.click();

      expect(openMock).toHaveBeenCalledOnce();
      expect(openMock).toHaveBeenCalledWith(
        'about:blank',
        '_blank',
      );
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(preparedTab.opener).toBeNull();
      await vi.waitFor(() => expect(replace).toHaveBeenCalledOnce());
      expect(replace).toHaveBeenCalledWith(expect.stringMatching(
        /\/app\/common\/record\/edittextmediaitem\.nl\?.*\bid=42(?:&|$)/,
      ));
      expect(openMock).toHaveBeenCalledOnce();
      expect(close).not.toHaveBeenCalled();
    } finally {
      openMock.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('reports a blocked dependency pop-up without starting SuiteQL', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const openMock = vi.spyOn(window, 'open').mockReturnValue(null);

    try {
      loadFixture('netsuite-file-cabinet-editor.html');
      expect(applyFileCabinetEditorLayout(document, SCRIPT_EDITOR_URL)).toBe(true);
      const dependenciesButton = Array.from(
        document.querySelectorAll<HTMLButtonElement>('#nsp-file-cabinet-editor-panel button'),
      ).find((button) => button.textContent?.trim() === 'Dependencies')!;
      dependenciesButton.click();
      const dependencyRow = Array.from(
        document.querySelectorAll<HTMLElement>('.nsp-file-cabinet-editor-dependency-row'),
      ).find((row) => row.textContent?.includes('SuiteScripts/shared/example'))!;
      const openDependency = Array.from(dependencyRow.querySelectorAll<HTMLButtonElement>('button'))
        .find((button) => button.textContent?.trim() === 'Open')!;

      openDependency.click();

      expect(openMock).toHaveBeenCalledOnce();
      expect(fetchMock).not.toHaveBeenCalled();
      const status = document.querySelector<HTMLElement>('.nsp-file-cabinet-editor-status')!;
      expect(status.textContent).toContain('Pop-up blocked');
      expect(status.getAttribute('data-tone')).toBe('error');
    } finally {
      openMock.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('keeps the layout and dependency helpers available for the plain textarea fallback', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-field-name="mCharData">
        <span class="uir-field" data-nsps-type="field_input">
          <span id="mCharData_fs" class="uir-field-input">
            <div class="uir-text-area-wrapper">
              <textarea id="mCharData" name="mCharData">define(['N/record', 'SuiteScripts/shared/helper'], function (record, helper) { return helper; });</textarea>
            </div>
          </span>
        </span>
      </div>`;
    const field = document.querySelector<HTMLElement>('.uir-field-wrapper')!;
    const nativeMarkup = field.outerHTML;

    expect(applyFileCabinetEditorLayout(document, SCRIPT_EDITOR_PLAIN_URL, 'tall')).toBe(true);
    expect(document.getElementById('mCharData_fs')?.getAttribute('data-nsp-file-cabinet-layout')).toBe('tall');
    expect(document.querySelector('.nsp-file-cabinet-editor-code-widget')).toBeNull();

    const dependenciesButton = Array.from(
      document.querySelectorAll<HTMLButtonElement>('#nsp-file-cabinet-editor-panel button'),
    ).find((button) => button.textContent?.trim() === 'Dependencies');
    expect(dependenciesButton).toBeDefined();
    dependenciesButton!.click();
    expect(document.querySelector('.nsp-file-cabinet-editor-dependency-list')?.textContent)
      .toContain('SuiteScripts/shared/helper');

    fileCabinetEditorLayoutEntry.onDisable?.({ url: SCRIPT_EDITOR_PLAIN_URL });
    expect(field.outerHTML).toBe(nativeMarkup);
  });

  it('retries a late textarea and CM6 widget only while its page scope remains active', async () => {
    vi.useFakeTimers();
    try {
      loadFixture('netsuite-file-cabinet-editor.html');
      const lateField = document.querySelector<HTMLElement>('.uir-field-wrapper')!;
      const nativeMarkup = lateField.outerHTML;
      lateField.remove();
      document.body.innerHTML = '<form id="late-file-editor"></form>';
      const scope = new LifecycleScope();

      fileCabinetEditorLayoutEntry.onPageLoad?.({ scope, url: SCRIPT_EDITOR_URL });
      expect(document.getElementById('nsp-file-cabinet-editor-panel')).toBeNull();

      document.getElementById('late-file-editor')!.append(lateField);
      await vi.advanceTimersByTimeAsync(5_000);

      expect(lateField.querySelector('#mCharData_fs')?.classList
        .contains('nsp-file-cabinet-editor-workspace')).toBe(true);
      expect(lateField.querySelector('[data-widget="Code"]')?.classList
        .contains('nsp-file-cabinet-editor-code-widget')).toBe(true);
      expect(document.querySelectorAll('#nsp-file-cabinet-editor-panel')).toHaveLength(1);

      await scope.dispose();
      expect(lateField.outerHTML).toBe(nativeMarkup);
      expect(document.getElementById('nsp-file-cabinet-editor-panel')).toBeNull();
      expect(document.querySelector('[data-nsp-file-cabinet-runtime]')).toBeNull();

      await vi.advanceTimersByTimeAsync(10_000);
      expect(lateField.outerHTML).toBe(nativeMarkup);
      expect(document.getElementById('nsp-file-cabinet-editor-panel')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('mounts the File Cabinet editor only in embedded Classic content under Next', () => {
    expect(fileCabinetEditorLayoutManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(fileCabinetEditorLayoutManifest.requiredUiCapabilities).toEqual(['content-document']);
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next"><iframe id="classicIframe"></iframe></body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.documentElement.innerHTML = readFileSync(
      join('tests', 'fixtures', 'netsuite-file-cabinet-editor.html'),
      'utf8',
    );

    fileCabinetEditorLayoutEntry.onEnable?.({
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: FILE_CABINET_URL,
    });

    expect(document.querySelector('.nsp-file-cabinet-editor-workspace')).toBeNull();
    expect(document.querySelector('style[data-nsp-native-bridge="file-cabinet-editor-layout"]')).toBeNull();
    expect(contentDocument.querySelector('#mCharData_fs.nsp-file-cabinet-editor-workspace')).toBeTruthy();
    expect(contentDocument.querySelector('style[data-nsp-native-bridge="file-cabinet-editor-layout"]')).toBeTruthy();
    expect(contentDocument.getElementById('mCharData_fs')?.getAttribute('data-nsp-file-cabinet-layout'))
      .toBe('page');
    expect(contentDocument.querySelector('[data-widget="Code"]')?.getAttribute('style'))
      .toBe('width: 1024px; height: 650px;');
  });

  it('uses the Classic content target editor URL when the host is only a Next shell', async () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <iframe id="classicIframe"></iframe>
      </body>`;
    const iframe = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    const contentDocument = iframe.contentDocument!;
    contentDocument.documentElement.innerHTML = readFileSync(
      join('tests', 'fixtures', 'netsuite-file-cabinet-editor.html'),
      'utf8',
    );
    Object.defineProperty(iframe, 'src', {
      configurable: true,
      value: MEDIA_SCRIPT_EDITOR_URL,
    });
    const scope = new LifecycleScope();

    fileCabinetEditorLayoutEntry.onPageLoad?.({
      scope,
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: NEXT_SHELL_URL,
    });

    expect(iframe.src).toBe(MEDIA_SCRIPT_EDITOR_URL);
    expect(document.getElementById('nsp-file-cabinet-editor-panel')).toBeNull();
    expect(contentDocument.getElementById('nsp-file-cabinet-editor-panel')).not.toBeNull();
    expect(contentDocument.getElementById('mCharData_fs')?.getAttribute('data-nsp-file-cabinet-layout'))
      .toBe('page');

    await scope.dispose();
    expect(contentDocument.getElementById('nsp-file-cabinet-editor-panel')).toBeNull();
    expect(contentDocument.querySelector('[data-nsp-file-cabinet-runtime]')).toBeNull();
  });

  it('retries a late Next Classic iframe only while its page scope remains active', async () => {
    vi.useFakeTimers();
    try {
      document.documentElement.innerHTML = `
        <head></head>
        <body data-page-theme="next"><main data-widget="ApplicationShell"></main></body>`;
      const scope = new LifecycleScope();
      fileCabinetEditorLayoutEntry.onPageLoad?.({
        scope,
        uiAdapter: resolveNetSuiteUiAdapter(document),
        url: NEXT_SHELL_URL,
      });
      expect(document.getElementById('nsp-file-cabinet-editor-panel')).toBeNull();

      const iframe = document.createElement('iframe');
      iframe.id = 'classicIframe';
      document.body.append(iframe);
      const contentDocument = iframe.contentDocument!;
      contentDocument.documentElement.innerHTML = readFileSync(
        join('tests', 'fixtures', 'netsuite-file-cabinet-editor.html'),
        'utf8',
      );
      Object.defineProperty(iframe, 'src', {
        configurable: true,
        value: SCRIPTING_SCRIPT_EDITOR_URL,
      });

      await vi.advanceTimersByTimeAsync(5_000);
      expect(contentDocument.getElementById('nsp-file-cabinet-editor-panel')).not.toBeNull();
      expect(contentDocument.getElementById('mCharData_fs')?.getAttribute('data-nsp-file-cabinet-layout'))
        .toBe('page');

      await scope.dispose();
      expect(contentDocument.getElementById('nsp-file-cabinet-editor-panel')).toBeNull();
      expect(contentDocument.querySelector('[data-nsp-file-cabinet-runtime]')).toBeNull();

      await vi.advanceTimersByTimeAsync(10_000);
      expect(contentDocument.getElementById('nsp-file-cabinet-editor-panel')).toBeNull();
      expect(contentDocument.querySelector('[data-nsp-file-cabinet-runtime]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('cleans native markup exactly on navigation and remounts a replacement CM6 field', () => {
    loadFixture('netsuite-file-cabinet-editor.html');
    const field = document.querySelector<HTMLElement>('.uir-field-wrapper')!;
    const fieldParent = field.parentElement!;
    const fieldNextSibling = field.nextSibling;
    const nativeMarkup = field.outerHTML;
    const codeMirror = field.querySelector<HTMLElement>('.cm-editor')!;
    const nativeCodeMirrorMarkup = codeMirror.outerHTML;

    fileCabinetEditorLayoutEntry.onEnable?.({ url: FILE_CABINET_URL });
    const firstPanel = document.getElementById('nsp-file-cabinet-editor-panel')!;
    expect(codeMirror.outerHTML).toBe(nativeCodeMirrorMarkup);

    fileCabinetEditorLayoutEntry.onPageLoad?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    });

    expect(firstPanel.isConnected).toBe(false);
    expect(field.parentElement).toBe(fieldParent);
    expect(field.nextSibling).toBe(fieldNextSibling);
    expect(field.outerHTML).toBe(nativeMarkup);
    expect(codeMirror.outerHTML).toBe(nativeCodeMirrorMarkup);
    expect(document.querySelector('style[data-nsp-native-bridge="file-cabinet-editor-layout"]')).toBeNull();

    const replacementField = field.cloneNode(true) as HTMLElement;
    field.replaceWith(replacementField);
    const replacementNativeMarkup = replacementField.outerHTML;
    const replacementCodeMirrorMarkup = replacementField.querySelector('.cm-editor')?.outerHTML;
    fileCabinetEditorLayoutEntry.onPageLoad?.({ url: FILE_CABINET_URL });
    expect(replacementField.querySelector('#mCharData_fs')?.classList
      .contains('nsp-file-cabinet-editor-workspace')).toBe(true);
    expect(document.querySelectorAll('#nsp-file-cabinet-editor-panel')).toHaveLength(1);
    expect(replacementField.querySelector('.cm-editor')?.outerHTML).toBe(replacementCodeMirrorMarkup);

    fileCabinetEditorLayoutEntry.onDisable?.({ url: FILE_CABINET_URL });
    expect(replacementField.outerHTML).toBe(replacementNativeMarkup);
    expect(replacementField.querySelector('.cm-editor')?.outerHTML).toBe(replacementCodeMirrorMarkup);
    expect(document.getElementById('nsp-file-cabinet-editor-panel')).toBeNull();
    expect(document.querySelector('style[data-nsp-native-bridge="file-cabinet-editor-layout"]')).toBeNull();
  });

  it('binds cleanup to each page scope without letting an old document scope clean the new one', async () => {
    const fixture = readFileSync(join('tests', 'fixtures', 'netsuite-file-cabinet-editor.html'), 'utf8');
    const firstDocument = document.implementation.createHTMLDocument('First editor page');
    firstDocument.documentElement.innerHTML = fixture;
    const firstScope = new LifecycleScope();

    fileCabinetEditorLayoutEntry.onPageLoad?.({
      scope: firstScope,
      uiAdapter: resolveNetSuiteUiAdapter(firstDocument),
      url: SCRIPT_EDITOR_URL,
    });
    expect(firstDocument.getElementById('nsp-file-cabinet-editor-panel')).not.toBeNull();

    const secondDocument = document.implementation.createHTMLDocument('Second editor page');
    secondDocument.documentElement.innerHTML = fixture;
    const secondScope = new LifecycleScope();
    fileCabinetEditorLayoutEntry.onPageLoad?.({
      scope: secondScope,
      uiAdapter: resolveNetSuiteUiAdapter(secondDocument),
      url: SCRIPT_EDITOR_URL,
    });

    expect(firstDocument.getElementById('nsp-file-cabinet-editor-panel')).toBeNull();
    expect(firstDocument.querySelector('[data-nsp-file-cabinet-runtime]')).toBeNull();
    expect(secondDocument.getElementById('nsp-file-cabinet-editor-panel')).not.toBeNull();

    await firstScope.dispose();
    expect(secondDocument.getElementById('nsp-file-cabinet-editor-panel')).not.toBeNull();
    expect(secondDocument.querySelector('#mCharData_fs.nsp-file-cabinet-editor-workspace')).not.toBeNull();

    await secondScope.dispose();
    expect(secondDocument.getElementById('nsp-file-cabinet-editor-panel')).toBeNull();
    expect(secondDocument.querySelector('[data-nsp-file-cabinet-runtime]')).toBeNull();
  });

  it('removes every owned artifact from a field cloned while it is decorated', () => {
    loadFixture('netsuite-file-cabinet-editor.html');
    const field = document.querySelector<HTMLElement>('.uir-field-wrapper')!;
    const nativeMarkup = field.outerHTML;

    expect(applyFileCabinetEditorLayout(document, SCRIPT_EDITOR_URL)).toBe(true);
    const decoratedClone = field.cloneNode(true) as HTMLElement;
    field.after(decoratedClone);
    expect(decoratedClone.querySelector('#nsp-file-cabinet-editor-panel')).not.toBeNull();
    expect(decoratedClone.matches('[data-nsp-file-cabinet-runtime]')).toBe(true);

    fileCabinetEditorLayoutEntry.onDisable?.({ url: SCRIPT_EDITOR_URL });

    expect(field.outerHTML).toBe(nativeMarkup);
    expect(decoratedClone.outerHTML).toBe(nativeMarkup);
    expect(document.querySelector('[data-nsp-file-cabinet-runtime]')).toBeNull();
    expect(document.querySelector('[data-nsp-file-cabinet-editor-layout]')).toBeNull();
    expect(document.querySelector('[id^="nsp-file-cabinet-"]')).toBeNull();
    expect(document.querySelector('[class*="nsp-file-cabinet-"]')).toBeNull();
  });

  it('moves NetSuite Text Enhance toolbar outside textarea wrappers and restores it', () => {
    loadFixture('netsuite-text-enhance-toolbar.html');
    const wrapper = document.querySelector<HTMLElement>('.uir-text-area-wrapper')!;
    const toolbar = document.querySelector<HTMLElement>('.uir-text-area-toolbar')!;
    const counter = document.querySelector<HTMLElement>('.uir-text-area-counter')!;

    expect(toolbar.parentElement).toBe(wrapper);
    expect(detachTextEnhanceToolbars(document)).toBe(1);
    expect(detachTextEnhanceToolbars(document)).toBe(0);
    expect(toolbar.parentElement?.getAttribute('data-nsp-text-enhance-toolbar-detacher-host')).toBe('1');
    expect(toolbar.parentElement?.parentElement).toBe(wrapper);
    expect(toolbar.parentElement?.getAttribute('style')).toBeNull();
    expect(wrapper.style.position).toBe('relative');
    expect(wrapper.style.overflow).toBe('visible');
    const sparkleIcon = toolbar.querySelector<SVGSVGElement>(
      'svg[data-nsp-text-enhance-toolbar-detacher-icon="1"]',
    );
    expect(sparkleIcon?.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(sparkleIcon?.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(sparkleIcon?.querySelectorAll('path')).toHaveLength(1);
    expect(document.querySelector('[data-nsp-native-bridge="text-enhance-toolbar-detacher"]')?.textContent)
      .not.toContain('url(');

    textEnhanceToolbarDetacherEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/accounting/account/account.nl?id=2181&e=T',
    });

    expect(toolbar.parentElement).toBe(wrapper);
    expect(toolbar.nextElementSibling).toBe(counter);
    expect(document.querySelectorAll('[data-nsp-text-enhance-toolbar-detacher-host]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-nsp-text-enhance-toolbar-detacher-icon]')).toHaveLength(0);
    expect(document.querySelector('[data-nsp-native-bridge="text-enhance-toolbar-detacher"]')).toBeNull();
    expect(wrapper.style.position).toBe('');
    expect(wrapper.style.overflow).toBe('');
  });

  it('keeps migrated P1/P2 modules default-off with exact risks including native Dropdown writes', () => {
    const manifests = [
      editRecordHotkeyManifest,
      jsonPrettyViewerManifest,
      scriptExecutionLogShortcutManifest,
      scriptNoteRangeStickyControlManifest,
      customRecordListEnhancerManifest,
      printTemplateOpenHelperManifest,
      multiselectResizerManifest,
      bundleDropdownEnhancerManifest,
      binFormOrganizerManifest,
      fileCabinetEditorLayoutManifest,
      textEnhanceToolbarDetacherManifest,
    ];

    expect(manifests.map((manifest) => manifest.defaultEnabled)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(manifests.map((manifest) => manifest.riskLevel)).toEqual([
      'read',
      'export',
      'read',
      'read',
      'read',
      'read',
      'read',
      'write',
      'read',
      'read',
      'read',
    ]);
  });

  it('keeps migrated modules on observer-bus and avoids unsafe userscript primitives', () => {
    const moduleFiles = [
      'src/modules/edit-record-hotkey/module.entry.ts',
      'src/modules/json-pretty-viewer/module.entry.ts',
      'src/modules/script-execution-log-shortcut/module.entry.ts',
      'src/modules/script-note-range-sticky-control/module.entry.ts',
      'src/modules/custom-record-list-enhancer/module.entry.ts',
      'src/modules/print-template-open-helper/module.entry.ts',
      'src/modules/multiselect-resizer/module.entry.ts',
      'src/modules/bundle-dropdown-enhancer/module.entry.ts',
      'src/modules/bin-form-organizer/module.entry.ts',
      'src/modules/file-cabinet-editor-layout/module.entry.ts',
      'src/modules/text-enhance-toolbar-detacher/module.entry.ts',
    ];

    const source = moduleFiles.map((file) => readFileSync(file, 'utf8')).join('\n');

    expect(source).not.toContain('new MutationObserver');
    expect(source).not.toContain('GM_xmlhttpRequest');
    expect(source).not.toContain('GM.xmlHttpRequest');
    expect(source).not.toContain('cdnjs.cloudflare.com');
    expect(source).not.toContain('filebin');
  });
});
