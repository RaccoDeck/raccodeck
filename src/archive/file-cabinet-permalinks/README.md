# File Cabinet Permalinks

Experimental, default-off, manual export feature. Generate, copy or explicitly open a standard native folder query link. Native browser history is left alone; activation and Back/Forward never replay a folder click or execute a page-world function.

The panel reads a numeric folder ID from the recognized content URL, including earlier #folder links, or accepts an explicitly typed ID. It never guesses a folder from partial text/ID matches. Links retain the same allowed HTTPS NetSuite origin and exact File Cabinet route; unrelated query parameters are not exported. Folder 15 is valid; malformed and negative identifiers fail closed.

Copy success is shown only after clipboard completion. Missing permission, stale pages and failed copy remain distinct. Permission to open a link does not establish access to its folder. The former custom automatic hash/history enhancement is not qualified; standard query links delegate Back/Forward to NetSuite/browser. Native history state and other features' URL fragments are never overwritten.

the project owner is the sole confirmed project maintainer; module authorship/review remain unverified. Public inspirations stay distinct in module.inspirations.ts.

Validation: synthetic route, copy-error, lifecycle and Classic/Redwood-compatible fixtures only. Actual folder navigation, iframe/JET variants, permissions and browser/account UAT remain to qualify.
