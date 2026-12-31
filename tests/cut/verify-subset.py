"""Regression against a fresh build. Never run a mutated executable."""
from hashlib import sha256
from pathlib import Path
import json
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BUILDER = ROOT / "scripts/build-auth-v1-subset.py"


def check(ok, reason):
    if not ok:
        raise SystemExit(reason)


def main():
    _, head, destination = sys.argv
    artifact = Path(destination).resolve()
    check(not artifact.exists(), "expected a fresh build")
    with tempfile.TemporaryDirectory() as tmp:
        env = dict(PATH=os.environ["PATH"], HOME=tmp, TMPDIR=tmp)

        def build(*args, expect=True, commit=head):
            p = subprocess.run([sys.executable, "-IB", str(BUILDER), "--head", commit, *args],
                               capture_output=True, timeout=120, env=env, cwd=ROOT)
            check(p.returncode == (0 if expect else 1), "unexpected builder result")
            if not expect:
                check(b"Traceback" not in p.stderr, "unexpected tool error")
                return
            receipt = json.loads(p.stdout)
            check(receipt["head"] == head and receipt["kind"] == "ENGINEERING_SUBSET"
                  and receipt["qualifiedSteps"] == 0 and receipt["production"] == "HOLD",
                  "unqualified artifact claim")
            return receipt

        def load(target, expect):
            p = subprocess.run(["node", "tests/cut/check-load.mjs", target], cwd=ROOT, env=env,
                               timeout=20, capture_output=True)
            check(p.returncode == (0 if expect else 1), "unexpected import result")
            if not expect:
                check(b"Unreviewed V1 runtime bytes" in p.stderr, "wrong runtime rejection")

        receipt = build("--out", artifact)
        check(build("--verify", artifact) == receipt, "changed after build")
        second = Path(tmp) / "rebuilt"
        check(build("--out", second) == receipt, "nonreproducible output")
        files = {str(p.relative_to(artifact)): p.read_bytes() for p in artifact.rglob("*") if p.is_file()}
        check({key: dict(size=len(data), sha256=sha256(data).hexdigest())
               for key, data in files.items()} == receipt["outputs"], "wrong manifest")
        check(len(files) == 9, "unexpected inventory")
        load(artifact, True)
        build("--verify", artifact, commit="0" * 40, expect=False)
        altered = Path(tmp).resolve() / "altered"
        shutil.copytree(artifact, altered)
        for key, data in files.items():
            target = altered / key
            target.unlink()
            build("--verify", altered, expect=False)
            target.write_bytes(data + b" ")
            build("--verify", altered, expect=False)
            if key == "runtime-contract.json":
                load(altered, False)
            target.write_bytes(data)
        extra = altered / "unused.js"
        extra.write_bytes(b"")
        build("--verify", altered, expect=False)
        extra.unlink()
        old = altered / "index.js"
        old.unlink()
        old.symlink_to(artifact / "index.js")
        build("--verify", altered, expect=False)
        check(build("--verify", artifact) == receipt, "artifact changed during checks")
        print(json.dumps(dict(receipt, rejected=2*len(files)+4, reproducible=True), sort_keys=True))


if __name__ == "__main__":
    main()
