import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import { bundleFsmPortableRuntime } from '../tools/fsm-portable-plugin.mjs';
import { renderPortableFsmHtml } from '../src/modules/nextservice-config-json/studio-portable-document';

describe('bundled offline FSM host', () => {
  it('mounts without extension globals and re-exports the edited draft, original backup and selected language', async () => {
    const runtime = await bundleFsmPortableRuntime();
    const original = '{"unknown":"</script><script>globalThis.compromised=true</script>","expression":"${globalThis.compromised=true}"}';
    const html = renderPortableFsmHtml(runtime.code, original, original, 'en');
    const win = new Window({ url: 'file:///fsm-studio.html', settings: {
      enableJavaScriptEvaluation: true,
      navigation: { disableMainFrameNavigation: true, disableChildFrameNavigation: true, disableChildPageNavigation: true },
    } });
    const exports = [];
    win.URL.createObjectURL = (blob) => { exports.push(blob); return 'blob:https://offline.invalid/fsm'; };
    win.URL.revokeObjectURL = () => {};
    try {
      win.document.write(html);
      await win.happyDOM.whenAsyncComplete();
      expect(win.document.querySelector('.nsp-fsm-studio')).not.toBeNull();
      expect(win.document.querySelector('[data-testid="nextservice-apply"]')).toBeNull();
      expect(win.compromised).toBeUndefined();
      win.document.querySelector('[data-testid="fsm-source-view"]').click();
      const source = win.document.querySelector('[data-testid="nextservice-draft"]');
      source.value = '{"draft":true,"unknown":"\\u0061"}';
      source.dispatchEvent(new win.Event('input'));
      const locale = win.document.querySelector('[data-testid="fsm-locale"]');
      locale.value = 'fr';
      locale.dispatchEvent(new win.Event('change'));
      win.document.addEventListener('click', (event) => { if (event.target.closest?.('a[download]')) event.preventDefault(); });
      win.document.querySelector('[data-testid="fsm-portable"]').click();
      await win.happyDOM.whenAsyncComplete();
      expect(exports).toHaveLength(1);
      const saved = await exports[0].text();
      const parsed = new win.DOMParser().parseFromString(saved, 'text/html');
      expect(JSON.parse(parsed.querySelector('#nsp-fsm-studio-data').textContent)).toMatchObject({
        source: '{"draft":true,"unknown":"\\u0061"}', originalSource: original, locale: 'fr',
      });
      expect(parsed.querySelector('#nsp-fsm-studio-runtime').textContent).toBe(win.document.querySelector('#nsp-fsm-studio-runtime').textContent);
    } finally { await win.happyDOM.close(); }
  }, 30_000);
});
