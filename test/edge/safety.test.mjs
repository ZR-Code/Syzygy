import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import scan from '../../src/scan.cjs';
import { checkStart } from '../../src/safety.mjs';

const { scanEnv } = scan;
const hosts = (env) => scanEnv(env).remoteDbs.map((r) => r.host);

test('outside database addresses are found in any variable, without their values', () => {
  const cases = {
    'postgres://u:pw@db.example.com:5432/x': ['db.example.com'],
    'postgresql://u:pw@db:5432/x': ['db'],
    'postgresql+asyncpg://u:pw@10.0.0.5/x': ['10.0.0.5'],
    'jdbc:postgresql://db.example.com/x?user=a&password=b': ['db.example.com'],
    'mysql2://root@mysql/x': ['mysql'],
    'mariadb://a:b@[2001:db8::1]:3306/x': ['2001:db8::1'],
    'mongodb://a:b@h1.example.com:27017,localhost:27018,h2.example.com/x?replicaSet=r': ['h1.example.com', 'h2.example.com'],
    'mongodb+srv://a:b@cluster0.mongodb.net/x': ['cluster0.mongodb.net'],
    'redis://:secret@cache:6379': ['cache'],
    'rediss://default:pw@up.example.io:6379': ['up.example.io'],
    'libsql://app-org.turso.io': ['app-org.turso.io'],
    'sqlserver://sql.example.com:1433;database=x;user=sa;password=p': ['sql.example.com'],
    'jdbc:sqlserver://;serverName=sql.example.com;databaseName=x': ['sql.example.com'],
    'prisma+postgres://accelerate.prisma-data.net/?api_key=abc': ['accelerate.prisma-data.net'],
    'postgres://u:pa/ss#word@db.example.com/x': ['db.example.com'],
    'postgres://u:pa?ss@db.example.com/x': ['db.example.com'],
    'postgres:///x?host=db.example.com': ['db.example.com'],
    'postgres://u@localhost/x?hostaddr=93.184.216.34': ['93.184.216.34'],
    'redis://localhost:6379,redis://cache.example.com:6379': ['cache.example.com'],
    'host=db.example.com port=5432 dbname=x user=u password=p': ['db.example.com'],
    'Server=tcp:x.database.windows.net,1433;Initial Catalog=d;User ID=u': ['x.database.windows.net'],
  };
  for (const [value, expected] of Object.entries(cases)) {
    assert.deepEqual(hosts({ SOMETHING: value }), expected, value);
    assert.doesNotMatch(JSON.stringify(scanEnv({ SOMETHING: value })), /pw|secret|api_key|abc|password|pa\/ss/, value);
  }
  for (const name of ['PGHOST', 'PGHOSTADDR', 'DB_HOST', 'DATABASE_HOST', 'POSTGRES_HOST', 'MYSQL_HOST', 'APP_DB_HOST', 'REDIS_HOST', 'MONGO_HOSTNAME', 'DBHOST']) {
    assert.deepEqual(scanEnv({ [name]: 'db.internal' }).remoteDbs, [{ variable: name, host: 'db.internal' }], name);
  }
});

test('local databases are not reported', () => {
  const local = [
    'postgres://u:pw@localhost:5432/x', 'postgres://127.0.0.1/x', 'postgres://127.8.8.8/x', 'postgres://[::1]:5432/x',
    'postgres://0.0.0.0/x', 'postgres://pg.localhost/x', 'postgres:///x', 'postgres://u@%2Fvar%2Frun%2Fpostgresql/x',
    'postgresql://u:p@placeholder/x?host=/cloudsql/p:r:i', 'mysql://root@localhost/x?socket=/tmp/mysql.sock',
    'redis://localhost', 'mongodb://localhost:27017,127.0.0.1:27018/x', 'file:./dev.db', 'libsql://127.0.0.1:8080',
    'https://example.com/webhook', 'host=localhost dbname=x', 'Data Source=./app.db',
  ];
  for (const value of local) assert.deepEqual(hosts({ DATABASE_URL: value }), [], value);
  assert.deepEqual(hosts({ PGHOST: '/var/run/postgresql', DB_HOST: 'localhost:5432', MYSQL_HOST: '127.0.0.1', HOST: 'example.com', NEXT_HOST: 'example.com' }), []);
});

function project(files) {
  const cwd = mkdtempSync(path.join(tmpdir(), 'syz-safe-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(cwd, name), typeof text === 'string' ? text : JSON.stringify(text));
  return cwd;
}
const check = (files, command = ['node', 'server.js'], env = {}) => {
  const cwd = project(files);
  try { return checkStart({ env, cwd, command }); } finally { rmSync(cwd, { recursive: true, force: true }); }
};

test('NODE_ENV=production is refused wherever it is written', () => {
  const pkg = (scripts) => ({ 'package.json': { scripts } });
  const refused = [
    check({}, ['node', 'x'], { NODE_ENV: 'production' }),
    check({}, ['NODE_ENV=production', 'node', 'x']),
    check({}, 'NODE_ENV="production" node x'),
    check({}, ['cross-env', 'NODE_ENV=production', 'node', 'x']),
    check({}, ['sh', '-c', 'export NODE_ENV=production; node x']),
    check(pkg({ dev: 'NODE_ENV=production node x' }), ['npm', 'run', 'dev']),
    check(pkg({ start: 'cross-env NODE_ENV=production node x' }), ['npm', 'start']),
    check(pkg({ dev: 'npm run a', a: 'yarn b', b: 'pnpm run c', c: 'cross-env NODE_ENV=production node x' }), ['bun', 'run', 'dev']),
    check(pkg({ predev: 'NODE_ENV=production node gen.js', dev: 'node x' }), ['pnpm', 'dev']),
    check(pkg({ dev: 'concurrently "npm:web" "npm run api"', api: 'NODE_ENV=production node x' }), ['npm', 'run', 'dev']),
    check(pkg({ dev: 'run-p api web', api: 'NODE_ENV=production node x' }), ['yarn', 'dev']),
    check({ '.env': 'NODE_ENV=production\n' }),
  ];
  refused.forEach((r, i) => assert.match(r.refusals.join('\n'), /NODE_ENV=production/, `case ${i}`));
  assert.deepEqual(check(pkg({ dev: 'node x', build: 'NODE_ENV=production node b', loop: 'npm run loop' }), ['npm', 'run', 'dev']).refusals, []);
  assert.deepEqual(check(pkg({ loop: 'npm run loop' }), ['npm', 'run', 'loop']).refusals, []);
  assert.deepEqual(check({ '.env': 'NODE_ENV=production\n' }, ['node', 'x'], { NODE_ENV: 'development' }).refusals, []);
});

test('.env files: names the file, real environment wins, values never shown', () => {
  const remote = 'DATABASE_URL="postgres://admin:hunter2@db.example.com/x" # prod\n';
  for (const file of ['.env', '.env.local', '.env.development', '.env.development.local']) {
    const r = check({ [file]: remote });
    assert.equal(r.refusals.length, 1, file);
    assert.ok(r.refusals[0].includes(`DATABASE_URL in ${file} `), r.refusals[0]);
    assert.doesNotMatch(r.refusals[0], /hunter2|admin|\n/);
  }
  assert.deepEqual(check({ '.env': remote }, ['node', 'x'], { DATABASE_URL: 'postgres://localhost/x' }).refusals, []);
  const overridden = check({ '.env': remote, '.env.local': 'DATABASE_URL=postgres://localhost/x\n' });
  assert.deepEqual(overridden.refusals, []);
  assert.match(overridden.warnings[0], /DATABASE_URL in \.env names an outside database.*\.env\.local overrides/);
  assert.match(check({ '.env': 'export DB_HOST=db.prod.internal\nURL=postgres://u:p@${DB_HOST}:5432/x\n' }).refusals.join(), /DB_HOST.*db\.prod\.internal[\s\S]*URL in \.env/);
  assert.deepEqual(check({ '.env': "A='postgres://u:p@${H:-localhost}/x'\nB=postgres://u:p@${H:-localhost}/x\n" }).refusals.map((m) => m.split(' ')[0]), ['A']);
  assert.match(check({}, ['node', 'x'], { PGHOST: 'db' }).refusals[0], /PGHOST in the environment/);
  assert.match(check({}, ['DATABASE_URL=postgres://a@db.example.com/x', 'node', 'x']).refusals[0], /DATABASE_URL in the command/);
  assert.match(check({ '.env.staging': remote }, ['node', '--env-file=.env.staging', 'x']).refusals[0], /\.env\.staging/);
});
