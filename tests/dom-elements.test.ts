// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import {
  isHtmlElement,
  isInputElement,
  isLabelElement,
  isSelectElement,
  isTextAreaElement,
} from '../src/core/dom/elements';

describe('core/dom/elements cross-realm type guards', () => {
  it('correctly identifies native elements in the current realm', () => {
    const select = document.createElement('select');
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const label = document.createElement('label');
    const div = document.createElement('div');

    expect(isSelectElement(select)).toBe(true);
    expect(isSelectElement(input)).toBe(false);
    expect(isSelectElement(div)).toBe(false);
    expect(isSelectElement(null)).toBe(false);
    expect(isSelectElement({})).toBe(false);

    expect(isInputElement(input)).toBe(true);
    expect(isInputElement(select)).toBe(false);
    expect(isInputElement(div)).toBe(false);

    expect(isTextAreaElement(textarea)).toBe(true);
    expect(isTextAreaElement(input)).toBe(false);

    expect(isLabelElement(label)).toBe(true);
    expect(isLabelElement(div)).toBe(false);

    expect(isHtmlElement(div)).toBe(true);
    expect(isHtmlElement(select)).toBe(true);
    expect(isHtmlElement(null)).toBe(false);
    expect(isHtmlElement(document.createTextNode('text'))).toBe(false);
  });

  it('correctly identifies elements created inside an iframe (cross-realm)', () => {
    const iframe = document.createElement('iframe');
    document.body.append(iframe);
    const iframeDoc = iframe.contentDocument!;

    const iframeSelect = iframeDoc.createElement('select');
    const iframeInput = iframeDoc.createElement('input');
    const iframeTextarea = iframeDoc.createElement('textarea');
    const iframeLabel = iframeDoc.createElement('label');
    const iframeDiv = iframeDoc.createElement('div');

    expect(isSelectElement(iframeSelect)).toBe(true);
    expect(isInputElement(iframeInput)).toBe(true);
    expect(isTextAreaElement(iframeTextarea)).toBe(true);
    expect(isLabelElement(iframeLabel)).toBe(true);
    expect(isHtmlElement(iframeDiv)).toBe(true);

    // Cross-negative checks
    expect(isSelectElement(iframeInput)).toBe(false);
    expect(isInputElement(iframeSelect)).toBe(false);
    expect(isTextAreaElement(iframeDiv)).toBe(false);
    expect(isLabelElement(iframeSelect)).toBe(false);
  });

  it('survives detached elements and duck-typed objects', () => {
    const detachedSelect = document.createElement('select');
    expect(isSelectElement(detachedSelect)).toBe(true);

    // Simulated cross-realm element without defaultView
    const syntheticSelect = {
      nodeType: 1,
      tagName: 'SELECT',
      options: [],
      selectedIndex: -1,
      ownerDocument: {},
    };
    expect(isSelectElement(syntheticSelect)).toBe(true);

    const syntheticInput = {
      nodeType: 1,
      tagName: 'INPUT',
      type: 'text',
      value: 'hello',
      ownerDocument: {},
    };
    expect(isInputElement(syntheticInput)).toBe(true);

    const syntheticTextarea = {
      nodeType: 1,
      tagName: 'TEXTAREA',
      value: 'content',
      ownerDocument: {},
    };
    expect(isTextAreaElement(syntheticTextarea)).toBe(true);

    const syntheticLabel = {
      nodeType: 1,
      tagName: 'LABEL',
      htmlFor: 'foo',
      ownerDocument: {},
    };
    expect(isLabelElement(syntheticLabel)).toBe(true);
  });
});
