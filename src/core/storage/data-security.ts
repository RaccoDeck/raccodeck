import { browser } from 'wxt/browser';

const PII_REDACTION_ENABLED_KEY = 'piiRedactionEnabled';

export async function getPiiRedactionEnabled(): Promise<boolean> {
  try {
    const result = await browser.storage.local.get(PII_REDACTION_ENABLED_KEY as any);
    return Boolean((result as any)?.[PII_REDACTION_ENABLED_KEY]);
  } catch {
    return false;
  }
}
