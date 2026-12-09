import type { ContributorProfile, FeatureEntry, RegisteredFeatureDefinition } from '../../core/feature-contract';
import { getFeatureContributors, getSafeContributorEmail, getSafeContributorLinks } from '../../core/contributors';
import { featureRegistry } from '../../core/feature-registry';
import { getSafeFundingLinks } from '../../core/funding';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';

export interface FeatureCreditsRow {
  contributors: Array<{
    contactLinks: Array<{ label: string; url: string }>;
    email?: string;
    fundingLinks: Array<{ label: string; url: string }>;
    name: string;
    role?: string;
  }>;
  featureId: string;
  groupKey: string;
  license: string;
  riskLevel: string;
  surface: string;
  title: string;
}

export function buildFeatureCreditsRows(features: readonly RegisteredFeatureDefinition[] = featureRegistry): FeatureCreditsRow[] {
  return features
    .map((feature) => ({
      contributors: getFeatureContributors(feature).map((contributor) => serializeContributor(contributor)),
      featureId: feature.id,
      groupKey: feature.groupKey,
      license: feature.license,
      riskLevel: feature.riskLevel,
      surface: feature.surface,
      title: t(feature.nameKey, feature.id),
    }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

export function filterFeatureCreditsRows(rows: readonly FeatureCreditsRow[], query: string): FeatureCreditsRow[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...rows];

  return rows.filter((row) => {
    const haystack = [
      row.featureId,
      row.title,
      row.groupKey,
      row.riskLevel,
      row.surface,
      row.license,
      ...row.contributors.flatMap((contributor) => [
        contributor.name,
        contributor.role ?? '',
        contributor.email ?? '',
        ...contributor.contactLinks.map((link) => `${link.label} ${link.url}`),
        ...contributor.fundingLinks.map((link) => `${link.label} ${link.url}`),
      ]),
    ].join(' ').toLowerCase();
    return haystack.includes(normalized);
  });
}

export function renderFeatureCreditsCenterPanel(container: HTMLElement): void {
  const ownerDocument = container.ownerDocument;
  const allRows = buildFeatureCreditsRows();
  const root = ownerDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = `${allRows.length} modules with local contributor metadata. Contact and funding links are sanitized to HTTPS/mail-safe values before display.`;

  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  const search = ownerDocument.createElement('input');
  search.type = 'search';
  search.placeholder = 'Filter by module, contributor, group, risk...';
  const copyJson = ownerDocument.createElement('button');
  copyJson.type = 'button';
  copyJson.textContent = 'Copy credits JSON';
  copyJson.addEventListener('click', () => {
    ownerDocument.defaultView?.navigator.clipboard
      ?.writeText(JSON.stringify(filterFeatureCreditsRows(allRows, search.value), null, 2))
      .catch(() => undefined);
  });
  toolbar.append(search, copyJson);

  const list = ownerDocument.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '8px';
  search.addEventListener('input', () => renderFeatureCreditsRows(list, filterFeatureCreditsRows(allRows, search.value)));

  root.append(summary, toolbar, list);
  container.textContent = '';
  container.append(root);
  renderFeatureCreditsRows(list, allRows);
}

function serializeContributor(contributor: ContributorProfile): FeatureCreditsRow['contributors'][number] {
  return {
    contactLinks: getSafeContributorLinks(contributor).map((link) => ({ label: link.label, url: link.url })),
    email: getSafeContributorEmail(contributor),
    fundingLinks: getSafeFundingLinks(contributor.funding).map((link) => ({ label: link.label, url: link.url })),
    name: contributor.name.trim(),
    role: contributor.role?.trim(),
  };
}

function renderFeatureCreditsRows(list: HTMLElement, rows: readonly FeatureCreditsRow[]): void {
  const ownerDocument = list.ownerDocument;
  list.textContent = '';
  if (!rows.length) {
    const empty = ownerDocument.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'No matching credits.';
    list.append(empty);
    return;
  }

  for (const rowData of rows) {
    const card = ownerDocument.createElement('article');
    card.style.border = '1px solid #e2e8f0';
    card.style.borderRadius = '6px';
    card.style.display = 'grid';
    card.style.gap = '8px';
    card.style.padding = '10px';

    const title = ownerDocument.createElement('div');
    title.style.display = 'flex';
    title.style.flexWrap = 'wrap';
    title.style.gap = '8px';
    title.style.justifyContent = 'space-between';
    const heading = ownerDocument.createElement('strong');
    heading.textContent = rowData.title;
    const meta = ownerDocument.createElement('span');
    meta.className = 'muted';
    meta.textContent = `${rowData.featureId} | ${rowData.groupKey} | ${rowData.surface} | ${rowData.riskLevel} | ${rowData.license}`;
    title.append(heading, meta);

    const contributors = ownerDocument.createElement('div');
    contributors.style.display = 'grid';
    contributors.style.gap = '6px';
    for (const contributor of rowData.contributors) {
      contributors.append(renderContributor(contributor, ownerDocument));
    }

    card.append(title, contributors);
    list.append(card);
  }
}

function renderContributor(contributor: FeatureCreditsRow['contributors'][number], ownerDocument: Document): HTMLElement {
  const block = ownerDocument.createElement('section');
  block.style.display = 'grid';
  block.style.gap = '4px';

  const label = ownerDocument.createElement('span');
  label.textContent = contributor.role ? `${contributor.name} - ${contributor.role}` : contributor.name;
  block.append(label);

  const links = ownerDocument.createElement('div');
  links.style.display = 'flex';
  links.style.flexWrap = 'wrap';
  links.style.gap = '6px';
  if (contributor.email) {
    const email = ownerDocument.createElement('a');
    email.href = `mailto:${contributor.email}`;
    email.textContent = 'Email';
    links.append(email);
  }
  for (const link of [...contributor.contactLinks, ...contributor.fundingLinks]) {
    const anchor = ownerDocument.createElement('a');
    anchor.href = link.url;
    anchor.rel = 'noopener noreferrer';
    anchor.target = '_blank';
    anchor.textContent = link.label;
    links.append(anchor);
  }
  if (!links.childElementCount) {
    const empty = ownerDocument.createElement('span');
    empty.className = 'muted';
    empty.textContent = 'No public contact or funding link declared.';
    links.append(empty);
  }
  block.append(links);
  return block;
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'feature-credits-center', context });
  },
  renderPanel(container) {
    renderFeatureCreditsCenterPanel(container);
  },
};

export default entry;
