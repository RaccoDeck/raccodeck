import { normalizeCustomFieldDefinitionUrl, type CustomFieldDefinitionLink, type CustomFieldDefinitionResolution } from './custom-field-links';
import { resolveSameOriginNetSuiteHttpsUrl } from './hosts';

export type CustomFieldEvidenceStatus =
  | 'not-read'
  | 'resolved'
  | 'partial'
  | 'not-found'
  | 'ambiguous'
  | 'unsupported'
  | 'unavailable'
  | 'unrecognized'
  | 'mismatch'
  | 'not-exposed'
  | 'unresolved';

export type CustomFieldEvidenceProvenance =
  | 'none'
  | 'native-field-link'
  | 'customization-list'
  | 'definition-metadata'
  | 'native-definition-page'
  | 'native-selector-handler'
  | 'native-field-value-link'
  | 'native-field-value-text';

export type CustomFieldEvidenceReason =
  | 'not-requested'
  | 'definition-unavailable'
  | 'definition-not-found'
  | 'definition-ambiguous'
  | 'definition-unsupported'
  | 'metadata-unavailable'
  | 'native-source-mapping-unverified'
  | 'source-not-exposed'
  | 'store-value-not-exposed'
  | 'native-store-value-shape-unverified'
  | 'native-record-route-not-exposed'
  | 'selected-values-not-exposed'
  | 'selected-value-link-unrecognized';

export interface CustomFieldEvidence<T> {
  provenance: CustomFieldEvidenceProvenance;
  reason?: CustomFieldEvidenceReason;
  status: CustomFieldEvidenceStatus;
  value?: T;
}

export interface CustomFieldSourceTarget {
  href?: string;
  internalId?: string;
  kind: 'custom-list' | 'custom-record' | 'standard-record';
  label: string;
}

export interface CustomFieldSelectedValueDestination {
  href: string;
  kind: 'custom-list' | 'record';
  text: string;
  value?: string;
}

export interface CustomFieldRelations {
  definition: CustomFieldEvidence<CustomFieldDefinitionLink>;
  definitionStatus: CustomFieldDefinitionResolution['status'] | 'unavailable';
  metadataStatus: 'not-read' | 'unavailable' | 'recognized' | 'unrecognized' | 'mismatch' | 'ambiguous';
  selectedValues: CustomFieldEvidence<readonly CustomFieldSelectedValueDestination[]>;
  source: CustomFieldEvidence<CustomFieldSourceTarget>;
  sourceStatus: 'not-read' | 'not-exposed' | 'unresolved' | 'partial' | 'resolved';
  storage: CustomFieldEvidence<boolean>;
  customField?: CustomFieldDefinitionLink;
  fieldType?: string;
  formula?: string;
  sourceLabel?: string;
  /** Kept for consumers of the old result shape; an ID alone never yields a link. */
  sourceList?: CustomFieldDefinitionLink;
}

function definitionReason(
  status: Exclude<CustomFieldDefinitionResolution['status'], 'resolved'>,
): CustomFieldEvidenceReason {
  if (status === 'not-found') return 'definition-not-found';
  if (status === 'ambiguous') return 'definition-ambiguous';
  return 'definition-unsupported';
}

function unreadEvidence<T>(): CustomFieldEvidence<T> {
  return { provenance: 'none', reason: 'not-requested', status: 'not-read' };
}

export function createUnavailableCustomFieldRelations(): CustomFieldRelations {
  return {
    definition: {
      provenance: 'customization-list',
      reason: 'definition-unavailable',
      status: 'unavailable',
    },
    definitionStatus: 'unavailable',
    metadataStatus: 'not-read',
    selectedValues: unreadEvidence(),
    source: { provenance: 'none', reason: 'definition-unavailable', status: 'not-read' },
    sourceStatus: 'not-read',
    storage: { provenance: 'none', reason: 'definition-unavailable', status: 'not-read' },
  };
}

export function markCustomFieldMetadataUnavailable(relation: CustomFieldRelations): CustomFieldRelations {
  return {
    ...relation,
    metadataStatus: 'unavailable',
    source: { provenance: 'none', reason: 'metadata-unavailable', status: 'not-read' },
    sourceStatus: 'not-read',
    storage: { provenance: 'none', reason: 'metadata-unavailable', status: 'not-read' },
  };
}

function definitionIdentity(relation: CustomFieldRelations): string | undefined {
  return relation.definition.status === 'resolved' ? relation.definition.value?.href : undefined;
}

function retainVerifiedEvidence<T>(
  previous: CustomFieldEvidence<T>,
  next: CustomFieldEvidence<T>,
): CustomFieldEvidence<T> {
  return previous.status === 'resolved' && next.status !== 'resolved' ? previous : next;
}

export function mergeCustomFieldRelations(
  previous: CustomFieldRelations | undefined,
  next: CustomFieldRelations | undefined,
): CustomFieldRelations | undefined {
  if (!previous) return next;
  if (!next) return previous;
  const previousIdentity = definitionIdentity(previous);
  const nextIdentity = definitionIdentity(next);
  if (previousIdentity && nextIdentity && previousIdentity !== nextIdentity) return next;

  const definition = retainVerifiedEvidence(previous.definition, next.definition);
  const source = retainVerifiedEvidence(previous.source, next.source);
  const storage = retainVerifiedEvidence(previous.storage, next.storage);
  const selectedValues = retainVerifiedEvidence(previous.selectedValues, next.selectedValues);
  return {
    ...next,
    definition,
    selectedValues,
    source,
    sourceStatus: source.status === 'resolved' ? 'resolved' : source.status === 'partial' ? 'partial' : next.sourceStatus,
    storage,
    ...(next.customField ? {} : previous.customField ? { customField: previous.customField } : {}),
    ...(next.fieldType ? {} : previous.fieldType ? { fieldType: previous.fieldType } : {}),
    ...(next.sourceLabel ? {} : previous.sourceLabel ? { sourceLabel: previous.sourceLabel } : {}),
    ...(next.formula ? {} : previous.formula && next.metadataStatus === 'unavailable' ? { formula: previous.formula } : {}),
    ...(next.sourceList ? {} : previous.sourceList && source.status === 'resolved' ? { sourceList: previous.sourceList } : {}),
  };
}

export function createCustomFieldRelations(
  resolution: CustomFieldDefinitionResolution,
  provenance: Extract<CustomFieldEvidenceProvenance, 'native-field-link' | 'customization-list'> = 'customization-list',
): CustomFieldRelations {
  const definition: CustomFieldEvidence<CustomFieldDefinitionLink> = resolution.status === 'resolved' && resolution.definition
    ? { provenance, status: 'resolved', value: resolution.definition }
    : {
        provenance,
        reason: definitionReason(resolution.status === 'resolved' ? 'unsupported' : resolution.status),
        status: resolution.status === 'resolved' ? 'unsupported' : resolution.status,
      };
  return {
    definition,
    definitionStatus: resolution.status,
    metadataStatus: 'not-read',
    selectedValues: unreadEvidence(),
    source: unreadEvidence(),
    sourceStatus: 'not-read',
    storage: unreadEvidence(),
    ...(resolution.status === 'resolved' && resolution.definition ? {
      customField: resolution.definition,
      ...(resolution.fieldType ? { fieldType: resolution.fieldType } : {}),
      ...(resolution.sourceLabel ? { sourceLabel: resolution.sourceLabel } : {}),
    } : {}),
  };
}

/**
 * Inert reader of the existing native record XML envelope, not the SDF schema.
 * SDF documentation does not establish native XML shapes. This reader accepts
 * only the native response combinations captured from existing field definitions:
 * selectrecordtype/staticlistrecordtype, fldselectislist, and Store Value T/F.
 */
export function readCustomFieldMetadata(
  relation: CustomFieldRelations,
  metadataXml: string,
  fieldId: string,
  pageUrl: string,
): CustomFieldRelations {
  const result: CustomFieldRelations = { ...relation, metadataStatus: 'unrecognized', sourceStatus: 'not-read' };
  delete result.formula;
  delete result.sourceList;
  const href = relation.customField && normalizeCustomFieldDefinitionUrl(relation.customField.href, fieldId, pageUrl);
  if (relation.definitionStatus !== 'resolved' || !href || metadataXml.length > 1_000_000 || /<!DOCTYPE/i.test(metadataXml)) return result;
  const doc = new DOMParser().parseFromString(metadataXml, 'text/xml');
  if (doc.querySelector('parsererror')) return result;
  const records = doc.getElementsByTagName('record');
  if (records.length > 1) return { ...result, metadataStatus: 'ambiguous' };
  const record = records[0];
  if (!record || record.namespaceURI || !(record === doc.documentElement
    || (doc.documentElement.localName === 'nsResponse' && !doc.documentElement.namespaceURI && record.parentElement === doc.documentElement))) return result;
  const children = Array.from(record.children);
  const read = (name: string) => children.filter((node) => node.localName === name && !node.namespaceURI);
  const scriptIds = read('scriptid');
  // Child machines and foreign namespaces cannot supply the parent's identity.
  if (scriptIds.length > 1 || scriptIds.some((node) => node.children.length)) return { ...result, metadataStatus: 'ambiguous' };
  const identities = [record.getAttribute('scriptid'), scriptIds[0]?.textContent?.trim()].filter((id) => id != null);
  const definitionId = new URL(href).searchParams.get('id');
  if (identities.some((id) => id !== fieldId) || (record.hasAttribute('id') && record.getAttribute('id') !== definitionId)) {
    return { ...result, metadataStatus: 'mismatch' };
  }
  if (!identities.length && !record.hasAttribute('id')) return result;
  const scalar = (name: string): string | undefined => {
    const nodes = read(name);
    return nodes.length === 1 && !nodes[0].children.length ? nodes[0].textContent?.replace(/\s+/g, ' ').trim() : undefined;
  };
  result.metadataStatus = 'recognized';
  const selectNodes = read('selectrecordtype');
  const staticNodes = read('staticlistrecordtype');
  const sourceExposed = selectNodes.length || staticNodes.length;
  const selectType = scalar('selectrecordtype');
  const staticType = scalar('staticlistrecordtype');
  const sourceType = selectType || staticType;
  const listFlag = scalar('fldselectislist');
  const nativeFieldType = scalar('fieldtype');
  const sourceScalarIsValid = sourceExposed
    && selectNodes.length <= 1
    && staticNodes.length <= 1
    && Boolean(sourceType)
    && (!selectType || !staticType || selectType === staticType)
    && /^(?:SELECT|MULTISELECT)$/.test(nativeFieldType || '')
    && /^[TF]$/.test(listFlag || '');
  if (!sourceExposed) {
    result.sourceStatus = 'not-exposed';
    result.source = { provenance: 'definition-metadata', reason: 'source-not-exposed', status: 'not-exposed' };
  } else if (!sourceScalarIsValid) {
    result.sourceStatus = 'unresolved';
    result.source = { provenance: 'definition-metadata', reason: 'native-source-mapping-unverified', status: 'unresolved' };
  } else {
    const positive = /^[1-9]\d{0,19}$/.test(sourceType!);
    const negative = /^-[1-9]\d{0,19}$/.test(sourceType!);
    const sourceLabel = relation.sourceLabel || (listFlag === 'T'
      ? `Custom list #${sourceType}` : positive ? `Custom record #${sourceType}` : `Standard record ${sourceType}`);
    if (listFlag === 'T' && positive) {
      const sourceUrl = resolveSameOriginNetSuiteHttpsUrl(`/app/common/custom/custlist.nl?id=${sourceType}`, pageUrl);
      result.sourceStatus = sourceUrl ? 'resolved' : 'unresolved';
      result.source = sourceUrl
        ? { provenance: 'definition-metadata', status: 'resolved', value: {
            href: sourceUrl.href, internalId: sourceType!, kind: 'custom-list', label: sourceLabel,
          } }
        : { provenance: 'definition-metadata', reason: 'native-source-mapping-unverified', status: 'unresolved' };
    } else if (listFlag === 'F' && positive) {
      const sourceUrl = resolveSameOriginNetSuiteHttpsUrl(`/app/common/custom/custrecord.nl?id=${sourceType}`, pageUrl);
      result.sourceStatus = sourceUrl ? 'resolved' : 'unresolved';
      result.source = sourceUrl
        ? { provenance: 'definition-metadata', status: 'resolved', value: {
            href: sourceUrl.href, internalId: sourceType!, kind: 'custom-record', label: sourceLabel,
          } }
        : { provenance: 'definition-metadata', reason: 'native-source-mapping-unverified', status: 'unresolved' };
    } else if (listFlag === 'F' && negative) {
      // The native response identifies the standard record type, while no
      // universal list route is exposed. Keep the proven kind/name without
      // fabricating a setup or list URL.
      result.sourceStatus = 'partial';
      result.source = {
        provenance: 'definition-metadata', reason: 'native-record-route-not-exposed', status: 'partial',
        value: { internalId: sourceType!, kind: 'standard-record', label: sourceLabel },
      };
    } else {
      result.sourceStatus = 'unresolved';
      result.source = { provenance: 'definition-metadata', reason: 'native-source-mapping-unverified', status: 'unresolved' };
    }
  }
  const storeValueNodes = read('storevalue');
  const storeValue = scalar('storevalue');
  result.storage = !storeValueNodes.length
    ? { provenance: 'definition-metadata', reason: 'store-value-not-exposed', status: 'not-exposed' }
    : storeValueNodes.length === 1 && /^[TF]$/.test(storeValue || '')
      ? { provenance: 'definition-metadata', status: 'resolved', value: storeValue === 'T' }
      : { provenance: 'definition-metadata', reason: 'native-store-value-shape-unverified', status: 'unrecognized' };
  if (scalar('isformula') === 'T') {
    const formula = scalar('defaultvalue');
    if (formula) result.formula = formula.slice(0, 100_000);
  }
  return result;
}

const POSITIVE_ID = /^[1-9]\d{0,19}$/;
const MAX_SELECTED_VALUES = 500;
const MAX_SELECTED_LABEL = 2_000;

function isAssociatedFieldRoot(root: Element, fieldId: string): boolean {
  if (root.getAttribute('data-field-name') === fieldId || root.getAttribute('data-fieldid') === fieldId
    || root.getAttribute('data-field-id') === fieldId || root.getAttribute('name') === fieldId) return true;
  return [fieldId, `${fieldId}_fs`, `${fieldId}_fs_lbl`, `${fieldId}_lbl`, `${fieldId}_val`].includes(root.id);
}

function selectedInputRoot(fieldRoot: Element): Element | undefined {
  if (fieldRoot.getAttribute('data-nsps-type') === 'field_input') return fieldRoot;
  const inputs = Array.from(fieldRoot.querySelectorAll('[data-nsps-type="field_input"]'))
    .filter((node) => node.closest('[data-field-name]') === fieldRoot);
  return inputs.length === 1 ? inputs[0] : undefined;
}

function normalizeSelectedText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, MAX_SELECTED_LABEL);
}

function selectedTextSegments(root: Element): string[] {
  const segments: string[] = [];
  let current = '';
  const flush = (): void => {
    const text = normalizeSelectedText(current);
    if (text) segments.push(text);
    current = '';
  };
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) { current += ` ${node.textContent || ''}`; return; }
    if (!(node instanceof Element)) return;
    if (node.localName === 'br') { flush(); return; }
    if (['script', 'style', 'svg', 'title', 'button'].includes(node.localName)
      || node.getAttribute('aria-hidden') === 'true'
      || (node instanceof HTMLInputElement && node.type === 'hidden')) return;
    for (const child of Array.from(node.childNodes)) visit(child);
  };
  for (const child of Array.from(root.childNodes)) visit(child);
  flush();
  return segments.slice(0, MAX_SELECTED_VALUES);
}

function normalizeNativeSelectedRecordLink(
  href: string,
  pageUrl: string,
  source: CustomFieldSourceTarget | undefined,
): CustomFieldSelectedValueDestination | undefined {
  const url = resolveSameOriginNetSuiteHttpsUrl(href, pageUrl);
  if (!url || url.hash || !/^\/app\/.+\.nl$/i.test(url.pathname)
    || /^\/app\/site\/hosting\/(?:scriptlet|restlet)\.nl$/i.test(url.pathname)
    || url.searchParams.getAll('id').length !== 1 || !POSITIVE_ID.test(url.searchParams.get('id') || '')
    || url.searchParams.has('e')) return undefined;
  for (const key of url.searchParams.keys()) {
    if (!['id', 'rectype', 'whence'].includes(key) || url.searchParams.getAll(key).length !== 1) return undefined;
  }
  if (url.searchParams.has('whence') && url.searchParams.get('whence') !== '') return undefined;
  if (source?.kind === 'custom-record') {
    if (url.pathname !== '/app/common/custom/custrecordentry.nl'
      || url.searchParams.getAll('rectype').length !== 1
      || url.searchParams.get('rectype') !== source.internalId) return undefined;
  } else if (url.searchParams.has('rectype') && !POSITIVE_ID.test(url.searchParams.get('rectype') || '')) return undefined;
  return { href: url.href, kind: 'record', text: '', value: url.searchParams.get('id')! };
}

/**
 * Read selected destinations only from the exact native field value wrapper.
 * Existing native record anchors remain authoritative. Custom-list values have
 * no per-entry page in the observed view shape, so each visible selection opens
 * the independently evidenced list definition rather than a guessed fragment.
 */
export function readCustomFieldSelectedValues(
  relation: CustomFieldRelations,
  fieldId: string,
  fieldRoot: Element,
  pageUrl: string,
): CustomFieldRelations {
  const notExposed: CustomFieldEvidence<readonly CustomFieldSelectedValueDestination[]> = {
    provenance: 'none', reason: 'selected-values-not-exposed', status: 'not-exposed',
  };
  if (!isAssociatedFieldRoot(fieldRoot, fieldId)) return { ...relation, selectedValues: notExposed };
  const inputRoot = selectedInputRoot(fieldRoot);
  if (!inputRoot) return { ...relation, selectedValues: notExposed };

  const anchors = Array.from(inputRoot.querySelectorAll<HTMLAnchorElement>('a[href]'));
  if (anchors.length) {
    const values: CustomFieldSelectedValueDestination[] = [];
    let rejected = 0;
    const seen = new Set<string>();
    for (const anchor of anchors.slice(0, MAX_SELECTED_VALUES + 1)) {
      const destination = normalizeNativeSelectedRecordLink(anchor.getAttribute('href') || '', pageUrl, relation.source.value);
      const text = normalizeSelectedText(anchor.textContent || '');
      if (!destination || !text || seen.has(destination.href)) { rejected += 1; continue; }
      destination.text = text;
      seen.add(destination.href);
      values.push(destination);
    }
    if (!values.length) return { ...relation, selectedValues: {
      provenance: 'native-field-value-link', reason: 'selected-value-link-unrecognized', status: 'unrecognized',
    } };
    return { ...relation, selectedValues: {
      provenance: 'native-field-value-link', status: rejected || anchors.length > MAX_SELECTED_VALUES ? 'partial' : 'resolved', value: values,
      ...(rejected || anchors.length > MAX_SELECTED_VALUES ? { reason: 'selected-value-link-unrecognized' as const } : {}),
    } };
  }

  if (relation.source.status === 'resolved' && relation.source.value?.kind === 'custom-list' && relation.source.value.href) {
    const valueRoot = inputRoot.querySelector('[data-fieldtype="select"], [data-fieldtype="multiselect"]') || inputRoot;
    const values = selectedTextSegments(valueRoot).map((text) => ({
      href: relation.source.value!.href!, kind: 'custom-list' as const, text,
    }));
    return { ...relation, selectedValues: {
      provenance: 'native-field-value-text', status: 'resolved', value: values,
    } };
  }

  const visibleText = normalizeSelectedText(inputRoot.textContent || '');
  return { ...relation, selectedValues: visibleText ? notExposed : {
    provenance: 'native-field-value-text', status: 'resolved', value: [],
  } };
}
