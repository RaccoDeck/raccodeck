import type { SourceCreditReference } from '../../core/source-credit-contract';

export const moduleInspirations: readonly SourceCreditReference[] = [
  { sourceId: 'netsuite-scripted-records' },
  { sourceId: 'netsuite-record-scripts' },
  { sourceId: 'suitepreferences-for-netsuite' },
  { sourceId: 'suiteadvanced-for-netsuite' },
] as const;
