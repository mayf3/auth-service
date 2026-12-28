"""Run python3 -IB tests/oauth/direct-projection/verify.py from a source checkout.

Regression for the frozen 1.18 direct grant decision. See Minimal Auth
Foundation V2 CTR-MAFV2-001/004, grants-and-audiences §5 and conformance §5.
No signing, databases, HTTP, domain access or release conformance.
"""
from collections import Counter
from hashlib import sha256
from pathlib import Path
import json
import os
import re
import runpy
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
MATRIX = '4b94165081f9b72b04e6544aac263132f2692a86f614b440ddafa2c3bff7b46b'
LEAN = shutil.which('lean')
NODE = shutil.which('node')
THEOREMS = ('exact_projection no_partial mixed_exact read_underdetermines_execute '
            'independent_absence wrong_profiles execute_pins_audience no_implicit_wake receiver_is_independent').split()


def check(ok, message):
    if not ok:
        raise SystemExit(message)


def run(tmp, *argv):
    env = {'HOME': str(tmp), 'TMPDIR': str(tmp), 'PATH': os.environ['PATH'],
           'LEAN_PATH': str(tmp), 'ELAN_HOME': os.environ.get('ELAN_HOME', str(Path.home() / '.elan'))}
    return subprocess.run(argv, cwd=tmp, capture_output=True, text=True, timeout=90, env=env)


def prove(tmp, model, failed_at=None):
    (tmp / 'Admission.lean').write_text(model, encoding='utf-8')
    p = run(tmp, LEAN, '-j', '1', '-DwarningAsError=true', 'Admission.lean')
    if failed_at is not None:
        check(p.returncode == 1 and re.search(rf'(?m)^Admission.lean:{failed_at}:\d+: error:', p.stdout),
              'Unexpected rejection site: ' + p.stdout[:300])
        return
    check(p.returncode == 0 and not p.stderr, 'Lean failed: ' + (p.stdout + p.stderr)[:800])
    records = re.findall(r"^'WorkflowAdmission\.(\w+)' depends on axioms: \[([^\]]*)\]$", p.stdout, re.M)
    check([t for t, _ in records] == THEOREMS, 'Unverified theorem inventory')
    axioms = sorted({a.strip() for _, group in records for a in group.split(',')})
    check(set(axioms) <= {'propext', 'Quot.sound', 'Classical.choice'}, 'Unexpected axiom')
    return axioms


def proof_gate(tmp, model):
    version = run(tmp, LEAN, '--version')
    check(version.returncode == 0 and 'version 4.19.0,' in version.stdout, 'Need Lean 4.19.0')
    axioms = prove(tmp, model)
    controls = {
        'scheduler_accepts_execute': ('| .scheduler, .schedulerAdmin | .scheduler, .schedulerAudit',
                                      '| .scheduler, .execute | .scheduler, .schedulerAdmin | .scheduler, .schedulerAudit',
                                      '    (ok : admit i a q = true)'),
        'ignore_grant': ('registered a s && decide (s ∈ i.granted)', 'registered a s',
                         '      (∀ s ∈ q, registered a s'),
        'collapse_profiles': ('| _, .workflow | .agent, .resolution | .service, .notification',
                              '| _, .workflow | _, .resolution | _, .notification',
                              '    admit ⟨.service,x,y,g⟩'),
        'read_implies_execute': ('decide (s ∈ i.granted))',
                                 'decide (s ∈ i.granted ∨ (s = .execute ∧ Scope.read ∈ i.granted)))',
                                 '  change f (some [.read]) = false at h₁'),
    }
    for name, (old, bad, marker) in controls.items():
        check(model.count(old) == 1, 'Mutation site not unique: ' + name)
        mutant = model.replace(old, bad)
        prove(tmp, mutant, mutant[:mutant.index(marker)].count('\n') + 1)
    return {'lean': '4.19.0', 'modelSha256': sha256(model.encode()).hexdigest(),
            'theorems': THEOREMS, 'axioms': axioms, 'rejectedModelControls': list(controls)}


def sources():
    bundle = ROOT / 'contract-bundles/minimal-auth-v1'
    oauth = ROOT / 'src/lib/oauth'
    files = [oauth / 'secret.ts', *(HERE / name for name in
             ['lean-toolchain', 'Admission.lean', 'direct-check.mjs', 'matrix.py', 'verify.py'])]
    files.extend(oauth / 'v1' / (name + '.ts') for name in
                 'direct scope errors contract grant-migration trace-channel owner-inquiry'.split())
    files.extend(path for path in bundle.rglob('*') if path.is_file())
    check(not any(path.is_symlink() for path in files), 'Unexpected linked input')
    return {path: path.read_bytes() for path in files}


def compare(tmp, model):
    matrix = runpy.run_path(str(tmp / 'matrix.py'))
    rows, expected = matrix['samples']()
    check(len(rows) == 124, 'Missing cases')
    (tmp / 'cases.json').write_text(json.dumps(rows))
    snapshot = tmp / 'generated/minimal-auth-v1/runtime-contract.json'
    snapshot.parent.mkdir(parents=True)
    p = run(tmp, NODE, '--permission', f'--allow-fs-read={tmp}', f'--allow-fs-write={snapshot}',
            'direct-check.mjs')
    if p.returncode:
        frames = re.findall(r'[\w.-]+\.(?:ts|mjs):\d+(?::\d+)?', p.stderr)
        raise SystemExit('Isolated source comparison failed ' + ', '.join(frames[:6]))
    observed = json.loads(p.stdout)
    results = observed.pop('results')
    check(len(results) == 124, 'Skipped or extra observations')
    replay = matrix['replay']
    examples = []
    for row, exp, actual in zip(rows, expected, results, strict=True):
        check(actual == exp, f"Unexpected response in case {row['id']}")
        examples.append(replay(row, actual))
    digest = sha256(json.dumps([rows, results], sort_keys=True).encode()).hexdigest()
    check(digest == MATRIX, 'Requalify the changed input/response matrix')
    prefix = model + '\nopen WorkflowAdmission\n'
    prove(tmp, prefix + '\n'.join(examples) + '\n')
    # A changed observation must fail at its own Lean decision, not at setup.
    read, execute = matrix['R'], matrix['X']
    mutations = {
        'read_implies_execute': ([read], [execute], {'granted': [execute]}),
        'silent_downscope': ([read], [read, execute], {'granted': [read]}),
        'execute_requires_read': ([execute], [execute], {'denied': True}),
        'extra_scope': ([execute, read], [read], {'granted': [execute, read]}),
        'scheduler_accepts_execute': ([matrix['SA'], matrix['SU']], [execute], {'granted': [execute]}),
    }
    for grant, request, change in mutations.values():
        row = next(r for r in rows if r['grant'] == grant and r['request'] == request
                   and r['profile'] == 'agent' and not r['fault'])
        prove(tmp, prefix + replay(row, change) + '\n', prefix.count('\n') + 1)
    return {**observed, 'cases': len(examples), 'matrixSha256': digest,
            'summary': Counter('authorized' if 'granted' in r else str(r['denied'][0]) for r in results),
            'rejectedReplayControls': list(mutations)}


def main():
    check(len(sys.argv) == 1, 'No partial modes')
    check(LEAN and NODE, 'Install the pinned Lean and Node compilers')
    files = sources()
    check(files[HERE / 'lean-toolchain'].strip() == b'leanprover/lean4:v4.19.0', 'Wrong compiler pin')
    with tempfile.TemporaryDirectory(prefix='direct-projection-') as name:
        tmp = Path(name).resolve()
        for path, data in files.items():
            target = tmp / (path.name if path.parent == HERE else path.relative_to(ROOT))
            target.parent.mkdir(exist_ok=True, parents=True)
            target.write_bytes(data)
        model = files[HERE / 'Admission.lean'].decode()
        report = proof_gate(tmp, model)
        check(run(tmp, NODE, '--version').stdout.strip() == 'v26.7.0', 'Use Node 26.7.0')
        report['direct'] = compare(tmp, model)
    check(sources() == files, 'Inputs changed during verification')
    report['sources'] = {str(p.relative_to(ROOT)): sha256(b).hexdigest() for p, b in files.items()
                         if p.suffix in ('.ts', '.lean', '.py', '.mjs')}
    print(json.dumps(report, sort_keys=True))


if __name__ == '__main__':
    main()
