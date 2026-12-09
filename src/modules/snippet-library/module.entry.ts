import type { FeatureEntry } from '../../core/feature-contract';
import { builtInSnippets, filterSnippets, runSnippetFixtureTests, validateSnippetDefinition } from '../../core/snippets';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { createRedwoodField } from '../../core/ui-kit/redwood-primitives';
import { t } from '../../ui/i18n';

function renderSnippetList(list: HTMLElement, query: string): void {
  const root = list.ownerDocument;
  list.textContent = '';
  const snippets = filterSnippets(builtInSnippets, query);
  if (snippets.length === 0) {
    const empty = root.createElement('p');
    empty.className = 'muted';
    empty.dataset.testid = 'snippet-library-empty';
    empty.setAttribute('role', 'status');
    empty.setAttribute('aria-live', 'polite');
    empty.setAttribute('aria-atomic', 'true');
    empty.textContent = t('snippetLibraryNoMatches');
    list.append(empty);
    return;
  }
  for (const snippet of snippets) {
    const validation = validateSnippetDefinition(snippet);
    const tests = runSnippetFixtureTests(snippet);
    const row = root.createElement('article');
    row.style.borderBottom = '1px solid #e2e8f0';
    row.style.display = 'grid';
    row.style.gap = '6px';
    row.style.padding = '10px 0';
    const title = root.createElement('strong');
    title.textContent = snippet.title;
    const meta = root.createElement('span');
    meta.className = 'muted';
    meta.textContent = `${snippet.id} | ${snippet.riskLevel} | ${snippet.requiredApis.join(', ')} | ${validation.ok ? 'valid' : validation.errors.join('; ')} | tests ${tests.filter((test) => test.ok).length}/${tests.length}`;
    const pre = root.createElement('pre');
    pre.textContent = snippet.code;
    const copy = root.createElement('button');
    copy.type = 'button';
    copy.textContent = 'Copy snippet';
    copy.addEventListener('click', () => root.defaultView?.navigator.clipboard?.writeText(snippet.code).catch(() => undefined));
    row.append(title, meta, pre, copy);
    list.append(row);
  }
}

export function renderSnippetLibraryPanel(container: HTMLElement): void {
  const panelDocument = container.ownerDocument;
  const root = panelDocument.createElement('div');
  root.className = 'nsp-snippet-library-panel';
  const summary = panelDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = 'Declarative snippet catalog. Built-in snippets are read/export only; write/destructive snippets are rejected by validation.';
  const input = panelDocument.createElement('input');
  input.type = 'search';
  input.dataset.testid = 'snippet-library-filter';
  input.placeholder = t('snippetLibraryFilterPlaceholder');
  const field = createRedwoodField(panelDocument, { control: input, label: t('snippetLibraryFilterLabel') });
  const list = panelDocument.createElement('div');
  list.dataset.testid = 'snippet-library-list';
  input.addEventListener('input', () => renderSnippetList(list, input.value));
  root.append(summary, field.element, list);
  container.textContent = '';
  container.append(root);
  renderSnippetList(list, '');
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'snippet-library', context });
  },
  renderPanel(container) {
    renderSnippetLibraryPanel(container);
  },
};

export default entry;
