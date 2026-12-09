// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as controls from '../src/core/netsuite/script-log-controls';

const url = 'https://12345.app.netsuite.com/app/common/scripting/script.nl?id=9001';
type PublicContext = { isCurrent(): boolean };
// Load the existing service normally; the RED is its absent context capability,
// not an unresolved import. No SDK, private codes or invented role-ID source.
const capture = (doc = document, target = url): PublicContext | undefined =>
  (controls as unknown as { captureScriptLogVisibleContext?: (doc: Document, url: string) => PublicContext | undefined })
    .captureScriptLogVisibleContext?.(doc, target);

beforeEach(() => {
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url);
  document.body.innerHTML = '<button type="button" aria-label="Change Role"><label><div><div><span>Demo user</span><span>Administrator</span></div></div></label></button>';
});
afterEach(() => { document.body.replaceChildren(); });

describe('passive Script page public-context lease', () => {
  it('binds the observed visible role trigger without changing DOM or exposing its text', () => {
    const html = document.body.innerHTML;
    const lease = capture();
    expect(lease?.isCurrent()).toBe(true);
    expect(Object.keys(lease!)).toEqual(['isCurrent']);
    expect(document.body.innerHTML).toBe(html);
  });
  it('refuses missing or duplicate role triggers, including a hidden duplicate', () => {
    const button = document.querySelector('button')!;
    const copy = button.cloneNode(true) as HTMLButtonElement; copy.hidden = true;
    document.body.append(copy); expect(capture()).toBeUndefined();
    copy.remove(); button.remove(); expect(capture()).toBeUndefined();
  });
  it('revokes if the same role trigger changes visible text', () => {
    const lease = capture()!;
    document.querySelector('button span:last-child')!.textContent = 'Other role';
    expect(lease?.isCurrent()).toBe(false);
  });
  it('refuses a same-label replacement instead of rebinding', () => {
    const lease = capture()!; const button = document.querySelector('button')!;
    button.replaceWith(button.cloneNode(true)); expect(lease?.isCurrent()).toBe(false);
  });
  it.each(['hidden', 'disabled', 'owned'])('revokes a %s trigger', (state) => {
    const lease = capture()!; const button = document.querySelector('button')!;
    if (state === 'hidden') button.hidden = true;
    if (state === 'disabled') button.disabled = true;
    if (state === 'owned') button.setAttribute('data-nsp-injected', 'true');
    expect(lease?.isCurrent()).toBe(false);
  });
  it('pins the full current record URL, not only its pathname', () => {
    const lease = capture()!;
    history.replaceState(null, '', '/app/common/scripting/script.nl?id=9002');
    expect(lease?.isCurrent()).toBe(false); expect(capture()).toBeUndefined();
  });
  it('rejects detached or foreign documents and unsupported URL schemes', () => {
    expect(capture(document.implementation.createHTMLDocument('Detached'))).toBeUndefined();
    expect(capture(document, url.replace('https:', 'http:'))).toBeUndefined();
    expect(capture(document, url.replace('12345.app.netsuite.com', 'example.invalid'))).toBeUndefined();
  });
});
