// @vitest-environment happy-dom
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { renderPortableFsmHtml } from '../src/modules/nextservice-config-json/studio-portable-document';

describe('portable FSM HTML serialization', () => {
  it('embeds exact source and backup as inert data, including script breakout and HTML comment sequences', () => {
    const source = '{\r\n"text":"</script><script>globalThis.compromised=true</script><!--<script>","rule":"${x.run()}","unicode":"été\u2028\u2029"\r\n}';
    const originalSource = ' {"original":"<img src=x onerror=alert(1)>&\\u0061"} ';
    const html = renderPortableFsmHtml('globalThis.portableStarted = true;', source, originalSource, 'fr');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelectorAll('script')).toHaveLength(2);
    expect(doc.querySelectorAll('img,iframe,object,link')).toHaveLength(0);
    expect(doc.documentElement.lang).toBe('fr');
    expect(JSON.parse(doc.querySelector('#nsp-fsm-studio-data')!.textContent!)).toEqual({
      format: 'raccodeck-fsm-studio', version: 1, source, originalSource, locale: 'fr',
    });
    expect((globalThis as any).compromised).toBeUndefined();
  });

  it('hashes the actual safe runtime bytes for CSP and prohibits network access or untrusted script execution', () => {
    const runtime = 'const example = "</ScRiPt><script>not executable</script>"; const comment = "<!--<script>";';
    const html = renderPortableFsmHtml(runtime, '{}', '{}', 'en');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const embeddedRuntime = doc.querySelector('#nsp-fsm-studio-runtime')!.textContent!;
    const csp = doc.querySelector('meta[http-equiv="Content-Security-Policy"]')!.getAttribute('content')!;
    const expectedHash = createHash('sha256').update(embeddedRuntime, 'utf8').digest('base64');
    expect(csp).toContain(`script-src 'sha256-${expectedHash}'`);
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("form-action 'none'");
    expect(csp.match(/script-src[^;]+/)?.[0]).not.toContain('unsafe-inline');
    expect(csp).not.toContain('unsafe-eval');
    expect(doc.querySelectorAll('script')).toHaveLength(2);
    expect(doc.querySelector('script[src]')).toBeNull();
  });

  it('re-exports the same trusted runtime and invalid draft without accumulating escaping changes', () => {
    const runtime = 'const text = "</script>";';
    const first = new DOMParser().parseFromString(renderPortableFsmHtml(runtime, '{"draft":', '{}', 'en'), 'text/html');
    const script = first.querySelector('#nsp-fsm-studio-runtime')!.textContent!;
    const second = new DOMParser().parseFromString(renderPortableFsmHtml(script, '{"new":', '{"draft":', 'en'), 'text/html');
    expect(second.querySelector('#nsp-fsm-studio-runtime')!.textContent).toBe(script);
    expect(JSON.parse(second.querySelector('#nsp-fsm-studio-data')!.textContent!)).toMatchObject({ source: '{"new":', originalSource: '{"draft":' });
  });
});
