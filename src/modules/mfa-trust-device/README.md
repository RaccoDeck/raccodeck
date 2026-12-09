# MFA Trust Device

MFA Trust Device is experimental, default-off, manual and `read` risk. It is an informational safety boundary, not a trust-device assistant. Opening it finds no checkbox, reads no MFA form, selects no preference, dispatches no event, writes no storage/audit, observes no page, submits no challenge, and performs no authentication.

## Actual behavior and limits

[The entry](./module.entry.ts) tests the supplied URL with a case-insensitive substring regex for `/app/login/secure/loginchallenge/entry.nl`. A match changes only explanatory panel text. It is neither trusted-origin validation nor proof that a rendered MFA challenge exists, authentication succeeded, or a device is trusted. A nonmatch only says that substring was absent.

The panel has a heading and paragraphs directing people to NetSuite controls. It has no inputs, buttons, links, timers, retries, clipboard/export, status monitor, acknowledgement, expiration, persistence, cleanup lifecycle or recovery state. Enabling its stored toggle does not open the panel, authenticate, choose trust duration, complete MFA, or prove trust.

Catalog and panel strings use EN/FR keys. There are no runtime SVG icons or action controls. The manifest claims Classic/Redwood/Next and Chromium/Firefox (Safari false), but this is metadata rather than MFA/browser qualification. Review localization, heading semantics, launcher focus, screen-reader behavior, contrast, zoom, forced colors and URL messaging without interacting with MFA.

Tests read, not executed:

- [manual metadata, URL fixture, no control mutation/observation and panel output](../../../tests/mfa-trust-device-boundary.test.ts)

## Maintenance and provenance

Project maintainer: **project owner**. Generic RaccoDeck contributors and no declared inspiration file do not establish module authorship, ownership, or external provenance.
