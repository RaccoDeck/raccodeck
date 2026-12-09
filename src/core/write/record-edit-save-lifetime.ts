import type { FeatureContext } from '../feature-contract';
import type { LifecycleScope } from '../lifecycle-scope';
import { browser } from 'wxt/browser';
import { RECORD_EDIT_SAVE_CONTINUATION, isRecordEditSaveContinuationResponse } from '../messaging/record-edit-save-continuation';
const owners = new WeakMap<Document, Map<LifecycleScope, AbortController>>();
const generations = new WeakMap<Document, string>();
export function getRecordEditSaveDocumentGeneration(doc: Document): string | undefined { return generations.get(doc); }
export async function registerRecordEditSaveDocument(doc: Document): Promise<boolean> {
  const runtimeId = generations.get(doc), correlationId = crypto.randomUUID(), owner = doc.defaultView;
  if (!runtimeId || !owner || !owners.get(doc)?.size) return false;
  let timer: number | undefined;
  try {
    const response: unknown = await Promise.race([
      browser.runtime.sendMessage({ type: RECORD_EDIT_SAVE_CONTINUATION, schemaVersion: 1,
        correlationId, operation: 'register', runtimeId, pageUrl: owner.location.href }),
      new Promise(resolve => { timer = owner.setTimeout(() => resolve(undefined), 3000); }),
    ]);
    return isRecordEditSaveContinuationResponse(response) && response.correlationId === correlationId && response.ok && response.claimed === true;
  } catch { return false; }
  finally { if (timer !== undefined) owner.clearTimeout(timer); }
}
/** Registration is made by the real feature hooks, never by a toolbar caller. */
export function registerRecordEditSaveRuntime(context: FeatureContext): () => void {
  const scope = context.scope, doc = context.uiAdapter?.hostDocument ?? document;
  if (!scope || scope.signal.aborted || context.manifest?.id !== 'save-and-edit-button') return () => undefined;
  // Stable for the actual Document even when runtime hooks are reinstalled.
  // Never stored in a marker, URL, DOM attribute, or page-world variable.
  if (!generations.has(doc)) generations.set(doc, crypto.randomUUID());
  let current = owners.get(doc);
  if (!current) { current = new Map(); owners.set(doc, current); }
  current.get(scope)?.abort();
  const controller = new AbortController(); current.set(scope, controller);
  const dispose = () => {
    controller.abort();
    if (current.get(scope) === controller) current.delete(scope);
    if (!current.size && owners.get(doc) === current) owners.delete(doc);
    scope.signal.removeEventListener('abort', dispose);
    doc.defaultView?.removeEventListener('pagehide', dispose);
  };
  scope.signal.addEventListener('abort', dispose, { once: true });
  doc.defaultView?.addEventListener('pagehide', dispose, { once: true });
  void registerRecordEditSaveDocument(doc);
  return dispose;
}
export function getRecordEditSaveRuntimeSignal(context: FeatureContext): AbortSignal | undefined {
  const signal = context.scope && owners.get(context.uiAdapter?.hostDocument ?? document)?.get(context.scope)?.signal;
  return signal && !signal.aborted && !context.scope?.signal.aborted ? signal : undefined;
}
