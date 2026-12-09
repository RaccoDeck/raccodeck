# `bundle-lock-notice-silencer`

## Purpose

Hide repetitive bundle-lock hover notices while preserving the native locked
state and all NetSuite controls.

## Clean-room source

The functional idea is credited through `module.inspirations.ts`. RaccoDeck
owns the implementation and does not copy third-party source or assets.

## Safety

- Risk level: `read`
- NetSuite APIs used: visible DOM only
- Default enabled: no
- Cleanup required: yes

The module may suppress explanatory hover text but must never enable, unlock,
or alter a locked field. Disable restores the exact original title attributes.

## Credits

Contributors and clean-room inspiration are declared in the sibling metadata
files.

## UAT

Validate on bundle-managed records in Classic and Redwood. Confirm the field
remains locked, native controls are unchanged, and disabling the feature
restores every original tooltip.
