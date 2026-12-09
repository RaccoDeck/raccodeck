# Maintainers

This file records publicly assigned maintenance responsibilities and the review
controls required before stable promotion. Source credits, funding links and
organization membership do not by themselves establish maintainership.

## Current state

| Scope | Accountable public maintainer | Review ownership | Status |
| --- | --- | --- | --- |
| Repository releases and source review | Not yet publicly assigned | Not configured | Accepted scope, permissions and enforcement must be verified |
| Shared platform and contracts | Not yet publicly assigned | Not configured | Primary and backup assignments pending |
| Individual active modules | Not yet publicly assigned | Not configured | Module-scoped assignments pending |
| Security escalation | Not yet publicly assigned | Not configured | Verified private reporting endpoint required |

`RaccoDeck maintainers` is the collective project label used by module
manifests. A collective label is not an accountable assignment or an active
review team. Preserve verified implementation and source inspiration credits
independently from current maintenance responsibility.

`CODEOWNERS` has no active assignment and
`src/platform/governance/repository-review-owners.ts` has an empty owners list.
Release readiness therefore fails closed. Source declarations do not verify
hosted permissions, branch protection or required-review enforcement. A sole
repository reviewer is not a distinct backup; module qualification and a
private security reporting channel remain separate requirements.

## Module assignment contract

A maintainership assignment is complete only when all of the following are
true:

1. The person or team has a stable entry in the governance profile registry.
2. The module's credit declaration references that profile as a primary,
   backup, or team maintainer.
3. The assignee has accepted the responsibilities in `GOVERNANCE.md`.
4. Repository permissions and `CODEOWNERS` enforce the declared review scope.
5. A backup or escalation path exists for shared or high-risk platform areas.

Implementation authorship and inspiration credits do not satisfy this contract.

## Scope changes and succession

- Changing a maintainer does not remove implementation or contribution credit.
- An unowned active module is marked `needs maintainer`; it is not silently
  attributed to the repository organization.
- When a module is absorbed, current maintenance moves to the canonical module,
  while implementation, contribution, and inspiration lineage is preserved.
- A departing maintainer remains credited for completed contributions but is
  removed from current review authority.
- Stable release promotion requires an accountable owner for the module and any
  shared platform service it changes.

## Establishing assignments

For each module, review repository evidence with the people involved, add only
confirmed profile relationships, record absorbed-feature lineage, and replace
the collective compatibility attribution. Then configure organization teams and
activate matching `CODEOWNERS` rules. Do not bulk-assign people based on source
credits or similarity between tools.
