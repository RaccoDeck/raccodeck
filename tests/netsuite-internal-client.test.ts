import { describe, expect, it } from 'vitest';
import {
  NETSUITE_INTERNAL_REQUEST_HEADER,
  createNetSuiteInternalHeaders,
} from '../src/core/netsuite/internal-client';

describe('NetSuite internal client request utilities', () => {
  it('exposes the mandatory NetSuite AJAX header', () => {
    expect(NETSUITE_INTERNAL_REQUEST_HEADER).toEqual({
      nsxmlhttprequest: 'NSXMLHttpRequest',
    });
  });

  it('creates Headers with the nsxmlhttprequest header present', () => {
    const headers = createNetSuiteInternalHeaders();
    expect(headers.get('nsxmlhttprequest')).toBe('NSXMLHttpRequest');
  });

  it('preserves existing headers when augmenting with internal header', () => {
    const headers = createNetSuiteInternalHeaders({
      'Content-Type': 'application/json',
      Accept: 'application/json, text/plain, */*',
    });

    expect(headers.get('nsxmlhttprequest')).toBe('NSXMLHttpRequest');
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('Accept')).toBe('application/json, text/plain, */*');
  });
});
