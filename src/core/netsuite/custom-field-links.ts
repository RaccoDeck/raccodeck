import { resolveSameOriginNetSuiteHttpsUrl } from './hosts';

export type CustomFieldFamily = 'body' | 'column' | 'entity' | 'item' | 'item-number' | 'record' | 'crm' | 'page';

export interface CustomFieldDefinitionLink {
  href: string;
  /** Native NetSuite text, not an extension-owned UI label. */
  label: string;
}

export interface CustomFieldDefinitionResolution {
  status: 'resolved' | 'not-found' | 'ambiguous' | 'unsupported';
  definition?: CustomFieldDefinitionLink;
  fieldType?: string;
  /** Native List/Record column text from the exact matched row. */
  sourceLabel?: string;
}

export interface CustomFieldFallbackLink {
  href: string;
  /** A record type opens its Fields subtab manually; it is not an exact field. */
  kind: 'field-list' | 'record-type';
}

const CUSTOM_PREFIX = '/app/common/custom/';
// Native default IDs can omit the underscore (custbody1 / custrecord1):
// https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/article_164312261929.html
// https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/bridgehead_N3211830.html
// Keep that numeric convention distinct from explicitly named script IDs.
const SCRIPT_ID = /^(cust(?:body|col|entity|itemnumber|item|record|event|page))(?:_[a-z0-9_]{1,240}|[1-9]\d{0,19})$/i;
const POSITIVE_ID = /^[1-9]\d{0,19}$/;
const MAX_HTML_LENGTH = 1_000_000;
const MAX_LABEL_LENGTH = 500;
const NATIVE_ACTION_LABEL = /^(?:edit|view|customize|modifier|afficher|personnaliser)$/i;

// These exact routes are already recognized in the current platform. The CRM
// route variants only accept a field-associated native link or an exact list
// row: no internal ID or unobserved list route is guessed from a script ID.
const DEFINITION_PATHS: Record<Exclude<CustomFieldFamily, 'page'>, readonly string[]> = {
  body: ['bodycustfield.nl'],
  column: ['columncustfield.nl'],
  entity: ['entitycustfield.nl'],
  item: ['itemcustfield.nl'],
  'item-number': ['itemnumbercustfield.nl'],
  record: ['custreccustfield.nl'],
  crm: ['eventcustfield.nl', 'crmcustfield.nl'],
};

const LIST_PATHS: Partial<Record<CustomFieldFamily, string>> = {
  body: 'bodycustfields.nl',
  column: 'columncustfields.nl',
  entity: 'entitycustfields.nl',
  item: 'itemcustfields.nl',
};

const PREFIX_FAMILIES: Record<string, CustomFieldFamily | undefined> = {
  custbody: 'body', custcol: 'column', custentity: 'entity', custitem: 'item',
  custitemnumber: 'item-number', custrecord: 'record', custevent: 'crm', custpage: 'page',
};

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function classifyCustomField(fieldId: string): CustomFieldFamily | undefined {
  const match = SCRIPT_ID.exec(fieldId);
  return match ? PREFIX_FAMILIES[match[1].toLowerCase()] : undefined;
}

/** Same-origin navigation only. Returning a link does not fetch or open it. */
export function getCustomFieldListUrl(fieldId: string, pageUrl: string): string | undefined {
  const family = classifyCustomField(fieldId);
  const path = family && LIST_PATHS[family];
  return path ? resolveSameOriginNetSuiteHttpsUrl(CUSTOM_PREFIX + path, pageUrl)?.href : undefined;
}

export function getCustomFieldFallbackLink(fieldId: string, pageUrl: string): CustomFieldFallbackLink | undefined {
  const list = getCustomFieldListUrl(fieldId, pageUrl);
  if (list) return { href: list, kind: 'field-list' };
  if (classifyCustomField(fieldId) !== 'record') return undefined;
  const page = resolveSameOriginNetSuiteHttpsUrl(pageUrl, pageUrl);
  // A numeric rectype is meaningful here only on recognized custom-record
  // content routes, not an arbitrary Next query parameter or Suitelet.
  if (!page || !['custrecordentry.nl', 'custrecordentrylist.nl'].some((path) => page.pathname === CUSTOM_PREFIX + path)
    || page.searchParams.getAll('rectype').length !== 1) return undefined;
  const recordType = page.searchParams.get('rectype') || '';
  if (!POSITIVE_ID.test(recordType)) return undefined;
  return { href: new URL(CUSTOM_PREFIX + 'custrecord.nl?id=' + recordType, page.origin).href, kind: 'record-type' };
}

/** A known discovery page is not evidence that its exact field row exists. */
export function getCustomFieldDiscoveryUrl(fieldId: string, contentUrl: string): string | undefined {
  const list = getCustomFieldListUrl(fieldId, contentUrl);
  if (list) {
    // NetSuite's evidenced frame=B GET returns the complete native list table,
    // while the full page renders only one 50-row segment and changes segments
    // through a POST form. Keep the user-facing list link unchanged.
    const discovery = new URL(list);
    discovery.searchParams.set('frame', 'B');
    return discovery.href;
  }
  const fallback = getCustomFieldFallbackLink(fieldId, contentUrl);
  return fallback?.kind === 'record-type' ? fallback.href : undefined;
}

/**
 * Validate a native field-definition route, not merely a same-origin URL.
 * Unknown parameters and duplicate keys fail closed: Suitelets, create forms,
 * XML documents and arbitrary native actions are not definition links.
 * Safe presentation/context flags are discarded from the canonical link.
 */
export function normalizeCustomFieldDefinitionUrl(href: string, fieldId: string, pageUrl: string): string | undefined {
  const family = classifyCustomField(fieldId);
  if (!family || family === 'page') return undefined;
  const target = resolveSameOriginNetSuiteHttpsUrl(href, pageUrl);
  if (!target || target.hash || !DEFINITION_PATHS[family].some((path) => target.pathname === CUSTOM_PREFIX + path)) return undefined;
  if (!POSITIVE_ID.test(target.searchParams.get('id') || '')) return undefined;
  for (const key of target.searchParams.keys()) {
    if (!['id', 'e', 'rectype', 'whence'].includes(key) || target.searchParams.getAll(key).length !== 1) return undefined;
  }
  if (target.searchParams.has('e') && !/^[TF]$/.test(target.searchParams.get('e') || '')) return undefined;
  if (target.searchParams.has('whence') && target.searchParams.get('whence') !== '') return undefined;
  if (target.searchParams.has('rectype') && (family !== 'record' || !POSITIVE_ID.test(target.searchParams.get('rectype') || ''))) return undefined;
  const canonical = new URL(target.pathname, target.origin);
  canonical.searchParams.set('id', target.searchParams.get('id')!);
  if (target.searchParams.has('rectype')) canonical.searchParams.set('rectype', target.searchParams.get('rectype')!);
  return canonical.href;
}

/** Build the narrowly allowlisted, read-only XML URL from a validated definition. */
export function getCustomFieldMetadataUrl(href: string, fieldId: string, pageUrl: string): string | undefined {
  const definition = normalizeCustomFieldDefinitionUrl(href, fieldId, pageUrl);
  if (!definition) return undefined;
  const metadata = new URL(definition);
  metadata.searchParams.set('xml', 'T');
  return metadata.href;
}

function resolveLinks(
  links: readonly HTMLAnchorElement[], fieldId: string, pageUrl: string, expectedRecordType?: string,
): CustomFieldDefinitionResolution {
  const candidates = new Map<string, CustomFieldDefinitionLink>();
  for (const anchor of links) {
    const href = normalizeCustomFieldDefinitionUrl(anchor.getAttribute('href') || '', fieldId, pageUrl);
    if (href) {
      const url = new URL(href);
      if (expectedRecordType && url.searchParams.has('rectype') && url.searchParams.get('rectype') !== expectedRecordType) {
        return { status: 'ambiguous' };
      }
      // Edit/View duplicates and optional rectype context identify one field;
      // two distinct field IDs or route variants remain ambiguous.
      const identity = url.pathname + '?id=' + url.searchParams.get('id');
      const label = normalizeText(anchor.textContent || '').slice(0, MAX_LABEL_LENGTH);
      const existing = candidates.get(identity);
      if (!existing) candidates.set(identity, { href, label });
      else if ((!existing.label && label) || (NATIVE_ACTION_LABEL.test(existing.label) && label && !NATIVE_ACTION_LABEL.test(label))) {
        // Native lists can place Edit/View before the field's name. Preserve
        // that name when present without inventing one for action-only links.
        existing.label = label;
      }
    }
  }
  if (candidates.size > 1) return { status: 'ambiguous' };
  const definition = candidates.values().next().value;
  return definition ? { status: 'resolved', definition } : { status: 'not-found' };
}

/** Parse inert HTML only. Exact script-ID rows are never replaced by prefix matches. */
export function resolveCustomFieldDefinitionFromList(
  html: string, fieldId: string, pageUrl: string, fetchedDocumentUrl?: string,
): CustomFieldDefinitionResolution {
  const family = classifyCustomField(fieldId);
  if (!family || family === 'page' || !resolveSameOriginNetSuiteHttpsUrl(pageUrl, pageUrl)) return { status: 'unsupported' };
  if (html.length > MAX_HTML_LENGTH) return { status: 'unsupported' };
  const discoveryUrl = getCustomFieldDiscoveryUrl(fieldId, pageUrl);
  if (fetchedDocumentUrl !== undefined) {
    const fetched = resolveSameOriginNetSuiteHttpsUrl(fetchedDocumentUrl, pageUrl);
    if (!fetched || fetched.href !== discoveryUrl) return { status: 'unsupported' };
  }
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  if (!parsed.querySelector('table')) return { status: 'unsupported' };
  const rows = Array.from(parsed.querySelectorAll('tr')).map((row) => ({
    row,
    // Nested layout tables must not turn an ancestor into a second match.
    cells: Array.from(row.children).filter((cell) => /^(?:td|th)$/.test(cell.localName) && !cell.querySelector('table')),
  })).filter(({ cells }) => cells.some((cell) => normalizeText(cell.textContent || '') === fieldId));
  if (rows.length > 1) return { status: 'ambiguous' };
  if (!rows.length) return { status: 'not-found' };
  const { row, cells } = rows[0];
  const links = Array.from(row.querySelectorAll<HTMLAnchorElement>('a[href]')).filter((anchor) => anchor.closest('tr') === row);
  // Filename-relative links belong to the fetched list, not the record page
  // that launched Field Help. Never honor a <base> element in fetched HTML.
  const expectedRecordType = family === 'record' && discoveryUrl ? new URL(discoveryUrl).searchParams.get('id') ?? undefined : undefined;
  const resolution = resolveLinks(links, fieldId, discoveryUrl ?? pageUrl, expectedRecordType);
  if (resolution.status !== 'resolved') return resolution;
  const idIndex = cells.findIndex((cell) => normalizeText(cell.textContent || '') === fieldId);
  const type = cells.slice(idIndex + 1).find((cell) => normalizeText(cell.textContent || '') !== '');
  const fieldType = normalizeText(type?.textContent || '').slice(0, MAX_LABEL_LENGTH);
  // Native field lists and custom-record Fields tables place List/Record
  // immediately after Type. Preserve its native text instead of translating or
  // recovering it later from an undocumented numeric ID.
  const sourceLabel = normalizeText(cells[idIndex + 2]?.textContent || '').slice(0, MAX_LABEL_LENGTH);
  return {
    ...resolution,
    ...(fieldType ? { fieldType } : {}),
    ...(sourceLabel ? { sourceLabel } : {}),
  };
}

function isFieldAssociatedRoot(root: Element, fieldId: string): boolean {
  if (['html', 'body'].includes(root.localName)) return false;
  const associations = [root.getAttribute('data-fieldid'), root.getAttribute('data-field-id'), root.getAttribute('for'), root.getAttribute('name')];
  if (associations.some((value) => value === fieldId)) return true;
  return [fieldId, fieldId + '_fs', fieldId + '_fs_lbl', fieldId + '_lbl', fieldId + '_val'].includes(root.id);
}

/**
 * Prefer a native Customize hyperlink only inside the exact field's label or
 * wrapper. Never scan the document or an unrelated help popup for a link.
 * onclick/JavaScript hrefs are not evaluated or reconstructed.
 */
export function resolveNativeCustomFieldDefinition(fieldId: string, pageUrl: string, fieldRoot: Element): CustomFieldDefinitionResolution {
  const family = classifyCustomField(fieldId);
  if (!family || family === 'page' || !resolveSameOriginNetSuiteHttpsUrl(pageUrl, pageUrl)) return { status: 'unsupported' };
  if (!isFieldAssociatedRoot(fieldRoot, fieldId)) return { status: 'not-found' };
  const links = Array.from(fieldRoot.querySelectorAll<HTMLAnchorElement>('a[href]'));
  if (fieldRoot.localName === 'a' && fieldRoot.hasAttribute('href')) links.unshift(fieldRoot as HTMLAnchorElement);
  return resolveLinks(links.filter((anchor) => {
    for (let node: Element | null = anchor; node && node !== fieldRoot; node = node.parentElement) {
      const idAssociation = node.id.replace(/_(?:fs_lbl|fs|lbl|val)$/, '');
      if (classifyCustomField(idAssociation) && idAssociation !== fieldId) return false;
      for (const attribute of ['data-fieldid', 'data-field-id', 'for', 'name']) {
        const association = node.getAttribute(attribute);
        if (association && classifyCustomField(association) && association !== fieldId) return false;
      }
    }
    return true;
  }), fieldId, pageUrl);
}
