// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import entry from '../src/modules/account-badges/module.entry';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';

const context = { url: 'https://123456.app.netsuite.com/app/center/card.nl', settings: { showSyntheticBadges: true } };
function menu() {
  document.body.innerHTML = '<div data-widget="Popover" role="dialog"><div data-widget="MenuItem"><a href="/app/login/secure/changeaccount.nl?company=123456_SB1&id=3"><span>Account</span><svg data-icon="sandbox"><path d="M1 1h1"/></svg> SB1 </a></div></div>';
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ bottom: 100, height: 100, left: 0, right: 100, top: 0, width: 100, x: 0, y: 0, toJSON: () => ({}) });
  return document.querySelector('a')!;
}
afterEach(() => { entry.onDisable?.(context); vi.restoreAllMocks(); document.body.innerHTML = ''; });
describe('account badges native restoration', () => {
  it('restores the exact removed SVG and cleared text once, including native listeners', () => {
    const link = menu();
    const original = Array.from(link.childNodes);
    const svg = link.querySelector('svg')!;
    const clicked = vi.fn(); svg.addEventListener('click', clicked);
    entry.onPageLoad?.(context);
    expect(svg.isConnected).toBe(false);
    expect(link.parentElement!.querySelector('[data-nsp-account-badge]')).not.toBeNull();
    entry.onDisable?.(context); entry.onDisable?.(context);
    expect(Array.from(link.childNodes)).toEqual(original);
    expect(link.textContent).toBe('Account SB1 ');
    svg.dispatchEvent(new Event('click')); expect(clicked).toHaveBeenCalledOnce();
  });
  it('preserves native replacement indicators and changed text instead of resurrecting old identity', () => {
    const link = menu();
    const svg = link.querySelector('svg')!;
    entry.onPageLoad?.(context);
    const native = document.createElement('span'); native.setAttribute('data-widget', 'Badge'); native.textContent = 'PROD';
    link.replaceChildren(document.createTextNode('New account '), native);
    entry.onDisable?.(context);
    expect(link.textContent).toBe('New account PROD');
    expect(svg.isConnected).toBe(false);
    expect(link.querySelectorAll('[data-widget="Badge"]')).toHaveLength(1);
  });
  it('restores multiple native nodes at their exact anchors, without duplicated text', () => {
    const link = menu();
    const native = document.createElement('span'); native.textContent = 'SB1'; native.setAttribute('data-widget', 'Badge'); link.append(native);
    const original = Array.from(link.childNodes);
    entry.onPageLoad?.(context); entry.onPageLoad?.(context);
    entry.onDisable?.(context);
    expect(Array.from(link.childNodes)).toEqual(original);
  });
  it('preserves a new indicator added beside the old anchor and a changed account link', () => {
    const link = menu();
    const svg = link.querySelector('svg')!;
    entry.onPageLoad?.(context);
    const native = document.createElement('span'); native.setAttribute('data-widget', 'Badge'); native.textContent = 'PROD'; link.append(native);
    entry.onDisable?.(context);
    expect(svg.isConnected).toBe(false);
    expect(link.textContent).toBe('AccountPROD');
    entry.onPageLoad?.(context);
    link.setAttribute('href', '/app/login/secure/changeaccount.nl?company=987654');
    entry.onDisable?.(context);
    expect(link.contains(native)).toBe(false);
  });
  it('does not remove a later native indicator on repeated annotation', () => {
    const link = menu();
    const svg = link.querySelector('svg')!;
    entry.onPageLoad?.(context);
    const native = document.createElement('span'); native.setAttribute('data-widget', 'Badge'); native.textContent = 'PROD'; link.append(native);
    entry.onPageLoad?.(context); entry.onPageLoad?.(context);
    expect(native.isConnected).toBe(true);
    expect(document.querySelector('[data-nsp-account-badge="1"]')).toBeNull();
    entry.onDisable?.(context);
    expect(native.isConnected).toBe(true);
    expect(svg.isConnected).toBe(false);
  });
  it('restores exact My Roles child nodes only while the generated text is still owned', () => {
    vi.spyOn(document, 'location', 'get').mockReturnValue(new URL('https://123456.app.netsuite.com/app/login/secure/myroles/myroles.nl') as unknown as Location);
    document.body.innerHTML = '<div data-widget="GridRowSegment" data-row-type="data"><div data-widget="TemplatedCell" data-index="0"><button data-widget="Button">Account</button></div><div data-widget="TextBoxCell" data-index="1"><span data-widget="Text" data-nsp-account-badge-type="native"><strong> Sandbox </strong></span></div></div>';
    const label = document.querySelector<HTMLElement>('span')!;
    const child = label.firstChild;
    entry.onPageLoad?.(context);
    expect(label.textContent).toBe('SB_1');
    entry.onDisable?.(context);
    expect(label.firstChild).toBe(child);
    expect(label.textContent).toBe(' Sandbox ');
    expect(label.getAttribute('data-nsp-account-badge-type')).toBe('native');
    entry.onPageLoad?.(context);
    label.textContent = 'Native replacement';
    entry.onDisable?.(context);
    expect(label.textContent).toBe('Native replacement');
  });
  it('preserves native edits to the same rewritten My Roles text node and badge attribute', () => {
    vi.spyOn(document, 'location', 'get').mockReturnValue(new URL('https://123456.app.netsuite.com/app/login/secure/myroles/myroles.nl') as unknown as Location);
    document.body.innerHTML = '<div data-widget="GridRowSegment" data-row-type="data"><div data-widget="TemplatedCell" data-index="0"><button data-widget="Button">Account</button></div><div data-widget="TextBoxCell" data-index="1"><span data-widget="Text">Sandbox</span></div></div>';
    const label = document.querySelector<HTMLElement>('span')!;
    entry.onPageLoad?.(context);
    const text = label.firstChild as Text;
    text.data = 'Production'; label.setAttribute('data-nsp-account-badge-type', 'external');
    entry.onPageLoad?.(context); entry.onDisable?.(context);
    expect(label.firstChild).toBe(text);
    expect(label.textContent).toBe('Production');
    expect(label.getAttribute('data-nsp-account-badge-type')).toBe('external');
  });
  it('does not resurrect native nodes in a replaced iframe document', () => {
    document.body.innerHTML = '<iframe></iframe>';
    const frame = document.querySelector<HTMLIFrameElement>('iframe')!;
    const doc = frame.contentDocument!;
    doc.body.className = 'uir-classic';
    doc.body.innerHTML = '<div data-widget="Popover" role="dialog"><div data-widget="MenuItem"><a href="/app/login/secure/changeaccount.nl?company=123456_SB1"><span>Account</span><svg data-icon="sandbox"></svg></a></div></div>';
    const popover = doc.querySelector<HTMLElement>('[role="dialog"]')!;
    vi.spyOn(popover, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100));
    const svg = doc.querySelector('svg')!;
    entry.onPageLoad?.({ ...context, uiAdapter: resolveNetSuiteUiAdapter(doc) });
    expect(svg.isConnected).toBe(false);
    frame.replaceWith(document.createElement('iframe'));
    entry.onDisable?.(context);
    expect(svg.isConnected).toBe(false);
    expect(doc.querySelector('[data-nsp-account-badge="1"]')).toBeNull();
  });
  it('never removes the native link or an enclosing badge-like navigation shell', () => {
    const link = menu();
    link.replaceChildren(document.createTextNode('SB1'));
    const shell = document.createElement('span'); shell.setAttribute('data-widget', 'Badge');
    link.replaceWith(shell); shell.append(link);
    entry.onPageLoad?.(context);
    expect(link.isConnected).toBe(true);
    expect(shell.isConnected).toBe(true);
    entry.onDisable?.(context);
    expect(link.isConnected).toBe(true);
    expect(shell.isConnected).toBe(true);
    expect(link.textContent).toBe('SB1');
  });
});
