import { getSafeFundingLinks, isSafeFundingUrl } from './funding';
import { SOURCE_CREDIT_PROFILES } from './source-credit-profiles';
import type { RegisteredFeatureDefinition } from './feature-contract';
import type {
  SourceCredit,
  SourceCreditContact,
  SourceCreditContactType,
  SourceCreditLink,
  SourceCreditProfile,
  SourceCreditReference,
  SourceCreditType,
  SourceCreditVerification,
} from './source-credit-contract';

export type {
  SourceCredit,
  SourceCreditContact,
  SourceCreditContactType,
  SourceCreditLink,
  SourceCreditLinkType,
  SourceCreditProfile,
  SourceCreditReference,
  SourceCreditType,
  SourceCreditVerification,
} from './source-credit-contract';

export const SOURCE_CREDIT_VISIBLE_LIMIT = 6;

export interface SourceCreditSummary {
  credit: SourceCredit;
  featureCount: number;
  featureIds: string[];
}

const SOURCE_ALIASES: Readonly<Record<string, string>> = {
  [sourceKey('SuiteAdvanced')]: 'suiteadvanced-for-netsuite',
  [sourceKey('SuiteAdvanced for NetSuite')]: 'suiteadvanced-for-netsuite',
  [sourceKey('SuiteAdvanced side panel')]: 'suiteadvanced-for-netsuite',
  [sourceKey('SuitePreferences')]: 'suitepreferences-for-netsuite',
  [sourceKey('SuitePreferences for NetSuite')]: 'suitepreferences-for-netsuite',
  [sourceKey('SuitePreferences field explorer')]: 'suitepreferences-for-netsuite',
  [sourceKey('SuitePreferences saved search split view')]: 'suitepreferences-for-netsuite',
  [sourceKey('NetSuite SplitView')]: 'netsuite-splitview',
};

const SOURCE_CREDITS_BY_ID = new Map(SOURCE_CREDIT_PROFILES.map((credit) => [credit.id, credit]));
const SOURCE_CREDITS_BY_KEY = new Map(SOURCE_CREDIT_PROFILES.map((credit) => [sourceKey(credit.name), credit]));

export function getFeatureSourceCredits(inspirations: readonly SourceCreditReference[] | undefined): SourceCredit[] {
  const seen = new Set<string>();
  const credits: SourceCredit[] = [];

  for (const inspiration of inspirations ?? []) {
    const credit = resolveSourceCredit(inspiration.sourceId);
    if (seen.has(credit.id)) continue;
    seen.add(credit.id);
    credits.push(credit);
  }

  return sortSourceCredits(credits);
}

export function buildSourceCreditSummaries(features: readonly RegisteredFeatureDefinition[]): SourceCreditSummary[] {
  const bySource = new Map<string, { credit: SourceCredit; featureIds: Set<string> }>();

  for (const feature of features) {
    for (const credit of getFeatureSourceCredits(feature.inspirations)) {
      const existing = bySource.get(credit.id) ?? { credit, featureIds: new Set<string>() };
      existing.featureIds.add(feature.id);
      bySource.set(credit.id, existing);
    }
  }

  return sortSourceCredits([...bySource.values()].map((entry) => entry.credit)).map((credit) => {
    const featureIds = [...(bySource.get(credit.id)?.featureIds ?? [])].sort((a, b) => a.localeCompare(b));
    return { credit, featureCount: featureIds.length, featureIds };
  });
}

export function resolveSourceCredit(sourceIdOrName: string, overrides?: Partial<SourceCreditProfile>): SourceCredit {
  const normalizedId = normalizeSourceId(sourceIdOrName);
  const aliasId = SOURCE_ALIASES[sourceKey(sourceIdOrName)];
  const profile =
    (aliasId ? SOURCE_CREDITS_BY_ID.get(aliasId) : undefined) ??
    SOURCE_CREDITS_BY_ID.get(sourceIdOrName) ??
    SOURCE_CREDITS_BY_ID.get(normalizedId) ??
    SOURCE_CREDITS_BY_KEY.get(sourceKey(sourceIdOrName));

  const source = {
    ...(profile ?? { id: normalizedId || 'unknown-source', name: sourceIdOrName }),
    ...overrides,
  };
  const id = trimText(source.id) || normalizedId || 'unknown-source';
  const name = trimText(source.name) || sourceIdOrName;
  const contacts = sanitizeContacts(source.contacts);

  return {
    chromeWebStoreUrl: normalizeHttpsUrl(source.chromeWebStoreUrl),
    commercialPriority: Boolean(source.commercialPriority || isCommercialSuite(name)),
    contacts,
    creatorName: trimText(source.creatorName) || 'Creator unknown',
    evidenceUrl: normalizeHttpsUrl(source.evidenceUrl),
    firstSeenDate: normalizeDate(source.firstSeenDate),
    funding: getSafeFundingLinks(source.funding),
    homepage: normalizeHttpsUrl(source.homepage),
    id,
    name,
    sourceType: source.sourceType ?? 'historical-reference',
    verification: source.verification ?? 'unknown',
  };
}

export function sortSourceCredits(credits: readonly SourceCredit[]): SourceCredit[] {
  return [...credits].sort((a, b) => {
    const aCommercial = a.commercialPriority || isCommercialSuite(a.name);
    const bCommercial = b.commercialPriority || isCommercialSuite(b.name);
    if (aCommercial !== bCommercial) return aCommercial ? 1 : -1;

    const aTime = a.firstSeenDate ? Date.parse(a.firstSeenDate) : Number.POSITIVE_INFINITY;
    const bTime = b.firstSeenDate ? Date.parse(b.firstSeenDate) : Number.POSITIVE_INFINITY;
    if (aTime !== bTime) return aTime - bTime;

    return a.name.localeCompare(b.name);
  });
}

export function getSafeSourceCreditLinks(credit: SourceCredit): SourceCreditLink[] {
  const seen = new Set<string>();
  const links: SourceCreditLink[] = [];

  const push = (link: SourceCreditLink | undefined) => {
    if (!link) return;
    const label = trimText(link.label);
    const url = normalizeHttpsUrl(link.url);
    if (!label || !url || seen.has(url)) return;
    seen.add(url);
    links.push({ ...link, label, url });
  };

  push(credit.chromeWebStoreUrl ? { label: 'Chrome Web Store', type: 'chrome-web-store', url: credit.chromeWebStoreUrl } : undefined);
  push(credit.homepage ? { label: 'Homepage', type: 'homepage', url: credit.homepage } : undefined);
  push(credit.evidenceUrl ? { label: 'Evidence', type: 'evidence', url: credit.evidenceUrl } : undefined);

  for (const contact of credit.contacts) {
    if (contact.type === 'email') continue;
    push({ label: contact.label, type: contact.type, url: contact.value });
  }

  return links;
}

export function getSourceCreditEmails(credit: SourceCredit): string[] {
  return credit.contacts.filter((contact) => contact.type === 'email').map((contact) => contact.value);
}

export function sourceTypeLabel(sourceType: SourceCreditType): string {
  switch (sourceType) {
    case 'chrome-extension':
      return 'Chrome extension';
    case 'userscript':
      return 'Userscript';
    case 'historical-reference':
    default:
      return 'Historical reference';
  }
}

export function verificationLabel(verification: SourceCreditVerification): string {
  switch (verification) {
    case 'verified':
      return 'Verified public metadata';
    case 'catalog-only':
      return 'Catalog metadata';
    case 'unknown':
    default:
      return 'Unknown verification';
  }
}

function sanitizeContacts(contacts: readonly SourceCreditContact[] | undefined): SourceCreditContact[] {
  const seen = new Set<string>();
  const safeContacts: SourceCreditContact[] = [];

  for (const contact of contacts ?? []) {
    const label = trimText(contact.label) || contactLabel(contact.type);
    const value = contact.type === 'email' ? sanitizeEmail(contact.value) : normalizeHttpsUrl(contact.value);
    if (!label || !value) continue;

    const key = `${contact.type}:${value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    safeContacts.push({ label, type: contact.type, value });
  }

  return safeContacts;
}

function contactLabel(type: SourceCreditContactType): string {
  switch (type) {
    case 'email':
      return 'Email';
    case 'github':
      return 'GitHub';
    case 'linkedin':
      return 'LinkedIn';
    case 'website':
      return 'Website';
    case 'custom':
    default:
      return 'Link';
  }
}

function normalizeHttpsUrl(url: string | undefined): string | undefined {
  const trimmed = trimText(url);
  if (!trimmed) return undefined;

  const withProtocol = /^(github\.com\/|gitlab\.com\/|bitbucket\.org\/|www\.)/i.test(trimmed) ? `https://${trimmed}` : trimmed;
  return isSafeFundingUrl(withProtocol) ? withProtocol : undefined;
}

function sanitizeEmail(email: string | undefined): string | undefined {
  const trimmed = trimText(email);
  if (!trimmed) return undefined;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? trimmed : undefined;
}

function normalizeDate(date: string | undefined): string | undefined {
  const trimmed = trimText(date);
  if (!trimmed) return undefined;
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) && !Number.isNaN(Date.parse(trimmed)) ? trimmed : undefined;
}

function normalizeSourceId(value: string): string {
  return value
    .replace(/[\u2122\u00ae]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

function isCommercialSuite(name: string): boolean {
  return /suiteadvanced|suitepreferences/i.test(name);
}

function sourceKey(name: string): string {
  return name
    .replace(/[\u2122\u00ae]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function trimText(value: string | undefined): string {
  return value?.trim() ?? '';
}
