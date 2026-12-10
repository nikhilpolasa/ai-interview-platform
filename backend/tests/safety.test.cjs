const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { assertDatabase, assertCleanup } = require('./db-safety.cjs');
const token = 'a'.repeat(32);
const root = path.join(os.tmpdir(), 'interview-pg-synthetic');
const isolation = { root, dataDir: path.join(root, 'data'), port: 54329, token };
const valid = 'postgresql://interview_test@127.0.0.1:54329/interview_test?schema=public';
test('only provisioned loopback test identity is accepted', () => {
  assert.doesNotThrow(() => assertDatabase(valid, isolation));
  for (const url of [undefined, 'not-a-url', valid.replace('127.0.0.1', 'localhost'),
    valid.replace('54329', '5432'), valid.replace('/interview_test?', '/development?'),
    valid.replace('interview_test@', 'postgres@'), valid.replace('?schema=public', '?schema=private'),
    valid.replace('127.0.0.1', 'remote.example'), valid.replace('interview_test@', 'interview_test:secret@')]) {
    assert.throws(() => assertDatabase(url, isolation));
  }
  assert.throws(() => assertDatabase(valid));
  assert.throws(() => assertDatabase(valid, { ...isolation, dataDir: root }));
  assert.throws(() => assertDatabase(valid, { ...isolation, token: '' }));
});
test('recursive cleanup requires exact owned temporary directory and marker', () => {
  assert.doesNotThrow(() => assertCleanup(root, os.tmpdir(), token, token));
  for (const target of [os.tmpdir(), path.dirname(os.tmpdir()), path.join(root, 'data'), process.cwd()]) {
    assert.throws(() => assertCleanup(target, os.tmpdir(), token, token));
  }
  assert.throws(() => assertCleanup(root, os.tmpdir(), token, 'wrong-marker'));
});
test('runner refuses caller-provided test URLs before provisioning', () => {
  const result = spawnSync(process.execPath, [path.join(__dirname, 'run-integration.cjs')], {
    encoding: 'utf8', timeout: 10000,
    env: { ...process.env, TEST_DATABASE_URL: 'postgresql://do-not-use/development' },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Caller database overrides are forbidden/);
  assert.doesNotMatch(result.stderr, /do-not-use/);
});
test('direct workflow invocation fails closed without provisioned identity', () => {
  const env = { ...process.env, DATABASE_URL: 'postgresql://do-not-use/development' };
  delete env.INTERVIEW_TEST_ISOLATION;
  // A nested Node test runner must not inherit its parent's worker context.
  delete env.NODE_TEST_CONTEXT;
  for (const filename of ['workflow.test.cjs', 'recovery.test.cjs', 'orchestration.test.cjs', 'web.test.cjs', 'preparation.test.cjs']) {
    const result = spawnSync(process.execPath, ['--test', path.join(__dirname, filename)], { encoding: 'utf8', timeout: 10000, env });
    assert.equal(result.status, 1);
    assert.match(result.stdout + result.stderr, /isolation could not be verified/);
  }
});
