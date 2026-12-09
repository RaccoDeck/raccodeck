import type { SourceCreditReference } from '../../core/source-credit-contract';

export const moduleInspirations: readonly SourceCreditReference[] = [
  { sourceId: 'netsuite-transaction-tree' },
  { sourceId: 'netsuite-related-records' },
  { sourceId: 'netsuite-utils' },
  { sourceId: 'suitepreferences-for-netsuite' },
  { sourceId: 'suiteadvanced-for-netsuite' },
] as const;
