# Module settings versioning

The canonical module definition has two complementary settings parts:

- `module.manifest.ts` owns every current field, control type, allowed select
  value and default;
- `module.definition.ts` may own a declarative `settings` migration contract.

The contract never repeats the current settings schema. It only connects an
older stored shape to the manifest's current shape:

```ts
export default defineModule({
  manifest,
  status: 'experimental',
  catalogOrder: 10,
  settings: {
    version: 2,
    migrations: [
      {
        fromVersion: 0,
        toVersion: 1,
        operations: [
          { type: 'copy', from: 'legacyDensity', to: 'density' },
          { type: 'set-default', key: 'enabled' },
        ],
      },
      {
        fromVersion: 1,
        toVersion: 2,
        operations: [
          { type: 'rename', from: 'oldPlacement', to: 'placement' },
        ],
      },
    ],
  },
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
```

## Operation semantics

- `copy` writes the target only when it is absent and the source value matches
  the target definition in `manifest.settings`. The source is retained.
- `rename` follows the same rules, then removes the source only after a safe
  copy. If a target already exists, both values are retained.
- `set-default` reads the default from `manifest.settings` and writes it only
  when the field is absent. The migration contract cannot provide a second
  default.

Unknown fields and settings for unrelated modules are retained. Existing
targets, including values produced by an earlier fusion/import migration, are
never overwritten.

## Failure and compatibility rules

Migration is transactional per module. Every intermediate step runs on a copy;
if a version step is missing, none of that module's partial changes are used.
A future, negative, fractional or otherwise invalid stored version is preserved
with its settings. The broker refuses user writes to that affected module, but
continues migrating and serving unrelated modules.

Versions live separately in browser-local storage under
`featureSettingsVersions`. A settings-transfer bundle using the current v1
transfer format has no version map, so imported module settings intentionally
enter the engine at v0. Non-overwriting operations make that replay safe.

The existing owner/fusion migration runs before module migrations. For example,
the absorbed `saved-search-split-view` toggle can first produce
`in-search-preview.previewMode = "split"`; the v1 `in-search-preview` contract
then preserves it and records the module settings version.

## Author checklist

1. Change the current schema only in `manifest.settings`.
2. Increment `module.definition.ts.settings.version`.
3. Add one adjacent migration (`N` to `N + 1`). Never edit a released step.
4. Use `copy` when old readers may still need the source. Use `rename` only
   when retaining the value under the target is sufficient.
5. Add tests for an existing target, unknown fields, malformed/future versions,
   a missing step, and a second idempotent run.
6. Regenerate module projections. The generated metadata carries the static
   contract into the background broker without importing the content loader.

Modules without a `settings` contract retain their current behavior and are
not assigned a version implicitly.
