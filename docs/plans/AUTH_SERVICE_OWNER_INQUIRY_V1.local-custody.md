# One-time offline custody under separate service identities

## Change brief and PREFLIGHT

[Route](AUTH_SERVICE_OWNER_INQUIRY_V1.local-custody.route.json).
At Auth `842c1c53538463fe799a0287bed603f4115e4792` the offline CLI checks
the invoking UID on both private directories and delivers by hard link.
Separate service owners cannot use this path without weakening permissions.
The accepted [CTR-OI-004–006](../specs/AUTH_SERVICE_OWNER_INQUIRY_V1.md)
already require protected delivery, original lookup on uncertainty and
revocation. The Auth and Core governing contracts compare unchanged from
the approved pair in the [implementation plan](AUTH_SERVICE_OWNER_INQUIRY_V1.implementation.md)
to this base and Core `76d413df61515bf1280a4e9ce08237715cfee9c9`.
Rechecked Auth `6645ecaefb060e6a5ec8bcbc1a59e774012eff68` before coding.
Only the separate local TLS authority, its index and route changed.
That authority governs the optional HTTPS listener and leaves offline custody intact.

**REUSE / BRIEF / CONTROLLED.** RETAIN the same-UID delivery for its callers
and the single migration, identity, audit and approval chain for all callers.
Select an explicit private descriptor channel only for the split-UID case.
No fallback, additional service, grant, database schema, API, error semantics
or change to business admission. No bridge or migration of prior receipts.

## Controlled runbook for the isolated candidate

Under the coordinator's 2026-12-19 assignment, the custody author may prepare
one local candidate on `codex/owner-inquiry-local-custody` with corrections
through handoff. Check governance, clean base and the pair before editing.
Install the lockfile independently. Use only synthetic identities, temporary
private directories and anonymous descriptors. Check fail-closed inputs,
single release, exact file readback and interruption. Test corrections on
fresh fixtures. Remove fixtures on exit. No live process, administrator
privileges, real database, credentials, activation, publication or delivery.
Discard the isolated branch to abandon source changes. Stop and re-preflight
on authority drift, relevant base change, disclosure or scope expansion.
Stop at sanitized checks and a local commit for independent review.
A real launcher, separate phase approvals and independent acceptance are
outside this candidate.

## Descriptor contract for a separately approved supervisor

Keep the [existing invocation and lifecycle](AUTH_SERVICE_OWNER_INQUIRY_V1.implementation.md).
For split owners use the following launch profile on **each** plan, apply
or readback of `supply`, `deliver` and `acknowledge`. Use no receiver or
split-owner parameters for `identify`, `registry` and `revoke`.

1. Before either child starts, the trusted local supervisor must pin the
   approved source, dependencies, interpreter, launch identities, phase,
   directories and immutable inputs. Require distinct non-root UIDs,
   private 0700 canonical directories on the same filesystem, protected
   ancestors and no concurrent writers. Fail before launch if unverified.
   Never take a descriptor, executable or path from an untrusted request.
2. Make exactly one fresh anonymous blocking AF_UNIX SOCK_STREAM socketpair.
   Map its endpoints separately to descriptor 3. When the fixed destination
   `owner-inquiry.client.json` exists, open only that regular file under
   the approved directory with O_RDONLY, O_NOFOLLOW and O_NONBLOCK. Verify
   single link, mode 0600 and receiver ownership. Pass it only to Auth as
   descriptor 4. Inherit no other descriptors besides controlled stdio.
3. Drop supplementary privileges and select the exact real and effective
   IDs before running the two pinned programs. Use minimal environments,
   no preload, debugging or cache sharing. Set `TSX_DISABLE_CACHE=1`,
   `OWNER_INQUIRY_PERSONAL_DIR` (absolute canonical path) and
   `OWNER_INQUIRY_RECIPIENT_UID` (decimal) on both. The Auth CLI retains
   its protected database and control inputs and alone receives
   `OWNER_INQUIRY_CUSTODY=local-fd-v1`. The recipient runs
   `node --import tsx scripts/owner-inquiry-receiver-v1.ts` with no
   additional arguments or Auth inputs.
4. Close supervisor copies immediately. Bound both processes together to
   15 seconds and check both exits. Neither the supervisor nor a log may
   read the stream. Treat timeout, loss, ambiguous acknowledgement or
   partial launch as unknown. No retry. Keep Core disabled, check only the
   original committed operation and revoke if custody cannot be proven.

The approved plan binds the channel and both directory identities. The
sender checks the staged credential against the original verifier and
releases only on the initial successful delivery commit. The recipient
creates `.incoming.owner-inquiry.client.json` exclusively, syncs, hard-links
without overwrite, removes the incoming link and syncs again. Only a verified
positive response permits Auth to remove its staged copy. An incoming file
or unreconciled staging copy blocks successful delivery readback. Descriptor
4 must match the recipient's exact file metadata before the CLI verifies
the credential. The socket response never substitutes for the separate
independent acknowledgement mandate, verification or durable receipt.

## Isolated checks

Run `node --import tsx --test tests/oauth/owner-inquiry-custody-v1.test.ts`
with Python 3 available. The fixture uses an anonymous socketpair,
synthetic material, the actual receiver process and a simulated sender UID
check. It covers exclusivity, metadata, framing, expiry, endpoint changes,
interrupted acknowledgement and refusal of unexpected receiver inputs.
It exercises no database or privileged supervisor. It cannot establish
real cross-account launch, end-to-end issuance or activation.
