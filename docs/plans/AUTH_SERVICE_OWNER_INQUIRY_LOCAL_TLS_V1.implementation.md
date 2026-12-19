# Local inquiry TLS implementation brief

[Preflight](AUTH_SERVICE_OWNER_INQUIRY_LOCAL_TLS_V1.implementation.route.json)
selects REUSE of [CTR-ILT-001–004](../specs/AUTH_SERVICE_OWNER_INQUIRY_LOCAL_TLS_V1.md)
at Auth main `6645ecaefb060e6a5ec8bcbc1a59e774012eff68`. Governance adoption
verified. The accepted tree matches the independent review. The prior shared
HTTP business entrypoint and Core client observations in EVD-ILT-001 apply
unchanged. The issuer, existing application and direct-token rules stay
authoritative. Only the optional private listener may handle inquiry issuance
while selected. No bridges or authority migration.

## Controlled runbook for development

The 2026-12-19 coordinator mandate covers one isolated implementation by
the assigned Auth author on `codex/owner-inquiry-local-tls-impl`, synthetic
local validation and local commit receipts. No production, live material,
system trust, real target, remote write or deployment authorization.

1. Check the accepted main revision, governance integrity and isolated tree.
   Limit edits to listener composition and transport checks, affected synthetic
   tests, and these records. Prepare local dependencies offline.
2. Build and test at the exact candidate. Use ephemeral IPv4 loopback ports,
   isolated PostgreSQL and disposable PKI and identities. Substitute the
   fixture port only in tests. Recheck the approved Core candidate on input.
   Never contact the deployment port or use live credentials.
3. Limit each fixture to one controlled invocation per case. On test failure
   dispose of only the fixture, investigate, then run a fresh isolated case.
   Stop on authority drift, scope expansion or uncertain real effects.
4. Record only sanitized counts, checks and coordinates. Verify cleanup,
   diff and identity. Hand off the exact candidate for independent review.
   Stop before any remote action. Success establishes only source behavior.

## Isolated receipt

On 2026-12-19 UTC the author verified source
`7ddfb25026c8713d1641d0d64c9d6138cec61ad6` with Node 26.7.0 and disposable
PostgreSQL 16.14. The paired Core source was
`2e55f741c0f2202994aba103affd677447ef114b` in a separate clean checkout.

- `npm run build`, strict TypeScript checks for the affected tests, adopted
  governance integrity, the implementation route validator and diff checks passed.
- `npm run test:oauth` passed 160/160. Eight related direct, scope, contract,
  migration, audience and service suites passed 52/52. An earlier static check
  caught a change to the default parser expression. The off branch now uses
  the original expression. The check is unchanged.
- `node --import tsx --test tests/oauth/owner-inquiry-{v1,local-tls}.test.ts`
  passed 12/12 with `LC_ALL=C`, `TEST_OWNER_INQUIRY_CORE_TLS=1`,
  `TEST_OWNER_INQUIRY_CORE_ROOT` pointing to that checkout and
  `TEST_OWNER_INQUIRY_CORE_SHA` pinned to its full revision above. The test
  checks the expected 14431 bind and substitutes ephemeral ports. The last
  exchange uses the actual Core client and Auth application, first verifying
  the signed token over HTTPS with JWKS, then refusing it after revocation.
  The wrong-Host case varies the port only so TLS can complete first.

The fixtures cover ACC-ILT-001–004, including rejection before any foreign
route, unsafe trust input, retained isolation after bind failure, ordinary
caller compatibility, shared rate limiting, and closure of a connected peer
on expiry. The original independent source review covered
`c4c2baf067361e3ce3f37189953904e1c1f48389`. Final-head confirmation belongs
in the integration review. No installed endpoint, grant, inference, production
migration or live business operation was tested.
