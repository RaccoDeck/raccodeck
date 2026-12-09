import type { RecordEditSaveIdentity } from '../write/record-edit-save-continuation';
import { resolveSameOriginNetSuiteHttpsUrl } from '../netsuite/hosts';

export interface RecordActionIdentity extends RecordEditSaveIdentity { contentUrl: string; }
export function isRecordActionIdentity(value: unknown): value is RecordActionIdentity {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).sort().join(',') !== 'accountId,contentUrl,recordId,recordType,roleId') return false;
  try {
    const url = typeof v.contentUrl === 'string' && resolveSameOriginNetSuiteHttpsUrl(v.contentUrl, v.contentUrl);
    return Boolean(url && typeof v.accountId === 'string' && /^[a-z\d_-]{1,80}$/i.test(v.accountId)
      && url.hostname.startsWith(v.accountId.toLowerCase().replace(/_/g, '-') + '.')
      && typeof v.roleId === 'string' && /^[1-9]\d{0,19}$/.test(v.roleId)
      && typeof v.recordId === 'string' && /^[1-9]\d{0,19}$/.test(v.recordId)
      && typeof v.recordType === 'string' && /^[a-z][a-z\d_]{0,99}$/i.test(v.recordType));
  } catch { return false; }
}
