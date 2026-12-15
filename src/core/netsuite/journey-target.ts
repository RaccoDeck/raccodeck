import { resolveSameOriginNetSuiteHttpsUrl } from './hosts';
import { getNextRecordRoute } from './record-context';
import { journeyNextSlugs } from './journey-next-routes';

const journeyNextTypes = new Set(journeyNextSlugs.map(slug => slug.replace(/-/g, '')));

export function isJourneyNextRecordType(type: string): boolean {
  return journeyNextTypes.has(type);
}

function isReadOnly(url: URL): boolean {
  return !url.hash && ['e', 'edit'].every(key =>
    url.searchParams.getAll(key).every(value => /^(?:f|false|0)$/i.test(value)));
}

export function getJourneyNextTarget(raw: string): { recordType: string; recordId: string } | undefined {
  const url = resolveSameOriginNetSuiteHttpsUrl(raw, raw);
  if (!url || !/^\/next\/[a-z-]+\/[1-9]\d{0,19}\/?$/.test(url.pathname) || !isReadOnly(url)) return;
  const route = getNextRecordRoute(url);
  if (!route?.recordId || !route.transaction || !isJourneyNextRecordType(route.recordType)
    || url.searchParams.getAll('id').some(value => value !== route.recordId)) return;
  return { recordId: route.recordId, recordType: route.recordType };
}

export const TRANSACTION_JOURNEY_FILE_TYPES: Record<string, string> = {
  cashsale: 'cashsale',
  custcred: 'creditmemo',
  customercredit: 'creditmemo',
  customerpayment: 'customerpayment',
  custinvc: 'invoice',
  custpymt: 'customerpayment',
  estimate: 'estimate',
  invoice: 'invoice',
  itemfulfillment: 'itemfulfillment',
  itemship: 'itemfulfillment',
  itemrcpt: 'itemreceipt',
  opprtnty: 'opportunity',
  opportunity: 'opportunity',
  returnauthorization: 'returnauthorization',
  rtnauth: 'returnauthorization',
  salesord: 'salesorder',
  salesorder: 'salesorder',
};

export function getJourneyNativeTarget(raw: string): { recordType: string; recordId: string } | undefined {
  const url = resolveSameOriginNetSuiteHttpsUrl(raw, raw);
  if (!url || !isReadOnly(url) || !/^\/app\/accounting\/transactions\/[a-z]+\.nl$/.test(url.pathname)
    || url.searchParams.getAll('classicIframe').join() !== 'T' || url.searchParams.getAll('id').length !== 1) return;
  const recordId = url.searchParams.get('id')!;
  const file = url.pathname.split('/').pop()!.slice(0, -3);
  const recordType = TRANSACTION_JOURNEY_FILE_TYPES[file];
  return isJourneyNextRecordType(recordType) && /^[1-9]\d{0,19}$/.test(recordId) ? { recordType, recordId } : undefined;
}
