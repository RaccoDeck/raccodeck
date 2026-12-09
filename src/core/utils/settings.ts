/** Resolves a non-empty string setting to a normalized placement mode. */
export function resolvePlacementMode(
  settings: Record<string, string | number | boolean> | undefined,
  fallback: string,
): string {
  const value = settings?.placementMode;
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim().toLowerCase()
    : fallback;
}

/** Returns a boolean setting when explicitly set, otherwise its fallback. */
export function resolveBooleanSetting(
  settings: Record<string, string | number | boolean> | undefined,
  key: string,
  fallback: boolean,
): boolean {
  const value = settings?.[key];
  return typeof value === 'boolean' ? value : fallback;
}
