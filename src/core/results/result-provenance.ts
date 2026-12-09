/** Internal observation metadata; an estimate is not a verified account result. */
export interface ResultProvenance {
  source: string;
  asOf: string;
  state: 'verified' | 'estimated' | 'incomplete' | 'unknown' | 'stale';
  reason?: string;
}
