# Help Center Enhancer

Read NetSuite help in a wider layout and find text within the current article.
Experimental and disabled by default. Enable it in RaccoDeck Options before
opening a Help Center article.

## Use

- Toggle the wide-layout SVG button to save your preferred article width.
- Press `/` or Ctrl/Cmd+K outside editable fields to focus article search.
- Type a literal term; Enter and Shift+Enter move between results. The count
  and arrows remain available when the browser cannot paint CSS Highlights.
- Use the search SVG button or Alt+Enter to open the page's native Help search.
  This sends the entered query to that same site's search engine. Local article
  search sends no text off the page.

The panel follows the selected RaccoDeck language and declared light/dark theme.
It sits at the bottom right in SuiteAnswers to keep the native support button clear.
Typing in native editors or another active overlay keeps its existing shortcuts.

## Scope and limits

Supported routes are `/help/helpcenter/` and `/suiteanswers/article` (including
article subpaths) on the selected NetSuite host profile
and `https://docs.oracle.com/en/cloud/saas/netsuite/`. They use a dedicated
read-only entry, separate from the NetSuite business runtime. A single native
`article`, `.ns-enhanced-page`, or SuiteAnswers article card with its native
wrapper and heading must be present. Ambiguous or missing articles
remain unchanged. Native global search needs a same-origin GET search form;
otherwise the action reports that it could not open the search. The newer
SuiteAnswers Help Center can omit this form; local article search still works.

Search covers at most 250,000 characters, 12,000 text nodes and 500 matches;
queries are limited to 160 characters. A visible note reports truncated results.
Hidden text, controls and editable content are excluded. Search does not rewrite
article text, links, native event handlers or the user's selection. Older
browsers without CSS Highlights retain result navigation without highlighting.

## Cleanup and validation

Disable the feature to remove its closed Shadow DOM panel, native style bridges,
highlights, observers and shortcut claim. Article replacement discards the old
surface. Wide-layout settings persist in extension storage; article text does not.

Unit scenarios cover literal and inline-node matching, caps, keyboard coexistence,
locale/theme updates, failed preference writes, replacement and cleanup. Native
route/search tests cover rejected hosts and destinations. Synthetic browser
evidence does not establish authenticated Help Center or Next compatibility;
the module retains `needs-uat` declarations for these environments.

## Ownership and inspiration

Implemented by RaccoDeck maintainers. The wide-help reading use case was informed
by [SuitePreferences](https://suitepreferences.com); implementation is independent.
