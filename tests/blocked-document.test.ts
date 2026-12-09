// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { isNetSuiteBlockedDocument } from '../src/core/netsuite/blocked-document';

describe('isNetSuiteBlockedDocument', () => {
  it('blocks notice and login shells before inspecting body text', () => {
    document.title = 'Notice';
    expect(isNetSuiteBlockedDocument(document, '')).toBe(true);
    document.title = 'NetSuite Login';
    expect(isNetSuiteBlockedDocument(document, '')).toBe(true);
  });

  it('blocks password and known error-page signals', () => {
    document.title = 'Record';
    document.body.innerHTML = '<input type="password">';
    expect(isNetSuiteBlockedDocument(document, '')).toBe(true);
    document.body.innerHTML = '';
    expect(isNetSuiteBlockedDocument(document, 'Unexpected Error')).toBe(true);
  });

  it('does not block ordinary page content', () => {
    document.title = 'NetSuite record';
    document.body.innerHTML = '<main>Ready</main>';
    expect(isNetSuiteBlockedDocument(document, 'Ready')).toBe(false);
  });
});
