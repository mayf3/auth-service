"""Negative cases and end-to-end reproduction for two fixed Git snapshots."""
import copy
import json
import os
import tempfile
from pathlib import Path
import subprocess
import sys
import unittest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import observe as m


HISTORICAL_HEAD = "e5ef73fefb4a8a1eb65bbe6d2b56494647b72436"


def replay_pinned_audit():
    """Check out the original audit in private Git metadata using only local objects."""
    with tempfile.TemporaryDirectory(dir=m.ROOT, prefix=".maf-history-") as folder:
        root = Path(folder)
        env = dict(PATH=os.environ["PATH"], HOME=folder, TMPDIR=folder,
                   GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull,
                   GIT_TERMINAL_PROMPT="0", GIT_NO_REPLACE_OBJECTS="1",
                   GIT_NO_LAZY_FETCH="1", TSX_DISABLE_CACHE="1")

        def git(*args):
            return subprocess.check_output(["git", *args], env=env, cwd=root,
                                           timeout=30, text=True).strip()

        # No remote, hooks, fetch, shared ref writes or checkout in the reviewed tree.
        git("init", "-q", "--template=")
        objects = m.git("rev-parse", "--path-format=absolute", "--git-path", "objects")
        (root / ".git/objects/info/alternates").write_text(objects + "\n")
        git("checkout", "-q", "--detach", HISTORICAL_HEAD)
        if git("rev-parse", "HEAD") != HISTORICAL_HEAD:
            raise ValueError("historical audit checkout mismatch")
        (root / "node_modules").symlink_to(m.ROOT / "node_modules", target_is_directory=True)
        script = root / HERE.relative_to(m.ROOT) / "observe.py"
        for name in ("observe.py", "probe.mjs"):
            if (HERE / name).read_bytes() != script.with_name(name).read_bytes():
                raise ValueError("historical reader changed")
        return subprocess.run([sys.executable, "-IB", str(script)], env=env, cwd=root,
                              capture_output=True, text=True, timeout=120)


class Audit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.v1 = m.git("show", f"{m.MAIN}:{m.V1}")
        cls.v2 = m.git("show", f"{m.MAIN}:{m.V2}")
        cls.main, cls.draft = [
            json.loads(m.git("show", f"{rev}:{m.BUNDLE}/audience-registry.json"))
            for rev in (m.MAIN, m.DRAFT)
        ]

    def test_original_gate_names_match(self):
        self.assertEqual(len(m.gates(self.v1, self.v2)), 9)

    def test_gate_removed_renamed_or_repeated(self):
        for replacement in ("", "INVENTORY", "CONTRACT_BUNDLE_FROZEN"):
            with self.subTest(replacement=replacement), self.assertRaises(ValueError):
                m.gates(self.v1, self.v2.replace("ALL_CONSUMERS_INVENTORIED", replacement))

    def test_unqualified_effectiveness_is_not_accepted(self):
        key = "CURRENT_PROJECTION_WITHOUT_VALID_ACTIVATION_RECORD = "
        with self.assertRaises(ValueError):
            m.gates(self.v1, self.v2.replace(key + "false", key + "true"))

    def test_record_requires_a_separate_review(self):
        for paths in ([m.RECORD], [m.RECORD, "duplicate/" + Path(m.RECORD).name],
                      ["copy/" + Path(m.RECORD).name], [str(Path(m.RECORD).parent / "proposed.json")]):
            with self.subTest(paths=paths), self.assertRaises(ValueError):
                m.require_absence(paths)

    def test_unfrozen_draft_preserves_exact_baseline(self):
        self.assertEqual(m.compare(self.main, self.draft)["preserved_rows"], 18)

    def test_prior_trace_row_changed(self):
        draft = copy.deepcopy(self.draft)
        draft["audiences"][-2]["status"] = "disabled"
        with self.assertRaises(ValueError):
            m.compare(self.main, draft)

    def test_duplicate_audience(self):
        draft = copy.deepcopy(self.draft)
        draft["audiences"].append(draft["audiences"][-1])
        with self.assertRaises(ValueError):
            m.compare(self.main, draft)

    def test_unsupported_ingress_deltas(self):
        for field, value in [("human_access_enabled", True), ("delegated_access_enabled", True),
                             ("machine_access_enabled", False), ("accepted_principal_types", ["agent"]),
                             ("registered_scopes", ["workflow.execute"]),
                             ("registered_scopes", m.SCOPES + ["trace.inspect"])]:
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                draft = copy.deepcopy(self.draft)
                draft["audiences"][-1][field] = value
                m.compare(self.main, draft)

    def test_version_or_freeze_substitution(self):
        for patch in ({"registry_version": "1.18.0"}, {"status": "frozen"}):
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                m.compare(self.main, {**self.draft, **patch})

    def test_exact_reader_results_and_hold_exit(self):
        result = replay_pinned_audit()
        self.assertEqual(result.returncode, 3, result.stdout)
        evidence = json.loads(result.stdout)
        self.assertFalse(evidence["MINIMAL_AUTH_FOUNDATION_V2_MAINLINE_EFFECTIVE"])
        self.assertEqual(evidence["production"], "HOLD")
        self.assertEqual(len(evidence["evidence"]), 9)
        self.assertEqual({item["qualified_pass"] for item in evidence["evidence"]}, {"UNVERIFIED"})
        for rev, expected, authorized in ((m.MAIN, "READ_1_18", True),
                                         (m.DRAFT, "VERSION_UNSUPPORTED", False)):
            native = evidence["results"][rev]["native"]
            self.assertEqual(native["official_snapshot"], authorized)
            self.assertEqual(native["validation"]["MINIMAL_AUTH_V1_BUNDLE_VALID"], "true")
            self.assertEqual(native["readers"], {"runtime": expected, "candidate": expected})


if __name__ == "__main__":
    unittest.main(verbosity=2)
