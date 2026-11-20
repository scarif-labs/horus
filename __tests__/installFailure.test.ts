import {classifyInstallFailure, cleanInstallLog, installFailureCopy, killedBySystem, provisioningInstallFailure} from '../src/terminal/installFailure';
import {installFailureIssueUrl} from '../src/terminal/InstallFailedOverlay';

describe('installFailure', () => {
  test('trusts Android about being offline, then reads the log', () => {
    expect(classifyInstallFailure('', 'codex_failed', false)).toBe('offline');
    expect(classifyInstallFailure('npm error code ENOTFOUND', 'codex_failed', true)).toBe('network');
    expect(classifyInstallFailure('curl: (6) Could not resolve host: claude.ai', 'claude_failed', undefined)).toBe('network');
    expect(classifyInstallFailure('E: Failed to fetch http://deb.debian.org/debian/pool/x.deb', 'apk_failed', undefined)).toBe('network');
    expect(classifyInstallFailure('npm error code ENOSPC', 'codex_failed', true)).toBe('storage');
    expect(classifyInstallFailure('npm warn EBADENGINE Unsupported engine', 'codex_failed', true)).toBe('node_version');
    expect(classifyInstallFailure('EACCES: permission denied', 'codex_failed', true)).toBe('permissions');
    expect(classifyInstallFailure('ERROR: unsatisfiable constraints', 'apk_failed', true)).toBe('packages');
    expect(classifyInstallFailure('', 'codex_failed', true)).toBe('unknown');
  });

  test('reads Alpine apk network failures, raw or summarized, as network', () => {
    expect(classifyInstallFailure('ERROR: libcurl-8.16.0-r0: Network unreachable', 'apk_failed', true)).toBe('network');
    expect(classifyInstallFailure('WARNING: fetching https://x/main: DNS: transient error (try again later)', 'apk_failed', true)).toBe('network');
    expect(classifyInstallFailure('WARNING: fetching https://x/main: TLS: server certificate not trusted', 'apk_failed', true)).toBe('network');
    expect(classifyInstallFailure('The secure download connection failed (TLS).', 'apk_failed', undefined)).toBe('network');
    // A package name is not a TLS failure.
    expect(classifyInstallFailure('(3/40) Installing ca-certificates (20250911-r0)\nERROR: tzdata-2025b-r0: BAD signature', 'apk_failed', true)).toBe('packages');
    expect(classifyInstallFailure('Writing package files to the phone\'s storage failed.', 'apk_failed', undefined)).toBe('packages');
  });

  test('cleans escapes, markers, redraws, and repeated progress from the log', () => {
    const raw = '\u001b[32mHORUS_INSTALL_STAGE=codex\u001b[0m\r\nDownloading Codex… 10%\nDownloading Codex… 20%\nhalf\rwhole\nnpm error boom\n';
    expect(cleanInstallLog(raw)).toBe('Downloading Codex… 20%\nwhole\nnpm error boom');
    expect(cleanInstallLog('HORUS_INSTALL_STAGE=start\n')).toBeUndefined();
  });

  test('points to mirrors only for downloads that can use one', () => {
    expect(installFailureCopy({kind: 'network'}, 'codex').advice).toContain('Settings › Downloads');
    expect(installFailureCopy({kind: 'network'}, 'claude').advice).not.toContain('mirror');
    expect(installFailureCopy({kind: 'offline'}, 'opencode')).toEqual(expect.objectContaining({title: 'Couldn’t install OpenCode', reason: 'Your phone is offline.'}));
  });

  test('reads exit 137 or SIGKILL as Android killing the install', () => {
    expect(killedBySystem({exitCode: 137})).toBe(true);
    expect(killedBySystem({commandExitCode: 137})).toBe(true);
    expect(killedBySystem({signal: 'sigkill'})).toBe(true);
    expect(killedBySystem({exitCode: 1, signal: 'sigterm'})).toBe(false);
    expect(classifyInstallFailure('', 'apk_failed', true, true)).toBe('killed');
    expect(classifyInstallFailure('', 'apk_failed', false, true)).toBe('offline');

    // #286: tools install from onboarding, apk stage, process exit 137.
    const failure = provisioningInstallFailure('toolchain_install_failed', {outcome: 'failed', stage: 'apk', exitCode: 137, log: ''});
    expect(failure.kind).toBe('killed');
    expect(installFailureCopy(failure, 'shell')).toEqual(expect.objectContaining({reason: 'Android stopped the installer.', advice: expect.stringContaining('Disable child process restrictions')}));
    expect(decodeURIComponent(installFailureIssueUrl('shell', failure, {appVersion: '1.2.2', androidVersion: '36'}))).toContain('- Reason: killed');

    // Horus's own timeout or cancel is not Android's doing.
    expect(provisioningInstallFailure(undefined, {outcome: 'timed_out', exitCode: 137, log: ''}).kind).toBe('unknown');
    expect(provisioningInstallFailure(undefined, {outcome: 'cancelled', exitCode: 137, log: ''}).kind).toBe('unknown');
  });
});
