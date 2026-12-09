import {
  collectNetSuiteFields,
  collectNetSuiteSublistMetadata,
  type NetSuiteFieldReference,
  type NetSuiteSublistReference,
} from './dom-fields';
import { detectNetSuiteUiMode, getTargetDocument, type NetSuiteUiMode } from './ui-mode';
import type { NetSuiteUiCapability } from './ui-support';
import {
  resolveNetSuitePageContext,
  type NetSuiteCapabilityAssessment,
  type NetSuitePageContext,
} from '../../platform/netsuite/page-context';

const DOCUMENT_CAPABILITIES: readonly NetSuiteUiCapability[] = Object.freeze([
  'content-document',
  'host-document',
  'overlay-host',
]);

const BASE_CAPABILITIES: readonly NetSuiteUiCapability[] = Object.freeze([
  ...DOCUMENT_CAPABILITIES,
  'route-lifecycle',
]);

const COMMON_CAPABILITIES: readonly NetSuiteUiCapability[] = Object.freeze([
  ...BASE_CAPABILITIES,
  'record-fields-read',
  'record-sublists-read',
]);

type ReadableCapabilityAssessment = NetSuiteCapabilityAssessment & {
  readonly state: 'available' | 'partial';
};

interface AdapterAssessmentState {
  readonly capabilities: readonly NetSuiteUiCapability[];
  readonly fields: NetSuiteCapabilityAssessment;
  readonly pageContext?: NetSuitePageContext;
  readonly sublists: NetSuiteCapabilityAssessment;
}

function isReadable(assessment: NetSuiteCapabilityAssessment): assessment is ReadableCapabilityAssessment {
  return assessment.state === 'available' || assessment.state === 'partial';
}

function getNextCapabilities(
  pageContext: NetSuitePageContext,
): readonly NetSuiteUiCapability[] {
  const capabilities: NetSuiteUiCapability[] = [...BASE_CAPABILITIES];
  if (isReadable(pageContext.capabilities.recordFields)) capabilities.push('record-fields-read');
  if (isReadable(pageContext.capabilities.recordSublists)) capabilities.push('record-sublists-read');
  if (pageContext.contentKind === 'embedded-classic' && pageContext.targetDocument) {
    capabilities.push('embedded-classic-document');
  }
  return capabilities;
}

function getUnknownCapabilities(
  pageContext: NetSuitePageContext,
): readonly NetSuiteUiCapability[] {
  const capabilities: NetSuiteUiCapability[] = [...DOCUMENT_CAPABILITIES];
  if (isReadable(pageContext.capabilities.recordFields)) capabilities.push('record-fields-read');
  if (isReadable(pageContext.capabilities.recordSublists)) capabilities.push('record-sublists-read');
  return capabilities;
}

function refreshPageContext(
  hostDocument: Document,
  initialContext: NetSuitePageContext,
): NetSuitePageContext {
  const readLiveUrl = (doc: Document | undefined): string | undefined => {
    if (!doc) return undefined;
    try {
      const href = doc.location?.href;
      return href && href !== 'about:blank' ? href : undefined;
    } catch {
      return undefined;
    }
  };
  const readFrameUrl = (frame: HTMLIFrameElement | null, contentDocument: Document | undefined): string | undefined => {
    const documentUrl = readLiveUrl(contentDocument);
    if (documentUrl) return documentUrl;
    try {
      const source = frame?.getAttribute('src') ?? frame?.src;
      return source && source !== 'about:blank' ? source : undefined;
    } catch {
      return undefined;
    }
  };
  const preferLiveHostUrl = (liveUrl: string | undefined): string => {
    if (!liveUrl || !initialContext.transport.hostUrl) {
      return liveUrl ?? initialContext.transport.hostUrl;
    }
    try {
      return new URL(liveUrl).hostname === new URL(initialContext.transport.hostUrl).hostname
        ? liveUrl
        : initialContext.transport.hostUrl;
    } catch {
      return liveUrl;
    }
  };

  const frame = hostDocument.querySelector<HTMLIFrameElement>('iframe#classicIframe');
  let contentDocument: Document | undefined;
  try {
    contentDocument = frame?.contentDocument ?? undefined;
  } catch {
    contentDocument = undefined;
  }
  const liveContentUrl = readFrameUrl(frame, contentDocument);
  const fallbackContentUrl = contentDocument === initialContext.contentDocument
    ? initialContext.transport.contentUrl
    : undefined;

  return resolveNetSuitePageContext(hostDocument, {
    hostUrl: preferLiveHostUrl(readLiveUrl(hostDocument)),
    contentUrl: liveContentUrl ?? fallbackContentUrl,
  });
}

export type NetSuiteCollectionResult<T> =
  | Readonly<{
    status: 'available' | 'partial';
    items: T[];
    /** DOM collectors are evidence-based and never claim exhaustive page coverage. */
    complete: false;
    assessment: NetSuiteCapabilityAssessment;
  }>
  | Readonly<{
    status: 'pending' | 'unsupported' | 'unknown';
    items: readonly [];
    complete: false;
    assessment: NetSuiteCapabilityAssessment;
  }>;

export interface WaitForNetSuiteFormOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export function isNetSuiteFormInited(doc?: Document): boolean {
  if (!doc) return true;
  const win = (doc.defaultView ?? (typeof window !== 'undefined' ? window : undefined)) as any;
  if (win?.NS?.form && typeof win.NS.form.isInited === 'function') {
    return Boolean(win.NS.form.isInited());
  }
  return true;
}

export async function waitForNetSuiteFormInited(
  doc?: Document,
  options: WaitForNetSuiteFormOptions = {},
): Promise<boolean> {
  if (isNetSuiteFormInited(doc)) return true;
  if (options.signal?.aborted) return false;

  const win = (doc?.defaultView ?? (typeof window !== 'undefined' ? window : undefined)) as any;
  const timeoutMs = Math.max(0, options.timeoutMs ?? 5_000);

  return new Promise<boolean>((resolve) => {
    let settled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let pollInterval: ReturnType<typeof setInterval> | undefined;

    const cleanup = (): void => {
      if (timeout !== undefined) clearTimeout(timeout);
      if (pollInterval !== undefined) clearInterval(pollInterval);
      options.signal?.removeEventListener('abort', onAbort);
      if (win?.NS?.event?.off && win?.NS?.event?.type?.FORM_INITED) {
        try {
          win.NS.event.off(win.NS.event.type.FORM_INITED, onInited);
        } catch {
          // ignore
        }
      }
    };

    const finish = (result: boolean): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const onAbort = (): void => finish(false);
    const onInited = (): void => finish(true);

    options.signal?.addEventListener('abort', onAbort, { once: true });
    timeout = setTimeout(() => finish(isNetSuiteFormInited(doc)), timeoutMs);

    if (win?.NS?.event?.type?.FORM_INITED && typeof win.NS.event.once === 'function') {
      win.NS.event.once(win.NS.event.type.FORM_INITED, onInited);
    } else {
      pollInterval = setInterval(() => {
        if (isNetSuiteFormInited(doc)) finish(true);
      }, 50);
    }

    if (isNetSuiteFormInited(doc)) {
      finish(true);
    }
  });
}

export interface NetSuiteUiAdapter {
  readonly capabilities: ReadonlySet<NetSuiteUiCapability>;
  readonly contentDocument: Document;
  readonly contentMode: NetSuiteUiMode;
  readonly contentRoot: ParentNode;
  readonly hostDocument: Document;
  readonly mode: NetSuiteUiMode;
  readonly pageContext?: NetSuitePageContext;
  collectFields(maxCandidates?: number): NetSuiteFieldReference[];
  collectFieldsResult(maxCandidates?: number): NetSuiteCollectionResult<NetSuiteFieldReference>;
  collectSublists(maxCandidates?: number): NetSuiteSublistReference[];
  collectSublistsResult(maxCandidates?: number): NetSuiteCollectionResult<NetSuiteSublistReference>;
  createContentElement<K extends keyof HTMLElementTagNameMap>(tagName: K): HTMLElementTagNameMap[K];
  isFormInited(): boolean;
  queryContent<E extends Element = HTMLElement>(selectors: string): E | null;
  queryContentAll<E extends Element = HTMLElement>(selectors: string): E[];
  supports(capability: NetSuiteUiCapability): boolean;
  waitForFormInited(options?: WaitForNetSuiteFormOptions): Promise<boolean>;
}

class DocumentBackedNetSuiteUiAdapter implements NetSuiteUiAdapter {
  readonly #declaredCapabilities: ReadonlySet<NetSuiteUiCapability>;
  readonly #fieldAssessment: NetSuiteCapabilityAssessment;
  readonly #initialContentDocument: Document;
  readonly #resolveAssessmentState?: () => AdapterAssessmentState;
  readonly #requestedRoot: ParentNode;
  readonly #sublistAssessment: NetSuiteCapabilityAssessment;

  constructor(
    readonly hostDocument: Document,
    readonly mode: NetSuiteUiMode,
    capabilities: readonly NetSuiteUiCapability[],
    requestedRoot: ParentNode = hostDocument,
    pageContext?: NetSuitePageContext,
    assessments: Readonly<{
      fields: NetSuiteCapabilityAssessment;
      sublists: NetSuiteCapabilityAssessment;
    }> = {
      fields: { state: 'available', reason: 'The DOM field collector is available.', evidence: [`ui-mode:${mode}`] },
      sublists: { state: 'available', reason: 'The DOM sublist collector is available.', evidence: [`ui-mode:${mode}`] },
    },
    resolveAssessmentState?: () => AdapterAssessmentState,
  ) {
    this.#initialContentDocument = pageContext?.contentDocument
      ?? pageContext?.targetDocument
      ?? (mode === 'next' ? getTargetDocument(hostDocument) : hostDocument);
    this.#declaredCapabilities = new Set(capabilities);
    this.#fieldAssessment = assessments.fields;
    this.#resolveAssessmentState = resolveAssessmentState;
    this.#requestedRoot = requestedRoot;
    this.#sublistAssessment = assessments.sublists;
    this.#initialPageContext = pageContext;
  }

  readonly #initialPageContext?: NetSuitePageContext;

  get capabilities(): ReadonlySet<NetSuiteUiCapability> {
    const current = this.#resolveAssessmentState?.();
    return current ? new Set(current.capabilities) : this.#declaredCapabilities;
  }

  get contentDocument(): Document {
    return this.#contentDocumentFor(this.#resolveAssessmentState?.().pageContext);
  }

  get contentRoot(): ParentNode {
    return this.#contentRootFor(this.#resolveAssessmentState?.().pageContext);
  }

  get contentMode(): NetSuiteUiMode {
    return detectNetSuiteUiMode(this.contentDocument);
  }

  get pageContext(): NetSuitePageContext | undefined {
    return this.#resolveAssessmentState?.().pageContext ?? this.#initialPageContext;
  }

  #contentDocumentFor(pageContext: NetSuitePageContext | undefined): Document {
    if (pageContext) {
      return pageContext.contentDocument ?? pageContext.targetDocument ?? this.hostDocument;
    }
    return this.#initialContentDocument;
  }

  #contentRootFor(pageContext: NetSuitePageContext | undefined): ParentNode {
    const contentDocument = this.#contentDocumentFor(pageContext);
    return contentDocument === this.hostDocument ? this.#requestedRoot : contentDocument;
  }

  isFormInited(): boolean {
    return isNetSuiteFormInited(this.contentDocument);
  }

  async waitForFormInited(options: WaitForNetSuiteFormOptions = {}): Promise<boolean> {
    return waitForNetSuiteFormInited(this.contentDocument, options);
  }

  collectFields(maxCandidates = Number.POSITIVE_INFINITY): NetSuiteFieldReference[] {
    return [...this.collectFieldsResult(maxCandidates).items];
  }

  collectFieldsResult(maxCandidates = Number.POSITIVE_INFINITY): NetSuiteCollectionResult<NetSuiteFieldReference> {
    const current = this.#resolveAssessmentState?.();
    const assessment = current?.fields ?? this.#fieldAssessment;
    if (!isReadable(assessment)) {
      return { status: assessment.state, items: [], complete: false, assessment };
    }
    if (!this.isFormInited()) {
      return {
        status: 'pending',
        items: [],
        complete: false,
        assessment: {
          state: 'pending',
          reason: 'The native NetSuite form has not finished initializing (NS.form.isInited() is false).',
          evidence: ['form:pending-init'],
        },
      };
    }
    return {
      status: assessment.state,
      items: collectNetSuiteFields(this.#contentRootFor(current?.pageContext), maxCandidates),
      complete: false,
      assessment,
    };
  }

  collectSublists(maxCandidates = Number.POSITIVE_INFINITY): NetSuiteSublistReference[] {
    return [...this.collectSublistsResult(maxCandidates).items];
  }

  collectSublistsResult(maxCandidates = Number.POSITIVE_INFINITY): NetSuiteCollectionResult<NetSuiteSublistReference> {
    const current = this.#resolveAssessmentState?.();
    const assessment = current?.sublists ?? this.#sublistAssessment;
    if (!isReadable(assessment)) {
      return { status: assessment.state, items: [], complete: false, assessment };
    }
    if (!this.isFormInited()) {
      return {
        status: 'pending',
        items: [],
        complete: false,
        assessment: {
          state: 'pending',
          reason: 'The native NetSuite form has not finished initializing (NS.form.isInited() is false).',
          evidence: ['form:pending-init'],
        },
      };
    }
    return {
      status: assessment.state,
      items: collectNetSuiteSublistMetadata(this.#contentRootFor(current?.pageContext), maxCandidates),
      complete: false,
      assessment,
    };
  }

  createContentElement<K extends keyof HTMLElementTagNameMap>(tagName: K): HTMLElementTagNameMap[K] {
    return this.contentDocument.createElement(tagName);
  }

  queryContent<E extends Element = HTMLElement>(selectors: string): E | null {
    return this.contentRoot.querySelector<E>(selectors);
  }

  queryContentAll<E extends Element = HTMLElement>(selectors: string): E[] {
    return Array.from(this.contentRoot.querySelectorAll<E>(selectors));
  }

  supports(capability: NetSuiteUiCapability): boolean {
    return this.capabilities.has(capability);
  }
}

export class ClassicUiAdapter extends DocumentBackedNetSuiteUiAdapter {
  constructor(hostDocument: Document, requestedRoot: ParentNode = hostDocument) {
    super(hostDocument, 'classic', COMMON_CAPABILITIES, requestedRoot);
  }
}

export class RedwoodUiAdapter extends DocumentBackedNetSuiteUiAdapter {
  constructor(hostDocument: Document, requestedRoot: ParentNode = hostDocument) {
    super(hostDocument, 'redwood', COMMON_CAPABILITIES, requestedRoot);
  }
}

export class NextUiAdapter extends DocumentBackedNetSuiteUiAdapter {
  constructor(
    hostDocument: Document,
    requestedRoot: ParentNode = hostDocument,
    pageContext: NetSuitePageContext = resolveNetSuitePageContext(hostDocument),
  ) {
    const resolveAssessmentState = (): AdapterAssessmentState => {
      const currentContext = refreshPageContext(hostDocument, pageContext);
      return {
        capabilities: getNextCapabilities(currentContext),
        fields: currentContext.capabilities.recordFields,
        pageContext: currentContext,
        sublists: currentContext.capabilities.recordSublists,
      };
    };
    super(
      hostDocument,
      'next',
      getNextCapabilities(pageContext),
      requestedRoot,
      pageContext,
      {
        fields: pageContext.capabilities.recordFields,
        sublists: pageContext.capabilities.recordSublists,
      },
      resolveAssessmentState,
    );
  }
}

export class UnknownUiAdapter extends DocumentBackedNetSuiteUiAdapter {
  constructor(hostDocument: Document, requestedRoot: ParentNode = hostDocument) {
    const pageContext = resolveNetSuitePageContext(hostDocument);
    const resolveAssessmentState = (): AdapterAssessmentState => {
      const currentContext = refreshPageContext(hostDocument, pageContext);
      return {
        capabilities: getUnknownCapabilities(currentContext),
        fields: currentContext.capabilities.recordFields,
        pageContext: currentContext,
        sublists: currentContext.capabilities.recordSublists,
      };
    };
    super(
      hostDocument,
      'unknown',
      getUnknownCapabilities(pageContext),
      requestedRoot,
      pageContext,
      {
        fields: pageContext.capabilities.recordFields,
        sublists: pageContext.capabilities.recordSublists,
      },
      resolveAssessmentState,
    );
  }
}

function getHostDocument(root: ParentNode): Document {
  if ('nodeType' in root && root.nodeType === Node.DOCUMENT_NODE) return root as Document;
  return root.ownerDocument ?? document;
}

export function resolveNetSuiteUiAdapter(
  root: ParentNode = document,
  pageContext?: NetSuitePageContext,
): NetSuiteUiAdapter {
  const hostDocument = getHostDocument(root);
  const mode = pageContext?.shellMode ?? detectNetSuiteUiMode(hostDocument);
  if (mode === 'next') return new NextUiAdapter(hostDocument, root, pageContext);
  if (mode === 'redwood') return new RedwoodUiAdapter(hostDocument, root);
  if (mode === 'classic') return new ClassicUiAdapter(hostDocument, root);
  return new UnknownUiAdapter(hostDocument, root);
}
