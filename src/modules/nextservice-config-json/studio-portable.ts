import { renderPortableFsmHtml } from './studio-portable-document';

/** The editor runtime is a lazy packaged data chunk; it is never executed in NetSuite. */
export async function createPortableFsmHtml(source: string, originalSource: string, locale: 'en' | 'fr' = 'en'): Promise<string> {
  const { default: runtime } = await import('virtual:raccodeck-fsm-portable');
  return renderPortableFsmHtml(runtime, source, originalSource, locale);
}
