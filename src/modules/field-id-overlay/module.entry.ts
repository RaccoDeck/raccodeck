import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import type { NetSuiteFieldReference } from '../../core/netsuite/dom-fields';
import { collectNetSuiteFieldIdentityAnchors } from '../../core/netsuite/field-identity-anchors';
import { resolveNetSuiteUiAdapter, type NetSuiteCollectionResult } from '../../core/netsuite/ui-adapter';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { createDataTable } from '../../core/ui-kit/data-table';
import { createRedwoodButton, createRedwoodField, createRedwoodStatus, redwoodPrimitiveCss, setRedwoodButtonLabel, type RedwoodStatus } from '../../core/ui-kit/redwood-primitives';
import { createShadowSurface, type ShadowSurface } from '../../core/ui-kit/shadow-surface';
import { applySharedShadowStyles } from '../../core/ui-kit/shared-shadow-styles';
import { OVERLAY_LANE } from '../../core/ui-kit/overlay-layer-manager';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { NetSuiteAnchorRegistry } from '../../platform/netsuite/anchor-registry';
import { resolveNetSuitePageContext, type NetSuitePageContext } from '../../platform/netsuite/page-context';
import { createNetSuitePlacementLease, type NetSuitePlacementLease } from '../../platform/netsuite/placement-lease';
import { getLocaleSnapshot, initializeLocale, subscribeToLocale, translate, translatePlural, type MessageKey } from '../../ui/i18n';

const OWNER = 'field-id-overlay';
const BADGE_ATTR = 'data-nsp-field-id-badge';
const OWNED = '[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot], [data-nsp-overlay-portal]';
const CSS = `${redwoodPrimitiveCss}
  :host { all: initial; display: inline-block; vertical-align: middle; }
  .nsp-field-id-badge-wrap { display: inline-flex; align-items: center; gap: 2px; margin-inline-start: var(--nsp-rds-space-xs); }
  .nsp-field-id-badge { min-height: 20px; padding: 2px 6px; font: var(--nsp-rds-type-badge); gap: 4px; font-size: 11px; }
  .nsp-field-id-script-btn,
  .nsp-field-id-val-btn,
  .nsp-field-id-lbl-btn {
    display: none;
    min-height: 20px;
    padding: 2px 5px;
    font: var(--nsp-rds-type-badge);
    gap: 2px;
    font-size: 10px;
  }
  .nsp-field-id-badge-wrap:hover .nsp-field-id-script-btn,
  .nsp-field-id-badge-wrap:hover .nsp-field-id-val-btn,
  .nsp-field-id-badge-wrap:hover .nsp-field-id-lbl-btn {
    display: inline-flex;
  }
  .nsp-field-id-panel { display: grid; gap: var(--nsp-rds-space-md); font: var(--nsp-rds-type-body); }
  .nsp-field-id-table-wrap { overflow: auto; }
  table { width: 100%; border-collapse: collapse; }
  caption { text-align: start; font: var(--nsp-rds-type-body-strong); padding-block: var(--nsp-rds-space-sm); }
  th, td { text-align: start; padding: var(--nsp-rds-space-sm); border-bottom: 1px solid var(--nsp-rds-border-divider); }
  td { overflow-wrap: anywhere; }
  .nsp-field-id-actions { display: flex; gap: var(--nsp-rds-space-xs); }
  .nsp-field-id-halo { box-sizing: border-box; width: 100%; height: 100%; border: 2px solid var(--nsp-rds-border-selected); border-radius: var(--nsp-rds-radius-md); }
`;
type FieldResult = NetSuiteCollectionResult<NetSuiteFieldReference>;
type Timer = ReturnType<typeof setTimeout>;
interface Feedback { key: MessageKey; id?: string; tone: 'neutral' | 'success' | 'danger'; }
interface Session {
  context: FeatureContext;
  hostDocument: Document;
  controller: AbortController;
  slot: string;
  subscriptions: Map<Document, () => void>;
  disposers: (() => void)[];
  refresh: () => void;
  click?: (event: MouseEvent) => void;
  removedOwnedAnchor?: (node: Node) => boolean;
  timer?: Timer;
  toast?: ShadowSurface;
  toastStatus?: RedwoodStatus;
  toastTimer?: Timer;
  feedback?: Feedback;
  status?: RedwoodStatus;
  copySequence: number;
  clearHighlight?: () => void;
  placementContext?: NetSuitePageContext;
}
interface Badge { host: HTMLElement; button: HTMLButtonElement; scriptButton: HTMLButtonElement; valButton: HTMLButtonElement; lblButton: HTMLButtonElement; field: NetSuiteFieldReference; lease: NetSuitePlacementLease; }
interface Runtime { session: Session; badges: Map<HTMLElement, Badge>; }
const sessions = new Set<Session>();
const panels = new WeakMap<HTMLElement, Session>();
let active: Runtime | undefined;
let nextPanel = 0;

function owned(node: Node): boolean {
  const element = node.nodeType === 1 ? node as Element : node.parentElement;
  return Boolean(element?.closest(OWNED));
}

function relevantMutation(mutation: MutationRecord): boolean {
  if (owned(mutation.target)) return false;
  const nodes = [...mutation.addedNodes, ...mutation.removedNodes];
  return !nodes.length || !nodes.every(owned);
}

function adapterFor(session: Session) {
  return session.context.uiAdapter ?? resolveNetSuiteUiAdapter(session.hostDocument,
    resolveNetSuitePageContext(session.hostDocument, { hostUrl: session.context.url }));
}

function schedule(session: Session): void {
  if (session.controller.signal.aborted || session.timer !== undefined) return;
  session.timer = setTimeout(() => {
    session.timer = undefined;
    session.refresh();
  }, 50);
}

function syncDocuments(session: Session): FieldResult {
  const adapter = adapterFor(session);
  const docs = new Set([adapter.hostDocument, adapter.contentDocument]);
  for (const [doc, remove] of session.subscriptions) {
    if (!docs.has(doc)) {
      remove(); session.subscriptions.delete(doc);
      // Invalidate in-flight work from a replaced content document.
      session.copySequence += 1;
      session.feedback = undefined;
      session.status?.setText('', { busy: false });
      session.clearHighlight?.();
      clearTimeout(session.toastTimer);
      session.toast?.destroy(); session.toast = undefined; session.toastStatus = undefined;
    }
  }
  for (const doc of docs) {
    if (session.subscriptions.has(doc) || !doc.documentElement) continue;
    const unsubscribe = subscribeDomMutations(`${OWNER}:${session.slot}:${doc === session.hostDocument ? 'host' : 'content'}`,
      (mutations) => {
        if (mutations.some((mutation) => relevantMutation(mutation)
          || [...mutation.removedNodes].some((node) => session.removedOwnedAnchor?.(node)))) schedule(session);
      }, doc.documentElement,
      { attributes: true, attributeFilter: [
        'id', 'for', 'class', 'src', 'data-field-id', 'data-fieldid', 'data-ns-tooltip-field',
        'data-ns-column-id', 'data-column-id', 'data-field-name', 'data-nsps-id',
      ], characterData: true });
    if (session.click) doc.addEventListener('click', session.click, true);
    session.subscriptions.set(doc, () => {
      unsubscribe();
      if (session.click) doc.removeEventListener('click', session.click, true);
    });
  }
  return collectNetSuiteFieldIdentityAnchors(adapter);
}

function closeSession(session: Session): void {
  if (session.controller.signal.aborted) return;
  session.controller.abort();
  clearTimeout(session.timer);
  clearTimeout(session.toastTimer);
  session.clearHighlight?.();
  session.toast?.destroy();
  for (const remove of session.subscriptions.values()) remove();
  session.subscriptions.clear();
  for (const dispose of session.disposers.splice(0).reverse()) dispose();
  sessions.delete(session);
}

function createSession(context: FeatureContext, hostDocument: Document, slot: string): Session {
  const session: Session = { context, hostDocument, slot, controller: new AbortController(), subscriptions: new Map(), disposers: [], refresh() {}, copySequence: 0 };
  sessions.add(session);
  const abort = () => closeSession(session);
  context.scope?.signal.addEventListener('abort', abort, { once: true });
  session.disposers.push(() => context.scope?.signal.removeEventListener('abort', abort));
  const onLoad = () => schedule(session);
  hostDocument.addEventListener('load', onLoad, true);
  session.disposers.push(() => hostDocument.removeEventListener('load', onLoad, true));
  session.disposers.push(subscribeToLocale(() => { session.refresh(); renderFeedback(session); }));
  // Only owned surfaces receive lang; never register a NetSuite document.
  void initializeLocale().then(() => {
    if (!session.controller.signal.aborted) session.refresh();
  }).catch(() => { /* Packaged English remains available if storage expires. */ });
  return session;
}

function renderFeedback(session: Session): void {
  if (!session.feedback || session.controller.signal.aborted) return;
  const text = translate(session.feedback.key, { params: { id: session.feedback.id ?? '' } });
  for (const status of [session.status, session.toastStatus]) {
    status?.setText(text, { busy: session.feedback.key === 'fieldIdCopyPending' });
    status?.setTone(session.feedback.tone);
    if (status) status.element.lang = getLocaleSnapshot().language;
  }
}

function showFeedback(session: Session, feedback: Feedback, doc?: Document): void {
  if (session.controller.signal.aborted) return;
  session.feedback = feedback;
  if (doc) {
    clearTimeout(session.toastTimer);
    session.toast?.destroy();
    session.toast = createShadowSurface({ document: doc, owner: OWNER, slot: session.slot, lane: OVERLAY_LANE.bottomCenter, css: CSS });
    session.toastStatus = createRedwoodStatus(doc);
    session.toast.root.append(session.toastStatus.element);
    session.toastTimer = setTimeout(() => {
      session.toast?.destroy();
      session.toast = undefined;
      session.toastStatus = undefined;
    }, 3000);
  }
  renderFeedback(session);
}

export function formatSuiteScriptSnippet(
  id: string,
  format: 'field_id' | 'suitescript_get' | 'suitescript_set' | string = 'suitescript_get',
): string {
  switch (format) {
    case 'suitescript_set':
      return `record.setValue({ fieldId: '${id}', value: '' });`;
    case 'suitescript_get':
      return `record.getValue({ fieldId: '${id}' });`;
    case 'field_id':
    default:
      return id;
  }
}

async function copySnippet(
  session: Session,
  text: string,
  doc: Document,
  id: string,
  isSuiteScript = false,
  toast = false,
): Promise<void> {
  if (session.controller.signal.aborted) return;
  const sequence = ++session.copySequence;
  showFeedback(session, { key: 'fieldIdCopyPending', tone: 'neutral' }, toast ? doc : undefined);
  try {
    await copyTextToClipboard(text, doc, { signal: session.controller.signal, timeoutMs: 5000, allowFallback: false });
    if (sequence !== session.copySequence || session.controller.signal.aborted) return;
    showFeedback(
      session,
      { key: isSuiteScript ? 'fieldIdCopiedSuiteScript' : 'fieldIdCopied', id, tone: 'success' },
      toast ? doc : undefined,
    );
  } catch {
    if (sequence !== session.copySequence || session.controller.signal.aborted) return;
    showFeedback(session, { key: 'fieldIdCopyFailed', tone: 'danger' }, toast ? doc : undefined);
  }
}

async function copyId(session: Session, id: string, doc: Document, toast = false): Promise<void> {
  return copySnippet(session, id, doc, id, false, toast);
}

function updateBadge(badge: Badge): void {
  badge.host.setAttribute('data-nsp-field-id', badge.field.id);
  badge.host.lang = getLocaleSnapshot().language;
  setRedwoodButtonLabel(badge.button, badge.field.id);
  const label = translate('fieldIdCopyAria', { params: { id: badge.field.id } });
  badge.button.setAttribute('aria-label', label);
  badge.button.title = label;
  const scriptLabel = translate('fieldIdCopySuiteScriptAria', { params: { id: badge.field.id } });
  badge.scriptButton.setAttribute('aria-label', scriptLabel);
  badge.scriptButton.title = scriptLabel;
  badge.valButton.setAttribute('aria-label', `Copy value for ${badge.field.id}`);
  badge.valButton.title = `Copy Value: "${badge.field.value ?? ''}"`;
  badge.lblButton.setAttribute('aria-label', `Copy label for ${badge.field.id}`);
  badge.lblButton.title = `Copy Label: "${badge.field.label ?? ''}"`;
}

function createBadge(field: NetSuiteFieldReference, session: Session): Badge {
  const doc = field.labelElement.ownerDocument;
  const host = doc.createElement('span');
  host.setAttribute(BADGE_ATTR, '1');
  host.setAttribute('data-nsp-injected', OWNER);
  host.setAttribute('data-nsp-shadow-surface', OWNER);
  const root = host.attachShadow({ mode: 'open' });
  applySharedShadowStyles(root, CSS);

  const wrap = doc.createElement('span');
  wrap.className = 'nsp-field-id-badge-wrap';

  const button = createRedwoodButton(doc, { label: field.id, icon: 'copy', className: 'nsp-field-id-badge nsp-rds-scope' });
  button.title = `Field ID: ${field.id} (Click: Copy ID)`;
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    // A detached/replaced label must not leave an actionable stale badge.
    const current = collectNetSuiteFieldIdentityAnchors(adapterFor(session)).items.find((item) => item.labelElement === badge.field.labelElement);
    if (current) {
      const format = (session.context.settings?.copyFormat as string) || 'field_id';
      const snippet = formatSuiteScriptSnippet(current.id, format);
      const isSuiteScript = format === 'suitescript_get' || format === 'suitescript_set';
      void copySnippet(session, snippet, doc, current.id, isSuiteScript, true);
    }
  });

  const scriptButton = createRedwoodButton(doc, { label: 'SS2.1', icon: 'code', className: 'nsp-field-id-script-btn nsp-rds-scope' });
  scriptButton.title = 'Click: record.getValue | Shift: record.setValue | Alt: record.setValue with value';
  scriptButton.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const current = collectNetSuiteFieldIdentityAnchors(adapterFor(session)).items.find((item) => item.labelElement === badge.field.labelElement);
    if (current) {
      if (event.altKey && current.value) {
        const val = typeof current.value === 'string' ? `'${current.value.replace(/'/g, "\\'")}'` : current.value;
        const snippet = `record.setValue({ fieldId: '${current.id}', value: ${val} });`;
        void copySnippet(session, snippet, doc, current.id, true, true);
      } else {
        const format = (event.altKey || event.shiftKey) ? 'suitescript_set' : 'suitescript_get';
        const snippet = formatSuiteScriptSnippet(current.id, format);
        void copySnippet(session, snippet, doc, current.id, true, true);
      }
    }
  });

  const valButton = createRedwoodButton(doc, { label: 'Val', icon: 'clipboard', className: 'nsp-field-id-val-btn nsp-rds-scope' });
  valButton.title = 'Click: Copy Value | Alt+Click: Copy JSON payload';
  valButton.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const current = collectNetSuiteFieldIdentityAnchors(adapterFor(session)).items.find((item) => item.labelElement === badge.field.labelElement);
    if (current) {
      if (event.altKey) {
        const payload = JSON.stringify({
          id: current.id,
          label: current.label ?? '',
          value: current.value ?? '',
        }, null, 2);
        void copySnippet(session, payload, doc, `{ ${current.id} }`, false, true);
      } else {
        const val = current.value ?? '';
        void copySnippet(session, val, doc, val ? `"${val}"` : current.id, false, true);
      }
    }
  });

  const lblButton = createRedwoodButton(doc, { label: 'Lbl', icon: 'tag', className: 'nsp-field-id-lbl-btn nsp-rds-scope' });
  lblButton.title = 'Click: Copy Label | Alt+Click: Copy Markdown';
  lblButton.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const current = collectNetSuiteFieldIdentityAnchors(adapterFor(session)).items.find((item) => item.labelElement === badge.field.labelElement);
    if (current) {
      if (event.altKey) {
        const snippet = `[${current.label ?? current.id}](#${current.id})`;
        void copySnippet(session, snippet, doc, snippet, false, true);
      } else {
        const lbl = current.label ?? '';
        void copySnippet(session, lbl, doc, lbl, false, true);
      }
    }
  });

  wrap.append(button, scriptButton, valButton, lblButton);
  root.append(wrap);

  const docTarget = field.labelElement.ownerDocument === session.hostDocument ? 'host' : 'content';
  const lease = createNetSuitePlacementLease({
    anchorId: 'field.label',
    ownerId: 'field-id-overlay',
    // A cell anchor must retain the badge inside the native grid, never beside TD/TH.
    placement: field.labelElement.matches('td, th') ? 'append' : 'after',
    priority: 10,
    // The module's shared mutation/load subscriptions own discovery. One fresh
    // context per refresh avoids rescanning the document independently per badge.
    observation: 'manual',
    context: () => session.placementContext!,
    createElement: () => host,
    signal: session.controller.signal,
    registry: new NetSuiteAnchorRegistry([
      {
        id: 'field.label',
        target: docTarget,
        description: 'Field label surface for badge, indicator, or quick-copy controls.',
        reviewOwner: 'unassigned',
        variants: [
          {
            id: 'field-label',
            target: docTarget,
            selectors: [],
            element: field.labelElement,
            accept: (element) => element === field.labelElement,
          },
        ],
      },
    ]),
  });

  const badge: Badge = { host, button, scriptButton, valButton, lblButton, field, lease };
  updateBadge(badge);
  return badge;
}

function refreshRuntime(runtime: Runtime): void {
  const { session, badges } = runtime;
  if (session.controller.signal.aborted) return;
  session.placementContext = resolveNetSuitePageContext(session.hostDocument, { hostUrl: session.context.url });
  const result = syncDocuments(session);
  const showBadges = (session.context.settings?.visibility ?? 'show_all') === 'show_all';
  const fields = showBadges ? result.items.filter((field) => !owned(field.labelElement) && field.labelElement.isConnected) : [];
  const labels = new Set(fields.map((field) => field.labelElement));
  for (const [label, badge] of badges) {
    if (!labels.has(label)) {
      badge.lease.dispose();
      badges.delete(label);
    }
  }
  for (const field of fields) {
    const badge = badges.get(field.labelElement) ?? createBadge(field, session);
    badge.field = field;
    updateBadge(badge);
    badge.lease.reconcile();
    badges.set(field.labelElement, badge);
  }
  if (result.status !== 'available' && result.status !== 'partial') session.context.reportState?.('blocked', 'ui-unavailable');
  else if (!result.items.length || session.context.settings?.visibility === 'hide') session.context.reportState?.('not-applicable');
  else session.context.reportState?.('running');
}

function startRuntime(context: FeatureContext): void {
  if (active) closeSession(active.session);
  active = undefined;
  if (context.scope?.signal.aborted) return;
  const session = createSession(context, context.uiAdapter?.hostDocument ?? document, 'copy-toast');
  const runtime: Runtime = { session, badges: new Map() };
  active = runtime;
  session.refresh = () => refreshRuntime(runtime);
  session.removedOwnedAnchor = (node) => [...runtime.badges].some(([label, badge]) => (
    label.isConnected && (node === badge.host || node === badge.lease.element?.parentElement)
  ));
  session.disposers.push(() => {
    for (const badge of runtime.badges.values()) badge.lease.dispose();
    runtime.badges.clear();
    if (active === runtime) active = undefined;
  });
  session.click = (event) => {
    if (session.controller.signal.aborted || context.settings?.visibility === 'hide' || (!event.shiftKey && !event.altKey)) return;
    const target = event.target as Element | null;
    if (!target || target.nodeType !== 1 || owned(target)) return;
    const collection = collectNetSuiteFieldIdentityAnchors(adapterFor(session));
    if (collection.status !== 'available' && collection.status !== 'partial') return;
    const fieldsByElement = new Map<Element, NetSuiteFieldReference>(collection.items.map((item) => [item.labelElement, item]));
    let anchor: Element | null = target;
    while (anchor && !fieldsByElement.has(anchor)) anchor = anchor.parentElement;
    const field = anchor ? fieldsByElement.get(anchor) : undefined;
    const id = field?.id;
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.altKey && event.shiftKey) {
      const val = field?.value ?? '';
      void copySnippet(session, val, target.ownerDocument, val ? `"${val}"` : id, false, true);
    } else if (event.altKey) {
      const format = 'suitescript_get';
      const snippet = formatSuiteScriptSnippet(id, format);
      void copySnippet(session, snippet, target.ownerDocument, id, true, true);
    } else {
      const format = (context.settings?.copyFormat as string) || 'field_id';
      const snippet = formatSuiteScriptSnippet(id, format);
      const isSuiteScript = format === 'suitescript_get' || format === 'suitescript_set';
      void copySnippet(session, snippet, target.ownerDocument, id, isSuiteScript, true);
    }
  };
  session.refresh();
}

function locateField(session: Session, field: NetSuiteFieldReference): void {
  if (session.controller.signal.aborted) return;
  const label = field.labelElement;
  if (!collectNetSuiteFieldIdentityAnchors(adapterFor(session)).items.some((item) => item.labelElement === label && item.id === field.id)) {
    showFeedback(session, { key: 'fieldIdFieldGone', tone: 'danger' });
    return;
  }
  session.clearHighlight?.();
  // Instant scrolling respects reduced motion. Never overwrite native outlines.
  label.scrollIntoView?.({ behavior: 'instant', block: 'center' });
  const doc = label.ownerDocument;
  const surface = createShadowSurface({ document: doc, owner: OWNER, slot: `${session.slot}-locate`, css: CSS });
  surface.host.style.pointerEvents = 'none';
  const rect = label.getBoundingClientRect();
  Object.assign(surface.host.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  const halo = doc.createElement('div');
  halo.className = 'nsp-field-id-halo';
  halo.setAttribute('aria-hidden', 'true');
  surface.root.append(halo);
  const cleanup = () => {
    clearTimeout(timer);
    doc.removeEventListener('scroll', cleanup, true);
    doc.defaultView?.removeEventListener('resize', cleanup);
    surface.destroy();
    if (session.clearHighlight === cleanup) session.clearHighlight = undefined;
  };
  const timer = setTimeout(cleanup, 2500);
  doc.addEventListener('scroll', cleanup, true);
  doc.defaultView?.addEventListener('resize', cleanup);
  session.clearHighlight = cleanup;
  showFeedback(session, { key: 'fieldIdLocated', id: field.id, tone: 'success' });
}

/** Scope-owned panel; rendering never enables inline badges as a side effect. */
export function renderFieldIdOverlayPanel(container: HTMLElement, query = '', context?: FeatureContext): void {
  const previous = panels.get(container);
  if (previous) closeSession(previous);
  if (context?.scope?.signal.aborted) return;
  const doc = container.ownerDocument;
  const session = createSession(context ?? { url: doc.location.href }, context?.uiAdapter?.hostDocument ?? doc, `panel-${++nextPanel}-copy-toast`);
  panels.set(container, session);
  const host = doc.createElement('div');
  host.setAttribute('data-nsp-injected', OWNER);
  host.setAttribute('data-nsp-shadow-surface', OWNER);
  const shadow = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = `${CSS}\n:host { display: block; }`;
  const root = doc.createElement('div');
  root.className = 'nsp-field-id-panel nsp-rds-scope';
  root.dataset.testid = 'field-id-overlay-panel';
  const input = doc.createElement('input');
  input.type = 'search';
  input.dataset.testid = 'field-id-overlay-search';
  input.value = query;
  const searchField = createRedwoodField(doc, { control: input, label: translate('fieldIdSearch') });
  const status = createRedwoodStatus(doc);
  status.element.dataset.testid = 'field-id-overlay-status';
  session.status = status;
  const { table, body, header } = createDataTable(['ID', 'Label', 'Actions'], { caption: translate('fieldIdCaption'), document: doc });
  const wrap = doc.createElement('div');
  wrap.className = 'nsp-field-id-table-wrap';
  wrap.append(table);
  root.append(searchField.element, status.element, wrap);
  shadow.append(style, root);
  container.replaceChildren(host);
  session.disposers.push(() => { host.remove(); if (panels.get(container) === session) panels.delete(container); });
  interface Row { field: NetSuiteFieldReference; element: HTMLTableRowElement; code: HTMLElement; label: HTMLElement; go: HTMLButtonElement; copy: HTMLButtonElement; copyScript: HTMLButtonElement; }
  const rows = new Map<HTMLElement, Row>();
  let result: FieldResult;
  const update = () => {
    if (session.controller.signal.aborted) return;
    root.lang = getLocaleSnapshot().language;
    const searchLabel = translate('fieldIdSearch');
    input.placeholder = searchLabel;
    input.setAttribute('aria-label', searchLabel);
    searchField.element.querySelector('.nsp-rds-field-label')!.textContent = searchLabel;
    table.caption!.textContent = translate('fieldIdCaption');
    const headings = [translate('fieldIdColumnId'), translate('fieldIdColumnLabel'), translate('fieldIdColumnActions')];
    header.querySelectorAll('th').forEach((cell, index) => { cell.textContent = headings[index]; });
    let count = 0;
    for (const row of rows.values()) {
      row.code.textContent = row.field.id;
      row.label.textContent = row.field.label;
      row.label.lang = row.field.labelElement.ownerDocument.documentElement.lang || 'en';
      row.element.hidden = !`${row.field.id} ${row.field.label}`.toLocaleLowerCase(root.lang).includes(input.value.trim().toLocaleLowerCase(root.lang));
      if (!row.element.hidden) count += 1;
      setRedwoodButtonLabel(row.go, translate('fieldIdGo'));
      setRedwoodButtonLabel(row.copy, translate('fieldIdCopy'));
      setRedwoodButtonLabel(row.copyScript, translate('fieldIdCopySuiteScript'));
      row.go.setAttribute('aria-label', translate('fieldIdGoAria', { params: { id: row.field.id } }));
      row.copy.setAttribute('aria-label', translate('fieldIdCopyAria', { params: { id: row.field.id } }));
      row.copyScript.setAttribute('aria-label', translate('fieldIdCopySuiteScriptAria', { params: { id: row.field.id } }));
    }
    if (session.feedback) { renderFeedback(session); return; }
    const unavailable = result.status !== 'available' && result.status !== 'partial';
    status.setTone(unavailable || result.status === 'partial' ? 'warning' : 'neutral');
    status.setText(unavailable ? translate('fieldIdUnavailable')
      : result.status === 'partial' ? translate('fieldIdPartial')
        : !rows.size ? translate('fieldIdEmpty') : !count ? translate('fieldIdNoMatches')
          : translatePlural({ one: 'fieldIdResultsOne', other: 'fieldIdResultsOther' }, count, { params: { count } }));
  };
  session.refresh = () => {
    if (session.controller.signal.aborted) return;
    const nextResult = syncDocuments(session);
    if (result?.status !== nextResult.status) {
      session.feedback = undefined;
      session.status?.setBusy(false);
      session.copySequence += 1;
    }
    result = nextResult;
    const fields = result.items.filter((field) => !owned(field.labelElement));
    const labels = new Set(fields.map((field) => field.labelElement));
    for (const [label, row] of rows) {
      if (!labels.has(label)) { row.element.remove(); rows.delete(label); session.clearHighlight?.(); }
    }
    fields.forEach((field, index) => {
      let row = rows.get(field.labelElement);
      if (!row) {
        const element = doc.createElement('tr');
        const id = doc.createElement('td');
        const code = doc.createElement('code');
        code.textContent = field.id;
        id.append(code);
        const label = doc.createElement('td');
        const actions = doc.createElement('td');
        const buttons = doc.createElement('div');
        buttons.className = 'nsp-field-id-actions';
        const go = createRedwoodButton(doc, { label: translate('fieldIdGo'), icon: 'search' });
        const copy = createRedwoodButton(doc, { label: translate('fieldIdCopy'), icon: 'copy' });
        const copyScript = createRedwoodButton(doc, { label: translate('fieldIdCopySuiteScript'), icon: 'code' });
        row = { field, element, code, label, go, copy, copyScript };
        const current = row;
        go.addEventListener('click', () => locateField(session, current.field));
        copy.addEventListener('click', () => {
          if (session.controller.signal.aborted) return;
          const latest = collectNetSuiteFieldIdentityAnchors(adapterFor(session)).items.find((item) => item.labelElement === current.field.labelElement);
          if (latest) void copyId(session, latest.id, doc);
          else showFeedback(session, { key: 'fieldIdFieldGone', tone: 'danger' });
        });
        copyScript.addEventListener('click', () => {
          if (session.controller.signal.aborted) return;
          const latest = collectNetSuiteFieldIdentityAnchors(adapterFor(session)).items.find((item) => item.labelElement === current.field.labelElement);
          if (latest) {
            const snippet = formatSuiteScriptSnippet(latest.id, 'suitescript_get');
            void copySnippet(session, snippet, doc, latest.id, true);
          } else {
            showFeedback(session, { key: 'fieldIdFieldGone', tone: 'danger' });
          }
        });
        buttons.append(go, copy, copyScript);
        actions.append(buttons);
        element.append(id, label, actions);
        rows.set(field.labelElement, row);
      }
      row.field = field;
      if (body.children[index] !== row.element) body.insertBefore(row.element, body.children[index] ?? null);
    });
    update();
  };
  input.addEventListener('input', () => { session.feedback = undefined; update(); });
  session.refresh();
}

const entry: FeatureEntry = {
  onEnable: startRuntime,
  onPageLoad: startRuntime,
  onDisable() { for (const session of [...sessions]) closeSession(session); },
  onAction(context) { openWorkbench({ initialFeatureId: OWNER, context }); },
  renderPanel(container, context) { renderFieldIdOverlayPanel(container, '', context); },
};
export default entry;
