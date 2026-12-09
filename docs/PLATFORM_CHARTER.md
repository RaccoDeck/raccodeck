# Platform Charter

RaccoDeck is a modular extension platform. Its shared contracts exist
so that independently maintained features can coexist without requiring every
contributor to understand the complete extension.

## Platform invariants

1. A module owns one bounded capability and declares its runtime, risk,
   permissions, compatibility behavior, browser support, and cleanup.
2. Disabled and absorbed modules do not load implementation code.
3. Every enabled module can be disabled without leaving listeners, observers,
   timers, styles, overlays, or owned DOM behind.
4. Shared observers, overlays, UI primitives, icons, design tokens, and browser
   capabilities have one platform owner and one public contract.
5. Features must coexist. A collision is a platform defect to resolve, not a
   reason to make users choose between otherwise compatible modules.
6. Dependencies are declared, acyclic, visible to users, and cannot be removed
   while an enabled consumer still requires them.
7. Absorbing a module retires its runtime owner; it does not erase its history,
   contributors, or clean-room inspiration credits.

## Contracts and composition

`src/platform/contracts/` contains versioned internal contribution contracts.
`src/composition/module-catalog.ts` is the composition boundary that discovers
module definitions and exposes active modules to the runtime. Feature code must
not become a second composition root.

The governance layer in `src/platform/governance/` is read-only. It accepts the
module catalogue by injection, resolves identities and credit lineage, and does
not import the runtime feature registries. This keeps attribution available to
documentation and Options without adding feature implementations to startup
bundles.

## Attribution is not authority

The platform records four different relationships:

- **Implementation author**: wrote an original RaccoDeck implementation or a
  major rewrite. This is durable historical credit.
- **Contributor**: contributed code, tests, documentation, design, or research
  to the RaccoDeck implementation.
- **Maintainer**: currently accepts review, triage, compatibility, and release
  responsibility for a defined scope. This assignment can change.
- **Inspiration source**: a separately credited public tool or workflow used as
  a clean-room requirements reference. It does not imply code contribution or
  ownership.

One person may legitimately have more than one relationship. For example, the
creator of an inspiration source may later contribute RaccoDeck code. Each
relationship must remain separately labelled.

Profile identity, feature relationships, and source credits are separate data.
Funding and popularity never grant review or release authority.

## Evidence and incomplete attribution

`verified` means the identity or relationship is supported by the repository's
declared data and resolves to a central profile. `incomplete` means the project
cannot yet make the more specific claim. Incomplete records remain visible and
actionable; they must not be replaced with a guessed person.

The historical `author` manifest field remains a compatibility input. A
collective value such as `RaccoDeck maintainers` is not evidence of the
individual who implemented a feature. Until reviewed module credit declarations
exist, the governance resolver reports that attribution as incomplete.

## Maturity and ownership

Module maturity is declared by its module definition. New and migrated modules
remain experimental until their functional, lifecycle, compatibility, and UAT
evidence satisfies the applicable release policy.

Repository roles described in `GOVERNANCE.md` become enforceable only when the
corresponding team membership, scope, and review rules are configured. The
current public ownership state is documented in `docs/MAINTAINERS.md`.

## Verifiable platform objectives

- Every active module resolves to at least one verified implementation author
  and one accountable current maintainer, or is visibly marked incomplete.
- Every absorbed module is connected to its canonical successor and its
  historical credits survive resolution.
- Every profile and inspiration reference has one stable central identifier.
- A source creator can also be a RaccoDeck contributor without losing either
  relationship.
- Every active code path is covered by an enforceable ownership rule before a
  public stable release.
- Repeated enable/disable tests and shared-surface coexistence tests leave no
  RaccoDeck residue or conflicting global UI ownership.
