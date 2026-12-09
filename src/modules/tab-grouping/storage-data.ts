import type { TabGroupingGroupColor } from './ownership';

const GROUP_COLORS = new Set(['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange']);

export function isTabGroupingGroupColor(value: unknown): value is TabGroupingGroupColor {
  return typeof value === 'string' && GROUP_COLORS.has(value);
}

/** Module-local storage schema reader. Never evaluate accessors or normalize invalid data. */
export function readTabGroupingDataRecord(
  value: unknown,
  allowedKeys: readonly string[],
): Record<string, unknown> | null {
  try {
    if (typeof value !== 'object' || value === null) return null;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const keys = Reflect.ownKeys(value);
    if (keys.some((key) => typeof key !== 'string' || !allowedKeys.includes(key))) return null;
    const record: Record<string, unknown> = Object.create(null);
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !('value' in descriptor)) return null;
      record[key as string] = descriptor.value;
    }
    return record;
  } catch {
    return null;
  }
}
