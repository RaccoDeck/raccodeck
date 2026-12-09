# Saved Search Draft Editor

## Native create transition (0.4.199)

The Related Results-add path recognizes a new draft whose URL omits
`searchtype` only with single `cu=T`, `reload=T`, `e=F` and no saved identity.
It still requires the certified native hidden type, empty main-form identity,
original Results owner, activation, audit and continuity guards. An explicit
query type must still match. This is not a general permission for `e=F`, standard
field additions or removal. Local route/receiver tests do not establish native UAT.

Opt-in editing capability used by Field Option Inspector on recognized native
Saved Search editor pages. It preserves field selection, Results additions and
draft-row removal without turning the inspection panel into an automatic writer.
It never saves or submits the search. Native field selection may open a native
operator/value dialog or run field-change behavior.

## Activation and compatibility

This new feature is **write-risk and default-off**, and requires Field Option
Inspector. There is deliberately no toggle migration from the older inspector:
an existing enabled inspection preference does not establish editing consent.
The standard activation broker asks for the writer's off-to-on acknowledgement.
Older inspection toggles/settings remain under their original ID. Importing an
enabled writer still goes through the activation broker, not a settings flag.

Enabling the feature creates only a scope-owned local runtime grant. Both explicit
storage toggles, the current page grant and the typed operation boundary are
checked before execution. Pause, disable, navigation or frame replacement
invalidates the grant. A dispatched native operation cannot be undone by closing
the UI; its result must not trigger another action on a retired target.

The background checks both the writer and inspector against active exclusion
rules. It cannot authenticate a native DOM role label: potentially applicable
role-specific rules therefore block conservatively instead of treating an
unknown role as allowed. Invalid/unreadable authorization state fails closed.

## Execution contract and evidence

The reader/controller uses only the narrow `savedSearchDraftSnapshot` and
`savedSearchDraftApply` operations. The snapshot supplies a bounded draft hash,
not raw draft data; apply revalidates the captured target/draft before acting.
Apply additionally requires a durable V2 intent, still unresolved and less than
30 seconds old, matching this feature, action, draft hash and sanitized target
URLs. Completed or mismatched intents are refused. This is not a new generic
single-use token protocol: the gesture service owns serialization and finalizes
the intent; it never automatically retries an unresolved native action.
Chrome and Firefox must use the same activation, stale-target and audit rules.

Rejected snapshots may return a typed diagnostic without a hash. Delivery of
that result is not acceptance: the service stops before recording intent or
dispatching Apply. Diagnostics are finite technical stage codes, not raw errors,
draft values, credentials, permissions or confirmed root causes. They supplement
the existing blocked/partial/unknown/delegated outcome; an unresolved audit warning
takes precedence. No diagnostic authorizes a retry or relaxes a native guard.

Neither this README nor a mocked browser transport establishes native-account
editing, role permissions, JET support, or release qualification. All shells
remain `needs-uat`; live writes need a separate owner-approved test plan.

Sources that informed the inherited workflow are recorded in
`module.inspirations.ts`. These credits do not assert RaccoDeck implementation
authorship or accepted third-party maintenance responsibilities.
