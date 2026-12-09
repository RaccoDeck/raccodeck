import type { SourceCreditReference } from '../../core/source-credit-contract';

// Preserve the source lineage of the Field Option Inspector editing workflow.
export const moduleInspirations: readonly SourceCreditReference[] = [
  { sourceId: 'netsuite-field-explorer' },
  { sourceId: 'netsuite-utils' },
  { sourceId: 'suitepreferences-for-netsuite' },
] as const;
