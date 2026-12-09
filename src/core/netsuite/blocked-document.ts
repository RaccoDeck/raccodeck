const BLOCKED_PAGE_PATTERN = /page not found|permission violation|you do not have permission|unexpected error|your session has timed out/;
const BLOCKED_TITLE_PATTERN = /^(?:notice|netsuite login)$/i;

/**
 * Checks an explicit NetSuite document for login, notice, and native error shells.
 * Callers own body-text preparation so their historical normalization and bounds remain intact.
 */
export function isNetSuiteBlockedDocument(document: Document, bodyText: string): boolean {
  if (BLOCKED_TITLE_PATTERN.test(document.title.trim())) return true;
  if (document.querySelector('input[type="password"]')) return true;
  return BLOCKED_PAGE_PATTERN.test(bodyText.toLowerCase());
}
