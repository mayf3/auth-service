---
spec_id: AUTH_SERVICE_OWNER_INQUIRY_LOCAL_TLS_V1
status: accepted
spec_kind: implementation
authority_level: governing_spec
implementation_authority: contracts
production_apply_authority: none
scope:
  - mayf3/auth-service
  - Optional exclusive IPv4 loopback TLS transport for the dedicated Personal inquiry
governed_by:
  - MINIMAL_AUTH_FOUNDATION_V2
  - AUTH_SERVICE_DEVELOPMENT_GOVERNANCE_ADOPTION_V2
  - AUTH_SERVICE_OWNER_INQUIRY_V1
external_authorities:
  - repository: mayf3/dsh-agent-core
    authority_id: AGENT_CORE_OWNER_INQUIRY_V1
    revision: 76d413df61515bf1280a4e9ce08237715cfee9c9
    relation: interoperates_with
supersedes: []
superseded_by: null
owners:
  - mayf3
accepted_by: "Root coordinator under explicit owner delegation for this bounded P0 only"
accepted_at: "2026-12-19T14:16:02+00:00"
accepted_reviewed_spec_commit: "f1c213d3e576dd631aea56f6ff03c482dcf18175"
accepted_reviewed_spec_sha256: "6a8ad27d1df4804c259c1cc48bcd9fd751b586d02f29e409bb504db4c2e2d84e"
acceptance_review_verdict: ACCEPT
---

# AUTH_SERVICE_OWNER_INQUIRY_LOCAL_TLS_V1

**Accepted under explicit owner delegation.** [Preflight](../plans/AUTH_SERVICE_OWNER_INQUIRY_LOCAL_TLS_V1.route.json).
Independent reviewer project_types recommended ACCEPT for the exact proposal
above against 842c1c53538463fe799a0287bed603f4115e4792. The preflight remains
the proposal-stage record. Contract authority applies after integration into Auth main.
Production activation, trust installation, provisioning and real work remain separate.

## Boundary and evidence

[Owner inquiry](AUTH_SERVICE_OWNER_INQUIRY_V1.md) CTR-OI-001–006 retains the
SERVICE, dedicated grant, direct profile, supply, audit and revocation rules.
[Minimal Auth V2](../contracts/minimal-auth-v2/MINIMAL_AUTH_FOUNDATION_V2.md)
continues to govern architecture and rollout. No new audience, route, issuer,
public hosting, schema, bundle version, production migration or Core permission.

**OBS-ILT-001.** Source inspection on 2026-12-19 UTC at Auth main
`842c1c53538463fe799a0287bed603f4115e4792`, tree
`ca22d0acb2cb593281ec4bbc0d0330149f7fb694`, shows the shared middleware,
routes and business HTTP bind in `src/server.ts:39–112,142–158,193–212`
and direct issuance in `src/routes/oauth.ts:122–165`. At the Core revision
above, `docs/specs/AGENT_CORE_OWNER_INQUIRY_V1.md:92–96` requires trusted
HTTPS. `packages/product-api/src/owner-inquiry/auth.js:46` fixes the form.

**EVD-ILT-001.** Read these ranges with Git at the stated commits.
OBS-ILT-001 supports **STATE-ILT-001** (no dedicated TLS listener in that
Auth entrypoint) and **CLM-ILT-001** (plain loopback cannot meet that Core
contract). Loaded configuration, production and deployment readiness are unknown.

**DEC-ILT-001.** Add one opt-in private transport to the same application.
A proxy introduces another credential holder. A separate issuer or shared
trust installation changes the trust boundary. Neither is permitted.

## Contracts

### CTR-ILT-001 — Exclusive channel

Default off preserves existing startup. Only the trusted process launch option
`--owner-inquiry-local-tls-dir <absolute-directory>` selects this profile.
Its presence, even malformed or duplicated, fences off all issuance for
`agent-core-owner-inquiry-v1` on every other ingress. Derive channel identity
from the accepting server, never request data. Require active V1 and a single
TLS 1.3 listener bound only to `127.0.0.1:14431` in the business process.
Reuse the same Express application, security middleware, no-store OAuth
responses, global limiter, issuer, signing keys, database and JWKS. No
relaxation of existing checks or changes to unrelated business routes.

### CTR-ILT-002 — Local trust

Load only at startup from an Auth-only deployment directory outside source
control, real canonical path, service UID and mode 0700. Its three inputs
must be regular, single-link files of that UID, mode 0600, opened without
symlinks or substitution. Require one currently valid private-deployment
self-signed CA certificate in `issuer-ca.pem`, one currently valid leaf
directly signed by that CA in `server-cert.pem`, and its matching TLS private
key in `server-key.pem`. The non-CA leaf must have explicit serverAuth,
only IP SAN `127.0.0.1` and positive validity of at most 24 hours. Keep CA
private material offline. Core gets only the public CA certificate under
its independent restricted trust configuration and binds the CA DER SHA-256
to the approval. No system trust installation, extra roots or redirects.
Require paired trust and exact origin verification before any operational use.

### CTR-ILT-003 — Two operations

Accept only direct IPv4 loopback, exact Host `127.0.0.1:14431`, literal paths
without queries and no proxy or forwarding metadata. Allow bodyless,
credential-free `GET /.well-known/jwks.json` and `POST /oauth/token` with
one canonical HTTP Basic credential, a single
`application/x-www-form-urlencoded` content type and these exact body bytes:

```text
grant_type=client_credentials&resource=agent-core-owner-inquiry-v1&scope=inquiry.read
```

The body has no final newline. Reject unknown or duplicate fields, ambiguous
framing, other credentials, grant types, methods and endpoints before any
other handler can act. Apply parent authentication and grant checks on every
issuance. Local presence conveys no identity and grants no access to a card.

### CTR-ILT-004 — Lifecycle and recovery

Refuse invalid startup, collisions and trust errors locally. Stop the private
channel and end its connections at certificate expiry or listener failure.
Keep the fence in CTR-ILT-001 and ordinary business service intact. No fallback,
automatic retry, live reconfiguration, proxy, environment override or alternate
port. Retain only safe event codes for this listener. Never expose paths,
credentials, tokens, keys or request data through diagnostics or receipts.
On uncertainty stop and reconcile the original operation under parent rules.
For rotation require separate approval, fresh material and a controlled
restart with the fence maintained. To remove the option or roll back, first
disable Core admission and complete parent revocation, verify denial, then
withdraw private trust and retire deployment files under approved custody.
No migration of existing callers or automatic reactivation.

## Acceptance

Use synthetic identities, disposable trust material, local process and isolated
database only. Record exact source heads, redacted counts and outcomes.

| ID | Contracts | Method and environment | Required evidence | Expected result | Failure condition |
|---|---|---|---|---|---|
| ACC-ILT-001 | CTR-ILT-001 | Start the isolated app with absent, valid and malformed options. Compare both listeners and rate limits. | Bind, issuance, limiter and health results | Off preserves baseline. Selected profile issues only on private TLS with shared checks. | A forged header selects TLS, an old endpoint issues, or a limiter is bypassed. |
| ACC-ILT-002 | CTR-ILT-002 | Vary temporary files, modes, links, key pair, CA, SAN, EKU, lifetime and TLS version. | Startup and handshake outcomes plus paired CA digest match | Only the authorized chain, identity and TLS 1.3 succeed. | A substituted file, wrong root, self-signed leaf, extra SAN or overlong leaf works. |
| ACC-ILT-003 | CTR-ILT-003 | Send exact Core wire fixtures and malformed requests to the isolated process. | Verified JWT and JWKS, rejection statuses and side-effect counts | Exact approved exchange succeeds. Invalid requests cause zero issuance and zero unrelated actions. | A second grant, mixed form, proxy header, query or alternate route acts. |
| ACC-ILT-004 | CTR-ILT-004 | Occupy port, expire trust with an open connection, simulate shutdown and revoked rollback. | Connection, denial, ordinary health and sensitive-marker checks | Private path closes. Fence persists until authorized teardown. Logs remain clean. | Retry, retained access, leak or loss of ordinary service. |
