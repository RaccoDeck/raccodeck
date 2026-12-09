import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { detectNetSuiteEnvironment, extractAccountId } from '../../core/netsuite/detector';
import { getOwnerDocument } from '../../core/dom/document';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { createShadowSurface, type ShadowSurface } from '../../core/ui-kit/shadow-surface';
import { OVERLAY_LAYER, OVERLAY_LANE } from '../../core/ui-kit/overlay-layer-manager';
import { ProductionGuardModal } from './ProductionGuardModal';

export interface ProductionGuardSettings {
  confirmOnDelete?: boolean;
  confirmOnSave?: boolean;
  [key: string]: unknown;
}

const BADGE_ID = 'nsp-prod-guard-badge';
const MODAL_CONTAINER_ID = 'nsp-prod-guard-modal-container';

let activeModalRoot: Root | null = null;
let activeModalSurface: ShadowSurface | null = null;
let isBypassing = false;

export function isProductionEnvironment(urlLike: string): boolean {
  try {
    const parsed = new URL(urlLike);
    return detectNetSuiteEnvironment(parsed.hostname) === 'production';
  } catch {
    return false;
  }
}

export function isCriticalActionButton(element: Element | null, settings: ProductionGuardSettings = {}): {
  isCritical: boolean;
  isDestructive: boolean;
  label: string;
} {
  if (!element) return { isCritical: false, isDestructive: false, label: '' };

  const target = (element.closest('button, input[type="button"], input[type="submit"], a.uir-button, td.uir-button-wrapper') || element) as HTMLElement;
  const id = target.id?.toLowerCase() || '';
  const val = ((target as HTMLInputElement).value || target.textContent || '').trim().toLowerCase();

  const confirmSave = settings.confirmOnSave !== false;
  const confirmDelete = settings.confirmOnDelete !== false;

  // Delete actions
  if (confirmDelete && (id.includes('delete') || val === 'delete' || val.includes('delete'))) {
    return { isCritical: true, isDestructive: true, label: (target as HTMLInputElement).value || target.textContent || 'Delete' };
  }

  // Save / Submit actions
  if (confirmSave) {
    if (
      id === 'submitter' ||
      id === 'secondarysubmitter' ||
      id.includes('submitter') ||
      val === 'save' ||
      val === 'save & edit' ||
      val === 'save & new' ||
      val === 'save & next' ||
      val === 'submit' ||
      target.matches('#tbl_submitter, #tbl_secondarysubmitter')
    ) {
      return { isCritical: true, isDestructive: false, label: (target as HTMLInputElement).value || target.textContent || 'Save' };
    }
  }

  return { isCritical: false, isDestructive: false, label: '' };
}

export function closeProductionGuardModal(): void {
  if (activeModalRoot) {
    activeModalRoot.unmount();
    activeModalRoot = null;
  }
  if (activeModalSurface) {
    activeModalSurface.destroy();
    activeModalSurface = null;
  }
}

export function showProductionGuardModal(options: {
  actionLabel: string;
  accountId?: string;
  doc: Document;
  isDestructive: boolean;
  recordTitle?: string;
  onConfirm: () => void;
}): void {
  closeProductionGuardModal();

  const surface = createShadowSurface({
    document: options.doc,
    owner: 'production-submission-guard',
    slot: 'modal',
    layer: OVERLAY_LAYER.modal,
    lane: OVERLAY_LANE.free,
    css: `
      :host {
        position: fixed;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
      }
    `,
    onRequestClose: closeProductionGuardModal,
  });
  surface.host.id = MODAL_CONTAINER_ID;
  activeModalSurface = surface;

  const root = createRoot(surface.root);
  activeModalRoot = root;

  flushSync(() => {
    root.render(
      React.createElement(ProductionGuardModal, {
        actionLabel: options.actionLabel,
        accountId: options.accountId,
        isDestructive: options.isDestructive,
        recordTitle: options.recordTitle,
        onConfirm: () => {
          closeProductionGuardModal();
          options.onConfirm();
        },
        onCancel: () => {
          closeProductionGuardModal();
        },
      }),
    );
  });
}

export function mountProductionGuardBadge(doc: Document, accountId?: string): void {
  if (doc.getElementById(BADGE_ID)) return;

  const titleElem = doc.querySelector('.uir-page-title, .pagetitle, #div__title') || doc.body;
  if (!titleElem) return;

  const badge = doc.createElement('div');
  badge.id = BADGE_ID;
  badge.setAttribute('data-nsp-injected', 'production-submission-guard');
  badge.style.cssText = `
    display: inline-flex;
    align-items: center;
    gap: 5px;
    margin-left: 8px;
    padding: 2px 8px;
    background: #fef2f2;
    border: 1px solid #fecaca;
    border-radius: 4px;
    font: 600 11px/1.2 "Oracle Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #991b1b;
    vertical-align: middle;
  `;

  const icon = createSvgIcon(doc, 'shield', { size: 12, title: 'Production Safeguard Active' });
  const text = doc.createElement('span');
  text.textContent = accountId ? `PROD GUARD (${accountId})` : 'PROD GUARD';

  badge.append(icon, text);

  // Place near title or actions
  const primarySubmit = doc.getElementById('submitter');
  if (primarySubmit && primarySubmit.parentElement) {
    primarySubmit.parentElement.appendChild(badge);
  } else {
    titleElem.prepend(badge);
  }
}

export function attachProductionSubmissionInterceptor(
  doc: Document,
  settings: ProductionGuardSettings = {},
  accountId?: string,
): () => void {
  const clickHandler = (e: MouseEvent) => {
    if (isBypassing) return;

    const target = e.target as Element | null;
    const { isCritical, isDestructive, label } = isCriticalActionButton(target, settings);
    if (!isCritical) return;

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const clickedElement = (target?.closest('button, input, a') || target) as HTMLElement | null;
    const recordTitle = (doc.querySelector('.uir-page-title .title, .title_records') || doc.querySelector('h1'))?.textContent?.trim();

    showProductionGuardModal({
      actionLabel: label,
      accountId,
      doc,
      isDestructive,
      recordTitle,
      onConfirm: () => {
        isBypassing = true;
        try {
          if (clickedElement) {
            clickedElement.click();
          }
        } finally {
          // Reset bypass after the event tick
          setTimeout(() => {
            isBypassing = false;
          }, 200);
        }
      },
    });
  };

  doc.addEventListener('click', clickHandler, true);

  return () => {
    doc.removeEventListener('click', clickHandler, true);
    doc.getElementById(BADGE_ID)?.remove();
    closeProductionGuardModal();
  };
}

let activeTeardown: (() => void) | undefined;

export function mountProductionSubmissionGuard(context: FeatureContext = { url: location.href }): void {
  if (!isProductionEnvironment(context.url)) return;

  const doc = context.uiAdapter?.contentDocument ?? document;
  const accountId = extractAccountId(new URL(context.url).hostname);

  activeTeardown?.();
  mountProductionGuardBadge(doc, accountId);
  activeTeardown = attachProductionSubmissionInterceptor(doc, context.settings as ProductionGuardSettings, accountId);

  context.scope?.add(() => {
    activeTeardown?.();
    activeTeardown = undefined;
  });
}

const entry: FeatureEntry = {
  onEnable: mountProductionSubmissionGuard,
  onPageLoad: mountProductionSubmissionGuard,
  onDisable() {
    activeTeardown?.();
    activeTeardown = undefined;
  },
};

export default entry;
