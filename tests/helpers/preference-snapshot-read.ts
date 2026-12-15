const snapshotKeys = ['featureToggles', 'featureSettings', 'featureSettingsVersions', 'featureToggleMigrationVersion'];

export function isPreferenceSnapshotRead(keys: unknown): boolean {
  return Array.isArray(keys) && keys.length === snapshotKeys.length && snapshotKeys.every(key => keys.includes(key));
}
