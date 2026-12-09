export const DISPOSABLE_UAT_MARKER_PATTERN = /\bNSP-UAT-\d{8}-\d{4}-[a-z0-9-]+\b/i;

const MARKER_FIELD_IDS = new Set([
  'memo',
  'comments',
  'comment',
  'message',
  'custbody_nsp_uat_marker',
  'custrecord_nsp_uat_marker',
]);

export interface DisposableMarkerField {
  id: string;
  text?: string;
  value?: string;
}

export interface DisposableMarkerEvidence {
  fieldId: string;
  marker: string;
  source: 'text' | 'value';
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function randomSuffix(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const values = new Uint32Array(2);
    crypto.getRandomValues(values);
    return Array.from(values, (value) => value.toString(36)).join('').slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}

export function createDisposableUatMarker(date = new Date(), suffix = randomSuffix()): string {
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const mi = pad(date.getMinutes());
  return `NSP-UAT-${yyyy}${mm}${dd}-${hh}${mi}-${suffix.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 12) || 'run'}`;
}

export function extractDisposableUatMarker(value: unknown): string | undefined {
  const match = String(value ?? '').match(DISPOSABLE_UAT_MARKER_PATTERN);
  return match?.[0];
}

export function isDisposableMarkerField(fieldId: string): boolean {
  const normalized = fieldId.trim().toLowerCase();
  return MARKER_FIELD_IDS.has(normalized) || normalized.includes('memo') || normalized.includes('comment');
}

export function findDisposableMarkerEvidence(fields: readonly DisposableMarkerField[]): DisposableMarkerEvidence | undefined {
  for (const field of fields) {
    if (!isDisposableMarkerField(field.id)) continue;
    const valueMarker = extractDisposableUatMarker(field.value);
    if (valueMarker) return { fieldId: field.id, marker: valueMarker, source: 'value' };
    const textMarker = extractDisposableUatMarker(field.text);
    if (textMarker) return { fieldId: field.id, marker: textMarker, source: 'text' };
  }
  return undefined;
}

export function markerMatches(value: unknown, marker: string): boolean {
  return Boolean(marker) && String(value ?? '').toLowerCase().includes(marker.toLowerCase());
}

export function isDeleteConfirmationValid(recordId: string, confirmation: string): boolean {
  return confirmation.trim() === `DELETE ${recordId}`;
}
