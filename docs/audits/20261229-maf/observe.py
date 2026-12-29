"""Reproduce a bounded offline investigation. Never issue an activation decision."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[3]
MAIN = "83de258c0033448440701022f9279c098809cf4f"
DRAFT = "968ab7576893d1505f4df83e755386a780ebabc9"
ORIGINAL = "36a11136745bae7a371d21ba62d9617942c41afa"
BUNDLE = "contract-bundles/minimal-auth-v1"
V1 = "docs/contracts/minimal-auth-v1/v0-to-v1-migration.md"
V2 = "docs/contracts/minimal-auth-v2/MINIMAL_AUTH_FOUNDATION_V2.md"
RECORD = "docs/contracts/minimal-auth-v2/activation/MINIMAL_AUTH_FOUNDATION_V2_ACTIVATION_V1.json"
INGRESS = "agent-core-workflow-execution-ingress-v1"
SCOPES = ["workflow.execution.kick", "workflow.wake.deliver"]
FIXED = {
    MAIN: "49d1948a200a57f32746a70d75500752d3b9bf7e",
    DRAFT: "9bcb1921d2f9ee9e88b06d6df1e80753edf898be",
    ORIGINAL: "c477f1b1bd7e4b48c2dc99c047c28aa5358f738e",
}


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def git(*args):
    env = dict(PATH=os.environ["PATH"], GIT_NO_LAZY_FETCH="1", GIT_OPTIONAL_LOCKS="0",
               GIT_TERMINAL_PROMPT="0", GIT_NO_REPLACE_OBJECTS="1", GIT_CONFIG_NOSYSTEM="1",
               GIT_CONFIG_GLOBAL=os.devnull)
    return subprocess.check_output(["git", *args], cwd=ROOT, env=env, timeout=30,
                                   stderr=subprocess.PIPE).decode().strip()


def gates(v1, v2):
    old = re.findall(r"^([A-Z_]+)=true$", v1.split("## 9. ")[1], re.M)
    section = v2.split("### CTR-MAFV2-003 ")[1].split("### CTR-MAFV2-004 ")[0]
    new = re.findall(r"^(\d+)\. `([A-Z_]+)`$", section, re.M)
    check(len(set(old)) == len(old) == 9 and new == [(str(i), x) for i, x in enumerate(old, 1)],
          "historical and successor gates differ")
    check("CURRENT_PROJECTION_WITHOUT_VALID_ACTIVATION_RECORD = false" in section
          and f"ACTIVATION_RECORD_PATH = {RECORD}" in v2, "projection contract changed")
    return old


def require_absence(paths):
    # No record validator or policy is defined by this investigation.
    hits = [p for p in paths if Path(p).name.casefold() == Path(RECORD).name.casefold()
            or p.startswith(str(Path(RECORD).parent) + "/")]
    check(not hits, "activation artifacts present: obtain separate authoritative review")


def unique(items, key):
    rows = {item[key]: item for item in items}
    check(len(rows) == len(items), "duplicate identifier")
    return rows


def compare(main, draft):
    baseline, proposed = main["audiences"], draft["audiences"]
    unique(baseline, "audience_id")
    rows = unique(proposed, "audience_id")
    check(main["registry_version"] == "1.18.0" and main["status"] == "frozen"
          and draft["registry_version"] == "1.19.0" and draft["status"] == "candidate",
          "unexpected registry state")
    check(len(baseline) == 18 and proposed[:-1] == baseline
          and proposed[-1]["audience_id"] == INGRESS, "unexpected audience delta")
    row = rows[INGRESS]
    check(row["resource_service"] == INGRESS and row["scope_namespace"] == "workflow"
          and row["accepted_principal_types"] == ["service"]
          and row["human_access_enabled"] is False and row["machine_access_enabled"] is True
          and row["delegated_access_enabled"] is False and row["registered_scopes"] == SCOPES,
          "unexpected ingress profile")
    return dict(preserved_rows=len(baseline), added=INGRESS, scopes=SCOPES)


def native(commit, folder):
    # Materialize only reviewed files from the two named immutable objects.
    check(commit in (MAIN, DRAFT), "unsupported revision")
    paths = [BUNDLE, "package.json", "scripts/prepare-minimal-auth-v1.mjs",
             "scripts/prepare-candidate-snapshot.mjs", "src/lib/oauth/v1/contract.ts",
             "tests/helpers/load-candidate-snapshot.ts"]
    with tempfile.TemporaryFile(dir=folder) as tmp:
        subprocess.run(["git", "--no-replace-objects", "archive", commit, "--", *paths],
                       cwd=ROOT, stdout=tmp, check=True, timeout=30,
                       env={"PATH": os.environ["PATH"], "GIT_NO_LAZY_FETCH": "1",
                            "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"})
        tmp.seek(0)
        subprocess.run(["tar", "-xf", "-"], stdin=tmp, cwd=folder, check=True, timeout=30)
    # Output is created only under the temporary directory. No DB, listener or live auth.
    env = dict(HOME=str(folder), TMPDIR=str(folder), PATH=os.environ["PATH"], TSX_DISABLE_CACHE="1")

    def node(*argv):
        return subprocess.run(["node", *argv], cwd=folder, env=env, capture_output=True,
                              timeout=45, text=True)

    official = node("scripts/prepare-minimal-auth-v1.mjs")
    fields = dict(re.findall(r"^([A-Z0-9_]+)=([A-Z0-9a-z_]+)$", official.stdout, re.M))
    check(fields.get("MINIMAL_AUTH_V1_BUNDLE_VALID") == "true", "native validation failed")
    generated = folder / "generated/minimal-auth-v1/runtime-contract.json"
    if commit == DRAFT:
        check(official.returncode == 1 and not generated.exists() and
              "requires a frozen, implementation-authorized Bundle." in official.stderr,
              "draft did not stop at official freeze check")
        candidate = node("scripts/prepare-candidate-snapshot.mjs")
        check(candidate.returncode == 0, "candidate generation failed")
        generated = folder / "generated/candidate-snapshots/minimal-auth-v1/runtime-contract.json"
    else:
        check(official.returncode == 0 and generated.is_file(), "main generation failed")
    probe = Path(__file__).with_name("probe.mjs")
    (folder / "probe.mjs").write_bytes(probe.read_bytes())
    result = node("--import", "tsx", "probe.mjs", str(generated), "draft" if commit == DRAFT else "main")
    check(result.returncode == 0, "unexpected loader result")
    return dict(validation=fields, official_snapshot=official.returncode == 0,
                readers=json.loads(result.stdout))


def observe():
    for rev, tree in FIXED.items():
        check(git("rev-parse", f"{rev}:{BUNDLE}") == tree, "bundle tree mismatch")
    check(not git("diff", "--name-only", MAIN, "HEAD", "--", ".", ":(exclude)docs/audits/**"),
          "HEAD moved outside audit material")
    check(git("rev-parse", f"{MAIN}:{V2}") == "576b7a75e4be278f20fee71ee4ba5e263bd958c7"
          and git("rev-parse", f"{MAIN}:{V1}") == "cc33f20cb0068f3346fc5f84669c6deaa5493731",
          "authority provenance changed")
    names = gates(git("show", f"{MAIN}:{V1}"), git("show", f"{MAIN}:{V2}"))
    for rev in (MAIN, DRAFT, "HEAD"):
        require_absence(git("ls-tree", "-r", "--name-only", rev).splitlines())
    manifest = "contract-manifest.json"
    source = subprocess.check_output(["git", "--no-replace-objects", "show",
                                      f"{ORIGINAL}:{BUNDLE}/{manifest}"], cwd=ROOT,
                                     env=dict(PATH=os.environ["PATH"], GIT_NO_LAZY_FETCH="1"), timeout=30)
    check(hashlib.sha256(source).hexdigest() ==
          "59edda9ece846c45a5767aa37d76517609762b7815c2a9da6b3068106d6765ab",
          "1.3.0 manifest provenance mismatch")

    def read(rev, name):
        return json.loads(git("show", f"{rev}:{BUNDLE}/{name}.json"))

    delta = compare(read(MAIN, "audience-registry"), read(DRAFT, "audience-registry"))
    changes = git("diff", "--name-only", f"{MAIN}...{DRAFT}").splitlines()
    check(len(changes) == 12 and all(p.startswith(BUNDLE + "/") for p in changes), "draft moved")
    inventory = read(MAIN, "metadata/consumer-verification-matrix")
    consumers = unique(inventory["consumers"], "id")
    facts = {}
    for rev in (MAIN, DRAFT):
        items = unique(read(rev, "metadata/freeze-gates")["gates"], "id")
        with tempfile.TemporaryDirectory(prefix=".maf-", dir=ROOT) as directory:
            facts[rev] = dict(bundle=FIXED[rev], native=native(rev, Path(directory)),
                              unresolved={k: v["status"] for k, v in items.items() if v["status"] != "closed"})
    narrow = git("show", f"{MAIN}:docs/audits/AUTH_TOKEN_CONTRACT_V1_NARROW_REVIEW_REPORT.md")
    check("NARROW_CONTRACT_REVIEW_PASS=true" in narrow and
          "REVIEW_SCOPE=contract-design-only" in narrow, "narrow review provenance changed")
    check(facts[MAIN]["native"]["validation"]["CONTRACT_BUNDLE_FROZEN"] == "true"
          and facts[DRAFT]["native"]["validation"]["CONTRACT_BUNDLE_FROZEN"] == "false"
          and facts[DRAFT]["unresolved"]["GATE-WORKFLOW-EXECUTION-INGRESS-REVIEW"] == "open",
          "unexpected freeze evidence")
    # These labels describe this one source inventory, not authoritative gate results.
    coverage = (
        "HISTORICAL_DESIGN_REVIEW", "MAIN_FROZEN_DRAFT_NOT_FROZEN",
        "HISTORICAL_MATRIX_ONLY", "MIGRATION_INCOMPLETE_IN_MATRIX",
        "OFFLINE_READERS_ONLY", "NO_DOMAIN_E2E_IN_THIS_RUN", "NO_TRAFFIC_SOURCE",
        "NO_INDEPENDENT_REMOTE_AUDIT_IN_THIS_RUN", "NO_POST_CUT_PROOF",
    )
    return dict(scope="PINNED_SOURCE_ONLY", activation_record="ABSENT", production="HOLD",
                MINIMAL_AUTH_FOUNDATION_V2_MAINLINE_EFFECTIVE=False,
                evidence=[dict(gate=n, coverage=c, qualified_pass="UNVERIFIED")
                          for n, c in zip(names, coverage, strict=True)],
                historical_manifest_sha256=hashlib.sha256(source).hexdigest(),
                historical_inventory=dict(date=inventory["inventory_date"],
                                          states={k: r["migration_status"] for k, r in consumers.items()}),
                main=MAIN, draft=DRAFT, changes=changes, audience_delta=delta, results=facts)


if __name__ == "__main__":
    try:
        print(json.dumps(observe(), indent=2))
    except (OSError, ValueError, KeyError, IndexError, TypeError, subprocess.SubprocessError) as exc:
        print(json.dumps({"evidence": "INCOMPLETE", "production": "HOLD", "reason": type(exc).__name__}))
        sys.exit(2)
    sys.exit(3)  # Reproduced blockers. No success exit for activation.
