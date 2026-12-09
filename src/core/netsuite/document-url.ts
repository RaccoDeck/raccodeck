import { isNetSuiteHostname } from './hosts';

/** Returns the live Classic application URL when a content document is safe to use. */
export function getNetSuiteApplicationDocumentUrl(doc: Document): string | undefined {
  try {
    const parsed = new URL(doc.location?.href);
    return parsed.protocol === 'https:'
      && isNetSuiteHostname(parsed.hostname)
      && /^\/app\//i.test(parsed.pathname)
      ? parsed.href
      : undefined;
  } catch {
    return undefined;
  }
}
