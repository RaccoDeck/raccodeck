// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorView } from '@codemirror/view';
import { mountFsmStudio, type FsmStudioController } from '../src/modules/nextservice-config-json/studio';

const active: FsmStudioController[] = [];
afterEach(() => { for (const controller of active.splice(0)) controller.dispose(); document.body.replaceChildren(); });
const click = (root: HTMLElement, id: string) => root.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!.click();
function setup(source = '{"number":9007199254740993,"escaped":"\\u0061"}') {
  const root = document.createElement('div'); document.body.append(root);
  const controller = mountFsmStudio(root, { source }); active.push(controller); return { root, controller };
}
describe('Source workspace', () => {
  it('loads CodeMirror on demand, offers minified banner, formats and minifies through shared undo/redo', async () => {
    const { root, controller } = setup(); const original = controller.getSource();
    expect(root.querySelector('.cm-editor')).toBeNull(); click(root, 'fsm-source-view');
    await vi.waitFor(() => expect(root.querySelector('.cm-editor')).not.toBeNull());
    expect(root.querySelector<HTMLTextAreaElement>('[data-testid="nextservice-draft"]')!.hidden).toBe(true);

    const banner = root.querySelector<HTMLElement>('[data-testid="fsm-source-minified-banner"]')!;
    expect(banner).not.toBeNull();
    expect(banner.hidden).toBe(false);

    // Verify Redwood SVG icons on toolbar buttons
    const formatBtn = root.querySelector<HTMLButtonElement>('[data-testid="fsm-source-format"]')!;
    const minifyBtn = root.querySelector<HTMLButtonElement>('[data-testid="fsm-source-minify"]')!;
    const foldAllBtn = root.querySelector<HTMLButtonElement>('[data-testid="fsm-source-fold-all"]')!;
    const unfoldAllBtn = root.querySelector<HTMLButtonElement>('[data-testid="fsm-source-unfold-all"]')!;
    expect(formatBtn.querySelector('svg[data-nsp-icon="sparkles"]')).not.toBeNull();
    expect(minifyBtn.querySelector('svg[data-nsp-icon="code"]')).not.toBeNull();
    expect(foldAllBtn.querySelector('svg[data-nsp-icon="fold"]')).not.toBeNull();
    expect(unfoldAllBtn.querySelector('svg[data-nsp-icon="unfold"]')).not.toBeNull();

    click(root, 'fsm-source-format');
    expect(controller.getSource()).toBe('{\n  "number": 9007199254740993,\n  "escaped": "\\u0061"\n}');
    expect(banner.hidden).toBe(true);

    click(root, 'fsm-undo'); expect(controller.getSource()).toBe(original);
    expect(banner.hidden).toBe(false);

    click(root, 'fsm-redo'); expect(controller.getSource()).toContain('\n');
    expect(banner.hidden).toBe(true);

    // Test minify back to compact single line
    click(root, 'fsm-source-minify');
    expect(controller.getSource()).toBe('{"number":9007199254740993,"escaped":"\\u0061"}');
    expect(banner.hidden).toBe(false);

    // Test formatting via banner direct action
    click(root, 'fsm-source-banner-format');
    expect(controller.getSource()).toContain('\n');
    expect(banner.hidden).toBe(true);

    const view = EditorView.findFromDOM(root.querySelector('.cm-editor')!)!;
    expect(view.state.sliceDoc()).toBe(controller.getSource());
    controller.refreshLocale('fr');
    expect(root.querySelector('[data-testid="fsm-source-format"]')!.textContent).toContain('Formater');
    expect(root.querySelector('[data-testid="fsm-source-minify"]')!.textContent).toContain('Minifier');
    expect(view.contentDOM.getAttribute('aria-label')).toBe('Source');
  });

  it('keeps invalid drafts editable with immediate strict diagnostics and unavailable formatting', async () => {
    const { root, controller } = setup('{}'); click(root, 'fsm-source-view');
    await vi.waitFor(() => expect(root.querySelector('.cm-editor')).not.toBeNull());
    const view = EditorView.findFromDOM(root.querySelector('.cm-editor')!)!;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '{"x":1,"x":2}' } });
    expect(controller.getState().valid).toBe(false);
    expect(root.querySelector<HTMLButtonElement>('[data-testid="fsm-source-format"]')!.disabled).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('[data-testid="fsm-source-minify"]')!.disabled).toBe(true);
    expect(root.querySelector('[data-diagnostics]')!.textContent).toContain('Duplicate');
    click(root, 'fsm-undo'); expect(controller.getSource()).toBe('{}');
  });
});
