import type { FeatureContext } from '../feature-contract';
import { resolveNetSuitePageContext } from '../../platform/netsuite/page-context';
import { resolveNetSuiteUiAdapter } from './ui-adapter';
import { resolveSameOriginNetSuiteHttpsUrl } from './hosts';
import { subscribeDomMutations } from '../observer/observer-bus';
import { advanceContainingFrameLoad, getContainingFrameGeneration, getDocumentGeneration,
  subscribeContainingFrameGeneration, subscribeDocumentGeneration } from '../navigation/document-generation';
import { NEXT_DENSITY_EXCLUDED as EXCLUDED, resolveNextRecordSurface } from './next-record-surface';

export const NEXT_COMPACT_DENSITY_ID = 'next-compact-density';
export const NEXT_DENSITY_COMMAND_ID = 'toggle-next-compact-density';
const MIXED = 'iframe#classicIframe, #main_form, .uir-field-wrapper, .uir-field, [id$="_fs_lbl_uir_label"], table.uir-list-table, table.uir-machine-table';
const MAX_SURFACES = 128;
const MAX_CELLS = 2000;
const OWN_BRIDGE_STYLE = `style[data-nsp-native-bridge="${NEXT_COMPACT_DENSITY_ID}"]`;
let watchSequence = 0;

export interface NextDensityTarget {
  profile: 'native-jet' | 'hybrid-record-view';
  hostDocument: Document;
  hostUrl: string;
  contentUrl: string;
  hostRoot: HTMLElement;
  hostBody: HTMLElement;
  hostHead: HTMLHeadElement | null;
  hostGeneration: number;
  document: Document;
  root: HTMLElement;
  head: HTMLHeadElement | null;
  body: HTMLElement;
  documentGeneration: number;
  frame?: HTMLIFrameElement;
  frameGeneration: number;
  forms: HTMLElement[];
  cells: HTMLElement[];
  fields: HTMLElement[];
}

/** Compare captured lifetime identity, not a mutable adapter or just the URL. */
export function sameNextDensityTarget(a: NextDensityTarget, b: NextDensityTarget | undefined): boolean {
  return Boolean(b && a.profile === b.profile && a.hostDocument === b.hostDocument
    && a.hostUrl === b.hostUrl && a.contentUrl === b.contentUrl && a.hostRoot === b.hostRoot
    && a.hostBody === b.hostBody && a.hostHead === b.hostHead && a.hostGeneration === b.hostGeneration
    && a.document === b.document && a.root === b.root
    && a.head === b.head && a.body === b.body && a.documentGeneration === b.documentGeneration
    && a.frame === b.frame && a.frameGeneration === b.frameGeneration);
}

function targetSnapshot(host: Document, doc: Document, frame?: HTMLIFrameElement) {
  return { hostDocument: host, hostUrl: host.location.href, contentUrl: doc.location.href,
    hostRoot: host.documentElement, hostBody: host.body, hostHead: host.head,
    hostGeneration: getDocumentGeneration(host), document: doc, root: doc.documentElement,
    head: doc.head, body: doc.body, documentGeneration: getDocumentGeneration(doc), frame,
    frameGeneration: getContainingFrameGeneration(frame ?? null) };
}

/** Admission shared by the native bridge and both controls. JET alone is not Next evidence. */
export function resolveNextDensityTarget(context: FeatureContext, hostDocument?: Document): NextDensityTarget | undefined {
  if (context.scope?.signal.aborted || context.frame?.isTopFrame === false) return undefined;
  const host = hostDocument ?? context.uiAdapter?.hostDocument ?? context.pageContext?.hostDocument ?? document;
  let liveUrl: string;
  try {
    liveUrl = host.location?.href || context.url;
    if (host.defaultView && host.defaultView.document !== host) return undefined;
    if (host.defaultView && host.defaultView.top !== host.defaultView) return undefined;
  } catch { return undefined; }
  const url = resolveSameOriginNetSuiteHttpsUrl(liveUrl, liveUrl);
  if (!url) return undefined;
  // Always resolve fresh; a retained Classic adapter must not hide a shell transition.
  const page = resolveNetSuitePageContext(host, { hostUrl: url.href });
  if (page.shellMode !== 'next' || page.contentAvailability !== 'ready') return undefined;
  try {
    const adapter = context.uiAdapter ?? resolveNetSuiteUiAdapter(host, page);
    if (adapter.hostDocument !== host || adapter.contentDocument !== page.targetDocument
      || !adapter.supports('content-document')) return undefined;
  } catch { return undefined; }
  const explicitNext = host.body?.matches('[data-page-theme="next"], [data-header="next"], .next-ui, .ns-ui-host-body')
    || host.documentElement.matches('[data-ns-next-ui], [data-ns-ui="next"]')
    || host.body?.matches('[data-ns-next-ui], [data-ns-ui="next"]')
    || /^\/next(?:\/|$)/i.test(url.pathname);
  if (!explicitNext) return undefined;

  if (host.querySelector('iframe#classicIframe')) {
    const record = resolveNextRecordSurface(page, url);
    return record ? { ...targetSnapshot(host, record.document, record.frame), profile: 'hybrid-record-view',
      forms: [], cells: [], fields: record.fields } : undefined;
  }
  if (page.contentKind !== 'next-native' || page.targetDocument !== host
    || page.transport.relationship !== 'same-document' || host.querySelector(MIXED)) return undefined;

  // Public JET element contracts, restricted to native main content. No generic panels,
  // component internals in shadow roots, or global spacing tokens are modified.
  const surfaces = host.querySelectorAll<HTMLElement>('main oj-form-layout, [role="main"] oj-form-layout, main oj-table, [role="main"] oj-table');
  if (surfaces.length > MAX_SURFACES) return undefined;
  const forms: HTMLElement[] = [];
  const cells: HTMLElement[] = [];
  for (const surface of surfaces) {
    if (!surface.isConnected || surface.closest(EXCLUDED)) continue;
    if (surface.localName === 'oj-form-layout') {
      // Form tokens inherit. Refuse a parent containing excluded surfaces rather
      // than overriding or guessing their baseline custom properties.
      if (!surface.querySelector(EXCLUDED)) forms.push(surface);
      continue;
    }
    for (const cell of surface.querySelectorAll<HTMLElement>('td.oj-table-data-cell')) {
      if (cell.closest('oj-table') !== surface || cell.closest(EXCLUDED)) continue;
      cells.push(cell);
      if (cells.length > MAX_CELLS) return undefined;
    }
  }
  return forms.length || cells.length ? { ...targetSnapshot(host, host), profile: 'native-jet', forms, cells, fields: [] } : undefined;
}

/** Scoped observation of the host and its one same-origin classicIframe. Navigation
 * services own history; no polling, generic frame traversal or page-world bridge. */
export function watchNextDensityTarget(context: FeatureContext, refresh: (target?: NextDensityTarget) => void): () => void {
  const host = context.uiAdapter?.hostDocument ?? context.pageContext?.hostDocument ?? document;
  const removers: Array<() => void> = [];
  let childRemovers: Array<() => void> = [];
  let currentFrame: HTMLIFrameElement | undefined;
  let currentChild: Document | undefined;
  let binding = 0;
  let frameGeneration = 0;
  let disposed = false;
  let updating = false;
  let queued = false;
  const suspended = new Set<Document>();
  const id = `next-density:${++watchSequence}`;
  const finish = (steps: Array<() => void>) => {
    const errors: unknown[] = [];
    for (const step of steps) try { step(); } catch (error) { errors.push(error); }
    if (errors.length) throw new AggregateError(errors, 'Next density observation cleanup failed');
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    binding += 1;
    context.scope?.signal.removeEventListener('abort', dispose);
    finish([...childRemovers.splice(0).reverse(), ...removers.splice(0).reverse()]);
  };
  const observe = (doc: Document, cleanup: Array<() => void>, suffix: string) => {
    cleanup.push(subscribeDomMutations(`${id}:${suffix}`, records => {
      if (records.some(record => {
        if (record.type === 'attributes') {
          // Visibility/geometry changes in our own controls must not echo a
          // refresh which sets their hidden state. Exclusion attributes still
          // revalidate native ancestry, including newly injected descendants.
          if (['style', 'hidden', 'aria-hidden', 'type', 'contenteditable'].includes(record.attributeName ?? '')) {
            const target = record.target as Element;
            return !target.closest('[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-overlay-portal], [id^="nsp-"]');
          }
          return true;
        }
        const element = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement;
        if (element?.closest(OWN_BRIDGE_STYLE)) return false;
        const nodes = [...record.addedNodes, ...record.removedNodes];
        return !nodes.length || !nodes.every(node => node.nodeType === 1
          && (node as Element).matches(OWN_BRIDGE_STYLE));
      })) update();
    }, doc, { attributeFilter: ['class', 'id', 'role', 'src', 'srcdoc', 'name', 'form', 'formaction', 'formmethod', 'width', 'height', 'hidden', 'aria-hidden', 'style', 'type', 'contenteditable',
      'data-page-theme', 'data-header', 'data-ns-next-ui', 'data-ns-ui',
      'data-nsp-injected', 'data-nsp-shadow-surface', 'data-nsp-overlay-portal'] }));
    cleanup.push(subscribeDocumentGeneration(doc, update));
    const view = doc.defaultView;
    if (view) {
      for (const name of ['popstate', 'hashchange'] as const) {
        view.addEventListener(name, update);
        cleanup.push(() => view.removeEventListener(name, update));
      }
      const hide = () => { suspended.add(doc); refresh(undefined); };
      const show = () => { suspended.delete(doc); update(); };
      view.addEventListener('pagehide', hide);
      cleanup.push(() => view.removeEventListener('pagehide', hide));
      view.addEventListener('pageshow', show);
      cleanup.push(() => { view.removeEventListener('pageshow', show); suspended.delete(doc); });
      const navigation = (view as Window & { navigation?: EventTarget }).navigation;
      navigation?.addEventListener('currententrychange', update);
      cleanup.push(() => navigation?.removeEventListener('currententrychange', update));
    }
  };
  const update = () => {
    if (disposed || context.scope?.signal.aborted) return;
    if (updating) { queued = true; return; }
    updating = true;
    try {
      do {
        queued = false;
        const frames = host.querySelectorAll<HTMLIFrameElement>('iframe#classicIframe');
        const frame = frames.length === 1 ? frames[0] : undefined;
        let child: Document | undefined;
        try {
          const candidate = frame?.contentDocument;
          if (candidate && resolveSameOriginNetSuiteHttpsUrl(candidate.location.href, host.location.href)) child = candidate;
        } catch { /* Pending or inaccessible content owns no content observer. */ }
        const generation = getContainingFrameGeneration(frame ?? null);
        if (frame !== currentFrame || child !== currentChild || generation !== frameGeneration) {
          binding += 1;
          finish(childRemovers.splice(0).reverse());
          currentFrame = frame; currentChild = child; frameGeneration = generation;
          if (frame) {
            const capturedBinding = binding;
            const loaded = (event: Event) => {
              if (disposed || capturedBinding !== binding || currentFrame !== frame || !frame.isConnected) return;
              if (resolveNextDensityTarget(context)?.frame === frame) advanceContainingFrameLoad(frame, event);
              update();
            };
            frame.addEventListener('load', loaded);
            childRemovers.push(() => frame.removeEventListener('load', loaded));
            childRemovers.push(subscribeContainingFrameGeneration(frame, update));
          }
          if (child) observe(child, childRemovers, 'content');
        }
        refresh(suspended.has(host) || (child && suspended.has(child)) ? undefined : resolveNextDensityTarget(context));
      } while (queued && !disposed);
    } catch (error) {
      try { refresh(undefined); } finally { dispose(); }
      throw error;
    } finally { updating = false; }
  };
  if (context.scope?.signal.aborted) return dispose;
  try {
    observe(host, removers, 'host');
    context.scope?.signal.addEventListener('abort', dispose, { once: true });
    update();
  } catch (error) { dispose(); throw error; }
  return dispose;
}
