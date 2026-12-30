// Run only inside verify.py's isolated copy. No token issuance or real I/O ports.
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { resolve } from 'node:path'

assert.equal(process.permission.has('net'), false)
assert.equal(process.permission.has('child'), false)
const read = file => readFileSync(file, 'utf8')
const root = 'contract-bundles/minimal-auth-v1/'
const manifest = JSON.parse(read(root + 'contract-manifest.json'))
const audienceRegistry = JSON.parse(read(root + 'audience-registry.json'))
const hash = createHash('sha256')
for (const path of readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(item => item.isFile()).map(item =>
    resolve(item.parentPath, item.name).slice(resolve(root).length + 1)).sort()) {
  hash.update(path).update('\0').update(readFileSync(root + path)).update('\0')
}
// Recreate the byte-pinned loader input, not a substitute for the bundle validator.
const payload = {
  formatVersion: 1, contractVersion: manifest.contract_version,
  reviewedSourceGitCommit: manifest.lifecycle.contract_bundle_freeze.reviewed_source_git_commit,
  sourceBundleDigest: hash.digest('hex'), manifest, audienceRegistry,
}
const runtimeDigest = createHash('sha256').update(JSON.stringify(payload)).digest('hex')
assert.equal(runtimeDigest, 'ac2bc8c45ef4ef01eaa319da139133ef2ce7e1f503c931c43243eb4a6db3bd9d')
writeFileSync('generated/minimal-auth-v1/runtime-contract.json', JSON.stringify({payload, runtimeDigest}))

const path = './src/lib/oauth/v1/'
assert.match(read(path + 'trace-channel.ts'), /^export const traceResource = 'workflow-trace';$/m)
assert.match(read(path + 'owner-inquiry.ts'), /^export const resource = 'agent-core-owner-inquiry-v1';$/m)
const unused = "function stop(){ throw Error('Unexercised port invoked') }\n"
const forbidden = new Map([
  ['./trace-channel.js', "export const traceResource='workflow-trace',consumeTraceRequest=stop"],
  ['./trace-migration.js', 'export const verifyTraceGrantReceipt=stop'],
  ['./owner-inquiry.js', "export const resource='agent-core-owner-inquiry-v1',verifyInquiryHolder=stop"],
  ['../../../lib/prisma.js', 'export const prisma=new Proxy({}, {get:stop})'],
  ['../audit.js', 'export const auditLog=stop'],
  ['../machine-quota.js', 'export const chargeMachine=stop'],
  ['./signer.js', 'export const signV1DirectMachineToken=stop'],
])
const real = new Set(['../secret.js', './contract.js', './grant-migration.js', './errors.js', './scope.js'])
registerHooks({resolve(specifier, ctx, next) {
  if (forbidden.has(specifier)) {
    const url = 'data:text/javascript,' + encodeURIComponent(unused + forbidden.get(specifier))
    return {url, shortCircuit: true}
  }
  if (real.has(specifier)) return next(specifier.replace(/\.js$/, '.ts'), ctx)
  if (specifier.startsWith('node:') || /^\.\/src\/lib\/oauth\/(v1\/)?\w+\.ts$/.test(specifier)) {
    return next(specifier, ctx)
  }
  throw Error('Unexpected import')
}})
const {initializeAuthContract, getV1AudienceDefinitions} = await import(path + 'contract.ts')
const {authorizeV1DirectToken} = await import(path + 'direct.ts')
const {V1OAuthError} = await import(path + 'errors.ts')
const {hashClientSecret} = await import('./src/lib/oauth/secret.ts')
const identity = initializeAuthContract('v1')
assert.equal(identity.contractVersion, '1.18.0')
const registry = new Map(getV1AudienceDefinitions().map(a => [a.audienceId, a]))
assert.deepEqual(registry.get('svc-workflow').registeredScopes, ['workflow.admin','workflow.execute','workflow.read'])
assert.deepEqual([...registry.values()].filter(a => a.registeredScopes.includes('workflow.execute'))
  .map(a => a.audienceId), ['svc-workflow'])
assert.deepEqual(registry.get('scheduler').registeredScopes, ['scheduler.admin','scheduler.audit'])
assert(!registry.has('agent-wake'))
// Public test text for an in-memory, unregistered fixture. Nothing is provisioned.
const clientSecret = 'direct projection unit test'
const secretHash = hashClientSecret(clientSecret)

async function exercise({id, profile, resource, grant, request, fault}) {
  const principal = {id: 'sample-principal', principalType: profile, ownerUserId: null,
    agentId: profile === 'agent' ? 'agt_sample' : null, status: fault === 'inactive' ? 'disabled' : 'active'}
  const clientId = 'sample-client'
  function row(audienceId, scopes) {
    return {audienceId, scopes, version: fault === 'grantVersion' ? 0 : 1,
      audience: {...registry.get(audienceId), version: fault === 'drift' ? 2 : 1}}
  }
  const rows = grant.length ? [row(resource, grant)] : []
  if (fault === 'otherOnly') rows.push(row('svc-workflow', ['workflow.read','workflow.execute']))
  let calls = 0
  const db = {machineClient: {async findUnique(query) {
    ++calls
    assert.deepEqual(query, {where:{clientId}, include:{principal:true,
      accessGrants:{where:{audienceId:resource}, include:{audience:true}}}})
    return {id:'sample-client-id', clientId, machinePrincipalId:principal.id, principal,
      secretHash, status:'active', accessGrants:rows.filter(g=>g.audienceId === query.include.accessGrants.where.audienceId)}
  }}}
  try {
    const a = await authorizeV1DirectToken({clientId, clientSecret, resource, scope:request.join(' ')}, db)
    assert.equal(calls, 1)
    assert.deepEqual(a, {principalId:principal.id, principalType:profile, agentId:principal.agentId,
      clientId, audience:resource, scope:[...request].sort().join(' ')})
    return {id, granted:a.scope.split(' ')}
  } catch (e) {
    if (!(e instanceof V1OAuthError)) throw e
    assert.equal(calls, resource === 'agent-wake' ? 0 : 1)
    return {id, denied:[e.statusCode, e.message, e.category]}
  }
}
const results = []
for (const sample of JSON.parse(read('cases.json'))) results.push(await exercise(sample))
console.log(JSON.stringify({node:process.version, identity, results}))
