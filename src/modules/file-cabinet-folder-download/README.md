# File Cabinet Folder Download

Folder Download is an opt-in `export` module that creates a local ZIP from the currently displayed File Cabinet folder. It reads the live shared view snapshot at click time and aborts when the folder, Document or owning lifecycle changes.

Its button lives in the shared File Cabinet sibling host so Explorer cannot hide it inside a replaced native branch. The module owns and removes its button, styles, progress overlay, listeners and active operation independently.

The existing recursive download has no total folder, file, byte or ZIP-size bound; that redesign is outside FC1. Fixture tests do not qualify large-account performance or authenticated downloads.
