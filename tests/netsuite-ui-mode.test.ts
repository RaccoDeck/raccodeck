// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { detectNetSuiteUiMode } from '../src/core/netsuite/ui-mode';

describe('detectNetSuiteUiMode clean-room extensions', () => {
  it('detects Next UI from oj-form-layout or automation attributes', () => {
    const container = document.createElement('div');
    container.innerHTML = '<oj-form-layout><div data-automation-id="ns-field-group"></div></oj-form-layout>';
    expect(detectNetSuiteUiMode(container)).toBe('next');
  });

  it('detects Next UI from [data-automation-id="header-actions"]', () => {
    const container = document.createElement('div');
    container.innerHTML = '<div data-automation-id="header-actions"><button>Save</button></div>';
    expect(detectNetSuiteUiMode(container)).toBe('next');
  });

  it('detects Redwood UI from button.uir-button[data-button-type]', () => {
    const container = document.createElement('div');
    container.innerHTML = '<button class="uir-button" data-button-type="primary">Save</button>';
    expect(detectNetSuiteUiMode(container)).toBe('redwood');
  });

  it('detects Redwood UI from .ns-header or .ns-nav', () => {
    const container = document.createElement('div');
    container.innerHTML = '<header class="ns-header"><nav class="ns-nav"></nav></header>';
    expect(detectNetSuiteUiMode(container)).toBe('redwood');
  });
});
