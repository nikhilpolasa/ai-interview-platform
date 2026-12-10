'use strict';
const path = require('node:path');

// No caller-supplied database URLs are accepted, including TEST_DATABASE_URL.
function assertDatabase(url, isolation, password='') {
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error('Invalid isolated database URL'); }
  if (!isolation || !/^[a-f0-9]{32}$/.test(isolation.token) ||
      !Number.isInteger(isolation.port) || isolation.port < 1024 || isolation.port > 65535 ||
      parsed.protocol !== 'postgresql:' || parsed.hostname !== '127.0.0.1' ||
      parsed.port !== String(isolation.port) || parsed.username !== 'interview_test' ||
      (password&&!/^[a-f0-9]{48}$/.test(password)) || parsed.password!==password || parsed.pathname !== '/interview_test' || parsed.search !== '?schema=public' ||
      path.resolve(isolation.dataDir) !== path.join(path.resolve(isolation.root), 'data') ||
      !path.basename(isolation.root).startsWith('interview-pg-')) {
    throw new Error('Refusing database access: isolation could not be verified');
  }
}
function assertCleanup(root, temporaryRoot, token, marker) {
  const resolved = path.resolve(root);
  if (path.dirname(resolved) !== path.resolve(temporaryRoot) ||
      !path.basename(resolved).startsWith('interview-pg-') ||
      !/^[a-f0-9]{32}$/.test(token) || marker !== token) {
    throw new Error('Refusing cleanup outside owned temporary cluster');
  }
}
module.exports = { assertDatabase, assertCleanup };
