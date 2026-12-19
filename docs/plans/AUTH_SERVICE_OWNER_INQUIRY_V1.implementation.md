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
