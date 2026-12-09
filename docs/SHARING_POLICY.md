# Shareable repository content

Git contains the source, build and test tooling, licenses, and documentation
intended for users and contributors. This rule applies to private repositories
as well as public distributions.

Internal planning, agent memory and configuration, working notes, review
discussions, raw qualification evidence, account details and outreach drafts
remain local. Sanitizing a document does not make it suitable for publication.
Keep these files in ignored local locations and never force-add them.

`config/shareable-content.json` declares the permitted documentation paths and
source directories. Review a new document's purpose and content before adding
it to that policy. A directory name alone does not establish that a file is safe
to share. Preserve third-party licenses and attribution when reviewing content.

The commit hook checks the staged file list against the staged policy, including
files added with `git add --force`. Lint repeats that check in a Git checkout.
Untracked local notes are left in place. A fresh clone must build and pass its
checks without internal documentation or private evidence.

Before publishing a snapshot, inspect its files and history for private data,
personal identifiers and internal documents. Removing a file from the latest
revision does not remove it from earlier commits. Source archives and binary
packages require their own review; a clean ignore file alone is insufficient.
