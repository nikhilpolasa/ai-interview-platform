const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node/register/transpile-only');
const { authConfig, cookieOptions, readToken, csrfFor, csrfProtection } = require('../src/auth/security');
const { hashPassword, verifyPassword, validPassword } = require('../src/auth/passwords');

test('production origins fail closed and cookies use secure host-only scope', t => {
  const previous = { NODE_ENV: process.env.NODE_ENV, APP_ORIGINS: process.env.APP_ORIGINS };
  t.after(() => { for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value; });
  process.env.NODE_ENV = 'production';
  delete process.env.APP_ORIGINS;
  assert.throws(authConfig, /APP_ORIGINS/);
  for (const value of ['*', 'http://app.example', 'https://app.example/', 'https://app.example/path', 'https://user:pass@app.example']) {
    process.env.APP_ORIGINS = value;
    assert.throws(authConfig);
  }
  process.env.APP_ORIGINS = 'https://app.example';
  const config = authConfig();
  assert.equal(config.cookieName, '__Host-interview_session');
  assert.deepEqual(cookieOptions(config), { httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
  process.env.NODE_ENV = 'development'; delete process.env.APP_ORIGINS;
  assert.equal(cookieOptions(authConfig()).secure, false);
});

test('cookie parser rejects duplicate, malformed and oversized credentials; CSRF is bound to session', () => {
  const config = { cookieName: 'interview_session' };
  const token = 'a'.repeat(43);
  const read = cookie => readToken({ headers: { cookie } }, config);
  assert.equal(read(`interview_session=${token}`), token);
  for (const value of ['', 'interview_session=bad', `interview_session=${token}; interview_session=${token}`, 'x'.repeat(8193)]) assert.equal(read(value), null);
  assert.notEqual(csrfFor(token), csrfFor('b'.repeat(43)));
  for (const actual of ['', 'wrong', 'é'.repeat(43), csrfFor('b'.repeat(43))]) {
    const res = { locals: { auth: { csrfToken: csrfFor(token) } }, status(code) { assert.equal(code, 403); return this; }, json() {} };
    csrfProtection({ method: 'POST', get: () => actual }, res, () => assert.fail('Invalid CSRF accepted'));
  }
});

test('real scrypt implementation salts hashes and rejects wrong, missing and corrupt hashes', async () => {
  const password = 'Synthetic passphrase 123!';
  const a = await hashPassword(password);
  const b = await hashPassword(password);
  assert.notEqual(a, b);
  assert.ok(!a.includes(password));
  assert.equal(await verifyPassword(password, a), true);
  assert.equal(await verifyPassword('Wrong passphrase 123!', a), false);
  assert.equal(await verifyPassword(password, null), false);
  assert.equal(await verifyPassword(password, 'scrypt$999999999$8$1$broken'), false);
  for (const value of [null, 123, 'short', ' '.repeat(20), 'x'.repeat(129)]) assert.equal(validPassword(value), false);
});
