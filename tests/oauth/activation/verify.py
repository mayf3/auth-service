"""Recheck ACT proofs, current immutable source and negative controls without private inputs."""
import json
from pathlib import Path
import re
import subprocess
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import current as source
from current import require

THEOREMS = ("nextPath prefixLaw noRepairByAppending exactLength sameBatch noCutBeforeMigration "
            "rowZero completeWindow noEarlyActivation windowAfterMigration possibleOrder noSplicing "
            "invalidated noDuplicates revocationStops attainable").split()

# Replicate the disputed order, and reject a window row from a different batch.
REGRESSIONS = """
open Activation
example (b : Nat) : ¬ ordered {witness b with gate := fun i => if i < 8 then 46+i else 80} := by
  intro h
  have hh := h.2.1 0 (by decide)
  simp [witness] at hh
example (b : Nat) : ¬ ordered {witness b with gate := fun i => if i = 6 then 34 else (witness b).gate i} := by
  intro h
  have hh := (windowAfterMigration h).1
  simp [witness] at hh
example (b : Nat) : ¬ window b [3] [⟨b+1,3,1,0,0,false⟩] := by
  intro h
  have hh := h.2.2.2.2.2 _ (List.mem_cons_self)
  simp at hh
example {b : Nat} {r : Record} {keys : List Nat} {rs : List Row}
    (bad : r.timing.batch ≠ b) : ¬ effective b [r] keys rs :=
  fun h => bad (noSplicing h).2.2.2.1
"""


def cross_check(head):
    doc = source.blob(head, "docs/audits/activation-model.md").decode()
    model, = re.findall(r"^```lean\n(.*?)^```$", doc, re.S | re.M)
    require(not re.search(r"\b(sorry|admit|axiom|native_decide)\b", model), "unexpected assumption")

    def lean(*args, stdin=""):
        return subprocess.check_output(["lean", *args], text=True, input=stdin, timeout=90,
                                       cwd=HERE.parent / "direct-projection")

    require("version 4.19.0," in lean("--version"), "Lean version drift")
    # Fold after each possible cursor, including overflow and an absorbing rejection.
    # Compare with exact path membership, not a second transition implementation.
    path = [(3, i, True) for i in range(1, 10)]
    starts = [path[:i] for i in range(10)] + [[(7, 1, True)]]
    expected = []
    for xs in starts:
        for b in (3, 7):
            for k in range(11):
                for ok in (False, True):
                    ys = xs + [(b, k, ok)]
                    expected.append(len(ys) if ys == path[:len(ys)] else 10)
    probe = """
#eval Id.run do
  let mut results := #[]
  for i in [:11] do
    let xs : List Fact := if i == 10 then [⟨7,1,true⟩] else path 3 i
    for b in [3,7] do
      for k in [:11] do
        for ok in [false,true] do
          results := results.push ((replay 3 (xs ++ [⟨b,k,ok⟩])).getD 10)
  return String.intercalate "," (results.toList.map toString)
"""
    output = lean("-j", "1", "-DwarningAsError=true", "--stdin", stdin=model + REGRESSIONS + probe)
    lines = output.splitlines()
    require(len(lines) == len(THEOREMS) + 1, "unexpected Lean output")
    for name, line in zip(THEOREMS, lines[:-1], strict=True):
        require(line.startswith(f"'Activation.{name}' "), "missing proof")
        if line.endswith("does not depend on any axioms"):
            continue
        require("depends on axioms: [" in line and line.endswith("]") and
                set(line.split("[", 1)[1][:-1].split(", ")) <=
                {"propext", "Classical.choice", "Quot.sound"}, "unapproved assumption")
    actual = list(map(int, json.loads(lines[-1]).split(",")))
    require(actual == expected, "wrong prefix transition")
    return dict(theorems=len(THEOREMS), regressions=4, transitions=len(expected))


def main(head):
    # Source observer has no successful activation exit. Only the regression runner returns 0.
    def cli(expected, rc):
        result = subprocess.run([sys.executable, "-IB", str(HERE / "current.py"), expected],
                                capture_output=True, text=True, timeout=120)
        require(result.returncode == rc, "observer status drift")
        data = json.loads(result.stdout)
        require(data["production"] == "HOLD", "unexpected release")
        return data

    data = cli(head, 3)
    require(data["scope"] == "COMMITTED_SOURCE_ONLY" and data["head"] == head and
            data["gates"] == [dict(name=n, status="UNVERIFIED") for n in source.NAMES]
            and len(data["authority"]["incorporated"]) == 4, "invalid evidence")
    require(cli("0" * 40, 2)["evidence"] == "INCOMPLETE", "wrong head accepted")
    for name in (source.ACTIVATION + "proposed.json", "copy/minimal_auth_foundation_v2_activation_v1.JSON"):
        try:
            source.no_activation([name])
        except ValueError:
            continue
        raise ValueError("record accepted without review")
    # The original observation must still reject a changed program, even without the local draft.
    legacy = source.ROOT / "docs/audits/20261229-maf/observe.py"
    require(legacy.read_bytes() == source.blob(head, str(legacy.relative_to(source.ROOT))),
            "historical guard changed")
    changed = subprocess.run([sys.executable, "-IB", str(legacy)], text=True,
                             capture_output=True, timeout=120)
    require(changed.returncode == 2 and json.loads(changed.stdout)["evidence"] == "INCOMPLETE",
            "old audit must not qualify the current head")
    result = cross_check(head)
    require(source.git("rev-parse", "HEAD").decode().strip() == head, "moved head")
    print(json.dumps(dict(production="HOLD", current=head, gates_unverified=len(data["gates"]),
                          native=data["native"], model=result), sort_keys=True))


if __name__ == "__main__":
    main(sys.argv[1])
