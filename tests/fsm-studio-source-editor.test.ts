// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { EditorView } from '@codemirror/view';
import { diagnosticCount } from '@codemirror/lint';
import { foldedRanges } from '@codemirror/language';
import { FsmDocument } from '../src/modules/nextservice-config-json/studio-document';
import { mountCodeMirrorSource, type CodeMirrorSource } from '../src/modules/nextservice-config-json/studio-source-codemirror';

const active: CodeMirrorSource[] = [];
afterEach(() => { for (const editor of active.splice(0)) editor.dispose(); document.body.replaceChildren(); });
function setup(source: string) {
  const root = document.createElement('div'); document.body.append(root);
  const draft = new FsmDocument(source);
  let editor: CodeMirrorSource;
  editor = mountCodeMirrorSource(root, { source, label: 'Source', locale: 'en', theme: 'light',
    onChange(next) { draft.setSource(next); editor.setDiagnostics(draft.diagnostics); },
    onUndo() { draft.undo(); editor.setSource(draft.source); editor.setDiagnostics(draft.diagnostics); },
    onRedo() { draft.redo(); editor.setSource(draft.source); editor.setDiagnostics(draft.diagnostics); }, onFind() {},
  });
  active.push(editor); return { editor, draft, root };
}
describe('CodeMirror source adapter', () => {
  it('handles native shifted uppercase Z for redo after a keyboard undo', () => {
    const { editor, draft } = setup('{"a":1}');
    editor.view.dispatch({ changes: { from: 5, to: 6, insert: '2' } }); editor.focus();
    const undo = new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', keyCode: 90, ctrlKey: true, bubbles: true, cancelable: true });
    editor.view.contentDOM.dispatchEvent(undo); expect(draft.source).toBe('{"a":1}'); expect(draft.canRedo).toBe(true);
    // CodeMirror matches character spelling before its shifted-key fallback.
    // This synthetic lowercase event reproduces a wrongly spelled test chord.
    const synthetic = new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', keyCode: 90, ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
    editor.view.contentDOM.dispatchEvent(synthetic); expect(draft.source).toBe('{"a":1}'); expect(draft.canRedo).toBe(true); expect(synthetic.defaultPrevented).toBe(true);
    const redo = new KeyboardEvent('keydown', { key: 'Z', code: 'KeyZ', keyCode: 90, ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
    editor.view.contentDOM.dispatchEvent(redo); expect(draft.source).toBe('{"a":2}'); expect(redo.defaultPrevented).toBe(true);
  });
  it('keeps the document engine authoritative and preserves untouched mixed line endings and literal content', () => {
    const original = '{\r\n  "enabled": true,\n  "opaque": 9007199254740993,\r\n  "formula":"${doNotExecute()}"\r\n}';
    const { editor, draft } = setup(original);
    const start = editor.view.state.sliceDoc().indexOf('true');
    editor.view.dispatch({ changes: { from: start, to: start + 4, insert: 'false' } });
    expect(draft.source).toBe('{\r\n  "enabled": false,\n  "opaque": 9007199254740993,\r\n  "formula":"${doNotExecute()}"\r\n}');
    editor.view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(draft.source).toBe(original);
    expect(editor.view.state.sliceDoc()).toContain('"enabled": true');
    expect((globalThis as any).doNotExecute).toBeUndefined();
  });
  it('shows strict duplicate-key diagnostics immediately, navigates matches and changes theme without source edits', () => {
    const { editor, draft } = setup('{"a":true,"other":1}');
    editor.view.dispatch({ changes: { from: 0, to: editor.view.state.doc.length, insert: '{"a":1,"a":2}' } });
    expect(draft.valid).toBe(false); expect(diagnosticCount(editor.view.state)).toBeGreaterThan(0);
    expect(editor.find('"a"', false)).toBe(true);
    expect(editor.view.state.sliceDoc(editor.view.state.selection.main.from, editor.view.state.selection.main.to)).toBe('"a"');
    expect(editor.find('missing', false)).toBe(false);
    editor.setTheme('dark'); editor.setLocale('fr', 'Source JSON');
    expect(editor.view.state.facet(EditorView.darkTheme)).toBe(true);
    expect(editor.view.contentDOM.getAttribute('aria-label')).toBe('Source JSON');
    expect(draft.source).toBe('{"a":1,"a":2}');
  });
  it('folds all or a requested nesting depth and unfolds without altering source or history', () => {
    const source = '{\n  "outer": {\n    "inner": {\n      "a": 1\n    }\n  },\n  "list": [\n    1, 2\n  ]\n}';
    const { editor, draft } = setup(source);
    editor.fold(0); expect(foldedRanges(editor.view.state).size).toBe(1);
    editor.fold(1); expect(foldedRanges(editor.view.state).size).toBe(2);
    editor.fold(2); expect(foldedRanges(editor.view.state).size).toBe(1);
    editor.unfold(); expect(foldedRanges(editor.view.state).size).toBe(0);
    expect(draft.source).toBe(source); expect(draft.canUndo).toBe(false);
  });
});
