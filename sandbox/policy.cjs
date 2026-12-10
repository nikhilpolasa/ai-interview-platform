'use strict';
// Separate runner preparation. Never import this package into Express/FastAPI.
const policyVersion = 'isolated-runner-v1';
const limits = Object.freeze({ memoryBytes: 134217728, nanoCpus: 1000000000, pids: 32, wallMs: 3000,
  outputBytes: 65536, tmpfsBytes: 8388608, concurrency: 2 });
function requireValue(ok) { if (!ok) throw new Error('Runner prerequisites or policy rejected'); }
function configuration(config) {
  requireValue(config && ['dedicatedHost,images,policyVersion','dedicatedHost,developmentOnly,images,policyVersion'].includes(Object.keys(config).sort().join(',')));
  requireValue(config.developmentOnly===undefined||config.developmentOnly===true);
  requireValue(config.dedicatedHost === true && config.policyVersion === policyVersion);
  requireValue(config.images && Object.keys(config.images).sort().join(',') === 'javascript,python');
  for (const [language, image] of Object.entries(config.images)) {
    requireValue(image && Object.keys(image).sort().join(',') === 'digest,version');
    requireValue(typeof image.digest === 'string' && (/^[a-z0-9][a-z0-9./_-]*@sha256:[a-f0-9]{64}$/.test(image.digest)&&image.digest.split('@')[0].includes('/')||config.developmentOnly===true&&/^sha256:[a-f0-9]{64}$/.test(image.digest)));
    requireValue(typeof image.version === 'string' && /^\d+\.\d+\.\d+$/.test(image.version));
    requireValue(['javascript', 'python'].includes(language));
  }
  return config;
}
function hostPrerequisites(info) {
  requireValue(info && info.OSType === 'linux' && info.CgroupVersion === '2' && info.Runtimes?.runsc);
  requireValue(info.MemoryLimit === true && info.SwapLimit === true && info.PidsLimit === true && info.CpuCfsQuota === true);
  requireValue(Array.isArray(info.SecurityOptions) && info.SecurityOptions.some(s => /^name=seccomp(?:,|$)/.test(s)));
}
function imagePrerequisites(image, pin) {
  requireValue(image?.Os === 'linux' && (image.RepoDigests?.includes(pin.digest)||/^sha256:[a-f0-9]{64}$/.test(pin.digest)&&image.Id===pin.digest));
  requireValue(image.Config?.User === '65532:65532' && (!image.Config.Volumes || !Object.keys(image.Config.Volumes).length));
  requireValue(Array.isArray(image.Config.Env) && image.Config.Env.every(v => /^(PATH|LANG|LC_ALL|TZ|NODE_VERSION|PYTHON_VERSION)=/.test(v)));
  // Labels are build metadata, not evidence of the real runtime version or sandbox security.
  requireValue(image.Config.Labels?.['org.interview.runtime.version'] === pin.version);
}
function containerSpecification(config, language, attemptId) {
  configuration(config);
  requireValue(['javascript','python'].includes(language) && /^[a-f0-9]{32}$/.test(attemptId));
  return {
    Image: config.images[language].digest, User: '65532:65532', WorkingDir: '/work',
    Entrypoint: ['/opt/interview/entrypoint'], Cmd: [language], Env: ['PATH=/usr/local/bin:/usr/bin:/bin','LANG=C.UTF-8'],
    AttachStdin: true, OpenStdin: true, StdinOnce: true, AttachStdout: true, AttachStderr: true, Tty: false,
    Labels: { 'org.interview.policy': policyVersion, 'org.interview.attempt': attemptId },
    HostConfig: {
      Runtime: 'runsc', NetworkMode: 'none', ReadonlyRootfs: true, Privileged: false,
      CapDrop: ['ALL'], CapAdd: [], SecurityOpt: ['no-new-privileges:true'],
      Memory: limits.memoryBytes, MemorySwap: limits.memoryBytes, NanoCpus: limits.nanoCpus, PidsLimit: limits.pids,
      Ulimits: [{Name:'nofile',Soft:64,Hard:64},{Name:'core',Soft:0,Hard:0},{Name:'fsize',Soft:1048576,Hard:1048576}],
      Tmpfs: { '/work': 'rw,noexec,nosuid,nodev,size=8388608,uid=65532,gid=65532,mode=0700' },
      Binds: [], Mounts: [], Devices: [], DeviceRequests: [], PortBindings: {}, PublishAllPorts: false,
      PidMode: '', IpcMode: 'none', AutoRemove: false, RestartPolicy: {Name:'no'},
      LogConfig: {Type:'none',Config:{}},
    },
  };
}
module.exports = { policyVersion, limits, configuration, hostPrerequisites, imagePrerequisites, containerSpecification };
