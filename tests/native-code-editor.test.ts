// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from 'vitest';
import nativeCodeEditorEntry, { isHighlightableCodeKind } from '../src/modules/native-code-editor/module.entry';

describe('native-code-editor', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    nativeCodeEditorEntry.onDisable?.({} as any);
  });

  it('recognizes only highlightable code kinds as editor targets', () => {
    expect(isHighlightableCodeKind('json')).toBe(true);
    expect(isHighlightableCodeKind('suitescript')).toBe(true);
    expect(isHighlightableCodeKind('sql')).toBe(true);
    expect(isHighlightableCodeKind('xml')).toBe(true);
    expect(isHighlightableCodeKind('freemarker')).toBe(true);

    expect(isHighlightableCodeKind('plaintext')).toBe(false);
    expect(isHighlightableCodeKind('csv')).toBe(false);
    expect(isHighlightableCodeKind('tsv')).toBe(false);
  });

  it('does NOT attach to ordinary textareas containing plain text policies or memos', () => {
    const parent = document.createElement('div');
    const textarea = document.createElement('textarea');
    textarea.id = 'custentity_production_policy';
    textarea.value = `***MAKE NO CHANGES UNLESS\nCUSTOMER APPROVES THEM FIRST IN\nWRITING ****\n\n*****The ACS team adheres to Oracle`;
    parent.appendChild(textarea);
    document.body.appendChild(parent);

    nativeCodeEditorEntry.onEnable?.({} as any);

    expect(document.querySelector('[data-nsp-native-code-editor-wrapper="1"]')).toBeNull();
    expect(textarea.hasAttribute('data-nsp-editor-attached')).toBe(false);
  });

  it('attaches to textareas containing valid code (JSON, SuiteScript, SQL, XML)', () => {
    const parent = document.createElement('div');
    const textarea = document.createElement('textarea');
    textarea.id = 'script-payload';
    textarea.value = '{"account": "123456", "active": true, "items": [1, 2, 3]}';
    parent.appendChild(textarea);
    document.body.appendChild(parent);

    nativeCodeEditorEntry.onEnable?.({} as any);

    const wrapper = document.querySelector('[data-nsp-native-code-editor-wrapper="1"]');
    expect(wrapper).not.toBeNull();
    expect(textarea.hasAttribute('data-nsp-editor-attached')).toBe(true);
    expect(textarea.style.color).toBe('transparent');

    const pre = wrapper?.querySelector('pre');
    expect(pre).not.toBeNull();
    expect(pre?.querySelector('code')).not.toBeNull();
  });

  it('cleans up completely on disable without leaving leftover wrappers or corrupted styles', () => {
    const parent = document.createElement('div');
    const textarea = document.createElement('textarea');
    textarea.id = 'sql-query';
    textarea.setAttribute('style', 'width: 400px; color: #333;');
    textarea.value = 'SELECT id, entityid FROM customer WHERE isinactive = \'F\'';
    parent.appendChild(textarea);
    document.body.appendChild(parent);

    const originalStyle = textarea.getAttribute('style');

    nativeCodeEditorEntry.onEnable?.({} as any);
    expect(document.querySelector('[data-nsp-native-code-editor-wrapper="1"]')).not.toBeNull();

    nativeCodeEditorEntry.onDisable?.({} as any);
    expect(document.querySelector('[data-nsp-native-code-editor-wrapper="1"]')).toBeNull();
    expect(textarea.hasAttribute('data-nsp-editor-attached')).toBe(false);
    expect(textarea.getAttribute('style')).toBe(originalStyle);
  });
});
