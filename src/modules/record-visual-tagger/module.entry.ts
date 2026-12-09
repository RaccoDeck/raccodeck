import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { createSvgIcon } from '../../core/icons/svg-icon';
import type { IconName } from '../../core/icons/icon-registry';
import { createRedwoodBadge, redwoodPrimitiveCss, type RedwoodStatusTone } from '../../core/ui-kit/redwood-primitives';
import { resolveNetSuitePageContext } from '../../platform/netsuite/page-context';
import { netSuiteAnchorRegistry } from '../../platform/netsuite/anchor-registry';
import { createNetSuitePlacementLease, type NetSuitePlacementLease } from '../../platform/netsuite/placement-lease';
import { readRecordHeaderEvidence, RECORD_HEADER_CONTEXT_SELECTOR } from '../../platform/netsuite/record-header';
import { getLocaleSnapshot, initializeLocale, subscribeToLocale, translate } from '../../ui/i18n';

export interface VisualTagRule {
  color: 'emerald' | 'amber' | 'rose' | 'indigo' | 'sky' | 'purple' | 'slate';
  fieldHint?: string;
  icon?: string;
  id: string;
  label: string;
  matchPattern: string;
}

export interface RecordVisualTaggerSettings {
  /** Programmatic compatibility only; custom rule arrays are not a public setting. */
  customRules?: VisualTagRule[];
  enableBuiltinRules?: boolean;
  [key: string]: unknown;
}

const OWNER_ID = 'record-visual-tagger';
const CONTAINER_ID = 'nsp-record-visual-tagger-container';
const OWNED_SELECTOR = '[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot]';
const TAGGER_CSS = `${redwoodPrimitiveCss}
  :host {
    all: initial;
    display: inline-flex;
    max-width: 100%;
    vertical-align: middle;
  }
  .nsp-record-tagger-bar {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--nsp-rds-space-xs);
    margin-inline-start: var(--nsp-rds-space-sm);
    max-width: 100%;
    vertical-align: middle;
  }
  .nsp-record-tag-pill {
    box-sizing: border-box;
    gap: var(--nsp-rds-space-xs);
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .nsp-record-tag-icon { flex: 0 0 auto; }
`;

export const BUILTIN_TAG_RULES: VisualTagRule[] = [
  { id: 'status-approved', label: 'Approved', color: 'emerald', icon: 'check', fieldHint: 'status',
    matchPattern: '^(?:Approved|Billed|Closed|Paid In Full)$' },
  { id: 'status-pending', label: 'Pending', color: 'amber', icon: 'timer', fieldHint: 'status',
    matchPattern: '^(?:Pending Approval|Pending Billing|Pending Fulfillment|Partially Fulfilled)$' },
  { id: 'status-rejected-hold', label: 'Hold / Blocked', color: 'rose', icon: 'warning', fieldHint: 'status',
    matchPattern: '^(?:Hold|Rejected|Cancelled|Canceled|Credit Hold|Overdue)$' },
  { id: 'entity-vip', label: 'VIP Customer', color: 'indigo', icon: 'star', fieldHint: 'entity',
    matchPattern: '\\b(?:VIP|Enterprise|Key Account|Strategic)\\b' },
];
const TONES: Record<VisualTagRule['color'], RedwoodStatusTone> = {
  emerald: 'success', amber: 'warning', rose: 'danger', indigo: 'info',
  sky: 'info', purple: 'info', slate: 'neutral',
};
const ICON_ALIASES: Readonly<Record<string, IconName>> = {
  check: 'check', timer: 'timer', warning: 'warning', star: 'star',
  '\u2713': 'check', '\u23f3': 'timer', '\u26d4': 'warning', '\u2b50': 'star',
};

export function evaluateMatchingTags(
  doc: Document = document,
  rules: VisualTagRule[] = BUILTIN_TAG_RULES,
  supplementalDocument?: Document,
): VisualTagRule[] {
  const evidence = readRecordHeaderEvidence(doc, supplementalDocument);
  const matched: VisualTagRule[] = [];
  for (const rule of rules) {
    if (!rule || typeof rule.matchPattern !== 'string') continue;
    const field = rule.fieldHint === 'status' ? evidence.status
      : rule.fieldHint === 'entity' ? evidence.entity
        : undefined;
    // A requested field must exist; never infer a status or an entity from the title.
    if (rule.fieldHint && (!field || field.availability !== 'available')) continue;
    const targetText = field?.value ?? [evidence.title, evidence.status, evidence.entity]
      .filter((value) => value.availability === 'available').map((value) => value.value).join(' ');
    if (!targetText) continue;
    try {
      if (!new RegExp(rule.matchPattern, 'i').test(targetText)) continue;
      const builtin = BUILTIN_TAG_RULES.includes(rule);
      matched.push({
        ...rule,
        label: builtin && rule.fieldHint === 'status' ? evidence.status.value
          : builtin && rule.id === 'entity-vip' ? translate('recordVisualTaggerVipLabel') : rule.label,
      });
    } catch {
      // Invalid legacy/programmatic expressions do not prevent other rules.
    }
  }
  return matched;
}

function configureTagPillsHost(host: HTMLElement, tags: VisualTagRule[]): HTMLElement {
  const doc = host.ownerDocument;
  const signature = JSON.stringify({ tags, language: getLocaleSnapshot().language });
  host.id = CONTAINER_ID;
  host.setAttribute('data-nsp-shadow-surface', OWNER_ID);
  host.setAttribute('data-testid', 'record-visual-tagger-bar');
  host.setAttribute('data-nsp-injected', OWNER_ID);
  if (host.dataset.nspTagSignature === signature && host.shadowRoot) return host;
  host.dataset.nspTagSignature = signature;
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = TAGGER_CSS;
  const bar = doc.createElement('span');
  bar.className = 'nsp-record-tagger-bar nsp-rds-scope';
  bar.lang = getLocaleSnapshot().language;
  bar.setAttribute('role', 'status');
  bar.setAttribute('aria-live', 'polite');
  bar.setAttribute('aria-atomic', 'true');
  bar.setAttribute('aria-label', translate('recordVisualTaggerBarLabel'));
  for (const tag of tags) {
    const tone = Object.hasOwn(TONES, tag.color) ? TONES[tag.color] : 'neutral';
    const badge = createRedwoodBadge(doc, tag.label, tone);
    badge.classList.add('nsp-record-tag-pill');
    // The region's accessible name follows RaccoDeck; native/custom labels do not.
    badge.lang = tag.id === 'entity-vip' ? bar.lang : (doc.documentElement.lang || 'en');
    badge.setAttribute('data-testid', `record-tag-${tag.id}`);
    if (tag.id === 'entity-vip') badge.title = translate('recordVisualTaggerVipHint');
    const iconName = tag.icon && Object.hasOwn(ICON_ALIASES, tag.icon) ? ICON_ALIASES[tag.icon] : undefined;
    if (iconName) {
      const icon = createSvgIcon(doc, iconName, { size: 12 });
      icon.classList.add('nsp-record-tag-icon');
      badge.prepend(icon);
    }
    bar.append(badge);
  }
  root.replaceChildren(style, bar);
  return host;
}

/** Pure rendering helper follows the same anchor catalogue as the active runtime. */
export function renderTagPills(doc: Document = document, tags: VisualTagRule[], url = doc.location?.href): HTMLElement | null {
  const candidate = doc.getElementById(CONTAINER_ID);
  // Never adopt or remove a native/foreign element merely because its ID collides.
  if (candidate && candidate.getAttribute('data-nsp-injected') !== OWNER_ID) return null;
  const existing = candidate;
  const anchor = netSuiteAnchorRegistry.resolve('record.title', resolveNetSuitePageContext(doc, { hostUrl: url }));
  if (!tags.length || anchor.status !== 'available' || !anchor.element) {
    existing?.remove();
    return null;
  }
  const host = configureTagPillsHost(existing ?? (anchor.document ?? doc).createElement('span'), tags);
  anchor.element.append(host);
  return host;
}

export function removeTagPills(doc: Document = document): void {
  const host = doc.getElementById(CONTAINER_ID);
  if (host?.getAttribute('data-nsp-injected') === OWNER_ID) host.remove();
}

function isOwnedMutationNode(node: Node): boolean {
  const element = node.nodeType === 1 ? node as Element : node.parentElement;
  return Boolean(element?.closest(OWNED_SELECTOR)
    || element?.closest('.cm-editor, .cm-scroller, .cm-content, .CodeMirror, [data-widget="Code"]'));
}

function nodeMayAffectVisualTags(node: Node): boolean {
  if (node.nodeType !== 1) return false;
  const element = node as Element;
  return element.matches(RECORD_HEADER_CONTEXT_SELECTOR) || Boolean(element.querySelector(RECORD_HEADER_CONTEXT_SELECTOR));
}

export function mutationMayAffectVisualTags(mutation: MutationRecord): boolean {
  const changedNodes = [...Array.from(mutation.addedNodes), ...Array.from(mutation.removedNodes)];
  if (isOwnedMutationNode(mutation.target) || (changedNodes.length > 0 && changedNodes.every(isOwnedMutationNode))) return false;
  const target = mutation.target.nodeType === 1 ? mutation.target as Element : mutation.target.parentElement;
  if (target?.closest(RECORD_HEADER_CONTEXT_SELECTOR)) return true;
  if (mutation.type === 'attributes') {
    // Removing a recognition attribute must clear stale evidence too. The element
    // no longer matches its former selector, so these changes are conservative.
    return ['id', 'class', 'data-field-name', 'data-automation-id', 'data-widget'].includes(mutation.attributeName ?? '')
      || nodeMayAffectVisualTags(target ?? mutation.target);
  }
  return changedNodes.some(nodeMayAffectVisualTags);
}

interface TaggerRuntime {
  context: FeatureContext;
  hostDocument: Document;
  controller: AbortController;
  subscriptions: Map<Document, () => void>;
  lease?: NetSuitePlacementLease;
  tags: VisualTagRule[];
  timer?: ReturnType<typeof setTimeout>;
  removeScopeAbort?: () => void;
  removeLoadListener?: () => void;
  removeLocaleListener?: () => void;
}
let activeRuntime: TaggerRuntime | undefined;

function disposeRuntime(runtime = activeRuntime): void {
  if (!runtime || runtime.controller.signal.aborted) return;
  runtime.controller.abort();
  if (runtime.timer !== undefined) clearTimeout(runtime.timer);
  for (const unsubscribe of runtime.subscriptions.values()) unsubscribe();
  runtime.subscriptions.clear();
  runtime.removeLoadListener?.();
  runtime.removeLocaleListener?.();
  runtime.removeScopeAbort?.();
  runtime.lease?.dispose();
  if (activeRuntime === runtime) activeRuntime = undefined;
}

function getRules(context: FeatureContext): VisualTagRule[] {
  const settings = (context.settings ?? {}) as RecordVisualTaggerSettings;
  return [
    ...(settings.enableBuiltinRules !== false ? BUILTIN_TAG_RULES : []),
    ...(Array.isArray(settings.customRules) ? settings.customRules : []),
  ];
}

function refreshRuntime(runtime: TaggerRuntime): void {
  if (runtime.controller.signal.aborted) return;
  const pageContext = resolveNetSuitePageContext(runtime.hostDocument, { hostUrl: runtime.context.url });
  const documents = new Set([pageContext.hostDocument, pageContext.contentDocument].filter((doc): doc is Document => Boolean(doc)));
  for (const [doc, unsubscribe] of runtime.subscriptions) {
    if (!documents.has(doc)) { unsubscribe(); runtime.subscriptions.delete(doc); }
  }
  for (const doc of documents) {
    if (runtime.subscriptions.has(doc) || !doc.documentElement) continue;
    const id = `${OWNER_ID}:${doc === runtime.hostDocument ? 'host' : 'content'}`;
    const unsubscribe = subscribeDomMutations(id, (mutations) => {
      if (mutations.some(mutationMayAffectVisualTags)) scheduleRefresh(runtime);
    }, doc.documentElement, { attributes: true, characterData: true });
    // Editing an input's value property emits no MutationRecord.
    const nativeEdit = (event: Event) => {
      const target = event.target as Node | null;
      if (target && !isOwnedMutationNode(target) && nodeMayAffectVisualTags(target)) scheduleRefresh(runtime);
    };
    doc.addEventListener('input', nativeEdit, true);
    doc.addEventListener('change', nativeEdit, true);
    runtime.subscriptions.set(doc, () => {
      unsubscribe();
      doc.removeEventListener('input', nativeEdit, true);
      doc.removeEventListener('change', nativeEdit, true);
    });
  }
  runtime.tags = evaluateMatchingTags(runtime.hostDocument, getRules(runtime.context), pageContext.contentDocument);
  if (!runtime.tags.length) {
    runtime.lease?.dispose();
    runtime.lease = undefined;
    const evidence = readRecordHeaderEvidence(runtime.hostDocument, pageContext.contentDocument);
    const unavailable = getRules(runtime.context).length > 0
      && [evidence.status, evidence.entity].every((value) => value.availability !== 'available');
    if (unavailable) runtime.context.reportState?.('blocked', 'ui-unavailable');
    else runtime.context.reportState?.('not-applicable');
    return;
  }
  const anchor = netSuiteAnchorRegistry.resolve('record.title', pageContext);
  const candidate = anchor.document?.getElementById(CONTAINER_ID);
  if (candidate && candidate.getAttribute('data-nsp-injected') !== OWNER_ID) {
    runtime.lease?.dispose();
    runtime.lease = undefined;
    runtime.context.reportState?.('blocked', 'anchor-unavailable');
    return;
  }
  if (!runtime.lease) {
    runtime.lease = createNetSuitePlacementLease({
      anchorId: 'record.title',
      context: () => resolveNetSuitePageContext(runtime.hostDocument, { hostUrl: runtime.context.url }),
      createElement: (doc) => configureTagPillsHost(doc.createElement('span'), runtime.tags),
      onAvailability: (availability) => {
        if (runtime.controller.signal.aborted) return;
        if (availability === 'available') runtime.context.reportState?.('running');
        else runtime.context.reportState?.('blocked', 'anchor-unavailable');
      },
      // Literal required by the statically generated anchor consumer catalogue.
      ownerId: 'record-visual-tagger', placement: 'append', priority: 100, signal: runtime.controller.signal,
    });
  } else {
    if (runtime.lease.element) configureTagPillsHost(runtime.lease.element, runtime.tags);
    runtime.lease.reconcile();
  }
}

function scheduleRefresh(runtime: TaggerRuntime): void {
  if (runtime.controller.signal.aborted || runtime.timer !== undefined) return;
  runtime.timer = setTimeout(() => {
    runtime.timer = undefined;
    refreshRuntime(runtime);
  }, 50);
}

function startRuntime(context: FeatureContext): void {
  disposeRuntime();
  if (context.scope?.signal.aborted) return;
  const runtime: TaggerRuntime = {
    context, hostDocument: context.uiAdapter?.hostDocument ?? document,
    controller: new AbortController(), subscriptions: new Map(), tags: [],
  };
  activeRuntime = runtime;
  if (context.scope) {
    const abort = () => disposeRuntime(runtime);
    context.scope.signal.addEventListener('abort', abort, { once: true });
    runtime.removeScopeAbort = () => context.scope?.signal.removeEventListener('abort', abort);
  }
  const refresh = () => scheduleRefresh(runtime);
  runtime.hostDocument.addEventListener('load', refresh, true);
  runtime.removeLoadListener = () => runtime.hostDocument.removeEventListener('load', refresh, true);
  runtime.removeLocaleListener = subscribeToLocale(() => refreshRuntime(runtime));
  refreshRuntime(runtime);
  // Do not register the host as an extension document: NetSuite's language stays untouched.
  void initializeLocale().then(() => refreshRuntime(runtime)).catch(() => {
    // The packaged English fallback remains usable if the extension context expires.
  });
}

export const entry: FeatureEntry = {
  onEnable: startRuntime,
  onPageLoad: startRuntime,
  onDisable() { disposeRuntime(); },
};

export default entry;
