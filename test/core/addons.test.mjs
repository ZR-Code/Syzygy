import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { LAYERS, project } from './helpers.mjs';

// A small addon that works in the ways real ones do: on Node's own pool, and on
// a thread Node knows nothing about.
const SOURCE = `
#include <node_api.h>
#include <pthread.h>
#include <stdlib.h>
#include <unistd.h>

static napi_threadsafe_function bell;

static void on_bell(napi_env env, napi_value cb, void *context, void *data) {
  napi_value undefined, result;
  if (!env) return;
  napi_get_undefined(env, &undefined);
  napi_call_function(env, undefined, cb, 0, NULL, &result);
}
static void *wait_then_ring(void *arg) {
  usleep(10000);
  napi_call_threadsafe_function(bell, NULL, napi_tsfn_blocking);
  return NULL;
}
static napi_value ring(napi_env env, napi_callback_info info) {
  pthread_t thread;
  pthread_create(&thread, NULL, wait_then_ring, NULL);
  pthread_detach(thread);
  return NULL;
}
static napi_value listen_to(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1], name;
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  napi_create_string_utf8(env, "probe:bell", NAPI_AUTO_LENGTH, &name);
  napi_create_threadsafe_function(env, argv[0], NULL, name, 0, 1, NULL, NULL, NULL, on_bell, &bell);
  napi_unref_threadsafe_function(env, bell);
  return NULL;
}

typedef struct { napi_async_work work; napi_ref cb; } job;
static void run(napi_env env, void *data) { usleep(100000); }
static void done(napi_env env, napi_status status, void *data) {
  job *j = data;
  napi_value cb, undefined, result;
  napi_get_reference_value(env, j->cb, &cb);
  napi_get_undefined(env, &undefined);
  napi_call_function(env, undefined, cb, 0, NULL, &result);
  napi_delete_reference(env, j->cb);
  napi_delete_async_work(env, j->work);
  free(j);
}
static napi_value later(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1], name;
  job *j = malloc(sizeof(job));
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  napi_create_reference(env, argv[0], 1, &j->cb);
  napi_create_string_utf8(env, "probe:later", NAPI_AUTO_LENGTH, &name);
  napi_create_async_work(env, NULL, name, run, done, j, &j->work);
  napi_queue_async_work(env, j->work);
  return NULL;
}

static napi_value construct(napi_env env, napi_callback_info info) {
  napi_value self;
  napi_get_cb_info(env, info, NULL, NULL, &self, NULL);
  return self;
}
static napi_value make(napi_env env, napi_callback_info info) {
  napi_value object, fn;
  napi_create_object(env, &object);
  napi_create_function(env, "ring", NAPI_AUTO_LENGTH, ring, NULL, &fn);
  napi_set_named_property(env, object, "ring", fn);
  return object;
}

NAPI_MODULE_INIT() {
  napi_property_descriptor functions[] = {
    { "listen", NULL, listen_to, NULL, NULL, NULL, napi_enumerable, NULL },
    { "ring", NULL, ring, NULL, NULL, NULL, napi_enumerable, NULL },
    { "later", NULL, later, NULL, NULL, NULL, napi_enumerable, NULL },
    { "make", NULL, make, NULL, NULL, NULL, napi_enumerable, NULL },
  };
  napi_property_descriptor method = { "ring", NULL, ring, NULL, NULL, NULL, napi_default, NULL };
  napi_value class;
  napi_define_properties(env, exports, 4, functions);
  napi_define_class(env, "Bell", NAPI_AUTO_LENGTH, construct, NULL, 1, &method, &class);
  napi_set_named_property(env, exports, "Bell", class);
  return exports;
}
`;

function build() {
  if (process.platform !== 'linux') return null;
  const include = [path.join(path.dirname(process.execPath), '..', 'include', 'node'), '/usr/local/include/node', '/usr/include/node']
    .find((dir) => existsSync(path.join(dir, 'node_api.h')));
  if (!include) return null;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'syz-probe-'));
  writeFileSync(path.join(dir, 'probe.c'), SOURCE);
  try {
    execFileSync('gcc', ['-shared', '-fPIC', `-I${include}`, 'probe.c', '-o', 'probe.node', '-lpthread'], { cwd: dir, stdio: 'pipe' });
  } catch (error) {
    if (error.code === 'ENOENT') return null; // no compiler here
    throw error;
  }
  return path.join(dir, 'probe.node');
}

const probe = build();
const skip = probe ? false : 'needs Linux, gcc and the Node headers';

const APP = `
const fs = require('node:fs');
const probe = require('./probe.node');
const log = (what) => fs.appendFileSync('out.txt', what + ' ' + Date.now() + '\\n');
probe.listen(() => log('done'));
class Mine extends probe.Bell {}
const mine = new Mine();
if (!(mine instanceof probe.Bell)) throw new Error('instanceof was lost');
const handed = probe.make();
const how = {
  thread: () => probe.ring(),
  method: () => mine.ring(),
  object: () => handed.ring(),
  work: () => probe.later(() => log('done')),
}[process.env.HOW];
setInterval(() => { log('job'); how(); }, 60000);
`;

const WAYS = {
  thread: 'a function that starts its own thread',
  method: 'a method that starts its own thread, on a subclass',
  object: 'a method of an object the addon handed out',
  work: 'async work that takes 100 ms',
};

for (const layer of LAYERS) {
  for (const [how, what] of Object.entries(WAYS)) {
    test(`time waits for an addon: ${what} (${layer})`, { skip }, async () => {
      const app = project({ 'app.js': APP }, { layer, env: { HOW: how } });
      try {
        copyFileSync(probe, path.join(app.dir, 'probe.node'));
        await app.start();
        const result = await app.advance('10m');
        assert.equal(result.exitCode, 0, `${result.message}\n${app.read('.syzygy/app.log')}`);
        const rows = app.lines('out.txt').map((line) => line.split(' '));
        assert.deepEqual(rows.map((r) => r[0]), Array(10).fill(['job', 'done']).flat(), app.read('out.txt'));
        for (let i = 0; i < rows.length; i += 2) assert.ok(rows[i + 1][1] - rows[i][1] < 5000, `time moved under the addon: ${app.read('out.txt')}`);
      } finally {
        await app.close();
      }
    });
  }

  test(`an addon that is loaded but not called costs no waiting (${layer})`, { skip }, async () => {
    const app = project({
      'app.js': `
const fs = require('node:fs');
require('./probe.node');
let n = 0;
setInterval(() => fs.readFile(__filename, () => { fs.writeFileSync('n', String(++n)); }), 1000);
`,
    }, { layer });
    try {
      copyFileSync(probe, path.join(app.dir, 'probe.node'));
      await app.start();
      const started = Date.now();
      const result = await app.advance('1h');
      assert.equal(result.exitCode, 0, result.message);
      assert.ok(Number(app.read('n')) >= 3600, app.read('n'));
      // Waiting 25 ms for each would take 90 seconds.
      assert.ok(Date.now() - started < 45_000, `took ${Date.now() - started} ms`);
    } finally {
      await app.close();
    }
  });
}
