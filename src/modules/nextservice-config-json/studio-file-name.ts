/**
 * Sanitizes a configuration name for OS file download, stripping forbidden filesystem
 * characters (/ \ : * ? " < > |) and collapsing spaces.
 */
export function sanitizeConfigurationFileName(
  configName?: string,
  isOriginal = false,
  fallback = 'fsm-configuration',
): string {
  const base = (configName || '').trim();
  if (!base) {
    return isOriginal ? `${fallback}-original.json` : `${fallback}.json`;
  }
  const cleaned = base.replace(/[/\\:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim();
  const target = cleaned || fallback;
  return isOriginal ? `${target} — original.json` : `${target}.json`;
}
