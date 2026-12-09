import type { FeatureContext } from '../feature-contract';
import { subscribeDomMutations } from '../observer/observer-bus';
import { resolveNetSuiteUiAdapter } from './ui-adapter';
import { resolveNetSuitePageContext } from '../../platform/netsuite/page-context';
import { resolveSameOriginNetSuiteHttpsUrl } from './hosts';

export interface NativeControlPage { document: Document; url: string; }
const OWNED = '[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot]';
let sequence = 0;

function finishCleanup(steps: Iterable<() => void>): void {
  let failure: unknown;
  for (const step of steps) {
    try { step(); } catch (error) { failure ??= error; }
  }
  if (failure !== undefined) throw failure;
}

/** Preserve handlers installed through a DOM property as well as attributes.
 * Only observable properties can be checked: an isolated extension world may
 * not expose a page-world function. This is not cross-world ownership proof. */
export function isNativeHandlerSlotVacant(element: HTMLElement, property: 'onclick' | 'onchange'): boolean {
  if (element.hasAttribute(property)) return false;
  try { return element[property] == null; }
  catch { return false; }
}

/** A microtask can run between listeners of a trusted browser click. Restoring
 * native handler attributes must wait until the entire dispatch has finished.
 * The caller owns the returned cancellation and invokes it on scope/document
 * disposal; the callback is one-shot in the original document's window. */
export function deferAfterNativeControlEvent(doc: Document, callback: () => void): () => void {
  const ownerWindow = doc.defaultView;
  if (!ownerWindow) return () => undefined;
  const timer = ownerWindow.setTimeout(callback, 0);
  return () => ownerWindow.clearTimeout(timer);
}

function liveUrl(doc: Document): string | undefined {
  try { return doc.location?.href === 'about:blank' ? undefined : doc.location?.href; }
  catch { return undefined; }
}

/** Narrow document/route boundary for native-control enhancements, not JET. */
export function resolveNativeControlPage(context: FeatureContext): NativeControlPage | undefined {
  if (context.scope?.signal.aborted) return undefined;
  const host = context.uiAdapter?.hostDocument ?? context.pageContext?.hostDocument ?? document;
  const hostUrl = liveUrl(host) ?? context.url;
  const adapter = context.uiAdapter ?? resolveNetSuiteUiAdapter(host,
    resolveNetSuitePageContext(host, { hostUrl }));
  const page = adapter.pageContext ?? resolveNetSuitePageContext(host, { hostUrl });
  if (page.contentAvailability !== 'ready' || !page.targetDocument
    || !['classic-dom', 'redwood-dom', 'embedded-classic'].includes(page.contentKind)
    || host.querySelectorAll('iframe#classicIframe').length > 1) return undefined;
  const doc = page.targetDocument;
  if (doc !== adapter.contentDocument) return undefined;
  const candidate = liveUrl(doc) ?? (doc === host ? hostUrl : page.transport.contentUrl);
  const url = resolveSameOriginNetSuiteHttpsUrl(candidate, hostUrl);
  return url ? { document: doc, url: url.href } : undefined;
}

/** Shared bus subscriptions and native navigation events; no polling/history patch. */
export function watchNativeControlPage(context: FeatureContext, owner: string,
  refresh: (page: NativeControlPage | undefined) => void): () => void {
  if (context.scope?.signal.aborted) return () => undefined;
  const host = context.uiAdapter?.hostDocument ?? context.pageContext?.hostDocument ?? document;
  const subscriptions = new Map<Document, () => void>();
  const id = `${owner}:${++sequence}`;
  let disposed = false;
  const update = () => {
    if (disposed || context.scope?.signal.aborted) return;
    const page = resolveNativeControlPage(context);
    const adapter = context.uiAdapter ?? resolveNetSuiteUiAdapter(host,
      resolveNetSuitePageContext(host, { hostUrl: liveUrl(host) ?? context.url }));
    const docs = new Set([host, adapter.contentDocument]);
    const retired: Array<() => void> = [];
    for (const [doc, remove] of subscriptions) if (!docs.has(doc)) { subscriptions.delete(doc); retired.push(remove); }
    finishCleanup(retired);
    for (const doc of docs) {
      if (subscriptions.has(doc)) continue;
      const removeMutation = subscribeDomMutations(`${id}:${doc === host ? 'host' : 'content'}`, (records) => {
        if (records.some((record) => {
          const el = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement;
          if (el?.closest(OWNED)) return false;
          const nodes = [...record.addedNodes, ...record.removedNodes];
          return !nodes.length || !nodes.every((node) => node.nodeType === 1 && (node as Element).matches(OWNED));
        })) update();
      }, doc, { attributes: true, attributeFilter: ['id', 'name', 'src', 'action', 'type', 'value', 'disabled', 'multiple', 'onchange', 'onclick', 'data-page-theme'] });
      const ownerWindow = doc.defaultView;
      subscriptions.set(doc, () => finishCleanup([
        removeMutation, () => doc.removeEventListener('load', update, true),
        () => ownerWindow?.removeEventListener('popstate', update),
        () => ownerWindow?.removeEventListener('hashchange', update),
      ]));
      doc.addEventListener('load', update, true);
      ownerWindow?.addEventListener('popstate', update);
      ownerWindow?.addEventListener('hashchange', update);
    }
    refresh(page);
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    const remove = [...subscriptions.values()]; subscriptions.clear();
    finishCleanup([() => context.scope?.signal.removeEventListener('abort', dispose), ...remove]);
  };
  context.scope?.signal.addEventListener('abort', dispose, { once: true });
  try { update(); } catch (error) { try { dispose(); } catch { /* Preserve the setup error after cleanup. */ } throw error; }
  return dispose;
}
