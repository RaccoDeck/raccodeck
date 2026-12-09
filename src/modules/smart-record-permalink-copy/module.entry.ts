import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { getRecordIdFromUrl, getNextRecordRoute } from '../../core/netsuite/record-context';
import { resolveNetSuitePageContext } from '../../platform/netsuite/page-context';
import { createNetSuitePlacementLease, type NetSuitePlacementLease } from '../../platform/netsuite/placement-lease';
import { createShadowSurface, type ShadowSurface } from '../../core/ui-kit/shadow-surface';
import { OVERLAY_LAYER } from '../../core/ui-kit/overlay-layer-manager';
import {
  formatMarkdown,
  formatRecordLabel,
  formatRichText,
  SMART_PERMALINK_SHADOW_CSS,
  SmartPermalinkMenu,
  type SmartPermalinkData,
} from './components/SmartPermalinkMenu';

export type { SmartPermalinkData };
export { formatMarkdown, formatRecordLabel, formatRichText };

export const VOLATILE_RECORD_QUERY_PARAMS = new Set([
  'whence',
  'e',
  'selectedtab',
  'cf',
  'siat',
  'siawhc',
  'sianv',
  'cmid',
  'scrollid',
  '_cl',
  '_c',
  'nlreqid',
  'refresh',
  '_ss',
  'session',
  'ts',
  't',
  'redirect',
  'origin',
]);

/**
 * Clean NetSuite record URL of superfluous or ephemeral parameters.
 */
export function cleanNetSuiteRecordUrl(rawUrl: string, baseUrl?: string): string {
  try {
    const base = baseUrl ? new URL(baseUrl) : undefined;
    const url = new URL(rawUrl, base);
    const toDelete: string[] = [];
    url.searchParams.forEach((_, key) => {
      if (VOLATILE_RECORD_QUERY_PARAMS.has(key.toLowerCase())) {
        toDelete.push(key);
      }
    });
    for (const key of toDelete) {
      url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return rawUrl;
  }
}

/**
 * Extract record permalink metadata from DOM and URL.
 */
export function extractRecordPermalinkData(
  targetDoc: Document = document,
  currentUrl: string = location.href,
  hostDoc: Document = targetDoc,
): SmartPermalinkData {
  const cleanUrl = cleanNetSuiteRecordUrl(currentUrl, targetDoc.location?.href ?? location.href);

  // 1. Internal ID
  let internalId = getRecordIdFromUrl(currentUrl);
  if (!internalId) {
    const idInput = targetDoc.querySelector<HTMLInputElement>('input[name="id"], input#id');
    if (idInput?.value && /^\d+$/.test(idInput.value)) {
      internalId = idInput.value;
    }
  }

  // 2. Record Type
  let recordType: string | undefined;
  const nextRecordType = (
    hostDoc.querySelector(
      '[data-automation-id="header-title-wrapper"] .ns-ui-toolkit-header__description > .ns-ui-toolkit-text:not([data-automation-id])',
    )?.textContent ?? ''
  ).trim();
  if (nextRecordType) {
    recordType = nextRecordType;
  }
  if (!recordType) {
    const recTypeElem = targetDoc.querySelector('.uir-record-type, .uir-page-title .record-type, span.title_records');
    if (recTypeElem?.textContent?.trim()) {
      recordType = recTypeElem.textContent.trim();
    }
  }
  if (!recordType) {
    try {
      const parsed = new URL(currentUrl, targetDoc.location?.href ?? location.href);
      const rectypeParam = parsed.searchParams.get('rectype');
      if (rectypeParam) {
        recordType = rectypeParam;
      } else {
        const nextRoute = getNextRecordRoute(parsed);
        if (nextRoute) {
          recordType = nextRoute.slug
            .split('-')
            .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
            .join(' ');
        }
      }
    } catch {
      // ignore
    }
  }
  if (!recordType) {
    const titleElem = targetDoc.querySelector('.uir-page-title .title, .title_records, h1.title, h1');
    const titleText = titleElem?.textContent?.trim() ?? '';
    const match = titleText.match(/^(Sales Order|Invoice|Purchase Order|Estimate|Opportunity|Customer|Vendor|Item|Employee|Cash Sale|Credit Memo|Custom Record)\b/i);
    if (match) {
      recordType = match[1];
    }
  }

  // 3. Document Number / Transaction ID
  let documentNumber: string | undefined;
  const tranIdElem = targetDoc.querySelector<HTMLInputElement | HTMLElement>(
    '#tranid_val, #tranid, input[name="tranid"]',
  ) ?? targetDoc.querySelector<HTMLElement>('.uir-record-id, .uir-page-title .name');
  if (tranIdElem) {
    const val = 'value' in tranIdElem && typeof (tranIdElem as HTMLInputElement).value === 'string'
      ? (tranIdElem as HTMLInputElement).value
      : tranIdElem.textContent;
    if (val?.trim()) documentNumber = val.trim().replace(/^#/, '');
  }
  if (!documentNumber) {
    const nextHeaderTitle = hostDoc.querySelector('[data-automation-id="ns-ui-header-title-text"]')?.textContent?.trim();
    if (nextHeaderTitle) documentNumber = nextHeaderTitle.replace(/^#/, '');
  }
  if (!documentNumber) {
    const titleText = (targetDoc.querySelector('.uir-page-title, h1')?.textContent ?? '').trim();
    const tranMatch = titleText.match(/#?([A-Z]{1,6}[-_]?[0-9]{1,15})/i);
    if (tranMatch) documentNumber = tranMatch[1].replace(/^#/, '');
  }

  // 4. Entity / Customer / Vendor Name
  let entityName: string | undefined;
  const entityElem = targetDoc.querySelector<HTMLInputElement | HTMLElement>(
    '#entity_display, #entity_val, #entity, [data-field-name="entity"]',
  );
  if (entityElem) {
    const val = 'value' in entityElem && typeof (entityElem as HTMLInputElement).value === 'string'
      ? (entityElem as HTMLInputElement).value
      : entityElem.textContent;
    if (val?.trim()) entityName = val.trim();
  }
  if (!entityName) {
    const contexts = hostDoc.querySelectorAll<HTMLElement>('[data-automation-id="contextual-info-with-label"]');
    for (let i = 0; i < contexts.length; i++) {
      const ctx = contexts[i];
      const label = ctx.querySelector('label')?.textContent?.trim().toLowerCase();
      if (label === 'customer' || label === 'vendor' || label === 'entity' || label === 'client') {
        const valElem = ctx.querySelector<HTMLElement>(
          'a, [data-automation-id$="-value"], .ns-ui-toolkit-link, .ns-ui-toolkit-text:not(label .ns-ui-toolkit-text)',
        );
        const val = valElem?.textContent?.trim();
        if (val && val.toLowerCase() !== label) {
          entityName = val;
          break;
        }
      }
    }
  }

  return {
    recordType,
    documentNumber,
    internalId,
    entityName,
    cleanUrl,
    rawUrl: currentUrl,
  };
}

/**
 * Copy formatted link to clipboard with rich text (HTML) and fallback support.
 */
export async function copyFormattedLink(
  format: 'markdown' | 'html' | 'url',
  data: SmartPermalinkData,
  rootDoc: Document = document,
): Promise<boolean> {
  const markdownText = formatMarkdown(data);
  const cleanUrl = data.cleanUrl;
  const htmlContent = formatRichText(data);

  try {
    const clipboard = rootDoc.defaultView?.navigator?.clipboard;
    if (clipboard) {
      if (format === 'html') {
        const ClipboardItemConstructor = (rootDoc.defaultView as unknown as { ClipboardItem?: typeof ClipboardItem })?.ClipboardItem ??
          (typeof ClipboardItem !== 'undefined' ? ClipboardItem : undefined);

        if (ClipboardItemConstructor && typeof clipboard.write === 'function') {
          const item = new ClipboardItemConstructor({
            'text/html': new Blob([htmlContent], { type: 'text/html' }),
            'text/plain': new Blob([markdownText], { type: 'text/plain' }),
          });
          await clipboard.write([item]);
          return true;
        } else if (typeof clipboard.writeText === 'function') {
          await clipboard.writeText(markdownText);
          return true;
        }
      } else if (format === 'markdown') {
        if (typeof clipboard.writeText === 'function') {
          await clipboard.writeText(markdownText);
          return true;
        }
      } else if (format === 'url') {
        if (typeof clipboard.writeText === 'function') {
          await clipboard.writeText(cleanUrl);
          return true;
        }
      }
    }
  } catch {
    // fallback
  }

  // Fallback using textarea / execCommand
  try {
    const textToCopy = format === 'url' ? cleanUrl : (format === 'html' ? htmlContent : markdownText);
    const textarea = rootDoc.createElement('textarea');
    textarea.value = textToCopy;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    rootDoc.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const success = rootDoc.execCommand('copy');
    textarea.remove();
    return success;
  } catch {
    return false;
  }
}

// Active session references
let activeLease: NetSuitePlacementLease | undefined;
let activeSurface: ShadowSurface | undefined;
let activeMenuRoot: Root | undefined;
let outsideClickListener: ((event: MouseEvent) => void) | undefined;

function closeActiveMenu(): void {
  if (outsideClickListener) {
    document.removeEventListener('click', outsideClickListener, true);
    outsideClickListener = undefined;
  }
  if (activeMenuRoot) {
    activeMenuRoot.unmount();
    activeMenuRoot = undefined;
  }
  if (activeSurface) {
    activeSurface.destroy();
    activeSurface = undefined;
  }
}

function openPermalinkMenu(
  button: HTMLElement,
  targetDoc: Document,
  hostDoc: Document,
  currentUrl: string,
): void {
  if (activeSurface) {
    closeActiveMenu();
    return;
  }

  const data = extractRecordPermalinkData(targetDoc, currentUrl, hostDoc);

  activeSurface = createShadowSurface({
    document: hostDoc,
    owner: 'smart-record-permalink-copy',
    slot: 'menu',
    layer: OVERLAY_LAYER.menu,
    css: SMART_PERMALINK_SHADOW_CSS,
    onRequestClose: closeActiveMenu,
  });

  const rect = button.getBoundingClientRect();
  const host = activeSurface.host;
  const viewportWidth = hostDoc.defaultView?.innerWidth ?? 1200;
  const menuWidth = 360;
  const top = rect.bottom + 4;
  const left = Math.max(8, Math.min(rect.left, viewportWidth - menuWidth - 8));

  host.style.position = 'fixed';
  host.style.top = `${top}px`;
  host.style.left = `${left}px`;

  const root = createRoot(activeSurface.root);
  activeMenuRoot = root;

  flushSync(() => {
    root.render(
      React.createElement(SmartPermalinkMenu, {
        data,
        onCopy: async (fmt) => {
          await copyFormattedLink(fmt, data, hostDoc);
        },
        onClose: closeActiveMenu,
      }),
    );
  });

  outsideClickListener = (event: MouseEvent) => {
    if (!activeSurface) return;
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    if (path.includes(button) || path.includes(activeSurface.host)) return;
    closeActiveMenu();
  };

  setTimeout(() => {
    if (outsideClickListener) {
      hostDoc.addEventListener('click', outsideClickListener, true);
    }
  }, 10);
}

function mountPlacement(context: FeatureContext): void {
  closeActiveMenu();
  if (activeLease) {
    activeLease.dispose();
    activeLease = undefined;
  }

  const targetDoc = context.uiAdapter?.contentDocument ?? document;
  const hostDoc = context.uiAdapter?.hostDocument ?? targetDoc;
  const currentUrl = context.url || location.href;

  activeLease = createNetSuitePlacementLease({
    anchorId: 'record.actions.primary',
    ownerId: 'smart-record-permalink-copy',
    placement: 'after',
    priority: 15,
    context: () => resolveNetSuitePageContext(targetDoc, { hostUrl: currentUrl }),
    createElement: (doc) => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'nsp-smart-permalink-btn';
      button.setAttribute('data-nsp-injected', 'smart-record-permalink-copy');
      button.setAttribute('data-testid', 'smart-permalink-trigger');
      button.setAttribute('aria-label', 'Copy smart record link');
      button.title = 'Copy smart record link (Markdown, Rich Text, URL)';

      button.style.display = 'inline-flex';
      button.style.alignItems = 'center';
      button.style.gap = '5px';
      button.style.padding = '4px 9px';
      button.style.margin = '0 4px';
      button.style.height = '28px';
      button.style.background = '#ffffff';
      button.style.border = '1px solid #d8e2e6';
      button.style.borderRadius = '4px';
      button.style.color = '#2f6678';
      button.style.fontSize = '12px';
      button.style.fontWeight = '600';
      button.style.cursor = 'pointer';
      button.style.verticalAlign = 'middle';
      button.style.fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

      const icon = createSvgIcon(doc, 'link', { size: 14 });
      const label = doc.createElement('span');
      label.textContent = 'Copy Link';
      const chevron = createSvgIcon(doc, 'chevron-down', { size: 12 });

      button.append(icon, label, chevron);

      button.addEventListener('mouseenter', () => {
        button.style.background = '#f0f5f7';
        button.style.borderColor = '#2f6678';
      });
      button.addEventListener('mouseleave', () => {
        button.style.background = '#ffffff';
        button.style.borderColor = '#d8e2e6';
      });

      button.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openPermalinkMenu(button, targetDoc, hostDoc, currentUrl);
      });

      return button;
    },
    signal: context.scope?.signal,
    onAvailability: (availability) => {
      if (availability === 'available') context.reportState?.('running');
      else if (availability === 'unsupported') context.reportState?.('not-applicable');
    },
  });

  context.scope?.add(() => {
    closeActiveMenu();
    if (activeLease) {
      activeLease.dispose();
      activeLease = undefined;
    }
  });
}

export const entry: FeatureEntry = {
  onEnable: mountPlacement,
  onPageLoad: mountPlacement,
  onDisable() {
    closeActiveMenu();
    if (activeLease) {
      activeLease.dispose();
      activeLease = undefined;
    }
  },
  async renderPanel(container: HTMLElement, context: FeatureContext, _helpers: FeaturePanelHelpers) {
    container.innerHTML = '';
    const ownerDoc = container.ownerDocument;
    const targetDoc = context.uiAdapter?.contentDocument ?? ownerDoc;
    const hostDoc = context.uiAdapter?.hostDocument ?? ownerDoc;
    const currentUrl = context.url || location.href;

    const data = extractRecordPermalinkData(targetDoc, currentUrl, hostDoc);

    const root = createRoot(container);
    context.scope?.add(() => {
      root.unmount();
    });

    flushSync(() => {
      root.render(
        React.createElement(SmartPermalinkMenu, {
          data,
          onCopy: async (fmt) => {
            await copyFormattedLink(fmt, data, hostDoc);
          },
          onClose: () => {
            _helpers.close?.();
          },
        }),
      );
    });
  },
};

export default entry;
