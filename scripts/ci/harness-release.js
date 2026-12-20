'use strict';

// Run one isolated ARM64 target at a time. Never use adb's default device.
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const apis = [27, 33, 36];
const distributions = ['alpine', 'debian'];
const testClass = 'com.scariflabs.horus.terminal.HarnessReleaseDeviceTest';
const version = require('../../package.json').version;
const results = path.join('docs', 'verification', 'harness', version);
const submodules = ['native/proot', 'native/libandroid-shmem'];

function fingerprint() {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--',
    'android', 'assets', 'native/libghostty-vt', 'native/patches', 'native/talloc', 'scripts/native',
    'scripts/ci/harness-release.js', 'src', '.gitmodules', '.node-version', 'App.tsx', 'app.json',
    'babel.config.js', 'index.js', 'metro.config.js', 'package.json', 'package-lock.json',
  ], {encoding: 'utf8', maxBuffer: 8 * 1024 * 1024}).split('\0').filter(Boolean).sort();
  const hash = createHash('sha256');
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    hash.update(file).update('\0').update(createHash('sha256').update(fs.readFileSync(file)).digest());
  }
  for (const directory of submodules) {
    const entry = execFileSync('git', ['ls-files', '--stage', '--', directory], {encoding: 'utf8'}).trim();
    const pin = entry.match(/^160000 ([0-9a-f]{40,64}) 0\t/)?.[1];
    const revision = execFileSync('git', ['-C', directory, 'rev-parse', 'HEAD'], {encoding: 'utf8'}).trim();
    const changes = execFileSync('git', ['-C', directory, 'status', '--porcelain'], {encoding: 'utf8'});
    if (revision !== pin || changes.length > 0) throw new Error(`Use the clean pinned checkout of ${directory}`);
    hash.update(directory).update('\0').update(revision);
  }
  return hash.digest('hex');
}

function evidence(api, distro, source) {
  return {version, api, distro, abi: 'arm64-v8a', source, test: 'HarnessReleaseDeviceTest', passed: true};
}

function verify(source, read) {
  const missing = [];
  for (const api of apis) {
    for (const distro of distributions) {
      const expected = evidence(api, distro, source);
      const actual = read(api, distro);
      if (!actual || !Object.keys(expected).every(key => actual[key] === expected[key])) {
        missing.push(`API ${api} ${distro}`);
      }
    }
  }
  if (missing.length) throw new Error(`Missing, failed or stale harness runs for ${version}: ${missing.join(', ')}`);
}

function passed(output, method) {
  const parts = output.replace(/\r\n/g, '\n').split(/^INSTRUMENTATION_STATUS_CODE: (-?\d+)[ \t]*$/m);
  if (parts.length !== 5 || parts[1] !== '1' || parts[3] !== '0') return false;
  const startedAndFinished = [parts[0], parts[2]].every(part => {
    const lines = part.split('\n');
    return lines.includes(`INSTRUMENTATION_STATUS: class=${testClass}`) &&
      lines.includes(`INSTRUMENTATION_STATUS: test=${method}`);
  });
  const result = parts[4].trimEnd();
  return startedAndFinished && /^OK \(1 test\)[ \t]*$/m.test(result) &&
    /\nINSTRUMENTATION_CODE: -1$/.test(result) &&
    !/FAILURES!!!|INSTRUMENTATION_FAILED|Process crashed/.test(output);
}

function run(serial) {
  if (!serial || !/^[a-zA-Z0-9_.:-]+$/.test(serial)) throw new Error('Specify the intended ARM64 target serial');
  const adb = (...args) => execFileSync('adb', ['-s', serial, ...args], {encoding: 'utf8'}).trim();
  const api = Number(adb('shell', 'getprop', 'ro.build.version.sdk'));
  if (!apis.includes(api) || adb('shell', 'getprop', 'ro.product.cpu.abi') !== 'arm64-v8a') {
    throw new Error('Expected an ARM64 API 27, 33 or 36 target');
  }
  const source = fingerprint();
  execFileSync('./gradlew', ['-PhorusHarnessCheck', ':app:assembleDebug', ':app:assembleDebugAndroidTest'],
    {cwd: 'android', stdio: 'inherit'});
  const apk = 'android/app/build/outputs/apk';
  const app = 'com.scariflabs.horus.harnesscheck';
  for (const [folder, expected] of [['debug', app], ['androidTest/debug', app + '.test']]) {
    const metadata = JSON.parse(fs.readFileSync(path.join(apk, folder, 'output-metadata.json'), 'utf8'));
    if (metadata.applicationId !== expected || metadata.elements.length !== 1) throw new Error('Unexpected APK identity');
    console.log(adb('install', '-r', path.join(apk, folder, metadata.elements[0].outputFile)));
  }
  const failed = [];
  for (const distro of distributions) {
    const file = path.join(results, `api-${api}-${distro}.json`);
    fs.mkdirSync(results, {recursive: true});
    fs.writeFileSync(file, JSON.stringify({...evidence(api, distro, source), passed: false}) + '\n');
    const output = adb('shell', 'am', 'instrument', '-w', '-r', '-e', 'class',
      `${testClass}#${distro}`,
      app + '.test/androidx.test.runner.AndroidJUnitRunner');
    console.log(output);
    if (!passed(output, distro)) {
      failed.push(distro);
      continue;
    }
    if (source !== fingerprint()) throw new Error('Sources changed during the matrix run. Rebuild and rerun.');
    fs.writeFileSync(file, JSON.stringify(evidence(api, distro, source), null, 2) + '\n');
  }
  if (failed.length) throw new Error(`Harness suite failed on ${failed.join(', ')}`);
}

if (require.main === module) {
  if (process.argv[2] === 'run') run(process.argv[3]);
  else if (process.argv[2] === 'verify') {
    verify(fingerprint(), (api, distro) => {
      const file = path.join(results, `api-${api}-${distro}.json`);
      return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined;
    });
    console.log('All six ARM64 harness suites passed for this source tree.');
  } else throw new Error('Use run <serial> or verify');
}

module.exports = {passed, evidence, verify};
