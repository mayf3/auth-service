# auth-service docs

## Consumer contract metadata

The repository's source contract version, a published package version, and the
contract baseline recorded by that package are separate identities. For the
checked-out source bundle, use
[`contract-manifest.json`](../contract-bundles/minimal-auth-v1/contract-manifest.json).
For the Machine Token Provider's historical baseline and usage, use its
[package README](../packages/machine-token-provider/README.md).

Read the current source metadata from the repository root without preparing a
runtime snapshot:

```bash
node --input-type=module <<'NODE'
import { readFileSync } from 'node:fs';
const contract = JSON.parse(readFileSync('contract-bundles/minimal-auth-v1/contract-manifest.json', 'utf8'));
const pkg = JSON.parse(readFileSync('packages/machine-token-provider/package.json', 'utf8'));
console.log(JSON.stringify({
  SOURCE_CONTRACT_VERSION: contract.contract_version,
  SOURCE_AUDIENCE_REGISTRY_VERSION: contract.audience_registry_version,
  MACHINE_TOKEN_PROVIDER_PACKAGE_VERSION: pkg.version,
  SOURCE_LIFECYCLE: contract.lifecycle,
}, null, 2));
NODE
```

The status example in the bundle README retains an older freeze snapshot. Its
bytes are included in `SOURCE_BUNDLE_DIGEST` by
[`prepare-minimal-auth-v1.mjs`](../scripts/prepare-minimal-auth-v1.mjs), so this
consumer guidance is kept outside the frozen bundle. Use the manifest for this
checkout's values rather than copying that historical status example.

These are source declarations. They do not establish which package or contract
is installed, whether a production deployment is effective, or whether the
provider has been verified against every later contract version. Keep existing
consumer artifact pins and compatibility evidence separate; a documentation
refresh does not upgrade them.

## Directory index

| Directory | Description |
|-----------|-------------|
| `contracts/` | Frozen and ratified contracts |
| `plans/` | Implementation plans, inventories, candidates, investigations |
| `audits/` | Audit reports, review reports, evidence, canary reports |
