import type { FeatureEntry } from '../../core/feature-contract';
import { appendCopyButton } from '../../core/ui-kit/content';
import {
  collectCodeBlockCandidates,
  serializeCodeCandidatesToMarkdown,
  serializeCodeCandidatesToText,
  toSerializableCodeCandidate,
  type CodeBlockCandidate,
} from '../../core/netsuite/code-candidates';
import { openWorkbench } from '../../core/ui-kit/workbench';

let highlightedElement: HTMLElement | undefined;
let previousOutline = '';
let previousScrollMargin = '';

function clearHighlight(): void {
  if (!highlightedElement) return;
  highlightedElement.style.outline = previousOutline;
  highlightedElement.style.scrollMarginTop = previousScrollMargin;
  highlightedElement.removeAttribute('data-nsp-code-field-viewer-highlight');
  highlightedElement = undefined;
  previousOutline = '';
  previousScrollMargin = '';
}

function highlightCandidate(candidate: CodeBlockCandidate): void {
  clearHighlight();
  if (!candidate.element) return;
  highlightedElement = candidate.element;
  previousOutline = highlightedElement.style.outline;
  previousScrollMargin = highlightedElement.style.scrollMarginTop;
  highlightedElement.style.outline = '2px solid #2563eb';
  highlightedElement.style.scrollMarginTop = '72px';
  highlightedElement.setAttribute('data-nsp-code-field-viewer-highlight', '1');
  highlightedElement.scrollIntoView({ block: 'center', behavior: 'smooth' });
  (highlightedElement.ownerDocument.defaultView ?? window).setTimeout(clearHighlight, 2500);
}

function renderCandidate(parent: HTMLElement, candidate: CodeBlockCandidate): void {
  const ownerDocument = parent.ownerDocument;
  const card = ownerDocument.createElement('article');
  card.style.border = '1px solid #d8dee9';
  card.style.borderRadius = '6px';
  card.style.display = 'grid';
  card.style.gap = '6px';
  card.style.padding = '10px';

  const title = ownerDocument.createElement('strong');
  title.textContent = `${candidate.label} (${candidate.kind})`;
  const meta = ownerDocument.createElement('p');
  meta.className = 'muted';
  meta.textContent = `${candidate.source} | ${candidate.lineCount} line(s) | ${candidate.size} chars | ${candidate.path}`;

  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  appendCopyButton(toolbar, 'Copy formatted', () => candidate.formatted);
  appendCopyButton(toolbar, 'Copy original', () => candidate.text);
  const highlight = ownerDocument.createElement('button');
  highlight.type = 'button';
  highlight.textContent = 'Highlight on page';
  highlight.disabled = !candidate.element;
  highlight.addEventListener('click', () => highlightCandidate(candidate));
  toolbar.append(highlight);

  const pre = ownerDocument.createElement('pre');
  pre.style.maxHeight = '240px';
  pre.style.overflow = 'auto';
  pre.textContent = candidate.formatted.slice(0, 20_000);

  card.append(title, meta, toolbar, pre);
  parent.append(card);
}

export function renderCodeFieldViewerPanel(
  container: HTMLElement,
  contentDocument: Document = document,
): void {
  const candidates = collectCodeBlockCandidates(contentDocument);
  const ownerDocument = container.ownerDocument;
  const root = ownerDocument.createElement('div');
  root.dataset.nspCodeFieldViewer = '1';
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = `${candidates.length} visible code/response candidate(s) detected. Values are read-only and never written back to the page.`;

  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  appendCopyButton(
    toolbar,
    'Copy JSON',
    () => JSON.stringify(candidates.map(toSerializableCodeCandidate), null, 2),
    candidates.length === 0,
  );
  appendCopyButton(toolbar, 'Copy Markdown', () => serializeCodeCandidatesToMarkdown(candidates), candidates.length === 0);
  appendCopyButton(toolbar, 'Copy text', () => serializeCodeCandidatesToText(candidates), candidates.length === 0);

  const list = ownerDocument.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '8px';
  if (!candidates.length) {
    const empty = ownerDocument.createElement('p');
    empty.textContent = 'No visible JSON, XML, CSV/TSV, SQL, SuiteScript, FreeMarker, or code-like block was found.';
    list.append(empty);
  }
  for (const candidate of candidates.slice(0, 50)) renderCandidate(list, candidate);

  root.append(summary, toolbar, list);
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'code-field-viewer', context });
  },
  onDisable() {
    clearHighlight();
  },
  renderPanel(container, context) {
    renderCodeFieldViewerPanel(container, context.uiAdapter?.contentDocument ?? document);
  },
};

export default entry;
