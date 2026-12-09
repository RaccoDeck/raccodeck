export function isValidFeatureStorageId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,127}$/.test(value);
}

export function isSafeLegacyStorageKey(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= 256
    && !/[\u0000-\u001f\u007f]/.test(value)
    && value !== '__proto__'
    && value !== 'constructor'
    && value !== 'prototype';
}

/** Canonical exact comparison without conflating absence, false and empty maps. */
export function serializePresetRawState(value: unknown): string {
  const normalize = (input: unknown, depth: number): unknown => {
    if (depth > 32) throw new Error('Preset state nesting limit exceeded.');
    if (input === null || typeof input === 'string' || typeof input === 'boolean') return input;
    if (typeof input === 'number' && Number.isFinite(input)) return input;
    if (Array.isArray(input)) return input.map(item => normalize(item, depth + 1));
    if (!input || typeof input !== 'object'
      || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) {
      throw new Error('Invalid raw preset state.');
    }
    return Object.fromEntries(Object.entries(input).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => {
      if (!isSafeLegacyStorageKey(key)) throw new Error('Invalid raw preset key.');
      return [key, normalize(item, depth + 1)];
    }));
  };
  return JSON.stringify(normalize(value, 0));
}
