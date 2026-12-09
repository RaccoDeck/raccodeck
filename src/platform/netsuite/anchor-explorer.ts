import {
  netSuiteAnchorRegistry,
  type NetSuiteAnchorId,
  type NetSuiteAnchorRegistry,
  type NetSuiteAnchorStatus,
} from './anchor-registry';
import type { NetSuitePageContext } from './page-context';

export interface NetSuiteAnchorElementSnapshot {
  readonly tag: string;
  readonly id?: string;
  readonly role?: string;
  readonly testId?: string;
  readonly automationId?: string;
  readonly classes: readonly string[];
}

export interface NetSuiteAnchorDiagnostic {
  readonly id: NetSuiteAnchorId;
  readonly status: NetSuiteAnchorStatus;
  readonly target: 'host' | 'content';
  readonly reason: string;
  readonly selector?: string;
  readonly variant?: string;
  readonly element?: NetSuiteAnchorElementSnapshot;
}

export interface NetSuiteAnchorExplorerSnapshot {
  readonly version: 1;
  readonly page: Readonly<{
    shellMode: NetSuitePageContext['shellMode'];
    contentKind: NetSuitePageContext['contentKind'];
    contentAvailability: NetSuitePageContext['contentAvailability'];
    lifecycle: NetSuitePageContext['lifecycle'];
    structure: NetSuitePageContext['structure'];
    pageType: NetSuitePageContext['route']['pageType'];
    routeVariant: NetSuitePageContext['route']['variant'];
    routeSource: NetSuitePageContext['route']['source'];
  }>;
  readonly anchors: readonly NetSuiteAnchorDiagnostic[];
}

function boundedAttribute(element: Element, name: string): string | undefined {
  const value = element.getAttribute(name)?.trim();
  return value ? value.slice(0, 120) : undefined;
}

function inspectElement(element: Element): NetSuiteAnchorElementSnapshot {
  return {
    tag: element.tagName.toLowerCase(),
    id: boundedAttribute(element, 'id'),
    role: boundedAttribute(element, 'role'),
    testId: boundedAttribute(element, 'data-testid'),
    automationId: boundedAttribute(element, 'data-automation-id'),
    classes: Array.from(element.classList).slice(0, 8).map((className) => className.slice(0, 80)),
  };
}

/** Produces a serializable, text-free snapshot and never changes the inspected DOM. */
export function inspectNetSuiteAnchors(
  context: NetSuitePageContext,
  registry: NetSuiteAnchorRegistry = netSuiteAnchorRegistry,
): NetSuiteAnchorExplorerSnapshot {
  const anchors = registry.definitions().map((definition): NetSuiteAnchorDiagnostic => {
    const resolution = registry.resolve(definition.id, context);
    return {
      id: definition.id,
      status: resolution.status,
      target: resolution.target,
      reason: resolution.reason,
      selector: resolution.selector,
      variant: resolution.variant,
      element: resolution.element ? inspectElement(resolution.element) : undefined,
    };
  });
  return {
    version: 1,
    page: {
      shellMode: context.shellMode,
      contentKind: context.contentKind,
      contentAvailability: context.contentAvailability,
      lifecycle: context.lifecycle,
      structure: context.structure,
      pageType: context.route.pageType,
      routeVariant: context.route.variant,
      routeSource: context.route.source,
    },
    anchors,
  };
}
