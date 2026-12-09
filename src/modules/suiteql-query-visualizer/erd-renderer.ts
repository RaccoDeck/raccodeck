import type { SuiteQlErdGraph, SuiteQlErdTableNode, SuiteQlErdRelationship } from './analyzer';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { t } from '../../ui/i18n';
import type { ResultProvenance } from '../../core/results/result-provenance';

/**
 * Renders a lightweight, Redwood-compliant SVG diagram representing
 * tables, foreign key joins and referenced columns from a SuiteQL query.
 */
export function renderSuiteQlErdSvg(doc: Document, graph: SuiteQlErdGraph): HTMLElement {
  const container = doc.createElement('div');
  container.className = 'nsp-suiteql-erd-container';
  const provenance: ResultProvenance = { source: 'query-text', state: 'estimated', asOf: 'not-observed',
    reason: 'Query text and column names are not schema validation.' };
  container.dataset.resultSource = provenance.source;
  container.dataset.resultState = provenance.state;
  container.style.cssText = `
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    background: var(--nsp-rds-surface-subtle, #f8fafc);
    border: 1px solid var(--nsp-rds-border-divider, #e2e8f0);
    border-radius: 6px;
    overflow-x: auto;
  `;

  const header = doc.createElement('div');
  header.style.cssText = `
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    font-weight: 600;
    color: var(--nsp-rds-text-primary, #0f172a);
  `;

  const titleWrap = doc.createElement('div');
  titleWrap.style.cssText = 'display: flex; align-items: center; gap: 6px;';
  titleWrap.append(
    createSvgIcon(doc, 'database', { size: 14 }),
    doc.createTextNode(`${t('suiteqlErdTitle', 'Query-derived joins diagram')} (${graph.nodes.length} ${t('suiteqlErdTables', 'tables')}, ${graph.relationships.length} ${t('suiteqlErdJoins', 'joins')})`),
  );

  header.append(titleWrap);
  container.append(header);
  const sourceNotice = doc.createElement('p');
  sourceNotice.textContent = t('suiteqlErdProvenance', 'Derived from query text; joins and key candidates are heuristics, not verified schema.');
  container.append(sourceNotice);

  if (graph.nodes.length === 0) {
    const emptyMsg = doc.createElement('div');
    emptyMsg.style.cssText = 'font-size: 11px; color: var(--nsp-rds-text-secondary, #64748b); font-style: italic;';
    emptyMsg.textContent = 'No tables or joins to diagram.';
    container.append(emptyMsg);
    return container;
  }

  // Layout parameters
  const nodeWidth = 180;
  const nodeGapX = 90;
  const nodeHeight = 120;
  const paddingX = 20;
  const paddingY = 20;

  const totalWidth = Math.max(380, paddingX * 2 + graph.nodes.length * nodeWidth + (graph.nodes.length - 1) * nodeGapX);
  const totalHeight = paddingY * 2 + nodeHeight + (graph.relationships.length > 0 ? 40 : 0);

  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', t('suiteqlErdTitle', 'Query-derived joins diagram'));
  svg.setAttribute('viewBox', `0 0 ${totalWidth} ${totalHeight}`);
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', `${totalHeight}px`);
  svg.style.cssText = 'overflow: visible; display: block; font-family: ui-monospace, SFMono-Regular, monospace;';

  // Defs for marker arrows
  const defs = doc.createElementNS('http://www.w3.org/2000/svg', 'defs');
  const marker = doc.createElementNS('http://www.w3.org/2000/svg', 'marker');
  marker.setAttribute('id', 'nsp-erd-arrow');
  marker.setAttribute('viewBox', '0 0 10 10');
  marker.setAttribute('refX', '8');
  marker.setAttribute('refY', '5');
  marker.setAttribute('markerWidth', '6');
  marker.setAttribute('markerHeight', '6');
  marker.setAttribute('orient', 'auto-start-reverse');

  const arrowPath = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
  arrowPath.setAttribute('d', 'M 0 1 L 10 5 L 0 9 z');
  arrowPath.setAttribute('fill', 'var(--nsp-rds-brand, #0066cc)');
  marker.append(arrowPath);
  defs.append(marker);
  svg.append(defs);

  // Position nodes
  const nodePositions = new Map<string, { x: number; y: number }>();
  graph.nodes.forEach((node, index) => {
    const x = paddingX + index * (nodeWidth + nodeGapX);
    const y = paddingY;
    nodePositions.set(node.name, { x, y });

    // Table Group
    const g = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('transform', `translate(${x}, ${y})`);

    // Card background
    const rect = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('width', `${nodeWidth}`);
    rect.setAttribute('height', `${nodeHeight}`);
    rect.setAttribute('rx', '6');
    rect.setAttribute('fill', 'var(--nsp-rds-surface-base, #ffffff)');
    rect.setAttribute('stroke', node.isFromRoot ? 'var(--nsp-rds-brand, #0066cc)' : 'var(--nsp-rds-border-enabled, #cbd5e1)');
    rect.setAttribute('stroke-width', node.isFromRoot ? '2' : '1');
    g.append(rect);

    // Header rect
    const headerRect = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
    headerRect.setAttribute('width', `${nodeWidth}`);
    headerRect.setAttribute('height', '28');
    headerRect.setAttribute('rx', '6');
    headerRect.setAttribute('fill', node.isFromRoot ? 'var(--nsp-rds-surface-info, #eff6ff)' : 'var(--nsp-rds-surface-subtle, #f1f5f9)');
    g.append(headerRect);

    // Header text
    const titleText = doc.createElementNS('http://www.w3.org/2000/svg', 'text');
    titleText.setAttribute('x', '10');
    titleText.setAttribute('y', '18');
    titleText.setAttribute('font-size', '11');
    titleText.setAttribute('font-weight', 'bold');
    titleText.setAttribute('fill', node.isFromRoot ? 'var(--nsp-rds-brand, #0066cc)' : 'var(--nsp-rds-text-primary, #0f172a)');
    const displayName = node.alias ? `${node.name} (${node.alias})` : node.name;
    titleText.textContent = displayName.length > 20 ? `${displayName.slice(0, 19)}…` : displayName;
    g.append(titleText);

    // Columns list inside card
    const colStartY = 44;
    const maxColsToShow = 4;
    const displayCols = node.columns.slice(0, maxColsToShow);

    if (displayCols.length === 0) {
      const emptyCol = doc.createElementNS('http://www.w3.org/2000/svg', 'text');
      emptyCol.setAttribute('x', '12');
      emptyCol.setAttribute('y', `${colStartY + 8}`);
      emptyCol.setAttribute('font-size', '10');
      emptyCol.setAttribute('fill', 'var(--nsp-rds-text-secondary, #94a3b8)');
      emptyCol.setAttribute('font-style', 'italic');
      emptyCol.textContent = '* (all fields)';
      g.append(emptyCol);
    } else {
      displayCols.forEach((col, cIdx) => {
        const itemY = colStartY + cIdx * 18;
        if (col.isKey) {
          const keyDot = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
          keyDot.setAttribute('cx', '16');
          keyDot.setAttribute('cy', `${itemY - 3}`);
          keyDot.setAttribute('r', '3');
          keyDot.setAttribute('fill', 'var(--nsp-rds-brand, #0066cc)');
          g.append(keyDot);
        } else {
          const regularDot = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
          regularDot.setAttribute('cx', '16');
          regularDot.setAttribute('cy', `${itemY - 3}`);
          regularDot.setAttribute('r', '2');
          regularDot.setAttribute('fill', 'var(--nsp-rds-text-secondary, #94a3b8)');
          g.append(regularDot);
        }

        const colText = doc.createElementNS('http://www.w3.org/2000/svg', 'text');
        colText.setAttribute('x', '24');
        colText.setAttribute('y', `${itemY}`);
        colText.setAttribute('font-size', '10');
        colText.setAttribute('fill', col.isKey ? 'var(--nsp-rds-brand, #0066cc)' : 'var(--nsp-rds-text-primary, #334155)');
        if (col.isKey) colText.setAttribute('font-weight', '600');
        colText.textContent = col.isKey ? `${col.name} [${t('suiteqlErdKeyCandidate', 'candidate')}]` : col.name;
        g.append(colText);
      });

      if (node.columns.length > maxColsToShow) {
        const moreText = doc.createElementNS('http://www.w3.org/2000/svg', 'text');
        moreText.setAttribute('x', '12');
        moreText.setAttribute('y', `${colStartY + maxColsToShow * 18}`);
        moreText.setAttribute('font-size', '9');
        moreText.setAttribute('fill', 'var(--nsp-rds-text-secondary, #64748b)');
        moreText.textContent = `+${node.columns.length - maxColsToShow} more columns`;
        g.append(moreText);
      }
    }

    svg.append(g);
  });

  // Render Relationships / Connecting paths
  graph.relationships.forEach((rel) => {
    const fromPos = nodePositions.get(rel.fromTable);
    const toPos = nodePositions.get(rel.toTable);
    if (!fromPos || !toPos) return;

    const startX = fromPos.x + nodeWidth;
    const startY = fromPos.y + nodeHeight / 2;
    const endX = toPos.x;
    const endY = toPos.y + nodeHeight / 2;

    const midX = (startX + endX) / 2;
    const midY = (startY + endY) / 2;

    const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', `M ${startX} ${startY} C ${midX} ${startY}, ${midX} ${endY}, ${endX} ${endY}`);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'var(--nsp-rds-brand, #0066cc)');
    path.setAttribute('stroke-width', '1.5');
    path.setAttribute('stroke-dasharray', rel.joinType.includes('OUTER') ? '4 2' : 'none');
    path.setAttribute('marker-end', 'url(#nsp-erd-arrow)');

    if (rel.onClause) {
      const title = doc.createElementNS('http://www.w3.org/2000/svg', 'title');
      title.textContent = `ON ${rel.onClause}`;
      path.append(title);
    }
    svg.append(path);

    // Join Type Badge Pill
    const pill = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
    pill.setAttribute('transform', `translate(${midX - 28}, ${midY - 10})`);

    const pillBg = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
    pillBg.setAttribute('width', '56');
    pillBg.setAttribute('height', '18');
    pillBg.setAttribute('rx', '4');
    pillBg.setAttribute('fill', 'var(--nsp-rds-surface-base, #ffffff)');
    pillBg.setAttribute('stroke', 'var(--nsp-rds-border-enabled, #cbd5e1)');
    pillBg.setAttribute('stroke-width', '1');
    pill.append(pillBg);

    const pillText = doc.createElementNS('http://www.w3.org/2000/svg', 'text');
    pillText.setAttribute('x', '28');
    pillText.setAttribute('y', '12');
    pillText.setAttribute('text-anchor', 'middle');
    pillText.setAttribute('font-size', '9');
    pillText.setAttribute('font-weight', '600');
    pillText.setAttribute('fill', 'var(--nsp-rds-brand, #0066cc)');
    pillText.textContent = rel.joinType.includes('LEFT') ? 'LEFT' : (rel.joinType.includes('INNER') ? 'INNER' : 'JOIN');
    pill.append(pillText);

    svg.append(pill);
  });

  container.append(svg);
  return container;
}
