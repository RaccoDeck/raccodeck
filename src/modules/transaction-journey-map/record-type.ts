const TRANSACTION_FILE_TO_RECORD_TYPE: Record<string, string> = {
  // Order to Cash
  cashrfnd: 'cashrefund',
  cashrefund: 'cashrefund',
  cashsale: 'cashsale',
  custcred: 'creditmemo',
  customercredit: 'creditmemo',
  customerpayment: 'customerpayment',
  customerrefund: 'customerrefund',
  custinvc: 'invoice',
  custpymt: 'customerpayment',
  custrfnd: 'customerrefund',
  estimate: 'estimate',
  invoice: 'invoice',
  itemfulfillment: 'itemfulfillment',
  itemship: 'itemfulfillment',
  opportunity: 'opportunity',
  opprtnty: 'opportunity',
  returnauthorization: 'returnauthorization',
  rtnauth: 'returnauthorization',
  salesord: 'salesorder',
  salesorder: 'salesorder',

  // Procure to Pay
  itemrcpt: 'itemreceipt',
  itemreceipt: 'itemreceipt',
  purchaserequisition: 'purchaserequisition',
  purchaseorder: 'purchaseorder',
  purchord: 'purchaseorder',
  purchreq: 'purchaserequisition',
  vendauth: 'vendorreturnauthorization',
  vendbill: 'vendorbill',
  vendcred: 'vendorcredit',
  vendorbill: 'vendorbill',
  vendorcredit: 'vendorcredit',
  vendorpayment: 'vendorpayment',
  vendorreturnauthorization: 'vendorreturnauthorization',
  vendpymt: 'vendorpayment',
};

export function normalizeTransactionRecordType(value: string | undefined): string | undefined {
  const normalized = value?.toLowerCase().replace(/\.nl$/i, '').replace(/[^a-z0-9]/g, '');
  if (!normalized) return undefined;
  return TRANSACTION_FILE_TO_RECORD_TYPE[normalized] ?? normalized;
}

export { getJourneyNextTarget, isJourneyNextRecordType } from '../../core/netsuite/journey-target';
