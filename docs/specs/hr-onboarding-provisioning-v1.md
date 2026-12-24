# AUTH_HR_ONBOARDING_CONTROLLED_PROVISIONING_V1 (CTR-HRPROV-001..007)

Spec for `POST /api/v1/hr-onboarding/provision` — the controlled loopback
endpoint closing the last mile of `hr-agent-onboarding-v1` v3.

## Contracts
- **CTR-HRPROV-001 Gate**: live re-verification against svc-workflow — instance
  not cancelled, version PUBLISHED, domain = onboarding domain
  (`5318a25d-6613-48d0-928a-7631ab58c378`), current node =
  `provision_core_and_feishu` (reachable only via owner `create_new` approval),
  caller principal = DOMAIN_OWNER of the instance's domain. Any miss → 403
  `gate_rejected:{code}`, nothing provisioned.
- **CTR-HRPROV-002 Caller**: authsvc-issued svc-workflow RS256 token
  (`verifyWorkflowToken`); caller identity = token `sub`.
- **CTR-HRPROV-003 Idempotency**: external_ref = `hr-onboarding:{instance_id}`;
  `createOrGetPrincipal`/`createOrGetClient` make replay return the same ids
  (`replayed: true`, `credentials_file_updated: false`).
- **CTR-HRPROV-004 Secret hygiene**: `clientSecret` captured once → atomic
  write into agent-core credentials file (temp+rename, 0640 preserved);
  never logged, never returned, never in error strings.
- **CTR-HRPROV-005 Minimal response**: `{principal_id, agent_id, client_id,
  credentials_file_updated}` only.
- **CTR-HRPROV-006 Grants**: MachineAccessGrant(svc-workflow) with the
  requested minimal scopes (default workflow.read, workflow.execute).
- **CTR-HRPROV-007 Audit**: structured secret-free receipt events
  (`hr_onboarding_provision.provisioned/rejected/credentials_write_failed`).

## Formal model
`agent-development-governance/formal/HROnboardingProvisioning.lean` (Module 23):
6 theorems — unapproved_node/cancelled_instance/offdomain_instance/non_owner
never mint; gate_pass iff full qualifying state; clientSecret not a response
field. Lean 4.19, 0 sorry, 0 axiom.

## Tests
`scripts/test/auth-provisioning-gate.test.ts` (13): gate negatives (cancelled /
off-domain / wrong node / draft version / non-owner), state loader (owner
detect + 404 mapping), credentials write (0640 + sibling preservation +
idempotent replay + corrupt-envelope recovery + no temp leftovers).

## Deployment boundary (honest)
The endpoint must run under the authsvc runtime identity (credentials file is
authsvc-owned 0600/0640). Deployment = the established fleet-deploy vehicle:
selftest needs no root; `deploy` needs ONE root authorization (plist switch +
auto-rollback). Until that single authorized action, no LLM or HR/IT process
can provision — by design (authsvc isolation red line #1).
