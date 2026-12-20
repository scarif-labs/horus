const {passed, verify, evidence} = require('../scripts/ci/harness-release');

test('only a non-skipped, successful instrumentation run counts', () => {
  const test = 'INSTRUMENTATION_STATUS: class=com.scariflabs.horus.terminal.HarnessReleaseDeviceTest\n' +
    'INSTRUMENTATION_STATUS: test=alpine\n';
  const result = `${test}INSTRUMENTATION_STATUS_CODE: 1\n${test}INSTRUMENTATION_STATUS_CODE: 0\n\nOK (1 test)\n\nINSTRUMENTATION_CODE: -1`;
  expect(passed(result, 'alpine')).toBe(true);
  expect(passed(result.replace(/\n/g, '\r\n'), 'alpine')).toBe(true);
  expect(passed(result, 'debian')).toBe(false);
  expect(passed(result.replaceAll('HarnessReleaseDeviceTest', 'OtherTest'), 'alpine')).toBe(false);
  expect(passed(result.replace('1 test', '0 tests'), 'alpine')).toBe(false);
  expect(passed(result.replace('CODE: 0', 'CODE: -3'), 'alpine')).toBe(false);
  expect(passed('INSTRUMENTATION_CODE: -1', 'alpine')).toBe(false);
  expect(passed('Process crashed\n' + result, 'alpine')).toBe(false);
});

test('all API and distribution pairs must have successful evidence from this build', () => {
  const rows = [];
  verify('current', (api, distro) => {
    rows.push([api, distro]);
    return evidence(api, distro, 'current');
  });
  expect(rows).toEqual([[27, 'alpine'], [27, 'debian'], [33, 'alpine'], [33, 'debian'], [36, 'alpine'], [36, 'debian']]);
  for (const bad of [undefined, {passed: false}, {source: 'stale'}, {version: 'obsolete'}, {abi: 'x86_64'}]) {
    expect(() => verify('current', (api, distro) => {
      const row = evidence(api, distro, 'current');
      if (api !== 33 || distro !== 'debian') return row;
      return bad === undefined ? undefined : {...row, ...bad};
    })).toThrow('API 33 debian');
  }
});
