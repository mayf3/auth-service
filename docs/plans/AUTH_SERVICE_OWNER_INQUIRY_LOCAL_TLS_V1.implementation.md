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
