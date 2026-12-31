"""Build or inspect an exact isolated engineering subset. Never install it."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import stat
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
LOCK = "scripts/auth-v1-subset.lock.json"
BUNDLE = "contract-bundles/minimal-auth-v1"
PREPARE = "scripts/prepare-minimal-auth-v1.mjs"
ENV = dict(PATH=os.environ["PATH"], GIT_NO_REPLACE_OBJECTS="1", GIT_NO_LAZY_FETCH="1",
           GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull, GIT_OPTIONAL_LOCKS="0",
           GIT_TERMINAL_PROMPT="0")
TS = ROOT / "node_modules/typescript"
FILES = {"index.ts", "state-f/approval.ts", "state-f/protocol.ts", "state-f/index.ts",
         "state-f/snapshot.ts", "wti/index.ts", "wti/installation.ts"}
METADATA = {
    "private": True, "type": "module", "exports": "./index.js",
    "qualification": "ENGINEERING_SUBSET", "activationSteps": 0,
    "excluded": ["ordinary-oauth", "general-administration", "existing-pairing", "inquiry",
                 "quota-integration", "business-issuance", "production-control-plane"],
}


def check(ok, reason):
    if not ok:
        raise SystemExit(reason)


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, env=ENV, timeout=30)


def show(head, name):
    return git("show", f"{head}:{name}")


def inputs(head, *paths):
    files = {}
    for line in git("ls-tree", "-rz", head, "--", *paths).split(b"\0"):
        if line:
            attr, key = line.decode().split("\t", 1)
            check(attr.startswith(("100644 blob ", "100755 blob ")), "unexpected input kind")
            files[key] = show(head, key)
    return files


def identity(data):
    return {"size": len(data), "sha256": sha256(data).hexdigest()}


def inspect(root):
    """Exact regular files, no device files, aliases, unexpected directories or executables."""
    check(stat.S_ISDIR(root.lstat().st_mode), "expected a directory")
    files = {}
    dirs = set()
    for path in root.rglob("*"):
        name = path.relative_to(root).as_posix()
        info = path.lstat()
        if stat.S_ISDIR(info.st_mode):
            dirs.add(name)
            continue
        check(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and not (info.st_mode & 0o111),
              "unsafe artifact entry")
        files[name] = identity(path.read_bytes())
    check(dirs == {"wti", "state-f"}, "unexpected directories")
    check(set(files) == {f[:-3] + ".js" for f in FILES} | {"package.json", "runtime-contract.json"},
          "unexpected output surface")
    return files


def compile_sources(head, stage, source):
    """Compile a fresh, enumerated Git tree. The compiler is installed by locked npm ci."""
    deps = json.loads(show(head, "package-lock.json"))["packages"]
    for dep, version in (("typescript", "5.9.3"), ("@types/node", "22.19.19"), ("undici-types", "6.21.0")):
        name = "node_modules/" + dep
        installed = json.loads((ROOT / name / "package.json").read_bytes())
        check(deps[name]["version"] == installed["version"] == version, "unexpected build dependency")
    env = dict(PATH=ENV["PATH"], HOME=str(stage), TMPDIR=str(stage))
    def node(*args):
        return subprocess.check_output(["node", *args], cwd=stage, env=env, timeout=90)
    check(node("--version").strip() == b"v26.7.0", "wrong Node version")
    check(git("rev-parse", f"{head}:{BUNDLE}").strip() == b"49d1948a200a57f32746a70d75500752d3b9bf7e",
          "contract drift")
    data = inputs(head, BUNDLE, PREPARE)
    check(sha256(data[PREPARE]).hexdigest() ==
          "320b3380d78050c1b883dc4fcbec56885d16f48f09345567249ad6d5b0244142", "generator drift")
    for name, content in {**source, **data}.items():
        dest = stage / name
        dest.parent.mkdir(exist_ok=True, parents=True)
        dest.write_bytes(content)
    meta = json.dumps(METADATA, sort_keys=True, separators=(",", ":")).encode() + b"\n"
    (stage / "package.json").write_bytes(meta)
    node(PREPARE)
    node(TS / "bin/tsc", "--noEmitOnError", "--strict", "--target", "ES2022",
         "--module", "NodeNext", "--moduleResolution", "NodeNext", "--skipLibCheck",
         "--types", "node", "--rootDir", "src/cut", "--outDir", "out", "--newLine", "lf",
         *sorted(source))
    out = stage / "out"
    snapshot = (stage / "generated/minimal-auth-v1/runtime-contract.json").read_bytes()
    (out / "runtime-contract.json").write_bytes(snapshot)
    (out / "package.json").write_bytes(meta)
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--head", required=True)
    cmd = parser.add_mutually_exclusive_group(required=True)
    cmd.add_argument("--out", type=Path)
    cmd.add_argument("--verify", type=Path)
    args = parser.parse_args()
    head = args.head
    check(git("rev-parse", "HEAD").decode().strip() == head, "stale head")
    check(show(head, "scripts/" + Path(__file__).name) == Path(__file__).read_bytes(), "build drift")
    expected = json.loads(show(head, LOCK))
    source = inputs(head, "src/cut")
    check(set(source) == {"src/cut/" + f for f in FILES}, "unexpected source surface")
    check({k: identity(v) for k, v in source.items()} == expected["inputs"], "source drift")
    if args.out:
        with tempfile.TemporaryDirectory(dir=ROOT, prefix=".cut-") as directory:
            built = compile_sources(head, Path(directory), source)
            check(inspect(built) == expected["outputs"], "compiler output drift")
            # Exclusive, private destination. A partial copy has no successful receipt.
            args.out.mkdir(mode=0o700)
            for name in sorted(expected["outputs"]):
                dest = args.out / name
                dest.parent.mkdir(parents=True, exist_ok=True)
                with dest.open("xb") as handle:
                    handle.write((built / name).read_bytes())
                dest.chmod(0o400)
    actual = inspect(args.out or args.verify)
    check(actual == expected["outputs"], "artifact drift")
    check(git("rev-parse", "HEAD").decode().strip() == head, "head changed")
    entries = [[name, row["size"], row["sha256"]] for name, row in sorted(actual.items())]
    digest = sha256(json.dumps(entries, separators=(",", ":")).encode()).hexdigest()
    print(json.dumps(dict(head=head, artifactSha256=digest, kind="ENGINEERING_SUBSET", production="HOLD",
                          qualifiedSteps=0, outputs=actual), sort_keys=True))


if __name__ == "__main__":
    main()
