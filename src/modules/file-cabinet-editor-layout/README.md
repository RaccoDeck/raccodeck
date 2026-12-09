# File Cabinet Editor Layout

This module builds a fluid workspace around the visible native File Cabinet
text/script editor. It keeps the outer wrapper and editor content aligned while
limiting its CodeMirror integration to scroll-anchor stabilization.

The local toolbar provides three layout buttons:

- `Native` restores NetSuite's original widget dimensions and resize behavior while
  retaining the CM6 scroll-stability guard.
- `Page` applies a fluid full-width workspace with a 650 px height preset.
- `Tall` keeps the fluid width and uses a viewport-aware 650–900 px height preset.

The two presets deliberately take priority over NetSuite's inline dimensions;
switching back to `Native` reveals the untouched native size again.
When a shell such as Redwood inserts native containers between the textarea
wrapper and its Code widget, `Page` and `Tall` mark only those ancestor bridges
so the percentage-height chain stays bounded. Their native inline styles and
DOM position are unchanged, and cleanup restores their original attributes.

`Dependencies` opens a drawer for detected SuiteScript dependencies and their
navigation actions. Detection uses only source already visible in the native
editor. Relative dependencies are resolved from the current file's native folder
breadcrumb. Same-name candidates are compared by full path; ambiguous or unavailable
folder metadata never selects a file by name alone. Lookup reads at most ten
candidate metadata pages, with an eight-second folder-lookup timeout, and never
fetches their file bodies. A neutral tab is reserved on click, then navigated to
the editor after resolution; file search is deferred to the fallback case.

RaccoDeck does not theme CodeMirror, change line wrapping, replace its search,
or take ownership of its scrollers. In every layout, including `Native`, scoped
`overflow-anchor: none` rules prevent Chrome from competing with CodeMirror 6
virtual scrolling; the scroller's dimensions and overflow remain native.
Search, selection, keyboard shortcuts, and editing behavior remain available
in every layout.

Safety boundaries:

- Does not read hidden File Cabinet files, fetch file bodies, upload, save,
  submit, execute, or click native write controls.
- Applies presentation to the RaccoDeck-owned outer workspace and limits its
  CodeMirror 6 rule to disabling browser scroll anchoring. It does not replace,
  reparent, resize, or set overflow on CodeMirror's internal DOM.
- Cleanup removes the toolbar, dependency drawer, workspace wrapper, injected
  styles, and extension-owned layout state. It restores the native editor in
  its original page position while preserving editor text and native behavior.

`NetSuite File Cabinet - Better Script Editor` is credited as functional
inspiration through `module.inspirations.ts`. The RaccoDeck implementation is
an independent clean-room design and does not copy third-party userscript code,
CSS, strings, or DOM structure.
