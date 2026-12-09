/**
 * NetSuite Internal Request Utilities.
 * Clean-room implementation of headers required for internal NetSuite handlers
 * (such as nlapijsonhandler.nl and PlatformClientScriptHandler.nl).
 */

export const NETSUITE_INTERNAL_REQUEST_HEADER = {
  nsxmlhttprequest: 'NSXMLHttpRequest',
} as const;

/**
 * Creates or augments a Headers object with NetSuite's mandatory internal AJAX header.
 */
export function createNetSuiteInternalHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set('nsxmlhttprequest', NETSUITE_INTERNAL_REQUEST_HEADER.nsxmlhttprequest);
  return headers;
}
