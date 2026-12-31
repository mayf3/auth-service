"""Source evidence for ACT-007. An observation can only HOLD, never activate."""
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[3]
REVIEWED = "0c2dc5a3a65d6d62d5fc3d26602dfe8d8b74f328"
BUNDLE = "contract-bundles/minimal-auth-v1"
FROZEN = "49d1948a200a57f32746a70d75500752d3b9bf7e"
SOURCE = "2142361a805c4f3115e7772bda6b7907842aa37c7f7610162bff449450220f20"
RUNTIME = "ac2bc8c45ef4ef01eaa319da139133ef2ce7e1f503c931c43243eb4a6db3bd9d"
V1 = "docs/contracts/minimal-auth-v1/v0-to-v1-migration.md"
ACTIVATION = "docs/contracts/minimal-auth-v2/activation/"
RECORD = "MINIMAL_AUTH_FOUNDATION_V2_ACTIVATION_V1.json"
SUBJECTS = ["docs/specs/AUTH_SERVICE_" + n + "_V1.md" for n in
            ("V1_PRODUCTION_ACTIVATION", "V1_CUT_RUNTIME", "WORKFLOW_TRACE_INGRESS")]
PINS = [V1, *SUBJECTS, "docs/audits/activation-model.md", "scripts/prepare-minimal-auth-v1.mjs",
        "src/lib/oauth/v1/contract.ts", "tests/helpers/load-candidate-snapshot.ts",
        "docs/audits/20261229-maf/observe.py", "docs/audits/20261229-maf/probe.mjs"]
NAMES = ("NARROW_CONTRACT_REVIEW_PASS CONTRACT_BUNDLE_FROZEN ALL_CONSUMERS_INVENTORIED "
         "ALL_REQUIRED_MIGRATIONS_COMPLETE REAL_PROCESS_CONFORMANCE_PASS "
         "DOMAIN_AUTHORIZATION_NEGATIVE_PASS LEGACY_TRAFFIC_ZERO_GATE_PASS "
         "REMOTE_EXACT_SHA_AUDIT_PASS MAINLINE_RECONFORMANCE_PASS").split()


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def git(*args):
    env = dict(PATH=os.environ["PATH"], GIT_NO_LAZY_FETCH="1", GIT_OPTIONAL_LOCKS="0",
               GIT_TERMINAL_PROMPT="0", GIT_NO_REPLACE_OBJECTS="1", GIT_CONFIG_NOSYSTEM="1",
               GIT_CONFIG_GLOBAL=os.devnull)
    return subprocess.check_output(["git", *args], cwd=ROOT, env=env, timeout=30,
                                   stderr=subprocess.PIPE)


def blob(head, path):
    return git("show", f"{head}:{path}")


def oid(head, path):
    return git("rev-parse", f"{head}:{path}").decode().strip()


def foundation(i):
    return f"docs/contracts/minimal-auth-v{i}/MINIMAL_AUTH_FOUNDATION_V{i}.md"


def authorities(head):
    paths = PINS + [foundation(i) for i in range(2, 7)]
    fingerprints = {}
    for p in paths:
        require(oid(head, p) == oid(REVIEWED, p), "requalify source or authority")
        fingerprints[p] = sha256(blob(head, p)).hexdigest()
    # The incorporated text lives at each successor's acceptance base.
    # Current superseded files are not substitutes for those bytes.
    child = blob(head, foundation(6)).decode()
    chain = []
    for i in range(5, 1, -1):
        require("\nstatus: accepted\n" in child.split("\n---\n", 1)[0] + "\n", "inactive parent")
        rev, = re.findall(r"^acceptance_base: ([a-f0-9]{40})$", child, re.M)
        source = blob(rev, foundation(i))
        digest = sha256(source).hexdigest()
        require(digest in child, "wrong incorporated bytes")
        chain.append(dict(revision=rev, sha256=digest))
        child = source.decode()
    require("\nstatus: accepted\n" in child, "missing accepted V2")
    require(f"ACTIVATION_RECORD_PATH = {ACTIVATION}{RECORD}" in child, "record location drift")
    old = re.findall(r"^([A-Z_]+)=true$", blob(head, V1).decode().split("## 9. ")[1], re.M)
    section = child.split("### CTR-MAFV2-003 ")[1].split("### CTR-MAFV2-004 ")[0]
    require(NAMES == old and re.findall(r"^(\d+)\. `([A-Z_]+)`$", section, re.M)
            == [(str(i), name) for i, name in enumerate(NAMES, 1)], "gate mismatch")
    return dict(inputs=fingerprints, incorporated=chain)


def no_activation(paths):
    # A new record needs a separate review. Do not parse it as authority here.
    for p in paths:
        path = p.casefold()
        require(not (path.startswith(ACTIVATION) or
                     Path(path).name == RECORD.casefold()), "review new record")


def read_native(head):
    require(oid(head, BUNDLE) == FROZEN, "bundle mismatch")
    with tempfile.TemporaryDirectory(dir=ROOT, prefix=".activation-") as directory:
        root = Path(directory)
        paths = [BUNDLE, "package.json", "scripts/prepare-minimal-auth-v1.mjs",
                 "src/lib/oauth/v1/contract.ts", "tests/helpers/load-candidate-snapshot.ts",
                 "docs/audits/20261229-maf/probe.mjs"]
        for entry in git("ls-tree", "-r", "-z", head, "--", *paths).split(b"\0"):
            if not entry:
                continue
            metadata, name = entry.decode().split("\t", 1)
            require(metadata.startswith(("100644 blob ", "100755 blob ")), "not a regular file")
            target = root / name
            target.parent.mkdir(exist_ok=True, parents=True)
            target.write_bytes(blob(head, name))
        (root / "docs/audits/20261229-maf/probe.mjs").rename(root / "probe.mjs")
        env = dict(HOME=directory, TMPDIR=directory, PATH=os.environ["PATH"], TSX_DISABLE_CACHE="1")

        def run(*args):
            return subprocess.check_output(["node", *args], env=env, cwd=root, timeout=60,
                                           text=True, stderr=subprocess.PIPE)

        report = run("scripts/prepare-minimal-auth-v1.mjs")
        fields = dict(line.split("=", 1) for line in report.splitlines() if "=" in line)
        require(fields["MINIMAL_AUTH_V1_BUNDLE_VALID"] == fields["CONTRACT_BUNDLE_FROZEN"] == "true"
                and fields["MINIMAL_AUTH_V1_SOURCE_BUNDLE_DIGEST"] == SOURCE, "unfrozen source")
        target = root / "generated/minimal-auth-v1/runtime-contract.json"
        snapshot = json.loads(target.read_bytes())
        require(snapshot["runtimeDigest"] == RUNTIME, "wrong payload")
        readers = json.loads(run("--import", "tsx", "probe.mjs", str(target), "main"))
        require(readers == {"candidate": "READ_1_18", "runtime": "READ_1_18"}, "reader mismatch")
        # A version mutation of the reviewed payload, never the unavailable historical draft.
        run("--input-type=module", "-e", """
          import fs from 'node:fs'; import {createHash} from 'node:crypto';
          const file = process.argv[1], s = JSON.parse(fs.readFileSync(file));
          s.payload.contractVersion = '1.19.0';
          s.runtimeDigest = createHash('sha256').update(JSON.stringify(s.payload)).digest('hex');
          fs.writeFileSync("mutation.json", JSON.stringify(s), {flag:"wx"});
        """, str(target))
        denied = json.loads(run("--import", "tsx", "probe.mjs", "mutation.json", "draft"))
        require(denied == {"candidate": "VERSION_UNSUPPORTED", "runtime": "VERSION_UNSUPPORTED"},
                "version mutation was not rejected")
        return dict(bundle=FROZEN, source=SOURCE, runtime=RUNTIME, readers=readers,
                    synthetic_version_mutation=denied)


def observe(head):
    require(re.fullmatch("[a-f0-9]{40}", head) and
            git("rev-parse", "HEAD").decode().strip() == head, "head mismatch")
    no_activation(git("ls-tree", "-rz", "--name-only", head).decode().split("\0"))
    result = dict(scope="COMMITTED_SOURCE_ONLY", production="HOLD", head=head,
                  authority=authorities(head), native=read_native(head),
                  gates=[dict(name=name, status="UNVERIFIED") for name in NAMES])
    require(git("rev-parse", "HEAD").decode().strip() == head, "head moved")
    return result


if __name__ == "__main__":
    try:
        _, expected = sys.argv
        print(json.dumps(observe(expected), sort_keys=True))
    except (OSError, ValueError, KeyError, TypeError, IndexError, subprocess.SubprocessError) as exc:
        print(json.dumps(dict(production="HOLD", evidence="INCOMPLETE", reason=type(exc).__name__)))
        sys.exit(2)
    sys.exit(3)
