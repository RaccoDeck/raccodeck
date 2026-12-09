/**
 * Smart NetSuite record link resolution for SuiteQL query results.
 *
 * Inspired by Timothy Dietrich's SuiteQL Query Tool:
 * Automatically identifies record identifier columns and generates direct
 * URLs to NetSuite records when valid integer IDs are returned.
 */

export const RECORD_LINK_PATTERNS: Readonly<Record<string, string>> = Object.freeze({
  // Direct ID links
  id: '/app/common/entity/entity.nl?id=',
  internalid: '/app/common/entity/entity.nl?id=',

  // Entities & CRM
  account: '/app/accounting/account/account.nl?id=',
  appliedtotransaction: '/app/accounting/transactions/transaction.nl?id=',
  class: '/app/common/otherlists/classtype.nl?id=',
  classification: '/app/common/otherlists/classtype.nl?id=',
  contact: '/app/common/entity/contact.nl?id=',
  createdby: '/app/common/entity/employee.nl?id=',
  createdfrom: '/app/accounting/transactions/transaction.nl?id=',
  currency: '/app/common/multicurrency/currency.nl?id=',
  customer: '/app/common/entity/custjob.nl?id=',
  department: '/app/common/otherlists/departmenttype.nl?id=',
  employee: '/app/common/entity/employee.nl?id=',
  entity: '/app/common/entity/custjob.nl?id=',
  item: '/app/common/item/item.nl?id=',
  job: '/app/common/entity/custjob.nl?id=',
  lead: '/app/common/entity/custjob.nl?id=',
  location: '/app/common/otherlists/locationtype.nl?id=',
  order: '/app/accounting/transactions/transaction.nl?id=',
  partner: '/app/common/entity/partner.nl?id=',
  project: '/app/common/entity/custjob.nl?id=',
  prospect: '/app/common/entity/custjob.nl?id=',
  salesrep: '/app/common/entity/employee.nl?id=',
  subsidiary: '/app/common/otherlists/subsidiarytype.nl?id=',
  supervisor: '/app/common/entity/employee.nl?id=',
  taxitem: '/app/setup/tax/taxtype.nl?id=',
  transaction: '/app/accounting/transactions/transaction.nl?id=',
  unit: '/app/common/units/unitstype.nl?id=',
  vendor: '/app/common/entity/vendor.nl?id=',
});

const SUFFIXES = ['_id', 'id', '_internalid', 'internalid'] as const;

export function isValidRecordId(value: unknown): boolean {
  if (value === null || value === undefined || value === '') return false;
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 && Number.isSafeInteger(value);
  }
  const str = String(value).trim();
  if (!/^\d+$/.test(str)) return false;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0;
}

export function getNetSuiteRecordLink(columnName: string, value: unknown): string | null {
  if (!isValidRecordId(value)) return null;

  const col = String(columnName || '').trim().toLowerCase();
  if (!col) return null;

  // Direct match
  if (RECORD_LINK_PATTERNS[col]) {
    return `${RECORD_LINK_PATTERNS[col]}${encodeURIComponent(String(value).trim())}`;
  }

  // Suffix matching (e.g., customer_id, entityid, subsidiary_internalid)
  for (const suffix of SUFFIXES) {
    if (col.endsWith(suffix)) {
      const base = col.slice(0, -suffix.length);
      if (base && RECORD_LINK_PATTERNS[base]) {
        return `${RECORD_LINK_PATTERNS[base]}${encodeURIComponent(String(value).trim())}`;
      }
    }
  }

  return null;
}
