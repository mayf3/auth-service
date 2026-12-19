---
spec_id: AUTH_SERVICE_OWNER_INQUIRY_V1
status: accepted
spec_kind: implementation
authority_level: governing_spec
implementation_authority: contracts
production_apply_authority: none
scope:
  - mayf3/auth-service
  - Dedicated Personal SERVICE audience, direct grant, bounded supply and revocation for one Core owner inquiry
governed_by:
  - MINIMAL_AUTH_FOUNDATION_V2
  - AUTH_SERVICE_DEVELOPMENT_GOVERNANCE_ADOPTION_V2
external_authorities: []
pending_external_dependencies:
  - repository: mayf3/dsh-agent-core
    proposal: AGENT_CORE_OWNER_INQUIRY_V1
    source_base: 02231e655116f5c871faddac63227a4ee6dd0d7f
    status: pending_independent_acceptance
supersedes: []
superseded_by: null
owners:
  - mayf3
accepted_by: "Root coordinator under explicit owner delegation for this paired P0 only"
accepted_at: "2026-12-19T13:39:47+00:00"
accepted_reviewed_spec_commit: "8b4fd175fd448b3b5b9f8455694c5ef8c1c608a4"
accepted_reviewed_spec_sha256: "d53fca7f2713e98403139d4c968bb2954b7f0570dd3c9363367fe3dc9cce8db3"
acceptance_review_verdict: ACCEPT
---

**Accepted under explicit, bounded owner delegation on 2026-12-19.**
The independent paired reviewer (project_types) recommended ACCEPT for
`8b4fd175fd448b3b5b9f8455694c5ef8c1c608a4` on
`c894f1ff26aba3dc36464cd07bcf4d24f14216d7` and for
`mayf3/dsh-agent-core` at `c4fd6a6d3f706d1abe3306589be2fd5be1eff79c`.
The review covered authority, caller isolation, single consumption, confinement,
reply attribution, revocation, and all six acceptance mappings. No open blockers.
Count actual inference calls and native turns independently during verification.
The PR records final-head verification. The proposal below is retained as
reviewed, including its historical pending statements. Only the accepted
pair on both main branches can authorize implementation. This lifecycle
decision does not provision credentials, activate services or execute work.

# AUTH_SERVICE_OWNER_INQUIRY_V1

**Proposed, docs only.** [Preflight record](../plans/AUTH_SERVICE_OWNER_INQUIRY_V1.route.json)
covers this isolated candidate. Implementation, merge and all live operations remain unapproved.

## 1. Goal

Let Personal authenticate to a restricted Core service for one approved card,
one designated agent and one request. Auth authenticates the service. Core
enforces the exact request and limits the agent to reading the supplied packet.

## 2. Scope and non-goals

This proposal covers a new audience, direct SERVICE issuance, and an offline
supply and revoke path. It grants no access to the conversation facade, BIP,
history stores, workflow, ordinary agent tools or business acceptance.
It leaves existing audiences, grants, connectors, credential rotation, routes,
global token rules and production activation unchanged.

## 3. Authority and dependencies

Auth base `c894f1ff26aba3dc36464cd07bcf4d24f14216d7` contains accepted
[Minimal Auth V2](../contracts/minimal-auth-v2/MINIMAL_AUTH_FOUNDATION_V2.md)
and incorporates [grant rules §§5–10](../contracts/minimal-auth-v1/grants-and-audiences.md)
and [profiles §§5, 8–11](../contracts/minimal-auth-v1/claims-and-profiles.md).
[CTR-MCC-001–003 and 006–007](AUTH_SERVICE_AGENT_CORE_MCP_CONVERSATION_AUDIENCE_CCR_V1.md)
continue to govern the existing MCP audience.

The external proposal is `mayf3/dsh-agent-core:docs/specs/AGENT_CORE_OWNER_INQUIRY_V1.md`.
Its recorded base identifies the inspected tree. That tree contains no accepted
inquiry authority. Before acceptance, independent review must bind both exact
candidate commits and verify reciprocal semantics. Before implementation, record
both accepted main revisions, compare their reviewed contracts and recheck the
implementation base. Missing, changed or inconsistent authority stops the phase.
The intended `contracts` authority begins only after these gates.

## 4. Current state

**STATE-OI-001.** At the two source bases above, on 2026-12-19 UTC, the
dedicated inquiry path lacks source authority and registration. Production
state was outside this investigation. See EVD-OI-001 and EVD-OI-002.

## 5. Observations

- **OBS-OI-001.** On 2026-12-19 at 13:09 UTC the proposal author inspected Auth
  base tree `15322853e1e8e2ba17ffc795e253a61b06e41e54`. Parsing
  `contract-bundles/minimal-auth-v1/audience-registry.json` (blob
  `1d8b9d1276a3eae8064c075486669a90e61a0f30`) found 16 entries at 1.16.0.
  Lines 224–238 register the dedicated MCP service. Exact Git searches of
  the registry and both repositories' `docs/specs` at the pinned bases
  found neither the new audience nor the inquiry scope.
- **OBS-OI-002.** At that Auth base, source inspection of
  `src/routes/oauth.ts:120–146`, `src/lib/oauth/v1/direct.ts:76–134` and
  `prisma/schema.prisma:108–149,281–292` shows active-client and principal
  checks, a same-audience grant, and the existing direct response.
  The grant key is the client and audience pair. No card is part of it.

## 6. Claims and assumptions

**CLM-OI-001 (SUPPORTED).** Dedicated credentials and a separate Core
admission check are required. The Auth grant alone cannot enforce a card,
target or invocation count. Runtime availability remains unknown.

## 7. Evidence relations

| Evidence | Observation and relation | Target | Sufficiency and limits |
|---|---|---|---|
| EVD-OI-001 | OBS-OI-001 supports | STATE-OI-001 | Reproducible pinned-source search. No claim about later commits or loaded state. |
| EVD-OI-002 | OBS-OI-002 and the incorporated profile support | CLM-OI-001 | Source and contract boundaries only. No token issued or configuration inspected. |

## 8. Decisions

**DEC-OI-001.** Auth maintainers are asked to accept one dedicated identity
and opaque scope, retaining the existing direct issuer. The companion Core
authority owns the protected allowlist, single consumption, confinement,
expiry and reconciliation. An Auth token can be issued for each authenticated
operation without creating another business request.

## 9. Contracts

### CTR-OI-001 — Registration

Append exactly this entry. Preserve every prior entry and its order.

```json
{
  "audience_id": "agent-core-owner-inquiry-v1",
  "resource_service": "agent-core-owner-inquiry-v1",
  "scope_namespace": "inquiry",
  "accepted_principal_types": ["service"],
  "human_access_enabled": false,
  "machine_access_enabled": true,
  "delegated_access_enabled": false,
  "registered_scopes": ["inquiry.read"],
  "status": "active",
  "freeze_ready": true,
  "notes": "Dedicated Personal SERVICE for a restricted Core owner inquiry."
}
```

Use the next free compatible minor (1.17.0 on this base). If occupied or
reserved, stop and re-pin the version and review the delta before proceeding.
The implementation surface is the versioned Minimal Auth bundle, linked
manifest, schemas, metadata, fixtures, checks, loader compatibility, generated
runtime via the existing generator, isolated tests and the bounded migration
tooling below. Require the same validated audience in source, loaded runtime
and database before issuance. Retain all current guards.

### CTR-OI-002 — Direct authentication

Use only the V1 direct profile. Core authenticates the dedicated Personal
client for each permitted operation through the fixed trusted HTTPS
`POST /oauth/token` endpoint with Basic client authentication and the exact
form `grant_type=client_credentials&resource=agent-core-owner-inquiry-v1&scope=inquiry.read`.
Require the approved active SERVICE principal and its active client, valid
credential and exact same-audience grant. Reject disabled, revoked, wrong
profile, missing, mismatched, duplicate, extra, delegated, wildcard or
ungranted inputs with existing OAuth errors and no token. Preserve
`no-store`, `no-cache` and the existing four response fields
`access_token`, `token_type=Bearer`, `expires_in`, `scope`.

Use the existing signed V1 profile with RS256, exact issuer, single string
audience, `principal_type=service`, `type=token_use=access`, service
`sub`, exact `client_id`, `scope=inquiry.read`, unique `jti` and existing
time rules with lifetime at most 600 seconds. Exclude `agent_id`, `act`,
`azp`, roles, task data and refresh credentials. No new issuer or legacy fallback.

### CTR-OI-003 — Independent Core boundary

Enable only against a separately approved Core configuration. Core must
verify each fresh token locally against trusted JWKS, the fixed service
identity and CTR-OI-002, then discard it. No cached success, caller-selected
endpoint or caller-supplied bearer may replace that check. Fail closed on
timeout, unknown identity or unavailable verification.

The paired Core contract must tie one protected approval to that identity,
one `request_id`, one `agent_id`, `task_scope_sha256`, `message_sha256`
and the admission deadline `expires_at`. A separate, later `result_until`
bounds authorized readback. Task scope covers task ID and revision, primary reference,
source and supervision revisions, agent ID and owner version. Auth receives
no packet, digest, project path or card identifier. Core must consume the
approval atomically before at most one isolated inference on the supplied
packet, with tools, external actions and original-session access disabled.
Only a bounded original-result lookup may follow an unknown outcome.
No new ID, changed input, second inference or wider capability is implied.

### CTR-OI-004 — Supply and custody

Default to disabled. Require separately attributable, expiring mandates for
registry installation, supply, delivery, activation and revocation. Each
binds operator, environment, immutable build and migration, target tuple,
approval, reason, preconditions, finite attempt limit, aborts, confidential
handling and required independent verification. Before enabling, verify
the Core policy, request binding, cutoff and revocation readiness independently.

Use only fixed-commit versioned offline migrations with a non-mutating plan,
approved plan digest, apply and independent readback. Register only the exact
audience at row version 1. For one approved new SERVICE principal with no
agent link create one dedicated client with empty legacy arrays and exactly
one version-1 MachineAccessGrant for this audience and singleton scope.
Refuse collisions, other grants or clients on this identity, any other holder
of this audience, proxy/delegation, aliases, shared credentials or prestate drift.
No generic online administration, credential reuse or expansion of the MCP pilot.

Stage fresh credential material exclusively in protected custody before
commit. Persist only the normal verifier in Auth. Release once to the
approved Personal service through a protected channel after commit and
readback, with a durable acknowledgement. No secrets, tokens, request bodies,
actual card data or machine-specific paths in source, arguments, logs,
receipts or reports. On uncertain delivery keep Core disabled, reconcile the
original operation and revoke if custody cannot be proven. Never regenerate
or redisplay a credential on replay.

### CTR-OI-005 — Atomicity and recovery

Serialize each migration on the dedicated identity and audience. In one
serializable transaction recheck the approved prestate, expected grant
version or explicit absence and exact target, perform the bounded changes,
and persist the immutable receipt and security audit. Record migration ID,
operation ID, operator, approval reference, reason, expected version, safe
before and after values, timestamp and disposition. Roll back on conflict
or audit failure. Verify unaffected projections remain identical.
An exact committed replay with matching current state returns the original
receipt without writes or delivery. Reject conflicting or stale replays.
On ambiguous commit or interruption only read back the original operation.
Keep activation blocked until independently reconciled.

### CTR-OI-006 — Revocation and compatibility

Stop Core admission first, including on admission expiry. Normal stop can retain
only a separately authorized original-result lookup until `result_until`. On full
revocation, result expiry or uncertain custody, disable every Core
operation including result lookup. Require the bounded forward revocation
migration under CTR-OI-005 to revoke the dedicated client, disable its
principal and remove exactly the originally supplied grant with its prior
version and before-image retained in audit. Verify denied fresh issuance.
Preserve historical receipts, request fences, registry history and all
unrelated identities. Never restore a wider grant or re-enable on replay.

Previously issued JWTs retain their normal signed lifetime. Core's local
cutoff must deny reuse immediately. Every supply mandate must include a
finite closure deadline and authorized revocation procedure. Record any
unverified cleanup as pending and keep Core disabled. No database edit,
production rollout or real request is authorized by this document.

## 10. Acceptance

All checks below are **NOT RUN**. Each result must identify exact authority,
implementation and environment revisions and independently inspectable,
sanitized evidence. The last column defines a failing counterexample for
each expected result.

| Acceptance | Contracts | Method and environment | Required evidence | Expected result | Failure condition |
|---|---|---|---|---|---|
| ACC-OI-001 | CTR-OI-001 | Compare old and candidate bundles and run actual generator, loader and disposable registry checks | Version, ordered entry diff and three projections | One exact addition and matching projections | Existing entry changes, reservation collision or mixed registry accepted |
| ACC-OI-002 | CTR-OI-002 | Exercise the real V1 route and verifier with isolated keys and database | Redacted claim and response checks, error classes, issuance counts | Only the exact direct case succeeds | Any alternate profile, MCP client, extra or duplicate scope, disabled identity, absent grant or bad token accepted |
| ACC-OI-003 | CTR-OI-003 | Paired isolated Core harness with inert agent, concurrent clones, restart and lost response | Approval, verification and execution counts, denial and lookup records | One inference, zero tools, original result only | Changed card, revision, owner, message, ID, expiry, cached auth or unknown outcome permits execution |
| ACC-OI-004 | CTR-OI-004 | Disposable supply boundary with synthetic custody and conflicting plans | Redacted plan, tuple counts, delivery acknowledgements and leak check | One dedicated tuple and one delivery | Shared credential, second holder, no mandate, lost custody or secret output allowed |
| ACC-OI-005 | CTR-OI-005 | Concurrent disposable migrations, audit fault, stale replay and crash at commit | Before and after projections, original receipt and transaction audit | One commit, exact replay inert, fault rollback, unknown readback only | Partial change, duplicate delivery, silent retry, or non-target drift |
| ACC-OI-006 | CTR-OI-006 | Paired isolated stop, expiry, revocation and restart with a still-valid token | Admission and readback decisions, denied mint, audit and unchanged MCP projection | Bounded readback during normal stop, all access denied after cutoff | Old token, restart or replay revives access, loses fences or changes BIP |

Reverse coverage pairs each `CTR-OI-00n` with `ACC-OI-00n` for n = 1…6.
Isolated results do not establish live readiness. Any subsequent controlled
operation needs its own approved runbook and independent post-state evidence.

## 11. Alternatives and disposition

**ALT-OI-001.** Reusing MCP/BIP would couple two callers and expose unrelated
permissions. Keep both identities distinct under DEC-OI-001. Any change of
consumer or purpose requires a new authority assessment.

## 12. Migration, compatibility and rollback

Follow CTR-OI-001 and CTR-OI-004 through CTR-OI-006 in order. No existing client migrates. Use a
forward audited revocation for rollback and retain the inactive service
history. The existing issuer and other audiences must remain usable.

## 13. Review status

`NEW / BRIEF / CONTROLLED` · `AUTHOR` · `DOCS_FIRST_REQUIRED=YES` ·
`PARTIAL_SUPERSESSION=NONE` · `NORMATIVE_TBD=NONE` ·
`READY_TO_MARK_ACCEPTED=NO`. Independent paired review, exact-head owner
acceptance and main integration remain outstanding. Re-run PREFLIGHT
before implementation or any controlled operation.
