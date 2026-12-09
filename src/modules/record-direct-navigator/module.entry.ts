import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';

export type DirectRecordType =
  | 'contact'
  | 'customer'
  | 'employee'
  | 'entity'
  | 'invoice'
  | 'item'
  | 'lead'
  | 'purchaseorder'
  | 'salesorder'
  | 'script'
  | 'search'
  | 'transaction'
  | 'vendor'
  | 'vendorbill'
  | 'customrecord'
  | 'customtransaction';

export interface DirectRecordNavigationInput {
  customRecordTypeId?: string;
  customTransactionTypeId?: string;
  edit?: boolean;
  internalId: string;
  recordType: string;
  url: string;
}

export type DirectRecordNavigationResult =
  | { ok: true; recordType: DirectRecordType; url: string }
  | { ok: false; reason: 'invalid-custom-record-type' | 'invalid-custom-transaction-type' | 'invalid-internal-id' | 'invalid-origin' | 'unsupported-record-type' };

interface RecordRoute {
  aliases: string[];
  path: string;
  query?: Readonly<Record<string, string>>;
  type: Exclude<DirectRecordType, 'customrecord'>;
}

const RECORD_ROUTES: RecordRoute[] = [
  { aliases: ['contact'], path: '/app/common/entity/contact.nl', type: 'contact' },
  { aliases: ['customer', 'custjob'], path: '/app/common/entity/custjob.nl', type: 'customer' },
  { aliases: ['employee'], path: '/app/common/entity/employee.nl', type: 'employee' },
  { aliases: ['entity'], path: '/app/common/entity/entity.nl', type: 'entity' },
  { aliases: ['invoice', 'custinvc'], path: '/app/accounting/transactions/custinvc.nl', type: 'invoice' },
  { aliases: ['item'], path: '/app/common/item/item.nl', type: 'item' },
  { aliases: ['lead'], path: '/app/common/entity/custjob.nl', type: 'lead' },
  { aliases: ['purchaseorder', 'purchase order', 'purchord'], path: '/app/accounting/transactions/purchord.nl', type: 'purchaseorder' },
  { aliases: ['salesorder', 'sales order', 'salesord'], path: '/app/accounting/transactions/salesord.nl', type: 'salesorder' },
  { aliases: ['script'], path: '/app/common/scripting/script.nl', type: 'script' },
  { aliases: ['search', 'saved search', 'savedsearch'], path: '/app/common/search/search.nl', query: { cu: 'T', e: 'T' }, type: 'search' },
  { aliases: ['transaction'], path: '/app/accounting/transactions/transaction.nl', type: 'transaction' },
  { aliases: ['vendor'], path: '/app/common/entity/vendor.nl', type: 'vendor' },
  { aliases: ['vendorbill', 'vendor bill', 'vendbill'], path: '/app/accounting/transactions/vendbill.nl', type: 'vendorbill' },
];

export const directRecordTypeOptions: ReadonlyArray<{ labelKey: string; value: DirectRecordType }> = [
  { labelKey: 'recordDirectNavigatorTypeCustomer', value: 'customer' },
  { labelKey: 'recordDirectNavigatorTypeVendor', value: 'vendor' },
  { labelKey: 'recordDirectNavigatorTypeEmployee', value: 'employee' },
  { labelKey: 'recordDirectNavigatorTypeContact', value: 'contact' },
  { labelKey: 'recordDirectNavigatorTypeLead', value: 'lead' },
  { labelKey: 'recordDirectNavigatorTypeEntity', value: 'entity' },
  { labelKey: 'recordDirectNavigatorTypeTransaction', value: 'transaction' },
  { labelKey: 'recordDirectNavigatorTypeSalesOrder', value: 'salesorder' },
  { labelKey: 'recordDirectNavigatorTypeInvoice', value: 'invoice' },
  { labelKey: 'recordDirectNavigatorTypePurchaseOrder', value: 'purchaseorder' },
  { labelKey: 'recordDirectNavigatorTypeVendorBill', value: 'vendorbill' },
  { labelKey: 'recordDirectNavigatorTypeItem', value: 'item' },
  { labelKey: 'recordDirectNavigatorTypeSearch', value: 'search' },
  { labelKey: 'recordDirectNavigatorTypeScript', value: 'script' },
  { labelKey: 'recordDirectNavigatorTypeCustomRecord', value: 'customrecord' },
  { labelKey: 'recordDirectNavigatorTypeCustomTransaction', value: 'customtransaction' },
];

function normalizedRecordType(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

function isPositiveInternalId(value: string | undefined): value is string {
  return Boolean(value && /^[1-9]\d*$/.test(value.trim()));
}

function resolveOrigin(urlLike: string): string | undefined {
  try {
    const parsed = new URL(urlLike);
    return parsed.protocol === 'https:' && isNetSuiteHostname(parsed.hostname)
      ? parsed.origin
      : undefined;
  } catch {
    return undefined;
  }
}

export function buildDirectRecordNavigation(input: DirectRecordNavigationInput): DirectRecordNavigationResult {
  const origin = resolveOrigin(input.url);
  if (!origin) return { ok: false, reason: 'invalid-origin' };
  if (!isPositiveInternalId(input.internalId)) return { ok: false, reason: 'invalid-internal-id' };

  const typeValue = normalizedRecordType(input.recordType);
  const query = new URLSearchParams({ id: input.internalId.trim() });
  if (input.edit) query.set('e', 'T');

  if (typeValue === 'customrecord') {
    if (!isPositiveInternalId(input.customRecordTypeId)) return { ok: false, reason: 'invalid-custom-record-type' };
    query.set('rectype', input.customRecordTypeId.trim());
    return { ok: true, recordType: 'customrecord', url: `${origin}/app/common/custom/custrecordentry.nl?${query}` };
  }

  if (typeValue === 'customtransaction') {
    if (!isPositiveInternalId(input.customTransactionTypeId)) return { ok: false, reason: 'invalid-custom-transaction-type' };
    query.set('customtype', input.customTransactionTypeId.trim());
    return { ok: true, recordType: 'customtransaction', url: `${origin}/app/accounting/transactions/custom.nl?${query}` };
  }

  const route = RECORD_ROUTES.find(({ aliases }) => aliases.some((alias) => normalizedRecordType(alias) === typeValue));
  if (!route) return { ok: false, reason: 'unsupported-record-type' };
  for (const [key, value] of Object.entries(route.query ?? {})) query.set(key, value);
  return { ok: true, recordType: route.type, url: `${origin}${route.path}?${query}` };
}

function appendLabelledInput(root: HTMLElement, labelText: string, testId: string): HTMLInputElement {
  const ownerDocument = root.ownerDocument;
  const label = ownerDocument.createElement('label');
  label.textContent = labelText;
  const input = ownerDocument.createElement('input');
  input.type = 'text';
  input.inputMode = 'numeric';
  input.autocomplete = 'off';
  input.dataset.testid = testId;
  label.append(input);
  root.append(label);
  return input;
}

export function renderRecordDirectNavigatorPanel(container: HTMLElement, context: FeatureContext): void {
  const panelDocument = container.ownerDocument;
  const root = panelDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = panelDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = t('recordDirectNavigatorSummary', 'Build an explicit same-account NetSuite record link. No search, data read, or write is performed.');
  root.append(summary);

  const typeLabel = panelDocument.createElement('label');
  typeLabel.textContent = t('recordDirectNavigatorTypeLabel', 'Record type');
  const type = panelDocument.createElement('select');
  type.dataset.testid = 'direct-record-type';
  for (const option of directRecordTypeOptions) {
    const element = panelDocument.createElement('option');
    element.value = option.value;
    element.textContent = t(option.labelKey, option.value);
    type.append(element);
  }
  typeLabel.append(type);
  root.append(typeLabel);

  const internalId = appendLabelledInput(root, t('recordDirectNavigatorIdLabel', 'Internal ID'), 'direct-record-id');
  const customRecordTypeId = appendLabelledInput(root, t('recordDirectNavigatorCustomTypeLabel', 'Custom record type internal ID'), 'direct-record-custom-type');
  const customTransactionTypeId = appendLabelledInput(root, t('recordDirectNavigatorCustomTransactionTypeLabel', 'Custom transaction type internal ID'), 'direct-record-custom-transaction-type');
  const editLabel = panelDocument.createElement('label');
  const edit = panelDocument.createElement('input');
  edit.type = 'checkbox';
  edit.dataset.testid = 'direct-record-edit';
  editLabel.append(edit, ` ${t('recordDirectNavigatorEditModeLabel', 'Open NetSuite’s native edit page')}`);
  root.append(editLabel);

  const notice = panelDocument.createElement('p');
  notice.className = 'muted';
  root.append(notice);
  const link = panelDocument.createElement('a');
  link.target = '_blank';
  link.rel = 'noreferrer';
  link.dataset.testid = 'direct-record-open';
  link.textContent = t('recordDirectNavigatorOpenButton', 'Open record');
  root.append(link);

  const update = () => {
    const customRecord = type.value === 'customrecord';
    const customTransaction = type.value === 'customtransaction';
    customRecordTypeId.disabled = !customRecord;
    customRecordTypeId.parentElement!.hidden = !customRecord;
    customTransactionTypeId.disabled = !customTransaction;
    customTransactionTypeId.parentElement!.hidden = !customTransaction;
    const result = buildDirectRecordNavigation({
      customRecordTypeId: customRecordTypeId.value,
      customTransactionTypeId: customTransactionTypeId.value,
      edit: edit.checked,
      internalId: internalId.value,
      recordType: type.value,
      url: context.url,
    });
    if (result.ok) {
      link.href = result.url;
      link.removeAttribute('aria-disabled');
      notice.textContent = result.url;
      return;
    }
    link.removeAttribute('href');
    link.setAttribute('aria-disabled', 'true');
    notice.textContent = result.reason === 'invalid-custom-record-type'
      ? t('recordDirectNavigatorCustomTypeHelp', 'Enter the positive numeric internal ID of the custom record type.')
      : result.reason === 'invalid-custom-transaction-type'
        ? t('recordDirectNavigatorCustomTransactionTypeHelp', 'Enter the positive numeric internal ID of the custom transaction type.')
        : t('recordDirectNavigatorIdHelp', 'Enter a positive numeric internal ID to build the record link.');
  };
  type.addEventListener('change', update);
  internalId.addEventListener('input', update);
  customRecordTypeId.addEventListener('input', update);
  customTransactionTypeId.addEventListener('input', update);
  edit.addEventListener('change', update);

  container.textContent = '';
  container.append(root);
  update();
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'record-direct-navigator', context });
  },
  renderPanel(container, context) {
    renderRecordDirectNavigatorPanel(container, context);
  },
};

export default entry;
