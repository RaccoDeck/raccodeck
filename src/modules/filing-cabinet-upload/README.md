# Filing Cabinet Upload

Filing Cabinet Upload is the sole enabled writer for File Cabinet uploads. It remains an opt-in `write` module loaded through `secured-entry.ts`. Enabling Explorer does not enable or bypass it.

The provider is scoped to the current `Document` and registers only for the Upload lifecycle. An iframe is created lazily after an explicit, valid request. Firefox requires the native form's frame to remain laid out for its submit action, so the frame is clipped to one CSS pixel, removed from keyboard and pointer interaction, and hidden from accessibility APIs without using `display:none` or the HTML `hidden` state. The provider retains the existing sandbox, same-origin referrer policy, 20-file, 50 MiB-per-file, audit, native-target, role, cancellation and 32 unresolved-batch guards. Explorer and the native drop zone both call this provider.

Native delegation is reported as unverified because iframe navigation does not prove file creation. Cancellation stops later delegation but cannot undo a native effect already started; partial and unresolved outcomes require the user to refresh and verify before retrying.

Tests cover the real provider boundary and audited native fixtures. They do not claim authenticated NetSuite upload success or owner acceptance.
