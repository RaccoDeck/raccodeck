# Global Shortcuts Manager

Local, user-defined NetSuite navigation shortcuts.
Shortcuts are stored in the module's local JSON setting and rendered as explicit
Command Center actions when the module is enabled (it is disabled by default).

While configuration is being read, the panel shows a loading status. After the
returned configuration is rendered, it reports a completed policy load, or a
warning if parsing rejected entries or the JSON was invalid. An empty valid
configuration is a completed read, not an endless loading state. These final
statuses are available in English and French; parser diagnostics retain their
existing language. A completed policy load does not prove storage health: the
shared settings reader can return safe defaults after storage failures.

Read-only UAT: check empty, valid, mixed valid/rejected and malformed JSON cases;
verify the final status agrees with displayed content in both languages, and
that closing the panel preserves native controls. Test Open/Copy separately under
their own authority. Local source fixtures do not qualify navigation, clipboard,
installed extension preferences or authenticated NetSuite behavior.

Parser diagnostics wrap within the panel, including unbroken labels, without
truncating the error text. Visual checks include malformed JSON in Firefox and
a long invalid shortcut label in both modal and docked layouts.

Accepted shortcut URLs must resolve to the current NetSuite host, use HTTPS, and
target a NetSuite app/core/pages/suiteapp path. Edit-mode shortcuts are rejected
and volatile session parameters are removed before display or opening.

Example policy:

```json
{
  "shortcuts": [
    {
      "label": "Saved Searches",
      "url": "/app/common/search/savedsearchlist.nl",
      "description": "Open the saved search list for the current account",
      "keywords": ["search", "reports"]
    }
  ]
}
```
