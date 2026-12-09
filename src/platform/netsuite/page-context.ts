import {
  detectNetSuiteBusinessRoute,
  type NetSuiteBusinessRoute,
  type NetSuitePageType,
} from '../../core/netsuite/detector';
import { detectNetSuiteUiMode, type NetSuiteUiMode } from '../../core/netsuite/ui-mode';
import {
  hasRecognizedNetSuiteFieldStructure,
  NETSUITE_SUBLIST_SELECTORS,
} from '../../core/netsuite/dom-fields';

export type NetSuiteContentKind =
  | 'classic-dom'
  | 'redwood-dom'
  | 'next-native'
  | 'embedded-classic'
  | 'mixed'
  | 'unknown';

export type NetSuiteContentAvailability = 'ready' | 'pending' | 'unavailable';
export type NetSuiteDocumentTarget = 'host' | 'content';
export type NetSuiteLifecycleKind = 'document' | 'spa' | 'spa-with-embedded-frame' | 'unknown';
export type NetSuiteStructureConfidence = 'recognized' | 'partial' | 'unknown';
export type NetSuiteCapabilityState = 'available' | 'partial' | 'pending' | 'unsupported' | 'unknown';
export type NetSuiteRouteSource = 'host-url' | 'content-url' | 'host-and-content' | 'unknown';

export interface NetSuiteCapabilityAssessment {
  readonly state: NetSuiteCapabilityState;
  readonly reason: string;
  readonly evidence: readonly string[];
}

export interface NetSuiteComponentPresence {
  readonly id: 'record-header' | 'record-fields' | 'record-sublists' | 'saved-search-form' | 'role-profile-dialog' | 'role-profile-trigger';
  readonly document: NetSuiteDocumentTarget;
  readonly evidence: string;
}

export interface NetSuiteTransportContext {
  readonly hostUrl: string;
  readonly contentUrl?: string;
  readonly relationship: 'same-document' | 'embedded-same-origin' | 'embedded-pending' | 'embedded-unavailable';
}

export interface NetSuiteResolvedBusinessRoute extends NetSuiteBusinessRoute {
  readonly source: NetSuiteRouteSource;
}

export interface NetSuitePageContext {
  readonly version: 1;
  readonly shellMode: NetSuiteUiMode;
  readonly contentKind: NetSuiteContentKind;
  readonly contentAvailability: NetSuiteContentAvailability;
  readonly lifecycle: NetSuiteLifecycleKind;
  readonly structure: NetSuiteStructureConfidence;
  readonly hostDocument: Document;
  /** The iframe document when one can be accessed, even if it is not populated yet. */
  readonly contentDocument?: Document;
  /** The document that owns business content; absent while an embedded document is not ready. */
  readonly targetDocument?: Document;
  readonly transport: NetSuiteTransportContext;
  readonly route: NetSuiteResolvedBusinessRoute;
  readonly components: readonly NetSuiteComponentPresence[];
  readonly capabilities: Readonly<{
    recordFields: NetSuiteCapabilityAssessment;
    recordSublists: NetSuiteCapabilityAssessment;
  }>;
  readonly evidence: readonly string[];
}

export interface ResolveNetSuitePageContextOptions {
  readonly hostUrl?: string;
  readonly contentUrl?: string;
}

function readDocumentUrl(doc: Document | undefined): string | undefined {
  if (!doc) return undefined;
  try {
    const href = doc.location?.href;
    return href && href !== 'about:blank' ? href : undefined;
  } catch {
    return undefined;
  }
}

function readFrameDocument(frame: HTMLIFrameElement | null): {
  availability: NetSuiteContentAvailability;
  document?: Document;
} {
  if (!frame) return { availability: 'unavailable' };
  try {
    const frameDocument = frame.contentDocument ?? undefined;
    if (!frameDocument) return { availability: 'unavailable' };
    let detectedMode: NetSuiteUiMode = 'unknown';
    try {
      detectedMode = detectNetSuiteUiMode(frameDocument);
    } catch {
      // A captured same-origin document can remain readable after NetSuite
      // protects its location. Keep the document and treat an inconclusive
      // mode probe as pending instead of reclassifying it as unavailable.
    }
    const populated = Boolean(
      frameDocument.body?.children.length
      || frameDocument.head?.children.length
      || frameDocument.documentElement?.getAttribute('data-nsp-fixture-ready') === '1'
      || detectedMode !== 'unknown',
    );
    return { availability: populated ? 'ready' : 'pending', document: frameDocument };
  } catch {
    return { availability: 'unavailable' };
  }
}

function readFrameUrl(
  frame: HTMLIFrameElement | null,
  contentDocument: Document | undefined,
  explicitContentUrl: string | undefined,
): string | undefined {
  if (explicitContentUrl) return explicitContentUrl;
  const documentUrl = readDocumentUrl(contentDocument);
  if (documentUrl) return documentUrl;
  try {
    const source = frame?.getAttribute('src') ?? frame?.src;
    return source && source !== 'about:blank' ? source : undefined;
  } catch {
    return undefined;
  }
}

function hasAny(root: ParentNode, selectors: string): boolean {
  try {
    return Boolean(root.querySelector(selectors));
  } catch {
    return false;
  }
}

function collectComponents(
  hostDocument: Document,
  businessDocument: Document | undefined,
  businessTarget: NetSuiteDocumentTarget,
): NetSuiteComponentPresence[] {
  const components: NetSuiteComponentPresence[] = [];
  const push = (id: NetSuiteComponentPresence['id'], document: NetSuiteDocumentTarget, evidence: string): void => {
    components.push({ id, document, evidence });
  };

  if (hasAny(hostDocument, '[data-automation-id="header-title-wrapper"], [data-testid="record-header"]')) {
    push('record-header', 'host', 'next-record-header');
  } else if (businessDocument && hasAny(businessDocument, '.uir-page-title, [data-widget="PageTitle"]')) {
    push('record-header', businessTarget, 'classic-or-redwood-page-title');
  }

  // Share collector signatures so recognized legacy structures do not disappear
  // merely because they are embedded inside a Next shell.
  if (businessDocument && hasRecognizedNetSuiteFieldStructure(businessDocument)) {
    push('record-fields', businessTarget, 'field-markers');
  }
  if (businessDocument && hasAny(businessDocument, NETSUITE_SUBLIST_SELECTORS.join(','))) {
    push('record-sublists', businessTarget, 'sublist-markers');
  }
  if (businessDocument && hasAny(businessDocument, 'form#search_form, form[name="search_form"]')) {
    push('saved-search-form', businessTarget, 'classic-saved-search-form');
  }
  if (hasAny(hostDocument, 'button[data-testid="omni-box-role-avatar-button"], button[telemetryid="role-avatar-button"]')) {
    push('role-profile-trigger', 'host', 'next-profile-trigger');
  } else if (hasAny(hostDocument, 'button[aria-label="Change Role"], #uif57')) {
    push('role-profile-trigger', 'host', 'redwood-profile-trigger');
  } else if (hasAny(hostDocument, '#ns-header-menu-userrole, #spn_cRR_d1, a.ns-header-user')) {
    push('role-profile-trigger', 'host', 'classic-profile-trigger');
  }
  if (hasAny(hostDocument, '[role="dialog"] [data-testid="role-account-switcher-item"]')) {
    push('role-profile-dialog', 'host', 'next-profile-dialog');
  } else if (hasAny(hostDocument, 'div[data-widget="Popover"][role="dialog"], #uif12983')) {
    push('role-profile-dialog', 'host', 'redwood-profile-dialog');
  } else if (hasAny(hostDocument, '#div__header_rolemenu, #spn_cRR_d1_menu')) {
    push('role-profile-dialog', 'host', 'classic-profile-dialog');
  }
  return components;
}

function assessRecordCapability(
  pageType: NetSuitePageType,
  availability: NetSuiteContentAvailability,
  component: NetSuiteComponentPresence | undefined,
  label: string,
): NetSuiteCapabilityAssessment {
  if (pageType !== 'record' && pageType !== 'unknown') {
    return { state: 'unsupported', reason: `${label} is only defined for recognized record routes.`, evidence: [] };
  }
  if (availability === 'pending') {
    return { state: 'pending', reason: 'The embedded business document has not populated yet.', evidence: [] };
  }
  if (availability === 'unavailable') {
    return { state: 'unsupported', reason: 'The business document is not accessible.', evidence: [] };
  }
  if (!component) {
    return { state: 'unknown', reason: `No supported ${label} structure was recognized.`, evidence: [] };
  }
  if (pageType === 'unknown') {
    return {
      state: 'partial',
      reason: `A supported ${label} structure was recognized, but the business route is unknown.`,
      evidence: [component.evidence],
    };
  }
  return { state: 'available', reason: `A supported ${label} structure was recognized.`, evidence: [component.evidence] };
}

function resolveBusinessRoute(hostUrl: string, contentUrl: string | undefined): NetSuiteResolvedBusinessRoute {
  const hostRoute = detectNetSuiteBusinessRoute(hostUrl);
  const contentRoute = contentUrl ? detectNetSuiteBusinessRoute(contentUrl) : undefined;
  if (contentRoute && contentRoute.pageType !== 'unknown') {
    const source: NetSuiteRouteSource = hostRoute.pageType === contentRoute.pageType
      ? 'host-and-content'
      : 'content-url';
    return { ...contentRoute, source };
  }
  if (hostRoute.pageType !== 'unknown') return { ...hostRoute, source: 'host-url' };
  return { ...hostRoute, source: 'unknown' };
}

function classifyContentKind(
  shellMode: NetSuiteUiMode,
  frame: HTMLIFrameElement | null,
  frameDocument: Document | undefined,
  availability: NetSuiteContentAvailability,
): NetSuiteContentKind {
  if (frame) {
    if (availability !== 'ready' || !frameDocument) return 'unknown';
    const frameMode = detectNetSuiteUiMode(frameDocument);
    if (frameMode === 'classic') return 'embedded-classic';
    if (frameMode === 'redwood' || frameMode === 'next') return 'mixed';
    return 'unknown';
  }
  if (shellMode === 'classic') return 'classic-dom';
  if (shellMode === 'redwood') return 'redwood-dom';
  if (shellMode === 'next') return 'next-native';
  return 'unknown';
}

export function resolveNetSuitePageContext(
  hostDocument: Document = document,
  options: ResolveNetSuitePageContextOptions = {},
): NetSuitePageContext {
  const hostUrl = options.hostUrl ?? readDocumentUrl(hostDocument) ?? '';
  const shellMode = detectNetSuiteUiMode(hostDocument, hostUrl);
  const frame = hostDocument.querySelector<HTMLIFrameElement>('iframe#classicIframe');
  const frameState = readFrameDocument(frame);
  const contentUrl = readFrameUrl(frame, frameState.document, options.contentUrl);
  const contentKind = classifyContentKind(shellMode, frame, frameState.document, frameState.availability);
  const contentAvailability: NetSuiteContentAvailability = frame ? frameState.availability : 'ready';
  const targetDocument = frame
    ? (frameState.availability === 'ready' ? frameState.document : undefined)
    : hostDocument;
  const components = collectComponents(hostDocument, targetDocument, frame ? 'content' : 'host');
  const route = resolveBusinessRoute(hostUrl, contentUrl);
  const recordFields = assessRecordCapability(
    route.pageType,
    contentAvailability,
    components.find((component) => component.id === 'record-fields'),
    'record field',
  );
  const recordSublists = assessRecordCapability(
    route.pageType,
    contentAvailability,
    components.find((component) => component.id === 'record-sublists'),
    'record sublist',
  );
  const evidence = [
    `shell:${shellMode}`,
    `content:${contentKind}`,
    `route:${route.pageType}/${route.variant}`,
  ];
  const structure: NetSuiteStructureConfidence = contentKind === 'unknown'
    ? (components.length ? 'partial' : 'unknown')
    : (components.length || route.pageType === 'home' ? 'recognized' : 'partial');

  return Object.freeze({
    version: 1 as const,
    shellMode,
    contentKind,
    contentAvailability,
    lifecycle: shellMode === 'next'
      ? (frame ? 'spa-with-embedded-frame' : 'spa')
      : (shellMode === 'unknown' ? 'unknown' : 'document'),
    structure,
    hostDocument,
    contentDocument: frameState.document,
    targetDocument,
    transport: Object.freeze({
      hostUrl,
      contentUrl,
      relationship: frame
        ? (frameState.availability === 'ready'
            ? 'embedded-same-origin'
            : frameState.availability === 'pending'
              ? 'embedded-pending'
              : 'embedded-unavailable')
        : 'same-document',
    }),
    route,
    components: Object.freeze(components),
    capabilities: Object.freeze({ recordFields, recordSublists }),
    evidence: Object.freeze(evidence),
  });
}

export function getNetSuitePageContextDocument(
  context: NetSuitePageContext,
  target: NetSuiteDocumentTarget,
): Document | undefined {
  if (target === 'host') return context.hostDocument;
  return context.targetDocument;
}
