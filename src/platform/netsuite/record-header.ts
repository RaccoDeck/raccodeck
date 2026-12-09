import { normalizeTextLimited } from '../../core/utils/text';

export interface RecordHeaderValue {
  readonly availability: 'available' | 'missing' | 'ambiguous';
  readonly value: string;
}

export interface RecordHeaderEvidence {
  readonly entity: RecordHeaderValue;
  readonly status: RecordHeaderValue;
  readonly title: RecordHeaderValue;
}

const STATUS_SELECTORS = [
  '#status_val', '.uir-status-val', '.uir-record-status',
  '[data-automation-id="header-title-wrapper"] .ns-ui-toolkit-header__status .ns-ui-toolkit-badge__text',
];
const ENTITY_SELECTORS = [
  '#entity_display', '.uir-entity-name', '#entity_val',
  '[data-field-name="entity"] .uir-field', '[data-field-name="entity"] a',
];
const TITLE_SELECTORS = [
  '[data-automation-id="ns-ui-header-title-text"]', '.uir-page-title .title',
  'h1.uir-record-type', 'h1.title',
];
const CONTEXTUAL_SELECTOR = '[data-automation-id="contextual-info-with-label"]';
const OWNED_SELECTOR = '[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot]';

/** Native structures only. Used by consumers to filter shared DOM notifications. */
export const RECORD_HEADER_CONTEXT_SELECTOR = [
  ...STATUS_SELECTORS, ...ENTITY_SELECTORS, ...TITLE_SELECTORS,
  CONTEXTUAL_SELECTOR, '[data-automation-id="header-title-wrapper"]',
  '.uir-page-title', '.title_records', '.uir-record-name', '[data-widget="PageTitle"]', 'iframe',
].join(',');

function readNativeText(element: Element): string {
  if (element.closest(OWNED_SELECTOR)) return '';
  if (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA') {
    return normalizeTextLimited((element as HTMLInputElement).value, 2_000);
  }
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll(OWNED_SELECTOR).forEach((node) => node.remove());
  return normalizeTextLimited(copy.textContent, 2_000);
}

function collectValues(doc: Document, selectors: readonly string[]): string[] {
  return Array.from(doc.querySelectorAll(selectors.join(','))).map(readNativeText).filter(Boolean);
}

function resolveValue(values: readonly string[]): RecordHeaderValue {
  const unique = [...new Set(values)];
  if (unique.length === 1) return { availability: 'available', value: unique[0] };
  return { availability: unique.length ? 'ambiguous' : 'missing', value: '' };
}

/** Read-only interpretation; conflicting host/frame evidence is never guessed. */
export function readRecordHeaderEvidence(doc: Document, supplementalDocument?: Document): RecordHeaderEvidence {
  const documents = [...new Set([doc, supplementalDocument].filter((value): value is Document => Boolean(value)))];
  const statuses: string[] = [];
  const entities: string[] = [];
  const titles: string[] = [];
  for (const target of documents) {
    statuses.push(...collectValues(target, STATUS_SELECTORS));
    entities.push(...collectValues(target, ENTITY_SELECTORS));
    titles.push(...collectValues(target, TITLE_SELECTORS));
    // Label fallback is explicitly limited to the observed EN/FR contextual profile.
    for (const context of Array.from(target.querySelectorAll(CONTEXTUAL_SELECTOR)).slice(0, 40)) {
      const label = normalizeTextLimited(context.querySelector('label')?.textContent, 80)
        .replace(/\s*:\s*$/, '').toLowerCase();
      if (!['customer', 'vendor', 'entity', 'client', 'fournisseur', 'entité'].includes(label)) continue;
      const value = context.querySelector('a, .ns-ui-toolkit-link');
      if (value) entities.push(readNativeText(value));
    }
  }
  return { status: resolveValue(statuses), entity: resolveValue(entities.filter(Boolean)), title: resolveValue(titles) };
}
