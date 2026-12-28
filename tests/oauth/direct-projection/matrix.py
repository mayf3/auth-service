"""Independent direct-machine conformance cases and a Lean replay for each observed result."""
from itertools import combinations

SCHED = 'scheduler'
WORK = 'svc-workflow'
RESOLVE = 'agent-principal-resolution'
NOTIFY = 'agent-core-notification-ingress-v1'
WAKE = 'agent-wake'
AUDIENCES = {SCHED:'scheduler', WORK: 'workflow', RESOLVE: 'resolution', NOTIFY: 'notification', WAKE: 'agentWake'}
R, X, A = 'workflow.read', 'workflow.execute', 'workflow.admin'
LOOK, SEND, PING = 'auth.agent.resolve', 'notification.deliver', 'agent.wake'
FAKE = 'workflow.assistance'
SA, SU = 'scheduler.admin', 'scheduler.audit'
SCOPES = {SA:'schedulerAdmin', SU:'schedulerAudit', R:'read', X:'execute', A:'admin', LOOK:'resolve', SEND:'deliver', PING:'wake', FAKE:'invented'}
MISSING = [400, 'invalid_scope', 'machine_grant_missing']
NO_SCOPE = [400, 'invalid_scope', 'requested_scope_not_granted']
NO_PROFILE = [400, 'invalid_target', 'audience_profile_not_accepted']


def samples():
    rows = []
    expected = []
    for p in ('agent', 'service'):
        def add(aud, grant, request, denied=None, fault=None):
            # A fixed catalog of synthetic, public contract atoms only.
            row_id = len(rows)
            rows.append(dict(id=row_id, profile=p, resource=aud, grant=list(grant),
                             request=request, fault=fault))
            expected.append({'id':row_id, 'denied':denied} if denied is not None
                            else {'id':row_id, 'granted':sorted(request)})

        # All eight grant sets and both request orders. No admin implication.
        for size in range(4):
            for g in combinations([A, X, R], size):
                for q in ([R], [X], [A], [R, X], [X, R], [FAKE]):
                    add(WORK, g, q, MISSING if not g else None if set(q) <= set(g) else NO_SCOPE)
        add(WORK, [X], [X, X], [400, 'invalid_scope', 'scope_duplicate'])
        add(WORK, [X], [], [400, 'invalid_scope', 'scope_spacing_invalid'])
        add(WORK, [X], [SEND], [400, 'invalid_scope', 'scope_namespace_invalid'])
        add(WORK, [X], [X], [401, 'invalid_client', 'client_or_principal_inactive'], 'inactive')
        add(WORK, [X], [X], [503, 'temporarily_unavailable', 'audience_registry_mismatch:version'], 'drift')
        add(WORK, [X], [X], [503, 'temporarily_unavailable', 'machine_grant_state_invalid'], 'grantVersion')
        add(RESOLVE, [LOOK], [LOOK], None if p == 'agent' else NO_PROFILE)
        add(NOTIFY, [SEND], [SEND], None if p == 'service' else NO_PROFILE)
        aud, scope = (RESOLVE, LOOK) if p == 'agent' else (NOTIFY, SEND)
        add(aud, [], [scope], MISSING, 'otherOnly')
        # Client-credentials kick default from svc-workflow, and true positives
        # for the scheduler's own namespace. No credentials or tokens on disk.
        add(SCHED, [], [X], MISSING if p == 'agent' else NO_PROFILE, 'otherOnly')
        add(SCHED, [SA, SU], [X], [400, 'invalid_scope', 'scope_namespace_invalid'] if p == 'agent' else NO_PROFILE)
        add(SCHED, [SA, SU], [SA], None if p == 'agent' else NO_PROFILE)
        add(SCHED, [SA, SU], [SU], None if p == 'agent' else NO_PROFILE)
        add(WAKE, [], [PING], [400, 'invalid_target', 'audience_not_machine_enabled'])
    return rows, expected


def atoms(tokens):
    return '[' + ', '.join('.' + SCOPES[x] for x in sorted(tokens)) + ']'


def replay(row, result):
    enabled = str(row['fault'] != 'inactive').lower()
    valid = str(row['fault'] not in ('drift', 'grantVersion') and bool(row['grant'])).lower()
    actor = f"⟨.{row['profile']}, {enabled}, {valid}, {atoms(row['grant'])}⟩"
    projected = 'none' if 'denied' in result else 'some ' + atoms(result['granted'])
    return (f"example : project {actor} .{AUDIENCES[row['resource']]} "
            f"{atoms(row['request'])} = {projected} := by decide")
