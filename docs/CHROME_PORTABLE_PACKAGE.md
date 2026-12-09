# Portable Chrome colleague package

This is a local, unpacked beta delivery, not a Chrome Web Store publication or a
portable browser profile. It uses the current RaccoDeck source and production
NetSuite host profile. Nothing is sent to a colleague automatically.

## Build policy

The shared package starts with **every unspecified feature disabled by default**.
`isFeatureEnabled` resolves explicit stored Boolean choices first. The portable
build's `__RACCODECK_FEATURE_DEFAULTS__ = "off"` makes every other feature false,
including legacy default-on features and newly added modules. There is no initial
storage seeding, reset-on-update, manifest rewrite or change to consent handling.
Missing/cleared/partial preferences stay opt-in. Existing and explicitly imported
choices remain user choices; an update is not a fresh installation.

Normal development/distribution builds keep `manifest` defaults. The qualified
builder records `featureDefaults` in `raccodeck-build.json`, injects it through
the real Vite hook shared with the secondary content ESM build, and refuses to
put an all-off build in the working `.output` (including its canonical junction
target). Identity verification distinguishes the policies even for identical
source fingerprints. Unversioned old identities imply normal defaults only.

## Reproduce without replacing working builds

From the canonical `raccodeck` root, first run the applicable tests, compilation
and source checks. Freeze sources before qualification. Then build and verify:

```powershell
node tools/build-qualified.mjs chrome production --feature-defaults off --output-root .local/qualification/chrome-portable/builds
node tools/browser-smoke.mjs chrome --feature-defaults off --output-root .local/qualification/chrome-portable/builds --report-root .local/qualification/chrome-portable/installed --require-current
$packageVersion = node -p "require('./package.json').version"
node tools/package-portable-chrome.mjs --output-root .local/qualification/chrome-portable/builds --package-root ".local/portable/raccodeck-$packageVersion-chrome"
```

Use a **new** package destination each time. The packager never deletes or
replaces an earlier delivery; build and package roots must be disjoint strict
descendants of `.local`, without linked ancestors. Do not zip the project root,
`.output` as a whole, a browser profile, or a settings transfer export.

The tool rejects a stale/wrong-version/browser/profile/feature-policy identity,
unsafe paths, symlinks, unsupported root files and private/secret-like names
before reading build contents. It reuses the extension ZIP validator and verifies
the build snapshot again after compression. Name-based checks do not constitute
a content-level secrets audit; keep only reviewed application assets in builds.

## Contents

The shareable `raccodeck-<version>-chrome-portable.zip` contains:

- `chrome-extension/`: the exact validated Chrome build, with `manifest.json`.
- `START-HERE.txt`: short English installation steps.
- `USER-GUIDE.txt`: the maintained [English guide](guides/CHROME_PORTABLE_GUIDE.md).
- `LICENSE.txt` and `PRIVACY.txt`: the current source documents, unchanged.
- `PACKAGE-INFO.json`: version, policy, build/source fingerprints and limits.
- `SHA256SUMS.txt`: checksums for the preceding files, not for itself.

An external `.zip.sha256` accompanies the ZIP. The tool also writes the same
expanded snapshot beside it for local inspection. Share the ZIP, not the entire
qualification folder. No account data, personal configuration, test profile,
source tree, developer dependencies or test evidence is intentionally included.
The historical copyright line in the MIT license is attribution, not stale
branding to replace.

## Qualification scope

The all-off smoke extends normal extension-page checks with fresh zero-enabled
state, reload persistence, and a deliberate feature activation/deactivation using
the real Options and storage flow. It never opens an authenticated NetSuite page.
These checks do not certify every feature, native sidebar, account workflow,
optional prompt, or the enterprise policies on the recipient's machine.

The recipient keeps the extracted installation directory
stable, opens Options even when launchers are off, and enables only agreed tools.
Packaging does not run authenticated NetSuite tests, upload to a store or
publish a GitHub release.
