import {
  OVERLAY_LANE,
  OVERLAY_LAYER,
} from '../../core/ui-kit/overlay-layer-manager';
import { createShadowSurface, type ShadowSurface } from '../../core/ui-kit/shadow-surface';
import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { ensureDocumentStyle } from '../../core/dom/styles';
import { serializeRowsToTsv } from '../../core/export/google-sheets-stream';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { inspectionPanelCss } from '../../core/ui-kit/inspection-panel-styles';
import { appendSnapshotExportToolbar } from '../../core/ui-kit/snapshot-export-toolbar';
import { createRedwoodBadge, createRedwoodButton, createRedwoodStatus, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { escapeFormulaSafeCsv, escapeMarkdown } from '../../core/utils/text';
import { t, subscribeToLocale } from '../../ui/i18n';
import { createSvgIcon } from '../../core/ui-kit/svg-icon';
import { openWorkbench } from '../../core/ui-kit/workbench';

export interface BomNode {
  available?: number;
  bomQuantity: number | null;
  calculatedQuantity: number | null;
  children: BomNode[];
  depth: number;
  description?: string;
  id: string;
  itemNumber: string;
  itemType: string;
  onHand?: number;
  unit?: string;
}

export interface BomTreeReport {
  generatedAt: string;
  maxDepth: number;
  rootItem: BomNode;
  totalComponentsCount: number;
  warnings: string[];
}

export interface RecursiveBomSettings {
  maxExplosionDepth?: number;
  showStockAvailability?: boolean;
  [key: string]: unknown;
}

const BUTTON_ID = 'nsp-bom-tree-launcher-btn';
const MODAL_ID = 'nsp-bom-tree-modal';
const STYLE_ID = 'nsp-bom-tree-style';
const activeOverlays = new WeakMap<Document, ShadowSurface>();

export function isItemPage(urlLike: string): boolean {
  try {
    const url = new URL(urlLike, location.href);
    if (url.protocol !== 'https:' || !isNetSuiteHostname(url.hostname)) return false;
    const path = url.pathname.toLowerCase();
    return (
      path.includes('/app/common/item/item.nl') ||
      path.includes('/app/accounting/inventory/assemblyitem.nl') ||
      path.includes('/app/accounting/inventory/lotnumberedassemblyitem.nl') ||
      path.includes('/app/accounting/inventory/serializedassemblyitem.nl')
    );
  } catch {
    return false;
  }
}

export function parseBomMembersFromDom(root: ParentNode = document): BomNode[] {
  const doc = getDocument(root);
  const rows = Array.from(doc.querySelectorAll<HTMLTableRowElement>('tr[id^="member_row_"], tr[id^="component_row_"], table#member_splits tr.uir-list-row-tr, table#component_splits tr.uir-list-row-tr'));
  const members: BomNode[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const itemCell = row.querySelector<HTMLElement>('td[data-label*="Item"], td.listcell:nth-child(2), a[href*="item.nl"]');
    const itemText = (itemCell?.textContent ?? '').trim();
    if (!itemText) continue;

    const qtyCell = row.querySelector<HTMLElement>('td[data-label*="Quantity"], td[data-label*="Qty"], td.listcell:nth-child(3), td.listcell:nth-child(4)');
    const qtyText = (qtyCell?.textContent ?? '').trim();
    const qtyVal = /^\d+(?:\.\d+)?$/.test(qtyText) ? Number(qtyText) : null;

    const descCell = row.querySelector<HTMLElement>('td[data-label*="Description"], td.listcell:nth-child(5)');
    const descText = (descCell?.textContent ?? '').trim();

    members.push({
      bomQuantity: qtyVal,
      calculatedQuantity: qtyVal,
      children: [],
      depth: 1,
      description: descText || undefined,
      id: `member-${i + 1}`,
      itemNumber: itemText,
      itemType: (row.querySelector('[data-label="Type"]')?.textContent ?? '').trim(),
    });
  }

  return members;
}

export function buildBomTreeReport(
  root: ParentNode = document,
  currentUrl = location.href,
  settings: RecursiveBomSettings = {},
): BomTreeReport {
  const doc = getDocument(root);
  const titleEl = doc.querySelector<HTMLElement>('#div__title, .uir-page-title, .uir-record-name, h1');
  const nativeTitle = titleEl?.cloneNode(true) as HTMLElement | undefined;
  nativeTitle?.querySelectorAll(`[data-nsp-injected], #${BUTTON_ID}`).forEach((element) => element.remove());
  const itemName = (nativeTitle?.textContent ?? '').trim().replace(/^Item\s*:\s*/i, '').slice(0, 100) || 'Assembly Item';

  const members = parseBomMembersFromDom(root);
  const rootNode: BomNode = {
    bomQuantity: 1,
    calculatedQuantity: 1,
    children: members,
    depth: 0,

    id: 'root-assembly',
    itemNumber: itemName,
    itemType: '',
  };

  const maxDepth = settings.maxExplosionDepth ?? 10;
  return {
    generatedAt: new Date().toISOString(),
    maxDepth,
    rootItem: rootNode,
    totalComponentsCount: members.length,
    warnings: ['Direct DOM components only; recursive explosion and stock availability are not established.', ...(members.length === 0 ? ['No direct BOM member lines found in active DOM.'] : [])],
  };
}

export function serializeBomTreeMarkdown(report: BomTreeReport): string {
  const lines = [
    `# Visible BOM Components: ${escapeMarkdown(report.rootItem.itemNumber)}`,
    '',
    `- Generated: ${report.generatedAt}`,
    `- Total Components: ${report.totalComponentsCount}`,
    ...report.warnings.map((warning) => `- Limitation: ${escapeMarkdown(warning)}`),
    '',
    '| Level | Item | Type | Qty / Parent | Total Required | On Hand | Available |',
    '| :--- | :--- | :--- | ---: | ---: | ---: | ---: |',
  ];

  const walk = (node: BomNode, indent = 0) => {
    const prefix = '· '.repeat(indent);
    lines.push(
      `| ${node.depth} | ${prefix}${escapeMarkdown(node.itemNumber)} | ${escapeMarkdown(node.itemType)} | ${node.bomQuantity ?? '-'} | ${node.calculatedQuantity ?? '-'} | ${node.onHand ?? '-'} | ${node.available ?? '-'} |`,
    );
    for (const child of node.children) {
      walk(child, indent + 1);
    }
  };

  walk(report.rootItem);
  return lines.join('\n');
}

export function serializeBomTreeCsv(report: BomTreeReport): string {
  const { headers, rows } = flattenBomTreeToRows(report);
  return [headers, ...rows].map((row) => row.map(escapeFormulaSafeCsv).join(',')).join('\n');
}

export function serializeBomTreeTsv(report: BomTreeReport): string {
  const { headers, rows } = flattenBomTreeToRows(report);
  return serializeRowsToTsv(headers, rows);
}

export function flattenBomTreeToRows(report: BomTreeReport): { headers: string[]; rows: string[][] } {
  const headers = ['Level', 'Item', 'Description', 'Type', 'QtyPerParent', 'TotalCalculatedQty', 'OnHand', 'Available'];
  const rows: string[][] = [];

  const walk = (node: BomNode) => {
    rows.push([
      String(node.depth),
      node.itemNumber ?? '',
      node.description ?? '',
      node.itemType ?? '',
      String(node.bomQuantity ?? ''),
      String(node.calculatedQuantity ?? ''),
      String(node.onHand ?? ''),
      String(node.available ?? ''),
    ]);
    for (const child of node.children) walk(child);
  };

  walk(report.rootItem);
  return { headers, rows };
}


const panelDisposers = new WeakMap<HTMLElement, () => void>();

function renderBomSurface(container: HTMLElement, report: BomTreeReport, context: FeatureContext, settings: RecursiveBomSettings = {}, helpers?: FeaturePanelHelpers): void {
  panelDisposers.get(container)?.();
  const doc = container.ownerDocument;
  const root = doc.createElement('section');
  root.className = 'nsp-rds-scope nsp-inspection-panel';
  const style = doc.createElement('style');
  style.textContent = inspectionPanelCss;
  const heading = doc.createElement('h3');
  const note = createRedwoodStatus(doc, '', 'warning');
  const content = doc.createElement('div');
  content.className = 'nsp-inspection-panel__detail';
  root.append(style, heading, note.element);
  container.replaceChildren(root);
  let invalidated = false;
  const session = createInspectionPanelSession(root, context, 'recursive-bom-tree', () => {
    invalidated = true;
    note.setText(t('snapshotExportStale', 'Page changed. Reopen this tool before exporting.'));
    root.querySelectorAll('button').forEach((button) => { button.disabled = true; });
  });
  panelDisposers.set(container, session.dispose);
  appendSnapshotExportToolbar(root, session.scope, session.isCurrent, [
    { key: 'snapshotCopyMarkdown', label: 'Copy Markdown', icon: 'file-diff', text: () => serializeBomTreeMarkdown(report) },
    { key: 'snapshotCopyCsv', label: 'Copy CSV', icon: 'file-csv', text: () => serializeBomTreeCsv(report) },
    { key: 'snapshotCopyJson', label: 'Copy JSON', icon: 'code', text: () => JSON.stringify(report, null, 2) },
  ], () => flattenBomTreeToRows(report), session.signal);
  root.append(content);
  const update = () => {
    if (invalidated || session.signal.aborted) return;
    heading.textContent = t('bomDirectHeading', 'BOM Hierarchy:') + ' ' + report.rootItem.itemNumber;
    note.setText(t('bomDirectLimit', 'Only direct components visible on this page are shown. Recursive explosion and stock availability are not established.'));
    content.replaceChildren();
    const walk = (node: BomNode) => {
      const row = doc.createElement('div');
      row.className = 'nsp-inspection-panel__toolbar';
      row.style.paddingInlineStart = Math.min(node.depth, 20) * 16 + 'px';
      const label = doc.createElement('strong');
      label.textContent = node.itemNumber;
      row.append(createSvgIcon(doc, node.children.length ? 'tree' : 'package', { size: 16 }), label);
      if (node.itemType) row.append(createRedwoodBadge(doc, node.itemType));
      row.append(createRedwoodBadge(doc, t('bomQuantityLabel', 'Qty:') + ' ' + (node.calculatedQuantity ?? t('snapshotUnknown', 'Unknown'))));
      if (settings.showStockAvailability !== false && node.available !== undefined) {
        row.append(createRedwoodBadge(doc, t('bomAvailableLabel', 'Available:') + ' ' + node.available));
      }
      content.append(row);
      node.children.forEach(walk);
    };
    walk(report.rootItem);
    helpers?.setStatus({ text: t('bomDirectLimit', 'Only direct components visible on this page are shown. Recursive explosion and stock availability are not established.'), tone: 'warning' });
  };
  session.scope.add(subscribeToLocale(update));
  update();
}

function ensureRecursiveBomTreeStyles(doc: Document): void {
  ensureDocumentStyle(doc, STYLE_ID, `
    #${BUTTON_ID} { display: inline-flex; align-items: center; gap: 6px; font: inherit; margin-inline-start: 8px; }
  `);
}

export function closeBomTreeModal(doc: Document = document): void {
  const modal = doc.getElementById(MODAL_ID);
  if (modal) panelDisposers.get(modal.shadowRoot?.querySelector<HTMLElement>('[data-nsp-bom-content]')!)?.();
  activeOverlays.get(doc)?.destroy();
  activeOverlays.delete(doc);
  modal?.remove();
}

export function renderBomTreeModal(doc: Document = document, report: BomTreeReport, settings: RecursiveBomSettings = {}, context: FeatureContext = { url: doc.location?.href ?? '' }): HTMLElement {
  closeBomTreeModal(doc);
  ensureRecursiveBomTreeStyles(doc);
  const overlay = createShadowSurface({ document: doc, css: inspectionPanelCss + ` .nsp-bom-modal { width: min(840px, calc(100vw - 32px)); max-height: calc(100vh - 144px); overflow: auto; padding: 16px; background: var(--nsp-rds-surface-base); } `, owner: 'recursive-bom-tree', slot: 'modal',
    layer: OVERLAY_LAYER.modal, lane: OVERLAY_LANE.free, onRequestClose: () => closeBomTreeModal(doc) });
  activeOverlays.set(doc, overlay);
  Object.assign(overlay.host.style, { top: 'min(112px, 18vh)', left: '50%', transform: 'translateX(-50%)' });
  const modal = doc.createElement('section');
  overlay.host.id = MODAL_ID;
  modal.className = 'nsp-rds-scope nsp-bom-modal';
  const close = createRedwoodButton(doc, { label: t('snapshotClose', 'Close'), icon: 'close', variant: 'ghost' });
  const unsubscribe = subscribeToLocale(() => setRedwoodButtonLabel(close, t('snapshotClose', 'Close')));
  const destroy = overlay.destroy;
  overlay.destroy = () => { unsubscribe(); destroy(); };
  close.addEventListener('click', () => closeBomTreeModal(doc));
  const content = doc.createElement('div');
  content.dataset.nspBomContent = '';
  modal.append(close, content);
  overlay.root.append(modal);
  renderBomSurface(content, report, context, settings);
  return modal;
}

export function mountBomTreeButton(root: ParentNode = document, settings: RecursiveBomSettings = {}, modalDocument?: Document, pageUrl?: string, context?: FeatureContext): void {
  const doc = getDocument(root);
  const overlayDoc = modalDocument ?? doc;
  if (doc.getElementById(BUTTON_ID)) return;
  const target = doc.querySelector<HTMLElement>('#div__title, .uir-page-title, .uir-record-name, h1');
  if (!target) return;
  ensureRecursiveBomTreeStyles(doc);
  const button = createRedwoodButton(doc, { id: BUTTON_ID, label: t('bomOpenVisible', 'Inspect visible BOM'), icon: 'tree' });
  button.dataset.nspInjected = 'recursive-bom-tree';
  button.addEventListener('click', () => {
    if (!button.isConnected) return;
    renderBomTreeModal(overlayDoc, buildBomTreeReport(doc, pageUrl ?? doc.location?.href ?? '', settings), settings, context);
  });
  target.append(button);
}

export function cleanupBomTree(root: ParentNode = document, modalDocument?: Document): void {
  const doc = getDocument(root);
  doc.getElementById(BUTTON_ID)?.remove();
  doc.getElementById(STYLE_ID)?.remove();
  closeBomTreeModal(modalDocument ?? doc);
  if (modalDocument && modalDocument !== doc) modalDocument.getElementById(STYLE_ID)?.remove();
}

export function renderRecursiveBomTreePanel(container: HTMLElement, context: FeatureContext, helpers: FeaturePanelHelpers): void {
  const target = resolveFeatureContentTarget(context, container.ownerDocument, (path) => /(?:assemblyitem|item)\.nl$/i.test(path));
  if (!isItemPage(target.expectedUrl)) {
    const message = t('bomOpenItem', 'Open an Item or Assembly record to inspect visible BOM components.');
    const empty = container.ownerDocument.createElement('p'); empty.textContent = message;
    container.replaceChildren(empty);
    helpers.setStatus({ text: message, tone: 'neutral' });
    return;
  }
  renderBomSurface(container, buildBomTreeReport(target.contentDocument, target.expectedUrl, context.settings), context, context.settings, helpers);
}

function mountForContext(context: FeatureContext): void {
  const target = resolveFeatureContentTarget(context, document, (path) => /(?:assemblyitem|item)\.nl$/i.test(path));
  const host = context.uiAdapter?.hostDocument ?? target.contentDocument;
  if (!isItemPage(target.expectedUrl)) return;
  mountBomTreeButton(target.contentDocument, context.settings, host, target.expectedUrl, context);
  context.scope?.add(() => cleanupBomTree(target.contentDocument, host));
}

const entry: FeatureEntry = {
  onAction(context) { openWorkbench({ initialFeatureId: 'recursive-bom-tree', context }); },
  renderPanel: renderRecursiveBomTreePanel,
  onEnable: mountForContext,
  onPageLoad: mountForContext,
  onDisable(context) { cleanupBomTree(context.uiAdapter?.contentDocument ?? document, context.uiAdapter?.hostDocument); },
};
export default entry;
