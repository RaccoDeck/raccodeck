import { downloadTextFile } from '../../core/export/download';
import { mountFsmStudio } from './studio';
import { renderPortableFsmHtml, type PortableFsmPayload } from './studio-portable-document';

function readPayload(doc: Document): PortableFsmPayload {
  const embedded = doc.getElementById('nsp-fsm-studio-data');
  if (!embedded?.textContent) throw new Error('The portable document has no configuration data.');
  const value: unknown = JSON.parse(embedded.textContent);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The portable document data is invalid.');
  const payload = value as Partial<PortableFsmPayload>;
  if (payload.format !== 'raccodeck-fsm-studio' || payload.version !== 1
    || typeof payload.source !== 'string' || typeof payload.originalSource !== 'string'
    || (payload.locale !== 'en' && payload.locale !== 'fr')) throw new Error('The portable document format is unsupported.');
  return payload as PortableFsmPayload;
}

/** Offline host has file capabilities only. It never supplies a NetSuite apply adapter. */
export function mountOfflineFsmStudio(doc: Document = document): void {
  const root = doc.getElementById('nsp-fsm-studio-root');
  if (!root) return;
  try {
    const payload = readPayload(doc);
    const runtime = doc.getElementById('nsp-fsm-studio-runtime')?.textContent;
    if (!runtime) throw new Error('The portable editor runtime is unavailable.');
    mountFsmStudio(root, {
      source: payload.source,
      originalSource: payload.originalSource,
      locale: payload.locale,
      showLanguageSelector: true,
      download: (name, content, mime) => downloadTextFile(name, content, mime, doc),
      portableExport: async (source, originalSource, locale: 'en' | 'fr' = payload.locale) => renderPortableFsmHtml(runtime, source, originalSource, locale),
    });
  } catch (error) {
    // Localization exception: corrupt-package startup diagnostics mirror parser
    // diagnostics; the valid editor's product controls use its EN/FR catalogue.
    const message = doc.createElement('p');
    message.className = 'nsp-fsm-offline-error';
    message.setAttribute('role', 'alert');
    message.textContent = error instanceof Error ? error.message : 'The portable configuration could not be opened.';
    root.replaceChildren(message);
  }
}

mountOfflineFsmStudio();
