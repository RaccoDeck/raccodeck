import type { FeatureEntry } from '../../core/feature-contract';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';

export interface QuickSearchAction {
  description: string;
  id: string;
  label: string;
  url: string;
}

function originFromUrl(urlLike: string): string {
  try {
    return new URL(urlLike).origin;
  } catch {
    return location.origin;
  }
}

export function buildQuickSearchActions(urlLike: string, query: string): QuickSearchAction[] {
  const origin = originFromUrl(urlLike);
  const trimmedQuery = query.trim();
  const encoded = encodeURIComponent(trimmedQuery);
  const suffix = encoded ? `?searchString=${encoded}` : '';
  const actions: QuickSearchAction[] = [
    {
      description: 'NetSuite global keyword search results.',
      id: 'global-search',
      label: 'Global Search',
      url: `${origin}/app/common/search/ubersearchresults.nl${suffix}`,
    },
    {
      description: 'Saved searches list.',
      id: 'saved-searches',
      label: 'Saved Searches',
      url: `${origin}/app/common/search/savedsearchlist.nl`,
    },
    {
      description: t('quickSearchNewSavedSearchDescription', 'Open NetSuite’s native new Saved Search page. No search is created until you complete the native form.'),
      id: 'new-saved-search',
      label: t('quickSearchNewSavedSearchLabel', 'New Saved Search'),
      url: `${origin}/app/common/search/search.nl`,
    },
    {
      description: 'NetSuite Help Center and SuiteAnswers entry point.',
      id: 'help-center',
      label: 'Help Center / SuiteAnswers',
      url: `${origin}/app/help/helpcenter.nl`,
    },
    {
      description: 'Script records list.',
      id: 'scripts',
      label: 'Scripts',
      url: `${origin}/app/common/scripting/scriptlist.nl`,
    },
    {
      description: 'Installed bundles list.',
      id: 'bundles',
      label: 'Bundles',
      url: `${origin}/app/bundler/installedbundles.nl`,
    },
    {
      description: 'File Cabinet root.',
      id: 'file-cabinet',
      label: 'File Cabinet',
      url: `${origin}/app/common/media/mediaitemfolders.nl`,
    },
    {
      description: 'Manage SuiteScript execution logs.',
      id: 'script-execution-logs',
      label: 'Script Execution Logs',
      url: `${origin}/app/common/scripting/scriptrecordlogs.nl`,
    },
    {
      description: 'Manage SuiteScript deployments.',
      id: 'script-deployments',
      label: 'Script Deployments',
      url: `${origin}/app/common/scripting/scriptdeployments.nl`,
    },
    {
      description: 'Manage active NetSuite user roles and permissions.',
      id: 'manage-roles',
      label: 'Manage Roles',
      url: `${origin}/app/setup/role.nl`,
    },
    {
      description: 'Company information and system configuration.',
      id: 'company-info',
      label: 'Company Information',
      url: `${origin}/app/setup/companyinfo.nl`,
    },
    {
      description: 'Enable or disable NetSuite platform features.',
      id: 'enable-features',
      label: 'Enable Features',
      url: `${origin}/app/setup/features.nl`,
    },
    {
      description: 'Workflow SuiteFlow manager.',
      id: 'workflows',
      label: 'Workflows',
      url: `${origin}/app/common/workflow/workflowlist.nl`,
    },
    {
      description: 'Custom record types list.',
      id: 'custom-record-types',
      label: 'Custom Record Types',
      url: `${origin}/app/common/custom/custrecords.nl`,
    },
  ];
  if (/^\d+$/.test(trimmedQuery)) {
    actions.push({
      description: 'Open a script record by internal ID. Opens the record only; no save or run action is performed.',
      id: 'script-record-by-id',
      label: `Script record #${trimmedQuery}`,
      url: `${origin}/app/common/scripting/script.nl?id=${encoded}`,
    });
  } else if (/^custom(?:script|deploy)_[a-z0-9_]+$/i.test(trimmedQuery)) {
    actions.unshift({
      description: `Direct filter logs for script ID ${trimmedQuery}.`,
      id: 'script-logs-by-id',
      label: `Filter logs: ${trimmedQuery}`,
      url: `${origin}/app/common/scripting/scriptrecordlogs.nl?script=${encoded}`,
    });
  }

  // If query is provided, prioritize matching actions
  if (trimmedQuery && !/^\d+$/.test(trimmedQuery)) {
    const q = trimmedQuery.toLowerCase();
    actions.sort((a, b) => {
      const aMatch = a.label.toLowerCase().includes(q) || a.description.toLowerCase().includes(q);
      const bMatch = b.label.toLowerCase().includes(q) || b.description.toLowerCase().includes(q);
      if (aMatch && !bMatch) return -1;
      if (!aMatch && bMatch) return 1;
      return 0;
    });
  }

  return actions;
}

function renderActions(list: HTMLElement, actions: QuickSearchAction[]): void {
  const root = list.ownerDocument;
  list.textContent = '';
  for (const action of actions) {
    const row = root.createElement('article');
    row.style.borderBottom = '1px solid #e2e8f0';
    row.style.display = 'grid';
    row.style.gap = '4px';
    row.style.padding = '8px 0';
    const link = root.createElement('a');
    link.href = action.url;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.textContent = action.label;
    const description = root.createElement('span');
    description.className = 'muted';
    description.textContent = `${action.description} ${action.url}`;
    row.append(link, description);
    list.append(row);
  }
}

export function renderQuickSearchPalettePanel(container: HTMLElement, url = location.href): void {
  const panelDocument = container.ownerDocument;
  const root = panelDocument.createElement('div');
  const summary = panelDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = 'Builds same-account NetSuite navigation and global-search links. No background search or scraping is performed.';
  const input = panelDocument.createElement('input');
  input.type = 'search';
  input.placeholder = 'Keyword, internal ID, script ID, transaction number...';
  const list = panelDocument.createElement('div');
  const update = () => renderActions(list, buildQuickSearchActions(url, input.value));
  input.addEventListener('input', update);
  root.append(summary, input, list);
  container.textContent = '';
  container.append(root);
  update();
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'quick-search-palette', context });
  },
  renderPanel(container, context) {
    renderQuickSearchPalettePanel(container, context.url);
  },
};

export default entry;
