# Script Workspace Helper

Script Workspace Helper is an experimental, default-off manual **export** tool opened in the workbench. Its [entry](./module.entry.ts) statically imports the [workspace composition service](../../composition/script-workspace-service.ts); that service lazily loads four analyzers and reads the supplied content document. The entry renders summaries plus three copy controls. It does not crawl the File Cabinet, fetch hidden source, upload, save, execute a script, or automatically open generated hosting URLs.

## Collected context

The service derives a page kind from the URL suffix, script/deployment IDs from deployment-reader output, URL parameters or visible fields, and a File Cabinet ID only for `mediaitem.nl`. It collects recognized fields without a candidate cap, skips `type=hidden` fields and field IDs/labels ending in sensitive names, but does not test CSS visibility, so CSS-hidden fields can enter **Copy context JSON**. This remains a heuristic: field-order matching can select the first ID-like value, values may be stale/partial, and JSON includes retained visible-field values. Safe URL sanitization removes known sensitive query patterns and fragments while retaining paths, identifiers and other parameters; it is not general data redaction. Invalid URL parsing falls back to an example NetSuite URL for classification/sanitization.

Visible SuiteScript sources come from the lazy reader's visible/exclusion-aware capture, which bounds candidates at 1,000, retained sources at 50, each source at 250,000 characters/10,000 lines, total text at 1,000,000 characters, and then this service re-slices to 20 summaries with at most 100 field IDs each. The service drops the reader's capture counts and truncation flags; it also drops deployment-report warnings/truncation. The module-summary reader bounds source at 100,000 characters, dependencies at 1,000 and paths at 500 characters, then its indicators are likewise lost. “Visible source blocks” is therefore not completeness evidence. These are regex/token heuristics, not AST parsing or executed code.

All `a[href]` elements are scanned without visibility or RaccoDeck-owned-surface exclusion; same-origin HTTP(S) links are sanitized, deduplicated and capped at 50, while the panel shows 20. Existing links open in a new `noreferrer` tab. Generated Suitelet/RESTlet candidates are displayed only with Copy URL; their generated/sanitized form is not proof that a deployment exists, is accessible, or is safe to invoke. Markdown includes safe URL and visible links; JSON additionally retains the context fields/candidates. Markdown escapes pipes/newlines in labels only, not link destinations or Markdown generally.

## SuiteCloud SDF & Git Project Scaffold

The ZIP contains generated example code, **not the original script**. Declared
types take precedence over source-summary helper names; unknown, unsupported or
ambiguous types make generation unavailable without hiding the read-only context.
Workflow uses `onAction`, Portlet uses `render` and an explicit HTML example.
XML values are escaped, type tags allowlisted, IDs bounded and filenames limited
to single JavaScript files. TypeScript needs compilation outside this helper.

The CLI project uses `src/manifest.xml`, `src/deploy.xml`, `src/project.json`,
`src/Objects/` and `src/FileCabinet/SuiteScripts/`, with a root
`suitecloud.config.js` pointing to `src`, package metadata, `.gitignore` and a
review checklist. No account credentials or authentication defaults are included.
Deployments included in the template are disabled; Scheduled/MapReduce use
NOTSCHEDULED. Client/UserEvent/Workflow deployments are omitted because no
verified deployment record type is collected. API record references do not prove
the deployment target. A visible warning identifies this missing work.

Review IDs, dependencies, script behavior and the target account with SuiteCloud
validation before any deployment. XML/fixture checks are not account validation.
No SuiteCloud deploy, import, script execution or authenticated UAT was performed.
ZIP and individual copy controls remain available for a verified template.

## Async, copy and interface limits

The renderer returns its promise and checks panel generation, scope, source
document roots, URL and frame ownership before publishing or downloading after
an await. ZIP errors have a polite status; SDF copy status waits for clipboard
confirmation and disables the focus-changing fallback. The SDF section uses EN/FR
copy, shared theme tokens and SVG icons. The older context/source/link sections
remain English and their original copy controls retain the shared helper defaults;
those broader UX limits are not claimed fixed. Classic/Redwood support, Next
`needs-uat`, Chromium/Firefox and Safari false remain declarations, not live
qualification. Context capture is partial and heuristic as described above.

Tests read, not executed:

- [source summaries, sanitization and copy-control rendering fixtures](../../../tests/phase2-developer-productivity.test.ts)
- [content-document read with panel-owner rendering fixture](../../../tests/phase2-developer-productivity.test.ts)

The test titled “no hidden fetch” checks the displayed wording and controls; it does not spy on network calls. The no-fetch conclusion comes from the source paths reviewed here.

## Provenance

The manifest declares **RaccoDeck maintainers**; the shared contributor list includes **project owner**. No inspiration file is present, so no external source or individual module authorship is asserted.
