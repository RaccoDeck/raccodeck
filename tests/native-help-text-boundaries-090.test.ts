// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import { runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';
import {
  attachAdvancedFieldHelpEnhancer, detachAdvancedFieldHelpEnhancer,
  extractNativeFieldHelpContent, replaceNativeFieldHelpContent,
} from '../src/modules/advanced-field-help-panel/module.entry';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  subscribeToUiLanguagePreference: () => () => undefined,
}));
vi.mock('../src/core/page-bridge/page-bridge', () => ({
  runPageBridgeCommand: vi.fn(async () => ({ ok: false, error: 'Unavailable fixture read transport' })),
}));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: vi.fn() }));

const EDIT_URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T';
let scope: LifecycleScope;

function payload(markup: string, frame = false): HTMLElement {
  if (!frame) {
    const target = document.createElement('div'); target.innerHTML = markup;
    document.body.append(target); return target;
  }
  const iframe = document.createElement('iframe'); iframe.id = 'fieldhelp_frame'; document.body.append(iframe);
  const target = iframe.contentDocument!.createElement('div'); target.innerHTML = markup;
  iframe.contentDocument!.body.append(target); return target;
}

beforeEach(() => {
  vi.useFakeTimers();
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(EDIT_URL);
  scope = new LifecycleScope(); vi.mocked(runRecordWriteOperation).mockClear();
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unavailable fixture network')));
});

afterEach(async () => {
  try { expect(runRecordWriteOperation).not.toHaveBeenCalled(); }
  finally {
    await scope.dispose(); detachAdvancedFieldHelpEnhancer(); resetObserverBus();
    vi.clearAllTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
    document.body.replaceChildren();
  }
});

describe('native help structural boundaries through the production extraction export', () => {
  it('extracts the exact compact .86 Customise/metadata/help shape without a fallback field', () => {
    const target = payload('<button type="button" id="fixture-customise">Customise</button><p>Field ID: memo</p><p>Native anonymous memo help.</p>');
    const nodes = Array.from(target.childNodes), markup = target.innerHTML;
    const extracted = extractNativeFieldHelpContent(target);
    // Complete the existing native-action ownership contract so ordinary disposal
    // restores the moved original control even when a RED assertion fails.
    const replacement = document.createElement('div'); replacement.setAttribute('data-nsp-advanced-field-help-native-block', '1');
    if (extracted.customizeAction) replacement.append(extracted.customizeAction);
    replaceNativeFieldHelpContent(target, replacement);
    try {
      expect({ fieldIdText: extracted.fieldIdText, helpText: extracted.helpText }).toEqual({
        fieldIdText: 'memo', helpText: 'Native anonymous memo help.',
      });
    } finally {
      detachAdvancedFieldHelpEnhancer();
      expect(Array.from(target.childNodes)).toEqual(nodes); expect(target.innerHTML).toBe(markup);
    }
  });

  it.each([false, true])('keeps the exact initial word and metadata in compact adjacent paragraphs (iframe=%s)', frame => {
    const target = payload('<p>Field ID: memo</p><p>Native anonymous memo help.</p>', frame);
    const nodes = Array.from(target.childNodes), markup = target.innerHTML;
    const extracted = extractNativeFieldHelpContent(target);
    expect(extracted.fieldIdText).toBe('memo');
    expect(extracted.helpText).toBe('Native anonymous memo help.');
    expect(Array.from(target.childNodes)).toEqual(nodes); expect(target.innerHTML).toBe(markup);
  });

  it.each([
    ['paragraph', '<p>Field ID: custbody_note_2</p><p>First paragraph.</p><p>Second paragraph.</p>', 'First paragraph.\nSecond paragraph.'],
    ['div', '<div>Field ID: custbody_note_2</div><div>First paragraph.</div><div>Second paragraph.</div>', 'First paragraph.\nSecond paragraph.'],
    ['break', 'Field ID: custbody_note_2<br>First line.<br>Second line.', 'First line.\nSecond line.'],
    ['nested list', '<p>Field ID: custbody_note_2</p><ul><li>First item.</li><li><span>Second</span> item.</li></ul>', 'First item.\nSecond item.'],
  ])('preserves %s boundaries and strips only the separate metadata line', (_kind, markup, expected) => {
    const target = payload(markup);
    const extracted = extractNativeFieldHelpContent(target);
    expect(extracted.fieldIdText).toBe('custbody_note_2'); expect(extracted.helpText).toBe(expected);
  });

  it('preserves inline span joins, punctuation, Unicode and nonbreaking spaces', () => {
    const target = payload('<p>Field <span>ID</span>: memo</p><p><span>Na</span><strong>tive</strong> anonymous memo help.</p><p>Écrivez&nbsp;<em>ici</em>, sans perdre le début.</p>');
    const extracted = extractNativeFieldHelpContent(target);
    expect(extracted.fieldIdText).toBe('memo');
    expect(extracted.helpText).toBe('Native anonymous memo help.\nÉcrivez ici, sans perdre le début.');
  });

  it('excludes extension-owned and hidden decoration without changing original native nodes', () => {
    const target = payload('<p>Field ID: memo</p><div data-nsp-advanced-field-help-native-block="1">Old extension text.</div><script>Ignored script.</script><style>.ignored{}</style><noscript>Ignored fallback.</noscript><svg><text>Ignored icon.</text></svg><span aria-hidden="true">Ignored decoration.</span><p>Native first word.</p>');
    const nodes = Array.from(target.childNodes), markup = target.innerHTML;
    const extracted = extractNativeFieldHelpContent(target);
    expect(extracted.helpText).toBe('Native first word.');
    expect(Array.from(target.childNodes)).toEqual(nodes); expect(target.innerHTML).toBe(markup);
  });

  it('preserves metadata/title paragraphs while removing them from displayed help', () => {
    const popup = document.createElement('div'); popup.innerHTML = '<div data-widget="WindowTitleBar">Memo help</div>';
    document.body.append(popup);
    const target = payload('<p>Memo help</p><p>Field ID: memo</p><p>Native help follows.</p><p>Last paragraph.</p>');
    const markup = target.innerHTML;
    const extracted = extractNativeFieldHelpContent(target, popup);
    expect(extracted.title).toBe('Memo help'); expect(extracted.fieldIdText).toBe('memo');
    expect(extracted.helpText).toBe('Native help follows.\nLast paragraph.'); expect(target.innerHTML).toBe(markup);
  });

  it.each([false, true])('retains exact original control, nodes, attributes and handler through enhancement/restoration (iframe=%s)', async frame => {
    document.body.innerHTML = '<div class="uir-field-wrapper"><label id="memo_fs_lbl" for="memo">Memo</label><input id="memo" value="before"><button type="button" data-help-field="memo">Help</button></div>';
    const popup = document.createElement('div'); popup.className = 'uir-field-help-popup'; popup.setAttribute('role', 'dialog');
    popup.innerHTML = '<div data-widget="WindowTitleBar">Field Help</div><div data-widget="WindowBody"></div>'; document.body.append(popup);
    let target = popup.querySelector<HTMLElement>('[data-widget="WindowBody"]')!;
    if (frame) {
      const iframe = document.createElement('iframe'); iframe.id = 'fieldhelp_frame'; target.append(iframe);
      target = iframe.contentDocument!.createElement('div'); target.id = 'body_div'; iframe.contentDocument!.body.append(target);
    }
    // This is the exact compact .86 authored shape. No native business receiver is installed or invoked.
    target.innerHTML = '<button type="button" id="fixture-customise" class="native-original" aria-label="Customise original" style="color: purple">Customise</button><p>Field ID: memo</p><p>Native anonymous memo help.</p>';
    const button = target.querySelector<HTMLButtonElement>('#fixture-customise')!;
    const nodes = Array.from(target.childNodes), parent = button.parentNode, next = button.nextSibling, markup = button.outerHTML;
    const handler = vi.fn(); button.addEventListener('fixture-listener-check', handler);
    attachAdvancedFieldHelpEnhancer({ url: location.href, scope, uiAdapter: resolveNetSuiteUiAdapter(document) });
    document.querySelector<HTMLButtonElement>('[data-help-field="memo"]')!.click(); await vi.advanceTimersByTimeAsync(100);
    const root = target.querySelector<HTMLElement>('[data-nsp-advanced-field-help-native-block="1"]')?.shadowRoot;
    expect(root).toBeTruthy(); expect(root!.querySelector('.nsp-afh__help-dock')?.textContent).toContain('Native anonymous memo help.');
    expect(root!.querySelector('.nsp-afh__native-action')).toBe(button);
    detachAdvancedFieldHelpEnhancer();
    expect(Array.from(target.childNodes)).toEqual(nodes); expect(button.parentNode).toBe(parent); expect(button.nextSibling).toBe(next);
    expect(button.outerHTML).toBe(markup);
    button.dispatchEvent(new (target.ownerDocument.defaultView!.Event)('fixture-listener-check'));
    expect(handler).toHaveBeenCalledOnce();
  });
});
