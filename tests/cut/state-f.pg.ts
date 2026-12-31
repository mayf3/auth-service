import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { fixture, laboratory } from './state-f-lab.js';

// Deliberately outside *.test.ts. The dedicated CI step uses a fresh HOME,
// the measured PG16 helper and its own socket. Never consume a supplied URL.
test('ACC-CUT-005/006 PostgreSQL 16 exact projection and denied visibility', async () => {
  assert(process.platform === 'linux' && process.env.GITHUB_ACTIONS === 'true'
    && process.env.RUNNER_OS === 'Linux' && !process.env.DATABASE_URL && !fs.existsSync('.env')
    && process.getuid?.() !== 0 && fs.statSync(os.homedir()).uid === process.getuid?.()
    && (fs.statSync(os.homedir()).mode & 0o077) === 0);
  const { lab } = await import('../isolated/trace-lab.js');
  const owned = lab();
  try {
    const fingerprint = await owned.setup();
    const { target, agent, actor, scope } = fixture;
    const service = await owned.node.machinePrincipal.create({
      data: { principalType: 'service', id: actor.principalId },
    });
    const person = await owned.node.machinePrincipal.create({
      data: { principalType: 'agent', agentId: agent, externalRef: 'agentcore:v1:principal:' + agent },
    });
    const client = await owned.node.machineClient.create({
      data: { machinePrincipalId: service.id, clientId: actor.clientId, secretHash: randomUUID(),
        allowedResources: [], allowedScopes: [] },
    });
    await owned.node.authAudience.create({
      data: { audienceId: 'svc-auth', resourceService: 'svc-auth', scopeNamespace: 'auth',
        acceptedPrincipalTypes: ['service'], registeredScopes: [scope], humanAccessEnabled: false,
        machineAccessEnabled: true, delegatedAccessEnabled: false, status: 'active', freezeReady: true },
    });
    await owned.node.machineAccessGrant.create({
      data: { machineClientId: client.id, audienceId: 'svc-auth', scopes: [scope] },
    });

    // Prove the operational query needs neither secrets nor broad row access.
    owned.sql(`REVOKE SELECT ON machine_clients,machine_principals FROM wti_reader;
      GRANT SELECT (id,client_id,machine_principal_id,external_ref,status) ON machine_clients TO wti_reader;
      GRANT SELECT (id,principal_type,agent_id,external_ref,status) ON machine_principals TO wti_reader`);
    const database = owned.sql('SELECT current_database()');
    assert(/^wti_[a-f0-9]{16}$/.test(database));
    const { server, get } = await laboratory(owned.verifier, { database, role: 'wti_reader' });
    try {
      await server.listen();
      const read = async () => {
        assert.equal(await owned.identity(owned.verifier, 'wti_reader'), fingerprint);
        const data = () => owned.sql(`SELECT c.xmin,p.xmin,g.xmin FROM machine_clients c JOIN
          machine_principals p ON p.id=c.machine_principal_id LEFT JOIN machine_access_grants g
          ON g.machine_client_id=c.id ORDER BY c.id`);
        const before = data();
        const reply = await get();
        assert.equal(data(), before);
        return reply;
      };
      assert.deepEqual(await read(), { status: 200, body: { state: 'ABSENT' } });
      await owned.node.machineClient.create({
        data: { clientId: target, machinePrincipalId: person.id, externalRef: 'agentcore:v1:client:' + agent,
          secretHash: randomUUID(), allowedResources: [], allowedScopes: [] },
      });
      assert.deepEqual(await read(), { status: 200, body: { state: 'MATCH', client_id: target, agent_id: agent } });
      owned.sql("UPDATE machine_clients SET external_ref='different' WHERE external_ref IS NOT NULL");
      assert.deepEqual(await read(), { status: 200, body: { state: 'MISMATCH' } });
      owned.sql("UPDATE machine_clients SET status='revoked' WHERE external_ref IS NOT NULL");
      assert.deepEqual(await read(), { status: 200, body: { state: 'REVOKED' } });
      owned.sql('ALTER TABLE machine_clients ENABLE ROW LEVEL SECURITY');
      assert.deepEqual(await read(), { status: 503, body: { error: 'UNAVAILABLE' } });
      owned.sql('ALTER TABLE machine_clients DISABLE ROW LEVEL SECURITY');
      await owned.node.machineAccessGrant.deleteMany({ where: { machineClientId: client.id } });
      assert.deepEqual(await read(), { status: 403, body: { error: 'FORBIDDEN' } });
    } finally {
      await server.close();
    }
  } finally {
    await owned.close();
    assert.equal(fs.existsSync(owned.root), false);
  }
});
