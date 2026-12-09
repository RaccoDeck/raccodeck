// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { FsmDocument, type JsonPath } from '../src/modules/nextservice-config-json/studio-document';
import { studioTranslator } from '../src/modules/nextservice-config-json/studio-copy';
import { renderInspector, renderPhone } from '../src/modules/nextservice-config-json/studio-inspector';
import { renderLogicEditor } from '../src/modules/nextservice-config-json/studio-logic-view';
import { renderChildren, renderDependencies, renderOverview } from '../src/modules/nextservice-config-json/studio-graphs';
import type { StudioViewContext } from '../src/modules/nextservice-config-json/studio-ui';

function setup(value: unknown, path: JsonPath = []) {
  const editor = new FsmDocument(JSON.stringify(value));
  const root = document.createElement('div'); document.body.append(root);
  const ctx: StudioViewContext = { dom: document, editor, path, sample: {}, tr: studioTranslator('en'),
    navigate: vi.fn(), status: vi.fn(), refresh: vi.fn(),
    mutate(fn) { try { const draft = new FsmDocument(editor.source); fn(draft); editor.setSource(draft.source); } catch (error) { ctx.status(String(error)); } },
  };
  return { root, ctx, editor };
}
const byText = (root: HTMLElement, text: string) => [...root.querySelectorAll('button')].find(button => button.textContent === text)!;
const change = (input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => { input.value = value; input.dispatchEvent(new Event('change', { bubbles: true })); };

describe('FSM visual edit controls', () => {
  it('rejects invalid numeric literal edits without corrupting the last valid expression', () => {
    const { root, ctx, editor } = setup({ rule: '${ 1 }' }, ['rule']); renderLogicEditor(root, ctx);
    const literal = root.querySelector('.nsp-fsm-logic input') as HTMLInputElement;
    change(literal, '{"bad":true}');
    expect(literal.validationMessage).not.toBe('');
    expect((root.querySelector('[data-testid="fsm-save-logic"]') as HTMLButtonElement).disabled).toBe(true);
    expect(editor.value).toEqual({ rule: '${ 1 }' });
    change(literal, '"3"');
    expect(literal.validationMessage).not.toBe('');
    change(literal, '3');
    expect(literal.validationMessage).toBe('');
    (root.querySelector('[data-testid="fsm-save-logic"]') as HTMLButtonElement).click();
    expect(editor.value).toEqual({ rule: '${ 3 }' });
  });

  it('retains two operands in AND/OR groups and prevents unsafe references being applied', () => {
    const { root, ctx, editor } = setup({ rule: '${ event.ready && true }' }, ['rule']); renderLogicEditor(root, ctx);
    const removeButtons = [...root.querySelectorAll('button')].filter(button => button.textContent === 'Delete');
    expect(removeButtons.every(button => button.disabled)).toBe(true);
    const reference = [...root.querySelectorAll('input')].find(input => input.value === 'event.ready')!;
    change(reference, 'event.constructor');
    expect((root.querySelector('[data-testid="fsm-save-logic"]') as HTMLButtonElement).disabled).toBe(true);
    expect(editor.value).toEqual({ rule: '${ event.ready && true }' });
  });

  it('keeps source formula edits synchronized and leaves unsupported formulas editable', () => {
    const { root, ctx, editor } = setup({ rule: '${ true }' }, ['rule']); renderLogicEditor(root, ctx);
    const source = root.querySelector('[data-testid="fsm-expression-source"]') as HTMLTextAreaElement;
    source.value = '${ false }'; source.dispatchEvent(new Event('input', { bubbles: true }));
    (root.querySelector('[data-testid="fsm-save-logic"]') as HTMLButtonElement).click();
    expect(editor.value).toEqual({ rule: '${ false }' });
    source.value = '${ doNotExecute() }'; source.dispatchEvent(new Event('input', { bubbles: true }));
    expect((root.querySelector('[data-testid="fsm-save-logic"]') as HTMLButtonElement).disabled).toBe(true);
    byText(root, 'Apply edit').click();
    expect(editor.value).toEqual({ rule: '${ doNotExecute() }' });
  });

  it('preserves custom field indices and content when moved with keyboard controls', () => {
    const { root, ctx, editor } = setup({ 'routes/mobile': { work: { element: {
      a: { label: 'A', index: 50, custom: { keep: 1 } }, b: { label: 'B', index: 900, value: '${unknown()}' },
    } } } }, ['routes/mobile', 'work', 'element', 'b']);
    renderInspector(root, ctx); byText(root, 'Move up').click();
    const elements = (editor.value as any)['routes/mobile'].work.element;
    expect(Object.keys(elements)).toEqual(['b', 'a']);
    expect(elements).toEqual({ b: { label: 'B', index: 900, value: '${unknown()}' }, a: { label: 'A', index: 50, custom: { keep: 1 } } });
  });

  it('preserves custom values when dragged and rejects cross-parent path drops', () => {
    const { root, ctx, editor } = setup({ element: { a: { index: 10 }, b: { index: 30 } }, other: [] }, ['element']);
    renderChildren(root, ctx);
    const target = root.querySelector('.nsp-fsm-node')!;
    const drop = (path: unknown) => { const event = new Event('drop', { bubbles: true, cancelable: true }); Object.defineProperty(event, 'dataTransfer', { value: { getData: () => JSON.stringify(path) } }); target.dispatchEvent(event); };
    drop(['other', 0]); expect(Object.keys((editor.value as any).element)).toEqual(['a', 'b']);
    drop(['element', 'b']); expect(Object.keys((editor.value as any).element)).toEqual(['b', 'a']);
    expect((editor.value as any).element).toEqual({ b: { index: 30 }, a: { index: 10 } });
  });

  it('renames identifiers and proven references while preserving display labels and dynamic formulas', () => {
    const { root, ctx, editor } = setup({ 'routes/mobile': {
      event: { article: { task: { resources: [{ resources: ['work'] }] } } },
      work: { label: 'Work report', enable: 'work' }, follow: { enable: ['work', '${flag ? "work" : "other"}'] },
    } }, ['routes/mobile', 'work']); renderInspector(root, ctx);
    const name = [...root.querySelectorAll('input')].find(input => input.value === 'work')!;
    name.value = 'renamed'; byText(root, 'Rename identifier').click();
    const mobile = (editor.value as any)['routes/mobile'];
    expect(mobile.renamed).toEqual({ label: 'Work report', enable: 'renamed' });
    expect(mobile.follow.enable).toEqual(['renamed', '${flag ? "work" : "other"}']);
    expect(mobile.event.article.task.resources[0].resources).toEqual(['renamed']);
    expect(ctx.status).toHaveBeenCalledWith(expect.stringContaining('Dynamic references'));
  });

  it('does not navigate away from the selected identifier when rename fails', () => {
    const { root, ctx, editor } = setup({ 'routes/mobile': { work: {}, exists: {} } }, ['routes/mobile', 'work']); renderInspector(root, ctx);
    const name = [...root.querySelectorAll('input')].find(input => input.value === 'work')!;
    name.value = 'exists'; byText(root, 'Rename identifier').click();
    expect(ctx.navigate).not.toHaveBeenCalled();
    expect(editor.value).toEqual({ 'routes/mobile': { work: {}, exists: {} } });
  });

  it('rejects ambiguous JSON property blocks and keeps unfamiliar properties reachable', () => {
    const value = { 'future/module': Object.fromEntries(Array.from({ length: 45 }, (_, index) => [`key${index}`, index])) };
    const { root, ctx, editor } = setup(value, ['future/module']); renderInspector(root, ctx);
    const raw = root.querySelector('textarea')!;
    raw.value = '{"duplicate":1,"duplicate":2}'; byText(raw.parentElement!.parentElement!, 'Apply edit').click();
    expect(editor.value).toEqual(value); expect(ctx.status).toHaveBeenCalledWith(expect.stringContaining('Duplicate'));
    const next=byText(root,'Next');if(next)next.click();
    expect(root.textContent).toContain('key44');
  });

  it('keeps imported HTML and scripts inert in phone, graph, and condition source views', () => {
    const { root, ctx } = setup({ 'routes/mobile': { work: { label: '<img src=x onerror=alert(1)>', element: { note: { label: '<script>alert(1)</script>', type: 'inlinehtml', value: '<iframe src=https://example.com>' } } } } }, ['routes/mobile', 'work']);
    renderPhone(root, ctx, (ctx.editor.value as any)['routes/mobile'].work); renderOverview(root, ctx); renderDependencies(root, ctx);
    expect(root.querySelector('script,img,iframe,style')).toBeNull();
  });

  it('moves numeric identifiers in their source order rather than JavaScript key order', () => {
    const { root, ctx, editor } = setup({}, ['fields', '10']);
    editor.setSource('{"fields":{"10":{"label":"Ten"},"2":{"label":"Two"},"1":{"label":"One"}}}');
    renderInspector(root, ctx);byText(root,'Move down').click();
    expect(editor.source).toBe('{"fields":{"2":{"label":"Two"},"10":{"label":"Ten"},"1":{"label":"One"}}}');
  });

  it('preserves large numeric source values and rejects sibling injection in JSON blocks', () => {
    const { root, ctx, editor } = setup({}, ['custom']);
    const original='{"custom":{"large":9007199254740993},"untouched":true}';editor.setSource(original);
    renderInspector(root,ctx);const raw=root.querySelector('textarea')!;
    byText(raw.parentElement!.parentElement!,'Apply edit').click();expect(editor.source).toBe(original);
    raw.value='{},"newSibling":false';byText(raw.parentElement!.parentElement!,'Apply edit').click();
    expect(editor.source).toBe(original);
  });

  it('does not round an untouched large number in the typed property editor', () => {
    const {root,ctx,editor}=setup({},['limit']);const original='{"limit":9007199254740993}';editor.setSource(original);
    renderInspector(root,ctx);(root.querySelector('[data-testid="fsm-save-property"]') as HTMLButtonElement).click();
    expect(editor.source).toBe(original);
  });

  it('connects literal prerequisites without rewriting conditional sources and preserves unknown enable shapes', () => {
    const value={'routes/mobile':{work:{enable:'${event.ready ? "start" : "other"}'},start:{},custom:{enable:{unknown:'keep'}}}};
    const {root,ctx,editor}=setup(value);renderDependencies(root,ctx);
    const [target,prerequisite]=[...root.querySelectorAll('select')];target.value='work';prerequisite.value='start';byText(root,'Connect').click();
    expect((editor.value as any)['routes/mobile'].work.enable).toEqual(['${event.ready ? "start" : "other"}','start']);
    target.value='custom';byText(root,'Connect').click();
    expect((editor.value as any)['routes/mobile'].custom.enable).toEqual({unknown:'keep'});
  });
});
