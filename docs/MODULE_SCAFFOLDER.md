# Module scaffolder generated gates

`npm run create:module -- ...` writes the new module, its fixture and both
locale entries, then refreshes these generated artifacts in order:

1. module metadata/background projections;
2. `docs/PLATFORM_INVENTORY.md`;
3. `docs/ANCHOR_CATALOG.md`.

The scaffolder launches every generator with the current Node executable and
absolute paths. It does not depend on a shell or on the platform-specific name
of the `npm` executable, so the same path is used on Windows, macOS and Linux.

If a generator fails, module creation exits unsuccessfully and names the failed
artifact. Fix the reported gate, rerun its generator, and review all generated
diffs before committing. Compilation, platform checks and the new module's
focused behavior/cleanup tests remain required after scaffolding.
