# Personal inquiry implementation plan and isolated runbook

The coordinator's 2026-12-19 implementation assignment under the owner's explicit
bounded delegation covers this local Auth author, one isolated branch
`codex/owner-inquiry-impl-20261219`, one reviewed 1.17 candidate and its
source implementation, tests and corrections through handoff. No acceptance,
push, production, real request, other caller, real credentials or external
delivery. No operation is approved here.

## PREFLIGHT and phases

At entry the coordinator checked both main heads through GitHub. Local Git
comparison to the independently accepted trees returned zero differences.
Auth #109 `a6c3a0cd6e0c3f364c2556fc81dfa57a04af94fd` and Core #738
`c8d97e0a04de53bdb8104ad9975cef05b5506798` contain the reviewed pair.
The local governance integrity check passed. The Auth registry had 16 rows
at 1.16.0. The only 1.17.0 reservation found in the scoped source and
authority search is this proposal. Neither the MCP identity nor the
historical generic backfill authorizes this new caller. Preserve all old
entries. Keep the V1 issuer and migration boundaries. No legacy mapping.

1. Validate the route and create a draft using the existing candidate
   generator. Record the candidate commit and request independent review.
   Freeze only with an exact favorable review and coordinator confirmation.
2. Implement exclusive offline registration, first supply, verified
   delivery and forward revocation. Limit authorization checks to the
   dedicated resource. Verify the readback and refusal paths.
3. Run the official generator and build, exercise the real loopback route
   and issuer on disposable PostgreSQL. Record the source, runtime and
   ordered registry digests and sanitized outcomes. The coordinator owns
   independent post-state review and the separate paired Core harness.

## Controlled runbook for local source and disposable fixtures only

Verify the clean isolated parent and both accepted specs before the first
edit. Use lockfile dependencies, never an ambient database or key. Generate
one temporary loopback cluster per test run, synthetic identifiers and
ephemeral signing material. Inject credentials only inside the fixture,
suppress database diagnostics and return only sanitized assertions. Stop and
remove that cluster and synthetic custody at teardown. Exercise concurrency,
audit rollback, restart and ambiguity on this fixture only. Never retry a
mutation with an unknown outcome. A fresh isolated run may test a correction.
Stop on a different base affecting this change, an authority discrepancy,
non-isolated coordinates, leakage, permission expansion or a new decision.
Re-run PREFLIGHT on any such change. Discard the isolated candidate to roll
back source work. A real migration, release, delivery or activation needs its
own separately authorized and independently verified operation.

Done when the exact local commits, affected tests, digests, remaining
limits and sanitized receipt are handed off for review. The absence of a
global activation record precludes any claim of production effectiveness.

## EVD-OI-IMPL-001 — CTR-OI-001 independent candidate review

On 2026-12-19 Root, outside the implementation author role (history), reviewed
draft `3dc98f0ab8bafee6e6e32c6bb65ca8cb648eceee` on unchanged base
`a6c3a0cd6e0c3f364c2556fc81dfa57a04af94fd`. The coordinator reported PASS
and authorized source freeze. Review checked all 16 prior entries in order,
the exact accepted addition, 1.17 version coherence, closed draft behavior,
negative cases and version-specific test changes. The reviewer independently
ran `git diff --check` and `node contract-bundles/minimal-auth-v1/validate.mjs`.
The draft's sole contract freeze blocker was the outstanding review.
This closes only that blocker. No live or paired execution was reviewed.

## EVD-OI-IMPL-002 — Isolated source verification on 2026-12-19

The local author exercised Auth `04d87d5ac3498d17453529dae44101a61dcede1a`
with the four imported Core source files verified against
`8779b20c5418167e2cbe03a520e47059b91d0d1d`. The paired test imports
the actual `authenticate` and verifier. It substitutes transport with
the real Auth router on private loopback and ephemeral public signing keys.
It executes neither the live HTTPS edge nor an Agent.

- Node 26.7.0, PostgreSQL 16.14, Prisma 6.19.3, isolated locale C. Lockfile
  install, local Prisma generation and native bcrypt build. The test creates
  a disposable database, only the user FK anchor and six actual SQL
  migrations, including grant checks, immutable audits and principal guards.
- `npm run build`, strict TypeScript check of the additional script and
  test, and `git diff --check` passed. The generator reports version 1.17.0,
  source digest `6439d7216ca224accabf842db91dee718617c6702db69dbccc34fd4fbb12c7c4`
  and runtime digest `65682218cdc41362d058930fd8dc72ee0bf4db9e6a3ec1c72ad68b0c1c0bf9d9`.
- `node --import tsx --test tests/oauth/owner-inquiry-v1.test.ts` with
  `TEST_OWNER_INQUIRY_CORE_ROOT` set to the paired checkout and
  `TEST_OWNER_INQUIRY_CORE_SHA` set to the above commit passed 6/6. Omit
  both variables for Auth-only tests. Run from a clean reviewed checkout
  in a clean environment. No inherited database, key or service is needed.
  The independent paired source test exercised two fresh successful
  verifications, a third denied after revocation and a still-valid previous
  signature. This supports the Auth portion of ACC-OI-003 and ACC-OI-006.
  Core admission, inference count, tool confinement and cutoff remain Core's
  responsibility. No activation is projected.
- ACC-OI-001, 002, 004 and 005 were exercised with mixed-version rejection,
  exact grant and profile checks, independent custody readback, no duplicate
  delivery, rejected same-owner directory replacement, shared verifier
  rejection, concurrent clone serialization, injected audit failure rollback,
  discarded successful response and original-operation readback. The last
  case models lost acknowledgement. No physical host crash was induced.
  Five immutable phase receipts and two grant audit records remained.
- The eight related OAuth test files for session inspection, runtime,
  MCP, website, workflow SERVICE, grant migration, direct and scope passed
  52/52. The old MCP cross-target expectation was stale since 1.16.0
  admitted workflow SERVICE. The test now requires a specific missing
  workflow grant error. No workflow grant or prior audience was changed.
- The broader `npm run test:contract-v1` run on `82d083a` passed 44/45.
  Its static 500-line limit at `tests/oauth/migration-v1-static.test.ts:45`
  fails on the unchanged 735-line Prisma schema. Both files are identical
  to the integration base. This remains an unrelated pre-existing failure.

## Offline migration interface

This section records an implementation interface. It authorizes no operation.
The offline operator must independently establish authority and custody of
the approved inputs and service identity. Local ownership and references do
not themselves authenticate an external issuer or prove Core is disabled.
Approval requires separate review of the exact build, operator, database,
target, two protected directories, readiness witnesses and closure procedure.
No shell arguments or output contain credential material.

- Run `node_modules/.bin/tsx scripts/owner-inquiry-v1.ts` with exactly one
  verb from a clean pinned Git checkout with the reviewed generated runtime,
  dependencies and Prisma client. The production Docker image does not
  contain this offline tooling. Use a protected process environment for
  `DATABASE_URL`, `OWNER_INQUIRY_CONTROL_DIR` and
  `OWNER_INQUIRY_PERSONAL_DIR`. Keep debug and query logging disabled.
  The two private locations are separate real 0700 directories under the
  same trusted local account on the same filesystem, outside Git. The
  delivery identity is bound across supply, transfer and acknowledgement.
- `identify` returns only source, runtime and database coordinates.
  Compare to the separately approved build and environment. The database
  fingerprint binds the observed database name, role, address, port and OID.
  Confirm the actual server and trusted connection independently. Never
  treat a digest as proof of ownership. Verify the deployed Auth V1 mode,
  exact runtime digest, fixed HTTPS origin and JWKS independently.
- The authoritative input schema is `mandateSchema` in
  `src/lib/oauth/v1/owner-inquiry.ts`. Supply one reviewed compact JSON
  object in 0600 `mandate.json` in the control directory. Use unique UUIDv4
  IDs, non-sensitive short references, an independent verifier, UTC
  millisecond deadlines and exactly one attempt. `previous_receipt_sha256`
  is null for registry and otherwise the independently recovered digest
  of the preceding operation. Keep the identity, database, environment,
  closure deadline and revocation reference fixed. No target card data.
- `plan` reads the current projection without writes. Independent approval
  places only `operation_id` and the approved `plan_sha256` in compact 0600
  `approval.json`. `apply` rechecks the plan and prestate under serializable
  locks. `readback` uses the original two inputs. Check the receipt and
  independent post-state before the next mandate. Preserve every input
  securely and retain the exclusive attempt records in the same directory.
- The bounded sequence is `registry`, `supply`, `deliver`, `acknowledge`
  and `revoke`. Delivery exclusively links the staged credential to
  `owner-inquiry.client.json` and removes the staging link. The protected
  Personal receiver independently verifies receipt and custody before the
  acknowledgement mandate. Acknowledgement rechecks its exact contents
  against the verifier. Auth issuance requires this durable acknowledgement.
  Core activation is separate. There is no second delivery.
- Stop on drift, ambiguity, timeout, missing receipt, missing custody or a
  failed witness. Keep Core disabled. Read back the original operation only.
  If custody cannot be proven, use the separately authorized forward
  revocation. It can run after supply even without the receiving directory,
  and can close an expired window. Block all Core operations first. Verify
  denied fresh issuance and separately confirm protected file retirement.
  The tool preserves the inactive identity, inactive history and receipts.
  It does not delete the receiver's file or restart any service.
