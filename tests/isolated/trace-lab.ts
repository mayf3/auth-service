import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomInt, generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient, type Prisma } from '@prisma/client';
import { digest, requireTrace } from '../../src/lib/oauth/v1/trace-fence.js';

const steps = [
  '20260714000001_add_machine_principal_client',
  '20260718000100_minimal_auth_v1_additive',
  '20260721000100_add_external_ref_idempotent',
  '20260721000300_add_request_digest',
  '20260820000100_allow_ownerless_agent_principal',
  '202609140001_canonical_identity_foundation',
];

export const localhost = '127.0.0.1';
const pgScript = new URL('./pg16.py', import.meta.url);
const pgScriptSha256 = '675dd96d86f607794680411fafc6601a03fedc36413ab17bec329d7007ed0662';

// Only measured, repository-owned bytes may be copied to the private run directory.
export function trustedScript() {
  const fd = fs.openSync(pgScript, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const state = fs.fstatSync(fd);
    requireTrace(state.isFile() && state.uid === process.getuid?.() && !(state.mode & 0o022)
      && state.size > 0 && state.size <= 262144);
    const source = fs.readFileSync(fd);
    requireTrace(createHash('sha256').update(source).digest('hex') === pgScriptSha256);
    return source;
  } finally { fs.closeSync(fd); }
}

export function lab(pgLab?: 'docker-private') {
  requireTrace(process.getuid?.() !== 0 && !process.env.DATABASE_URL && !fs.existsSync('.env'));
  requireTrace(pgLab === undefined || pgLab === 'docker-private');
  const script = pgLab === 'docker-private' ? trustedScript() : undefined;
  process.umask(0o077);
  const root = fs.realpathSync(fs.mkdtempSync('/tmp/auth-wti-'));
  const file = (name: string) => path.join(root, name);
  const dbName = 'wti_' + randomBytes(8).toString('hex');
  const port = String(randomInt(24000, 64000));
  const home = { PATH: process.env.PATH, HOME: root, LANG: 'C', LC_ALL: 'C', OPENSSL_CONF: '/dev/null' };
  const pgPath = fs.existsSync('/opt/homebrew/opt/postgresql@16/bin/pg_ctl')
    ? '/opt/homebrew/opt/postgresql@16/bin/' : '';
  const pg = (tool: string, ...args: string[]) => execFileSync(pgPath + tool, args, {
    cwd: root, env: home, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000,
  }).trim();
  const privateRunner = file('pg16.py');
  const control = (op: 'start' | 'verify' | 'stop') => {
    requireTrace(script && fs.realpathSync(root) === root && fs.statSync(root).mode % 512 === 448
      && fs.statSync(root).uid === process.getuid?.() && fs.lstatSync(privateRunner).isFile()
      && fs.readFileSync(privateRunner).equals(script));
    return execFileSync('/opt/homebrew/bin/python3', ['-IB', privateRunner, op, root, port, 'wti_admin'], {
      cwd: root, env: home, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000,
    }).trim();
  };
  const postmaster = () => script ? control('verify')
    : fs.readFileSync(file('pg/postmaster.pid'), 'utf8').split('\n')[0];
  const sqlArgs = ['-X', '-h', root, '-p', port, '-U', 'wti_admin', '-d', dbName, '-v', 'ON_ERROR_STOP=1'];
  const url = (role: string) =>
    'postgresql://' + role + '@localhost:' + port + '/' + dbName + '?host=' + encodeURIComponent(root) + '&connection_limit=3';
  const sql = (statement: string) => pg('psql', ...sqlArgs, '-At', '-c', statement);
  const node = new PrismaClient({ datasourceUrl: url('wti_writer') });
  const verifier = new PrismaClient({ datasourceUrl: url('wti_reader') });
  let started = false;
  let pgPid = 0;
  let oid = '';
  const identity = async (tx: Prisma.TransactionClient, role: string) => {
    const [row] = await tx.$queryRaw<any[]>`
      SELECT current_database() AS db, current_user AS role, current_setting('port') AS port,
        inet_server_addr()::text AS host,
        (SELECT oid::text FROM pg_database WHERE datname=current_database()) AS oid`;
    requireTrace(started && pgPid > 0 && postmaster() === String(pgPid)
      && row.host === null && row.port === port && row.db === dbName
      && row.role === role && row.oid === oid && fs.statSync(root).mode % 512 === 448);
    return digest({ dbName, port, pgPid, oid, root });
  };
  const setup = async () => {
    if (script) {
      fs.writeFileSync(privateRunner, script, { flag: 'wx', mode: 0o400 });
      // Do not discard the run directory after an ambiguous start.
      started = true;
      const pid = control('start');
      requireTrace(/^[1-9][0-9]{0,8}$/.test(pid));
      pgPid = Number(pid);
      requireTrace(postmaster() === pid && fs.lstatSync(file('.s.PGSQL.' + port)).isSocket());
    } else {
      requireTrace(/^initdb .* 16\./.test(pg('initdb', '--version')));
      pg('initdb', '-D', file('pg'), '-U', 'wti_admin', '--auth-host=reject', '--auth-local=trust',
        '--no-locale', '--encoding=UTF8');
      // No TCP listener, no credentials, no external database. Private 0700 directory.
      pg('pg_ctl', '-D', file('pg'), '-l', file('pg.log'), '-o',
        "-p " + port + " -h '' -k " + root + ' -c unix_socket_permissions=0700', '-w', 'start');
      started = true;
      pgPid = Number(postmaster());
    }
    pg('createdb', '-h', root, '-p', port, '-U', 'wti_admin', dbName);
    oid = sql('SELECT oid::text FROM pg_database WHERE datname=current_database()');
    requireTrace(/^\d+$/.test(oid) && sql('SHOW unix_socket_directories') === (script ? '/tmp/wti' : root)
      && sql('SHOW listen_addresses') === '' && /^16[0-9]{4}$/.test(sql('SHOW server_version_num')));
    sql('CREATE TABLE users (id UUID PRIMARY KEY)');
    for (const step of steps) pg('psql', ...sqlArgs, '-f', path.resolve('prisma/migrations', step, 'migration.sql'));
    sql(`CREATE ROLE wti_reader LOGIN; CREATE ROLE wti_writer LOGIN;
      GRANT SELECT ON ALL TABLES IN SCHEMA public TO wti_reader,wti_writer;
      GRANT INSERT ON auth_audiences, machine_principals, machine_clients, agent_identity_lifecycle,
       grant_change_audits, auth_security_audits TO wti_writer;
      GRANT UPDATE(id) ON machine_principals TO wti_writer;
      GRANT INSERT, UPDATE, DELETE ON machine_access_grants TO wti_writer;
      ALTER ROLE wti_reader SET default_transaction_read_only=on`);
    const fingerprint = await identity(node, 'wti_writer');
    requireTrace(await identity(verifier, 'wti_reader') === fingerprint);
    return fingerprint;
  };
  const close = async () => {
    await Promise.all([node.$disconnect(), verifier.$disconnect()]);
    if (started) {
      requireTrace(pgPid > 0 && postmaster() === String(pgPid));
      if (script) control('stop');
      else pg('pg_ctl', '-D', file('pg'), '-m', 'fast', '-w', 'stop');
      started = false;
    }
    requireTrace(!fs.existsSync(file('pg/postmaster.pid')) && /^auth-wti-[a-zA-Z0-9]{6}$/.test(path.basename(root))
      && fs.realpathSync(root) === root && fs.statSync(root).uid === process.getuid?.());
    fs.rmSync(root, { recursive: true });
  };
  const credentials = () => {
    const run = (...args: string[]) => execFileSync('openssl', args,
      { cwd: root, env: home, stdio: 'ignore', timeout: 10000 });
    fs.writeFileSync(file('ca.cnf'), '[req]\ndistinguished_name=dn\n[dn]\n[ca]\n'
      + 'basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\n');
    run('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=wti-isolated', '-days', '1',
      '-config', 'ca.cnf', '-extensions', 'ca', '-keyout', 'ca.key', '-out', 'ca.pem');
    fs.writeFileSync(file('leaf.cnf'), 'basicConstraints=critical,CA:FALSE\nsubjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n');
    for (const name of ['auth', 'directory']) {
      run('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=' + name,
        '-config', 'ca.cnf', '-keyout', name + '.key', '-out', name + '.csr');
      run('x509', '-req', '-in', name + '.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-set_serial',
        name === 'auth' ? '1' : '2', '-days', '1', '-extfile', 'leaf.cnf', '-out', name + '.pem');
    }
    fs.unlinkSync(file('ca.key'));
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    fs.writeFileSync(file('issuer.key'), privateKey.export({ type: 'pkcs8', format: 'pem' }));
    return { publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
      kid: 'wti-' + randomBytes(12).toString('hex') };
  };
  return { root, file, setup, close, node, verifier, identity, credentials, readerUrl: url('wti_reader'),
    home, sql, pg, sqlArgs, get pgPid() { return pgPid; } };
}
export type Lab = ReturnType<typeof lab>;
