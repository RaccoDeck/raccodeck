import type { FeatureContext, FeatureEntry } from '../../platform/contracts';
import { getRecordIdFromUrl as getCoreRecordIdFromUrl } from '../../core/netsuite/record-context';

interface TitleActivation {
  scope: FeatureContext['scope'];
  page?: TitlePage;
  disposed: boolean;
}

interface TitlePage {
  activation: TitleActivation;
  context: FeatureContext;
  hostDocument: Document;
  contentDocument: Document;
  hostRoot: HTMLElement;
  contentRoot: HTMLElement;
  hostUrl: string | undefined;
  contentUrl: string | undefined;
  previousTitle: string;
  lastAppliedTitle: string | null;
  observers: MutationObserver[];
  retryTimers: number[];
  disposed: boolean;
  applying: boolean;
}

// Only the current activation is routed here. Every callback and cleanup keeps
// its own page owner, so an older scope cannot dispose a successor's resources.
let activeActivation: TitleActivation | undefined;

const pageTitleTemplates: Array<{ selectors: string[]; pattern?: string }> = [
  { selectors: ['.nshelp_title'], pattern: 'Help: {0}' },
  {
    selectors: ['#name_fs_lbl_uir_label + .uir-field', '#scripttype_lbl_uir_label + span.uir-field.inputreadonly'],
    pattern: '{0} ({1})',
  },
  {
    selectors: ['#name_fs_lbl_uir_label + .uir-field input', '#scripttype_lbl_uir_label + span.uir-field.inputreadonly'],
    pattern: '{0} ({1})',
  },
  { selectors: ['.uir-record-id', '.uir-record-type'], pattern: '{0} ({1})' },
  { selectors: ['.uir-record-name', '.uir-record-type'], pattern: '{0} ({1})' },
];

function readSelectorValue(root: Document, selector: string): string {
  const element = root.querySelector(selector) as HTMLElement | HTMLInputElement | null;
  if (!element) return '';
  if ('value' in element && element.value) return element.value.trim();
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function firstTemplateMatchTitle(root: Document): string | null {
  for (const template of pageTitleTemplates) {
    const values = template.selectors.map((selector) => readSelectorValue(root, selector));
    if (values.some((value) => !value)) continue;

    let title = template.pattern ?? '{0}';
    values.forEach((value, index) => {
      title = title.replace(`{${index}}`, value);
    });
    return title;
  }

  return null;
}

function getRecordIdFromUrl(pageUrl: string, baseUrl: string): string | null {
  try {
    const url = new URL(pageUrl, baseUrl);
    const queryId = url.searchParams.get('id');
    if (queryId && /^\d+$/.test(queryId)) return queryId;
    return getCoreRecordIdFromUrl(url.href) ?? null;
  } catch {
    return null;
  }
}

function computeBaseTitleText(page: TitlePage): string {
  const { hostDocument, contentDocument } = page;
  const matched = firstTemplateMatchTitle(contentDocument);
  if (matched) return matched;

  const contentTitle = contentDocument !== hostDocument ? contentDocument.title.trim() : '';
  const nativeTitle = contentTitle || page.previousTitle;
  const titleMatch = nativeTitle.match(/^(.+?)\s*-\s*NetSuite/i);
  const core = titleMatch ? titleMatch[1].trim() : nativeTitle.trim();
  const fallback = core || 'NetSuite';

  const recordId = getRecordIdFromUrl(page.context.url, page.hostUrl ?? page.context.url);
  if (page.context.settings?.includeRecordId !== false && recordId && !fallback.includes(recordId)) {
    return `${recordId} (${fallback})`;
  }

  return fallback;
}

function readDocumentUrl(root: Document): string | undefined {
  try { return root.location?.href; } catch { return undefined; }
}

function hasCurrentTarget(page: TitlePage): boolean {
  try {
    const { hostDocument, contentDocument, context } = page;
    return hostDocument.documentElement === page.hostRoot
      && contentDocument.documentElement === page.contentRoot
      && readDocumentUrl(hostDocument) === page.hostUrl
      && readDocumentUrl(contentDocument) === page.contentUrl
      && (!context.uiAdapter || (context.uiAdapter.hostDocument === hostDocument
        && context.uiAdapter.contentDocument === contentDocument));
  } catch { return false; }
}

function disposePage(page: TitlePage, restore = true): void {
  if (page.disposed) return;
  page.disposed = true;
  for (const observer of page.observers.splice(0)) observer.disconnect();
  const ownerWindow = page.hostDocument.defaultView;
  for (const timer of page.retryTimers.splice(0)) ownerWindow?.clearTimeout(timer);
  // Native code may have published a newer title before observer delivery.
  // Never restore over that write or into a different route/document target.
  if (restore && hasCurrentTarget(page) && page.lastAppliedTitle !== null
    && page.hostDocument.title === page.lastAppliedTitle) {
    page.hostDocument.title = page.previousTitle;
  }
  if (page.activation.page === page) page.activation.page = undefined;
}

function disposeActivation(activation: TitleActivation): void {
  if (activation.disposed) return;
  activation.disposed = true;
  if (activation.page) disposePage(activation.page);
  if (activeActivation === activation) activeActivation = undefined;
}

function applyTitle(page: TitlePage): void {
  if (page.disposed || page.applying) return;
  if (page.activation.disposed || page.activation !== activeActivation
    || page.context.scope?.signal.aborted || page.activation.scope?.signal.aborted
    || !hasCurrentTarget(page)) {
    disposePage(page, false);
    return;
  }
  page.applying = true;
  try {
    const hostDocument = page.hostDocument;
    if (hostDocument.title !== page.lastAppliedTitle) page.previousTitle = hostDocument.title;
    const nextTitle = computeBaseTitleText(page);
    if (nextTitle && hostDocument.title !== nextTitle) hostDocument.title = nextTitle;
    page.lastAppliedTitle = nextTitle || page.lastAppliedTitle;
  } finally { page.applying = false; }
}

function observeTitle(page: TitlePage, root: Document): void {
  const titleElement = root.querySelector('title');
  const MutationObserverConstructor = root.defaultView?.MutationObserver;
  if (!titleElement || !MutationObserverConstructor) return;
  const observer = new MutationObserverConstructor(() => applyTitle(page));
  observer.observe(titleElement, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  page.observers.push(observer);
}

function mountPage(activation: TitleActivation, context: FeatureContext): void {
  if (activation.disposed || context.scope?.signal.aborted) return;
  const hostDocument = context.uiAdapter?.hostDocument ?? document;
  const contentDocument = context.uiAdapter?.contentDocument ?? hostDocument;
  const previous = activation.page;
  // A same-target lifecycle refresh transfers its native baseline without a
  // restore/rewrite flash or treating our earlier output as a native title.
  const transfer = previous && previous.hostDocument === hostDocument
    && previous.contentDocument === contentDocument && previous.context.url === context.url
    && hasCurrentTarget(previous) && hostDocument.title === previous.lastAppliedTitle;
  const page: TitlePage = {
    activation, context, hostDocument, contentDocument,
    hostRoot: hostDocument.documentElement, contentRoot: contentDocument.documentElement,
    hostUrl: readDocumentUrl(hostDocument), contentUrl: readDocumentUrl(contentDocument),
    previousTitle: transfer ? previous.previousTitle : hostDocument.title,
    lastAppliedTitle: transfer ? previous.lastAppliedTitle : null,
    observers: [], retryTimers: [], disposed: false, applying: false,
  };
  if (previous) disposePage(previous, false);
  activation.page = page;
  context.scope?.add(() => disposePage(page));
  observeTitle(page, hostDocument);
  if (contentDocument !== hostDocument) observeTitle(page, contentDocument);
  applyTitle(page);
  const ownerWindow = hostDocument.defaultView;
  if (!page.disposed && ownerWindow) {
    for (const delay of [300, 1000, 3000]) {
      page.retryTimers.push(ownerWindow.setTimeout(() => applyTitle(page), delay));
    }
  }
}

const entry: FeatureEntry = {
  onEnable(context) {
    if (context.scope?.signal.aborted) return;
    if (activeActivation) disposeActivation(activeActivation);
    const activation: TitleActivation = { scope: context.scope, disposed: false };
    activeActivation = activation;
    context.scope?.add(() => disposeActivation(activation));
    mountPage(activation, context);
  },
  onDisable(context) {
    const activation = activeActivation;
    if (activation && (!context.scope || context.scope === activation.scope)) disposeActivation(activation);
  },
  onPageLoad(context) {
    if (activeActivation) mountPage(activeActivation, context);
  },
};

export default entry;
