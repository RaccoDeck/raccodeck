import {
  getNetSuitePageContextDocument,
  type NetSuiteContentKind,
  type NetSuiteDocumentTarget,
  type NetSuitePageContext,
} from './page-context';
import type { NetSuitePageType } from '../../core/netsuite/detector';
import type { NetSuiteUiMode } from '../../core/netsuite/ui-mode';
import { isNetSuiteFormInited } from '../../core/netsuite/ui-adapter';

export type NetSuiteAnchorId =
  | 'field.label'
  | 'page.content'
  | 'page.errors'
  | 'profile.dialog'
  | 'profile.trigger'
  | 'record.actions'
  | 'record.actions.primary'
  | 'record.actions.secondary'
  | 'record.breadcrumb'
  | 'record.sublists'
  | 'record.tabs'
  | 'record.title'
  | 'search.editor'
  | 'search.results'
  | (string & {});

export type NetSuiteAnchorStatus = 'available' | 'pending' | 'ambiguous' | 'unsupported' | 'timed-out' | 'aborted';

export interface NetSuiteAnchorVariant {
  readonly id: string;
  readonly selectors: readonly string[];
  /** Already discovered native anchor. A stale candidate never falls back to selectors. */
  readonly element?: Element;
  /** Overrides the family default when the visible component lives in another document. */
  readonly target?: NetSuiteDocumentTarget;
  readonly contentKinds?: readonly NetSuiteContentKind[];
  readonly shellModes?: readonly NetSuiteUiMode[];
  readonly accept?: (element: Element, context: NetSuitePageContext) => boolean;
}

export interface NetSuiteAnchorDefinition {
  readonly id: NetSuiteAnchorId;
  readonly target: NetSuiteDocumentTarget;
  readonly pageTypes?: readonly NetSuitePageType[];
  readonly variants: readonly NetSuiteAnchorVariant[];
  readonly description: string;
  /** Maintainer or team accountable for selector review; use "unassigned" until accepted. */
  readonly reviewOwner: string;
}

export interface NetSuiteAnchorResolution {
  readonly id: NetSuiteAnchorId;
  readonly status: NetSuiteAnchorStatus;
  readonly target: NetSuiteDocumentTarget;
  readonly reason: string;
  readonly element?: Element;
  readonly document?: Document;
  readonly selector?: string;
  readonly variant?: string;
}

export interface WaitForNetSuiteAnchorOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly variantId?: string;
}

type PageContextSource = NetSuitePageContext | (() => NetSuitePageContext);

function readContext(source: PageContextSource): NetSuitePageContext {
  return typeof source === 'function' ? source() : source;
}

function variantApplies(variant: NetSuiteAnchorVariant, context: NetSuitePageContext): boolean {
  if (variant.contentKinds && !variant.contentKinds.includes(context.contentKind)) return false;
  if (variant.shellModes && !variant.shellModes.includes(context.shellMode)) return false;
  return true;
}

export class NetSuiteAnchorRegistry {
  readonly #definitions = new Map<NetSuiteAnchorId, NetSuiteAnchorDefinition>();

  constructor(definitions: readonly NetSuiteAnchorDefinition[] = []) {
    for (const definition of definitions) this.register(definition);
  }

  register(definition: NetSuiteAnchorDefinition, options: { replace?: boolean } = {}): () => void {
    if (this.#definitions.has(definition.id) && !options.replace) {
      throw new Error(`Anchor ${definition.id} is already registered.`);
    }
    this.#definitions.set(definition.id, definition);
    return () => {
      if (this.#definitions.get(definition.id) === definition) this.#definitions.delete(definition.id);
    };
  }

  definitions(): readonly NetSuiteAnchorDefinition[] {
    return Array.from(this.#definitions.values());
  }

  resolve(id: NetSuiteAnchorId, context: NetSuitePageContext, variantId?: string): NetSuiteAnchorResolution {
    const definition = this.#definitions.get(id);
    if (!definition) {
      return { id, status: 'unsupported', target: 'host', reason: 'The anchor is not registered.' };
    }
    if (definition.pageTypes && !definition.pageTypes.includes(context.route.pageType)) {
      return {
        id,
        status: 'unsupported',
        target: definition.target,
        reason: `The anchor does not support the ${context.route.pageType} page family.`,
      };
    }

    const variants = definition.variants.filter((variant) => (!variantId || variant.id === variantId) && variantApplies(variant, context));
    if (variants.length === 0) {
      return {
        id,
        status: 'unsupported',
        target: definition.target,
        reason: variantId
          ? `Anchor variant "${variantId}" does not support ${context.shellMode}/${context.contentKind}.`
          : `No anchor variant supports ${context.shellMode}/${context.contentKind}.`,
      };
    }

    let pendingTarget: NetSuiteDocumentTarget | undefined;
    let accessibleTarget: { document: Document; target: NetSuiteDocumentTarget } | undefined;
    for (const variant of variants) {
      const target = variant.target ?? definition.target;
      const targetDocument = getNetSuitePageContextDocument(context, target);
      if (!targetDocument) {
        if (target === 'content' && context.contentAvailability === 'pending') pendingTarget = target;
        continue;
      }
      if ((id.startsWith('record.') || id === 'field.label' || id === 'search.editor') && !isNetSuiteFormInited(targetDocument)) {
        return {
          id,
          status: 'pending',
          target,
          document: targetDocument,
          reason: 'The native NetSuite form has not finished initializing (NS.form.isInited() is false).',
        };
      }
      accessibleTarget = { document: targetDocument, target };
      if (variant.element !== undefined) {
        const element = variant.element;
        if (element.ownerDocument !== targetDocument || !element.isConnected
          || !targetDocument.documentElement?.contains(element)
          || (variant.accept && !variant.accept(element, context))) {
          return { id, status: 'pending', target, document: targetDocument, variant: variant.id,
            reason: 'The explicit native anchor is no longer available in the target document.' };
        }
        return { id, status: 'available', target, document: targetDocument, element, variant: variant.id,
          reason: 'The explicit native anchor is available in the target document.' };
      }
      for (const selector of variant.selectors) {
        let candidates: Element[];
        try {
          candidates = Array.from(targetDocument.querySelectorAll(selector));
        } catch {
          continue;
        }
        const accepted = candidates.filter((candidate) => !variant.accept || variant.accept(candidate, context));
        if (accepted.length > 1) {
          return { id, status: 'ambiguous', target, document: targetDocument, selector, variant: variant.id,
            reason: 'Multiple elements match this anchor. A more specific resolver is required.' };
        }
        const element = accepted[0];
        if (element) {
          return {
            id,
            status: 'available',
            target,
            document: targetDocument,
            element,
            reason: 'A supported anchor variant is available.',
            selector,
            variant: variant.id,
          };
        }
      }
    }

    if (!accessibleTarget && !pendingTarget) {
      return {
        id,
        status: 'unsupported',
        target: definition.target,
        reason: 'None of the variant target documents is accessible.',
      };
    }

    return {
      id,
      status: 'pending',
      target: accessibleTarget?.target ?? pendingTarget ?? definition.target,
      document: accessibleTarget?.document,
      reason: pendingTarget && !accessibleTarget
        ? 'The target content document has not populated yet.'
        : 'The page is supported, but its anchor is not present yet.',
    };
  }

  async waitFor(
    id: NetSuiteAnchorId,
    contextSource: PageContextSource,
    options: WaitForNetSuiteAnchorOptions = {},
  ): Promise<NetSuiteAnchorResolution> {
    const initial = this.resolve(id, readContext(contextSource), options.variantId);
    if (initial.status !== 'pending') return initial;
    if (options.signal?.aborted) return { ...initial, status: 'aborted', reason: 'Anchor wait was aborted.' };

    const timeoutMs = Math.max(0, options.timeoutMs ?? 5_000);
    return new Promise((resolve) => {
      let settled = false;
      let observers: MutationObserver[] = [];
      let cleanupListeners: Array<() => void> = [];
      let timeout: ReturnType<typeof setTimeout> | undefined;
      let lastResolution = initial;

      const cleanup = (): void => {
        for (const observer of observers) observer.disconnect();
        observers = [];
        for (const unlisten of cleanupListeners) unlisten();
        cleanupListeners = [];
        if (timeout !== undefined) clearTimeout(timeout);
        options.signal?.removeEventListener('abort', onAbort);
        readContext(contextSource).hostDocument.removeEventListener('load', onChange, true);
      };
      const finish = (resolution: NetSuiteAnchorResolution): void => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(resolution);
      };
      const observeCurrentDocuments = (): void => {
        for (const observer of observers) observer.disconnect();
        observers = [];
        for (const unlisten of cleanupListeners) unlisten();
        cleanupListeners = [];
        const context = readContext(contextSource);
        const documents = new Set<Document>([context.hostDocument]);
        if (context.contentDocument) documents.add(context.contentDocument);
        for (const observedDocument of documents) {
          const root = observedDocument.documentElement;
          if (root) {
            const observer = new MutationObserver(onChange);
            observer.observe(root, { childList: true, subtree: true });
            observers.push(observer);
          }

          const win = (observedDocument.defaultView ?? (typeof window !== 'undefined' ? window : undefined)) as any;
          if (win?.NS?.event?.type?.FORM_INITED && typeof win.NS.event.once === 'function') {
            win.NS.event.once(win.NS.event.type.FORM_INITED, onChange);
            if (typeof win.NS.event.off === 'function') {
              cleanupListeners.push(() => {
                try {
                  win.NS.event.off(win.NS.event.type.FORM_INITED, onChange);
                } catch {
                  // ignore
                }
              });
            }
          }
        }
      };
      const check = (): void => {
        lastResolution = this.resolve(id, readContext(contextSource), options.variantId);
        if (lastResolution.status !== 'pending') {
          finish(lastResolution);
          return;
        }
        observeCurrentDocuments();
      };
      function onChange(): void {
        check();
      }
      function onAbort(): void {
        finish({ ...lastResolution, status: 'aborted', reason: 'Anchor wait was aborted.' });
      }

      const hostDocument = readContext(contextSource).hostDocument;
      hostDocument.addEventListener('load', onChange, true);
      options.signal?.addEventListener('abort', onAbort, { once: true });
      observeCurrentDocuments();
      timeout = setTimeout(() => {
        finish({ ...lastResolution, status: 'timed-out', reason: `Anchor was not available within ${timeoutMs} ms.` });
      }, timeoutMs);
      check();
    });
  }
}

const DEFAULT_ANCHORS: readonly NetSuiteAnchorDefinition[] = Object.freeze([
  {
    id: 'page.content',
    description: 'Primary business-content surface for page-level enhancements.',
    reviewOwner: 'unassigned',
    target: 'content',
    variants: [
      { id: 'classic-main', selectors: ['#div__body', 'main', 'body'], contentKinds: ['classic-dom', 'redwood-dom', 'embedded-classic', 'mixed'] },
      { id: 'next-main', selectors: ['main[data-ns-next-ui]', '[data-ns-next-ui] main', '[data-widget="ApplicationShell"] main', 'oj-sp-smart-page', '.oj-web-applayout-page', 'main'], contentKinds: ['next-native'] },
    ],
  },
  {
    id: 'record.title',
    description: 'Visible record title area, including a Next shell title above embedded Classic content.',
    reviewOwner: 'unassigned',
    target: 'content',
    pageTypes: ['record'],
    variants: [
      {
        id: 'next-title',
        selectors: [
          '[data-automation-id="header-title-wrapper"]',
          '[data-automation-id="page-title"]',
          '[data-testid="record-header"]',
          'h1[data-automation-id*="title"]',
          '[data-automation-id="record-title"]',
        ],
        shellModes: ['next'],
        target: 'host',
      },
      { id: 'classic-title', selectors: ['.uir-page-title', '[data-widget="PageTitle"]'], contentKinds: ['classic-dom', 'redwood-dom', 'embedded-classic', 'mixed'] },
    ],
  },
  {
    id: 'record.actions',
    description: 'Native record action area suitable for compact, non-destructive controls.',
    reviewOwner: 'unassigned',
    target: 'content',
    pageTypes: ['record'],
    variants: [
      {
        id: 'next-actions',
        selectors: [
          '[data-automation-id="header-actions"]',
          'oj-toolbar[data-automation-id="header-actions"]',
          '[data-automation-id="record-header-actions"]',
          '[data-testid="record-actions"]',
        ],
        shellModes: ['next'],
        target: 'host',
      },
      { id: 'classic-actions', selectors: ['button.uir-button[data-button-type]', '.uir-buttons', '.uir-header-buttons', '.uir-control-bar', '.uir-button-bar'], contentKinds: ['classic-dom', 'redwood-dom', 'embedded-classic', 'mixed'] },
    ],
  },
  {
    id: 'record.actions.primary',
    description: 'Native primary record action button (e.g. Save / Submitter).',
    reviewOwner: 'unassigned',
    target: 'content',
    pageTypes: ['record'],
    variants: [
      {
        id: 'next-primary-action',
        selectors: [
          '[data-automation-id="header-actions"] button[data-automation-id*="save"]',
          '[data-automation-id="header-actions"] button.oj-button-primary',
          '[data-automation-id="header-actions"] oj-button[data-automation-id*="save"]',
          '[data-automation-id="header-actions"] button',
        ],
        shellModes: ['next'],
        target: 'host',
      },
      {
        id: 'redwood-primary-action',
        selectors: [
          'button.uir-button[data-button-type="primary"]',
          'button.uir-button[data-button-type="tertiary"]',
        ],
        contentKinds: ['redwood-dom', 'mixed'],
      },
      {
        id: 'classic-primary-action',
        selectors: [
          '#submitter',
          '#tbl_submitter',
          '#btn_multibutton_submitter',
          'td.uir-button-wrapper #submitter',
          'td.uir-multi-button-wrapper',
        ],
        contentKinds: ['classic-dom', 'redwood-dom', 'embedded-classic', 'mixed'],
      },
    ],
  },
  {
    id: 'record.actions.secondary',
    description: 'Native secondary record action buttons (e.g. bottom bar / Secondary Submitter).',
    reviewOwner: 'unassigned',
    target: 'content',
    pageTypes: ['record'],
    variants: [
      {
        id: 'next-secondary-action',
        selectors: [
          '[data-automation-id="footer-actions"]',
          '[data-automation-id="page-footer-actions"]',
          'footer.oj-footer [data-automation-id*="action"]',
          '[data-testid="record-footer-actions"]',
        ],
        shellModes: ['next'],
        target: 'host',
      },
      {
        id: 'classic-secondary-action',
        selectors: [
          '#secondarysubmitter',
          '#tbl_secondarysubmitter',
          'td.uir-buttons-bottom',
        ],
        contentKinds: ['classic-dom', 'redwood-dom', 'embedded-classic', 'mixed'],
      },
    ],
  },
  {
    id: 'record.breadcrumb',
    description: 'Record breadcrumb and navigation trail.',
    reviewOwner: 'unassigned',
    target: 'content',
    pageTypes: ['record'],
    variants: [
      {
        id: 'next-breadcrumb',
        selectors: [
          '[data-automation-id="header-breadcrumbs"]',
          'nav[aria-label="Breadcrumb"]',
          'oj-sp-in-app-navigation',
          '[data-automation-id="breadcrumb-trail"]',
        ],
        shellModes: ['next'],
        target: 'host',
      },
      {
        id: 'classic-breadcrumb',
        selectors: [
          '.uir-page-title-firstline',
          '.uir-breadcrumbs',
          '#main_form h1',
        ],
        contentKinds: ['classic-dom', 'redwood-dom', 'embedded-classic', 'mixed'],
      },
    ],
  },
  {
    id: 'page.errors',
    description: 'NetSuite system error banners and alert messages.',
    reviewOwner: 'unassigned',
    target: 'content',
    variants: [
      {
        id: 'next-error',
        selectors: [
          '[data-automation-id="banner-error"]',
          'oj-message[severity="error"]',
          'oj-messages[severity="error"]',
          '[data-automation-id="message-banner-error"]',
        ],
        shellModes: ['next'],
        target: 'host',
      },
      {
        id: 'classic-error',
        selectors: [
          '.uir-message.error',
          '.uir-alert-box.error',
          'div[data-nsps-type="alert"]',
          '.uir-alert-box',
        ],
        contentKinds: ['classic-dom', 'redwood-dom', 'embedded-classic', 'mixed', 'next-native'],
      },
    ],
  },
  {
    id: 'search.editor',
    description: 'Saved-search editor form hosted by the business-content document.',
    reviewOwner: 'unassigned',
    target: 'content',
    pageTypes: ['saved-search'],
    variants: [
      {
        id: 'next-search-form',
        selectors: [
          '[data-automation-id="search-editor"]',
          '[data-testid="search-editor-form"]',
          'oj-form-layout[data-automation-id*="search"]',
        ],
        shellModes: ['next'],
        contentKinds: ['next-native', 'mixed'],
      },
      { id: 'classic-search-form', selectors: ['form#search_form', 'form[name="search_form"]'], contentKinds: ['classic-dom', 'redwood-dom', 'embedded-classic', 'mixed'] },
    ],
  },
  {
    id: 'profile.trigger',
    description: 'Profile, user menu, and role-switcher trigger across Next, Redwood, and Classic shells.',
    reviewOwner: 'unassigned',
    target: 'host',
    variants: [
      {
        id: 'next-profile-trigger',
        selectors: ['button[data-testid="omni-box-role-avatar-button"]', 'button[telemetryid="role-avatar-button"]'],
        shellModes: ['next'],
      },
      {
        id: 'redwood-profile-trigger',
        selectors: [
          'button[aria-label="Change Role"]',
          '[data-widget="NetsuiteSystemHeader"] button[aria-label="Change Role"]',
          '#div__header button[aria-label="Change Role"]',
          '#uif57',
        ],
        shellModes: ['redwood'],
      },
      {
        id: 'classic-profile-trigger',
        selectors: [
          '#ns-header-menu-userrole',
          '#spn_cRR_d1',
          'a.ns-header-user',
          '#ns-header-menu-userrole-item-0',
        ],
        shellModes: ['classic'],
      },
    ],
  },
  {
    id: 'profile.dialog',
    description: 'Asynchronously rendered role and account switcher dialog or popover across shells.',
    reviewOwner: 'unassigned',
    target: 'host',
    variants: [
      {
        id: 'next-profile-dialog',
        selectors: ['[role="dialog"]'],
        shellModes: ['next'],
        accept: (element) => Boolean(
          element.querySelector('[data-testid="role-account-switcher-item"]')
          && element.querySelector('[aria-label="Roles and accounts selector"]'),
        ),
      },
      {
        id: 'redwood-profile-dialog',
        selectors: [
          'div[data-widget="Popover"][role="dialog"]',
          '[role="dialog"]:has(a[href*="changerole.nl"])',
          '#uif12983',
        ],
        shellModes: ['redwood'],
      },
      {
        id: 'classic-profile-dialog',
        selectors: [
          '#div__header_rolemenu',
          '#spn_cRR_d1_menu',
          '#ns-header-menu-userrole-menu',
        ],
        shellModes: ['classic'],
      },
    ],
  },
  {
    id: 'record.sublists',
    description: 'Native record sublist surfaces including header rows, action toolbars, and table containers.',
    reviewOwner: 'unassigned',
    target: 'content',
    pageTypes: ['record'],
    variants: [
      { id: 'next-header', selectors: ['th.oj-table-column-header-cell', 'thead.oj-table-header', 'tr.oj-table-header-row'], shellModes: ['next'], contentKinds: ['next-native', 'mixed'] },
      { id: 'next-actions', selectors: ['[data-automation-id*="sublist-toolbar"]', 'oj-toolbar[data-automation-id*="sublist"]', '[data-automation-id*="sublist-actions"]'], shellModes: ['next'], contentKinds: ['next-native', 'mixed'] },
      { id: 'next-container', selectors: ['oj-table', '[data-automation-id*="sublist"]', '[data-testid*="sublist"]', '.oj-table-container', '.oj-table-element', 'table.oj-table-element'], shellModes: ['next'], contentKinds: ['next-native', 'mixed'] },
      { id: 'header', selectors: ['tr.uir-machine-headerrow', '.uir-machine-headerrow'], contentKinds: ['classic-dom', 'redwood-dom', 'embedded-classic', 'mixed'] },
      { id: 'actions', selectors: ['.uir-machine-button-row'], contentKinds: ['classic-dom', 'redwood-dom', 'embedded-classic', 'mixed'] },
      { id: 'container', selectors: ['.uir-machine-table-container'], contentKinds: ['classic-dom', 'redwood-dom', 'embedded-classic', 'mixed'] },
    ],
  },
  {
    id: 'record.tabs',
    description: 'Native record tab and subtab navigation bars.',
    reviewOwner: 'unassigned',
    target: 'content',
    pageTypes: ['record'],
    variants: [
      { id: 'next-tabs', selectors: ['oj-tab-bar', '[data-automation-id="tab-bar"]', '[data-automation-id="subtab-bar"]', '.oj-tabbar-item', '[role="tablist"]', 'oj-navigation-list'], shellModes: ['next'], contentKinds: ['next-native', 'mixed'] },
      { id: 'tabs', selectors: ['.uir-tab-list', '.formtabtext'], contentKinds: ['classic-dom', 'redwood-dom', 'embedded-classic', 'mixed'] },
      { id: 'subtabs', selectors: ['.formsubtabtext'], contentKinds: ['classic-dom', 'redwood-dom', 'embedded-classic', 'mixed'] },
    ],
  },
  {
    id: 'field.label',
    description: 'Field label surface for badge, indicator, or quick-copy controls.',
    reviewOwner: 'unassigned',
    target: 'content',
    variants: [
      {
        id: 'next-field-label',
        selectors: [
          'oj-label',
          'label.oj-label',
          '[data-automation-id*="field-label"]',
          '[data-automation-id*="field_label"]',
          '.oj-label-n-optional',
          '.oj-label-n-required',
          'oj-form-layout label',
          '[data-testid*="field-label"]',
        ],
        shellModes: ['next'],
        contentKinds: ['next-native', 'mixed'],
      },
      {
        id: 'field-label',
        selectors: [
          '.uir-label > span',
          '[data-field-name]',
          '[data-nsps-type="field_label"] a',
          '[data-nsps-type="label"] a',
          '[id$="_fs_lbl"]',
          '.uir-label',
        ],
        contentKinds: ['classic-dom', 'redwood-dom', 'embedded-classic', 'mixed'],
      },
    ],
  },
  {
    id: 'search.results',
    description: 'Saved search results toolbar and action surface.',
    reviewOwner: 'unassigned',
    target: 'content',
    pageTypes: ['saved-search'],
    variants: [
      {
        id: 'next-results-toolbar',
        selectors: [
          '[data-automation-id="search-results-toolbar"]',
          'oj-toolbar[data-automation-id*="search"]',
          '[data-automation-id="search-results"] oj-toolbar',
        ],
        shellModes: ['next'],
        contentKinds: ['next-native', 'mixed'],
      },
      {
        id: 'next-results-table',
        selectors: [
          'oj-table[data-automation-id*="search"]',
          '[data-automation-id="search-results-table"]',
          '[data-testid="search-results-table"]',
        ],
        shellModes: ['next'],
        contentKinds: ['next-native', 'mixed'],
      },
      {
        id: 'filters',
        selectors: [
          '.uir-filters-body',
          'form#searchfilters',
          'form#filterform',
        ],
        contentKinds: ['classic-dom', 'redwood-dom', 'embedded-classic', 'mixed'],
      },
      {
        id: 'toolbar',
        selectors: [
          '.uir-button-bar',
          '.uir-list-control-bar',
          '.uir-results-buttons',
          '.uir-control-bar',
          '.uir-buttons',
        ],
        contentKinds: ['classic-dom', 'redwood-dom', 'embedded-classic', 'mixed'],
      },
    ],
  },
]);

export function createDefaultNetSuiteAnchorRegistry(): NetSuiteAnchorRegistry {
  return new NetSuiteAnchorRegistry(DEFAULT_ANCHORS);
}

export const netSuiteAnchorRegistry = createDefaultNetSuiteAnchorRegistry();
