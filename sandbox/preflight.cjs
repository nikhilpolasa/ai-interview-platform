'use strict';
// Read-only operator tool on a separate Linux runner host; never starts a container.
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { configuration, hostPrerequisites, imagePrerequisites, policyVersion } = require('./policy.cjs');
function check(config, inspect) {
  configuration(config);
  hostPrerequisites(inspect(['info','--format','{{json .}}']));
  for (const pin of Object.values(config.images)) {
    const images = inspect(['image','inspect',pin.digest]);
    if (!Array.isArray(images) || images.length !== 1) throw new Error('Image inspection rejected');
    imagePrerequisites(images[0],pin);
  }
  // Configuration checks do not authorize execution or prove adversarial isolation.
  return { policyVersion, configurationChecks: 'PASS', executionAvailable: false,
    qualification: 'PENDING_ADVERSARIAL_RUNTIME_TESTS', inspectedImages: 2 };
}
function main() {
  try {
    if (process.platform !== 'linux' || process.argv.length !== 4 || process.argv[2] !== '--config') {
      throw new Error('Use a dedicated Linux host and --config <operator-owned.json>');
    }
    const descriptor = fs.openSync(process.argv[3], 'r');
    let config;
    try {
      const stat = fs.fstatSync(descriptor);
      if (!stat.isFile() || stat.size > 4096) throw new Error('Invalid configuration file');
      const bytes = Buffer.alloc(4097);
      const count = fs.readSync(descriptor, bytes, 0, bytes.length, 0);
      if (count > 4096) throw new Error('Oversized configuration');
      config = JSON.parse(bytes.subarray(0,count).toString('utf8'));
    } finally { fs.closeSync(descriptor); }
    const inspect = args => JSON.parse(execFileSync('/usr/bin/docker', ['--host','unix:///var/run/docker.sock',...args], {
      encoding:'utf8', timeout:10000, maxBuffer:1048576, stdio:['ignore','pipe','pipe'],
      env:{PATH:'/usr/bin:/bin',HOME:'/nonexistent',DOCKER_CONFIG:'/nonexistent'},
    }));
    process.stdout.write(JSON.stringify(check(config,inspect))+'\n');
  } catch {
    // Never echo daemon output, image metadata, inherited environment or config values.
    process.stderr.write('UNAVAILABLE: runner preflight failed; see docs/SANDBOX.md prerequisites.\n');
    process.exitCode=1;
  }
}
if (require.main === module) main();
module.exports = { check };
