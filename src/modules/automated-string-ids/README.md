# Automated String IDs

Clean-room implementation of a NetSuite form helper that proposes an identifier from an unambiguous Name field. It never overwrites an existing ID or submits the form; an explicit Apply click revalidates target/value continuity before changing the unsaved field.

The proposal belongs to the exact Name/Script ID input pair and mounted panel. A new Name, replaced control, role, route, native document, owner or scope invalidates it; reopen the panel to review a new proposal. Existing nonempty IDs are never overwritten and Apply never invokes NetSuite Save.

The dedicated automatedStringIdApply domain uses capture/execute/release with one six-second deadline covering audit and authorization waits. Native capture retains only primitive, non-enumerable, configurable identity metadata on a fixed set of exact nodes. Both document panels and the known open ShadowRoot of #nsp-command-center are supported; unrelated shadow roots and owners in another document remain unavailable. There is no generic selector, ancestor scan, retarget, persistent MAIN function or generic operation payload.

The broker verifies actual automated-string-ids activation/exclusions and the recent durable apply-proposed-id intent, exact target and payload hash. The historical fieldHelpSetValue audit category is preserved for format compatibility; this producer never claims the advanced-field-help-panel feature or its authorization. The technical value hash includes both value and displayed text, matching the original real UI payload.

Native source values and empty target are checked again after loader waits and immediately before the single setter; the exact native and DOM result must confirm the proposal. False, missing confirmation and exceptions fail honestly. An already invoked native setter cannot be cancelled: a later lifetime failure reports that an effect may have happened. If the effect is confirmed but final audit storage rejects, feedback remains applied with audit pending. An old panel completion cannot update its replacement.

Normal execute cleanup removes only matching owned native metadata, preserving foreign or newer descriptors. Interrupted capture can leave inert primitive properties on still-connected or detached nodes; expiry revokes authority but does not itself delete those properties. No complete cleanup guarantee applies when original nodes are no longer reachable.

Evidence is synthetic: actual producer/client/broker/audit and original/compact receiver paths, with a DOM fixture matching the known workbench ShadowRoot. The workbench launcher itself and authenticated NetSuite behavior are not live-qualified. Localized copy for automatedStringIdsAuditPending is a parent integration follow-up; this lot preserves dictionaries and generation rules.
