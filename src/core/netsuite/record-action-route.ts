/** Derived from native identity; route compatibility alone grants no action. */
export interface RecordActionRouteIdentity { readonly recordType: string; readonly recordId: string; }

/** Route continuity is a necessary guard, never record/session authorization. */
export function sameRecordActionRoute(before: string, after: string, identity?: RecordActionRouteIdentity): boolean {
  try {
    const a = new URL(before), b = new URL(after);
    const path = (u: URL) => u.pathname
      .replace(/^\/next(?=\/app\/)/, '')
      .replace(/\/edit\/(?=[^/]+)/i, '/')
      .replace(/\/edit\/?$/i, '')
      .replace(/\/$/, '');
    // Native edit/return navigation may change only these non-record parameters.
    // A new form or another unknown query context is an abandoned continuation.
    const query = (u: URL, omitCustomerStage = false) => JSON.stringify([...u.searchParams]
      .filter(([key]) => !['e', 'edit', 'whence'].includes(key) && !(omitCustomerStage && key === 'stage')).sort());
    if (a.origin !== b.origin || path(a) !== path(b) || a.hash !== b.hash) return false;
    if (query(a) === query(b)) return true;
    // NetSuite may add stage=Customer while entering the native Customer edit
    // page. Recognize only that directed transition with a bound native ID.
    // All other query changes retain the strict comparison above.
    return identity?.recordType === 'customer' && /^[1-9]\d{0,19}$/.test(identity.recordId)
      && a.pathname === '/app/common/entity/custjob.nl' && a.pathname === b.pathname
      && !isKnownRecordEditRoute(before) && isKnownRecordEditRoute(after)
      && a.searchParams.getAll('id').length === 1 && b.searchParams.getAll('id').length === 1
      && a.searchParams.get('id') === identity.recordId && b.searchParams.get('id') === identity.recordId
      && !a.searchParams.has('stage') && b.searchParams.getAll('stage').length === 1
      && b.searchParams.get('stage') === 'Customer' && query(a, true) === query(b, true);
  } catch { return false; }
}
export function isKnownRecordEditRoute(urlLike: string): boolean {
  try {
    const url = new URL(urlLike, typeof location !== 'undefined' ? location.href : 'https://system.netsuite.com');
    return url.searchParams.get('e')?.toLowerCase() === 't'
      || url.searchParams.get('edit')?.toLowerCase() === 't'
      || /\/edit(?:\/|$)/i.test(url.pathname);
  } catch { return false; }
}
