import { describe, expect, it } from 'vitest';
import { getNetSuiteRecordLink, isValidRecordId } from '../src/modules/suiteql-scratchpad-readonly/record-links';

describe('suiteql record links', () => {
  describe('isValidRecordId', () => {
    it('accepts positive integer numbers and numeric strings', () => {
      expect(isValidRecordId(1)).toBe(true);
      expect(isValidRecordId(45678)).toBe(true);
      expect(isValidRecordId('123')).toBe(true);
    });

    it('rejects non-numeric values, negative numbers, decimals, and empty inputs', () => {
      expect(isValidRecordId(0)).toBe(false);
      expect(isValidRecordId(-5)).toBe(false);
      expect(isValidRecordId(12.34)).toBe(false);
      expect(isValidRecordId('')).toBe(false);
      expect(isValidRecordId('abc')).toBe(false);
      expect(isValidRecordId('123a')).toBe(false);
      expect(isValidRecordId(null)).toBe(false);
      expect(isValidRecordId(undefined)).toBe(false);
      expect(isValidRecordId({})).toBe(false);
    });
  });

  describe('getNetSuiteRecordLink', () => {
    it('resolves entity and customer columns to /app/common/entity/custjob.nl', () => {
      expect(getNetSuiteRecordLink('entity', '100')).toBe('/app/common/entity/custjob.nl?id=100');
      expect(getNetSuiteRecordLink('customer_id', 200)).toBe('/app/common/entity/custjob.nl?id=200');
      expect(getNetSuiteRecordLink('customer', '300')).toBe('/app/common/entity/custjob.nl?id=300');
    });

    it('resolves vendor columns to /app/common/entity/vendor.nl', () => {
      expect(getNetSuiteRecordLink('vendor', 400)).toBe('/app/common/entity/vendor.nl?id=400');
      expect(getNetSuiteRecordLink('vendor_id', '500')).toBe('/app/common/entity/vendor.nl?id=500');
    });

    it('resolves employee columns to /app/common/entity/employee.nl', () => {
      expect(getNetSuiteRecordLink('employee', 600)).toBe('/app/common/entity/employee.nl?id=600');
      expect(getNetSuiteRecordLink('supervisor_id', '700')).toBe('/app/common/entity/employee.nl?id=700');
    });

    it('resolves item columns to /app/common/item/item.nl', () => {
      expect(getNetSuiteRecordLink('item', 800)).toBe('/app/common/item/item.nl?id=800');
      expect(getNetSuiteRecordLink('item_id', '900')).toBe('/app/common/item/item.nl?id=900');
    });

    it('resolves transaction and order columns to /app/accounting/transactions/transaction.nl', () => {
      expect(getNetSuiteRecordLink('transaction', 1000)).toBe('/app/accounting/transactions/transaction.nl?id=1000');
      expect(getNetSuiteRecordLink('transaction_id', '1001')).toBe('/app/accounting/transactions/transaction.nl?id=1001');
      expect(getNetSuiteRecordLink('createdfrom', 1002)).toBe('/app/accounting/transactions/transaction.nl?id=1002');
      expect(getNetSuiteRecordLink('order_id', 1003)).toBe('/app/accounting/transactions/transaction.nl?id=1003');
    });

    it('resolves account columns to /app/accounting/account/account.nl', () => {
      expect(getNetSuiteRecordLink('account', 55)).toBe('/app/accounting/account/account.nl?id=55');
      expect(getNetSuiteRecordLink('account_id', '56')).toBe('/app/accounting/account/account.nl?id=56');
    });

    it('resolves generic id or internalid to /app/common/entity/entity.nl fallback', () => {
      expect(getNetSuiteRecordLink('id', 123)).toBe('/app/common/entity/entity.nl?id=123');
      expect(getNetSuiteRecordLink('internalid', '456')).toBe('/app/common/entity/entity.nl?id=456');
    });

    it('returns null for non-record columns or invalid IDs', () => {
      expect(getNetSuiteRecordLink('quantity', 5)).toBeNull();
      expect(getNetSuiteRecordLink('amount', 100)).toBeNull();
      expect(getNetSuiteRecordLink('tranid', 'INV1234')).toBeNull();
      expect(getNetSuiteRecordLink('customer', 'invalid_id')).toBeNull();
    });
  });
});
