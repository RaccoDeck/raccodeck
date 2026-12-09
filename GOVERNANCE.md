# Governance

Publish only material intended for users and contributors. Follow the
[sharing policy](docs/SHARING_POLICY.md) and keep working notes, agent memory,
private research, raw test evidence and outreach plans in ignored local paths.
Preserve required third-party attribution and licenses.

RaccoDeck is an open-source, clean-room, read-only-first browser
extension project for the NetSuite community.

## Maintainer Roles

- **Owner**: repository administration, release authority, security escalation,
  and final governance decisions. Owner access is reserved for trusted
  maintainers who explicitly accept this governance policy.
- **Maintainer**: module ownership, reviews, issue triage, UAT evidence review,
  and merge recommendations for their area.
- **Triage**: issue labeling, reproduction help, source research, documentation
  review, and UAT target discovery.
- **Contributor**: pull requests, documentation, fixtures, tests, and live UAT
  evidence under the project safety model.

New community members start with testing, triage or a bounded, reviewed
contribution. The two [participation paths](docs/PARTICIPATE.md) may overlap.
Creating a module does not automatically grant maintenance responsibility.
Later maintenance appointments require an explicit agreement with the project owner on
scope, responsibilities, availability and matching permissions. Participation
does not automatically grant write, merge or release access. Owner access
should not be granted only because someone is a recognized extension author.

The roles above are responsibilities, not honorific credits. A public
maintainership claim is complete only when its scope, acceptance, repository
permissions, and review enforcement agree. The current assignment state is
published in `docs/MAINTAINERS.md`; unassigned scopes remain explicitly
incomplete.

## Attribution And Ownership

- **Implementation authors** receive durable credit for an original RaccoDeck
  implementation or major rewrite.
- **Contributors** receive module-scoped credit for RaccoDeck code, tests,
  documentation, design, or research.
- **Maintainers** hold current review and compatibility responsibility for a
  declared scope. This authority is not implied by authorship or sponsorship.
- **Inspiration creators** are credited separately for clean-room requirement
  references. Source credit does not imply RaccoDeck authorship or ownership.

These relationships may overlap. A creator of an inspiration source may later
become a RaccoDeck author, contributor, or maintainer; each relationship must be
recorded and displayed independently. Absorbing a feature must preserve its
historical implementation, contribution, and inspiration lineage.

Unknown attribution must be marked incomplete. Do not replace missing evidence
with an organization name or a guessed individual. See
`docs/PLATFORM_CHARTER.md` for the machine-readable contract and platform
objectives.

## Clean-Room Policy

- Features may be inspired by common NetSuite admin and developer workflows,
  public documentation, or publicly credited tools, but the implementation must
  be RaccoDeck-native.
- Third-party extensions, userscripts, and private repositories are requirement
  references only unless their license explicitly permits reuse.
- It is acceptable to learn from the observable behavior of other tools and
  from the common NetSuite DOM they operate on. Stable record-page concepts,
  native table identifiers, headers, and accessibility semantics are platform
  facts: independently verify them in an authenticated test account and build
  a RaccoDeck-native implementation from that evidence.
- Do not copy proprietary or unlicensed implementation code into this
  repository. Proprietary selectors, assets, wording, telemetry flows, layouts,
  and implementation structures are not accepted as shortcuts.
- Keep research at the level of user outcomes and independently observed
  platform behavior. Do not reproduce another tool's source, bundled files,
  private data, implementation-specific DOM mutations, or branded UI.
- Document source inspiration with public links, source-credit metadata, and
  `module.inspirations.ts` entries when a module is inspired by existing work.
- Keep RaccoDeck implementation, tests, UAT evidence, and commit history as the
  project record of provenance.
- Treat similarity investigations as factual evidence gathering. Avoid public
  accusations until evidence has been reviewed with appropriate counsel or
  project owners.

## Safety Model

- Read-only behavior is the default for beta readiness.
- Export features may copy or download only data already visible to the user or
  explicitly produced by RaccoDeck from visible page context.
- Write, destructive, upload, submit, transform, arbitrary script execution,
  and session-wide automation require separate design review and explicit
  gating before merge.
- Live NetSuite UAT must stay read-only unless a separate write plan exists.
- Protected NetSuite controls such as Save, Delete, Submit, Upload, Run,
  Transform, and equivalent actions must not be automated during read-only UAT.

## Review Requirements

- Every feature change must have tests proportionate to its risk.
- Live compatibility claims require documented UAT evidence in the matrix.
- Changes touching source credits, source lineage, or UAT status must update the
  generated coverage map when required by the docs.
- Write-adjacent modules require owner review even when the code path is
  disabled by default.

## Outreach And Collaboration

Community outreach should be neutral and provenance-forward:

- Invite maintainers to advise or contribute without implying ownership of
  RaccoDeck code.
- Offer attribution and source-credit review before asking for code.
- When a feature benefits from a publicly credited tool's ideas, make that
  lineage visible in source credits and welcome its creators to participate,
  review attribution, or contribute under the project license.
- Ask for license terms before inspecting or importing any non-public
  repository.
- Keep contact details out of the repo unless they are already published in a
  public project profile or store listing and are necessary for traceability.

Private outreach plans, draft messages, and evidence packets belong in a local
private workbench unless the project intentionally promotes a sanitized version
into tracked documentation.
