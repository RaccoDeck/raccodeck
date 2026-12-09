/** A missing observation is not an explicit None permission. */
export const PERMISSION_LEVEL_RANK = Object.freeze({ None: 0, View: 1, Create: 2, Edit: 3, Full: 4 });
export type KnownPermissionLevel = keyof typeof PERMISSION_LEVEL_RANK;
export type ObservedPermissionLevel = KnownPermissionLevel | 'Unknown';
export function observePermissionLevel(value: unknown): ObservedPermissionLevel {
  return typeof value === 'string' && Object.hasOwn(PERMISSION_LEVEL_RANK, value) ? value as KnownPermissionLevel : 'Unknown';
}
