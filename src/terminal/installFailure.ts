import type {TerminalToolchainTarget} from '../native/NativeTerminalRuntime';
import {isValidTerminalRuntimeErrorCode} from './distroContract';
import {BACKGROUND_START_BLOCKED, readProvisionDiagnostics, safeExitCode, safeExitSignal, safeProvisionStage, sanitizeProvisionLog, type ProvisioningDiagnostics} from './provisioningDiagnostics';
import {toolchainInstallLabel} from './toolchainLabels';

/** Why a first-run install stopped, as far as Horus can tell. */
export type InstallFailureKind = 'offline' | 'killed' | 'memory' | 'blocked' | 'network' | 'storage' | 'permissions' | 'node_version' | 'packages' | 'unknown';

export type InstallFailure = Readonly<{
  kind: InstallFailureKind;
  agentVersion?: string;
  distro?: string;
  errorCode?: string;
  diagnostics?: ProvisioningDiagnostics;
  /** The last provisioning stage, e.g. `codex_failed`. */
  stage?: string;
  /** The end of the install log, cleaned for reading. */
  log?: string;
}>;

// Output kept while an install runs. The end of the log explains a failure.
export const INSTALL_LOG_TAIL_CHARS = 8000;
const SHOWN_LOG_LINES = 40;

const NETWORK_PATTERN = new RegExp([
  'ENOTFOUND', 'EAI_AGAIN', 'EAI_NONAME', 'ENETUNREACH', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EIDLETIMEOUT', 'EHOSTUNREACH',
  'fetch failed', 'network request to', 'Could not resolve host', 'Could not resolve',
  'Temporary failure resolving', 'Temporary failure (in name )?resolution', 'Network is unreachable', 'Failed to fetch',
  'Connection timed out', 'Idle timeout reached for host', 'Failed to connect', 'unable to (select packages|fetch)', 'temporary error',
  // Alpine's apk prints musl's wording and its own DNS/TLS prefixes.
  'Network unreachable', 'Host is unreachable', 'Connection refused', 'Connection reset', 'DNS:', 'TLS:',
  'secure download connection failed', 'socket hang up', 'network socket disconnected',
].join('|'), 'i');

/** A shell can encode SIGKILL as 137. Neither value identifies who sent it. */
export function killedBySystem(exit: Readonly<{exitCode?: number; commandExitCode?: number; signal?: string}>): boolean {
  return exit.signal?.toLowerCase() === 'sigkill' || exit.exitCode === 137 || exit.commandExitCode === 137;
}

/** Classifies a failed install from its log, its last stage, whether Android sees a network, and whether Android killed it. */
export function classifyInstallFailure(log: string, stage: string | undefined, online: boolean | undefined, killed = false): InstallFailureKind {
  if (killed) return 'killed';
  if (online === false) return 'offline';
  if (/out of memory|cannot allocate memory|ENOMEM|ran out of memory/i.test(log)) return 'memory';
  if (/ENOSPC|No space left on device/i.test(log)) return 'storage';
  if (/web page instead of.*installer/i.test(log)) return 'blocked';
  if (NETWORK_PATTERN.test(log)) return 'network';
  if (/EBADENGINE/i.test(log)) return 'node_version';
  if (/EACCES|permission denied/i.test(log)) return 'permissions';
  if (stage === 'apk_failed' || stage === 'github_failed') return 'packages';
  return 'unknown';
}

const ANSI_PATTERN = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;
const PROGRESS_LINE = /^(Downloading|Installing) [^\n]*… (\d+%|\d+ MB)/;

/** The readable end of an install log: no escapes, markers, or progress ticks. */
export function cleanInstallLog(raw: string): string | undefined {
  const lines = raw
    .replace(ANSI_PATTERN, '')
    .split('\n')
    // A carriage return redraws its line; keep what was drawn last.
    .map(line => (line.split('\r').filter(part => part.length > 0).pop() ?? '').trimEnd())
    .filter(line => line.length > 0 && !line.startsWith('HORUS_'));
  // Progress lines repeat; only the last one says how far it got.
  const kept = lines.filter((line, index) => !PROGRESS_LINE.test(line) || !lines.slice(index + 1).some(next => PROGRESS_LINE.test(next)));
  const tail = kept.slice(-SHOWN_LOG_LINES).join('\n').trim();
  return tail.length > 0 ? tail : undefined;
}

const KILLED_ADVICE = 'Keep Horus on screen, close unused apps and try again. The exit status alone cannot identify the cause.';

export type InstallFailureCopy = Readonly<{title: string; reason: string; advice: string}>;

/** What the failure screen says, in plain words. */
export function installFailureCopy(failure: InstallFailure, toolchain: TerminalToolchainTarget): InstallFailureCopy {
  const label = toolchainInstallLabel(toolchain);
  const title = `Couldn’t install ${label}`;
  // Claude Code always downloads from Anthropic; the others can use a mirror.
  const mirror = toolchain === 'claude' ? '' : ' You can also pick another mirror in Settings › Downloads.';
  if (failure.diagnostics?.outcome === 'timed_out') return {title, reason: 'The installation took too long.', advice: 'Try again. If it keeps failing, report the diagnostics below.'};
  if (failure.diagnostics?.outcome === 'cancelled') return {title, reason: 'The installation was cancelled.', advice: 'Try again when you’re ready.'};
  if (failure.diagnostics?.log.includes(BACKGROUND_START_BLOCKED)) {
    return {
      title,
      reason: 'Android blocked starting the installer in the background.',
      advice: 'Keep Horus open on screen while the install starts, then try again.',
    };
  }
  switch (failure.kind) {
    case 'offline':
      return {title, reason: 'Your phone is offline.', advice: `Horus downloads ${label} the first time you open it. Turn on Wi-Fi or mobile data, then try again.`};
    case 'killed':
      return {title, reason: 'The installer stopped unexpectedly.', advice: KILLED_ADVICE};
    case 'memory':
      return {title, reason: 'The installer could not allocate enough memory.', advice: 'Close unused apps and retry with one installation at a time.'};
    case 'blocked':
      return {
        title,
        reason: 'The installer download was blocked.',
        advice: toolchain === 'claude'
          ? 'claude.ai returned a web page instead of the Claude Code installer. Claude Code may not be available in your country, or this network (captive portal, proxy, or firewall) is blocking it.'
          : `The server returned a web page instead of the ${label} installer. Check for a captive portal, VPN, or firewall blocking the download, then try again.${mirror}`,
      };
    case 'network':
      return {title, reason: 'The download didn’t get through.', advice: `Check that your connection works and isn’t blocked by a VPN, firewall, or captive portal, then try again.${mirror}`};
    case 'storage':
      return {title, reason: 'Your phone is out of storage.', advice: `Free up some space, then try again. ${label} needs a few hundred MB.`};
    case 'permissions':
      return {title, reason: 'Horus couldn’t write the files it needs.', advice: 'Try again. If it keeps failing, report it with the log below.'};
    case 'node_version':
      return {title, reason: `${label} needs a newer Node.js than this Linux has.`, advice: 'Report it with the log below so Horus can ship a compatible version.'};
    case 'packages':
      return {title, reason: 'The system packages didn’t install.', advice: 'This is usually the connection or the package mirror. Try again, or pick another mirror in Settings › Downloads.'};
    case 'unknown':
      return {title, reason: 'The installer stopped before it finished.', advice: 'Try again. If it keeps failing, report it with the log below.'};
  }
}

/** Safe for both the onboarding screen and a shareable report; no raw values survive. */
export function installFailureDetails(failure: InstallFailure): string {
  const diagnostics = failure.diagnostics === undefined ? undefined : readProvisionDiagnostics(failure.diagnostics);
  const stage = safeProvisionStage(diagnostics?.stage ?? failure.stage);
  const signal = safeExitSignal(diagnostics?.signal);
  const code = isValidTerminalRuntimeErrorCode(failure.errorCode) || ['unavailable', 'invalid_response'].includes(failure.errorCode ?? '') ? failure.errorCode : undefined;
  return [
    ...(code === undefined ? [] : [`Error: ${code}`]),
    ...(diagnostics === undefined ? [] : [`Outcome: ${diagnostics.outcome}`]),
    `Stage: ${stage ?? 'unavailable'}`,
    ...(failure.distro === 'alpine' || failure.distro === 'debian' ? [`Distribution: ${failure.distro}`] : []),
    ...(failure.agentVersion && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(failure.agentVersion) ? [`Agent version: ${failure.agentVersion}`] : []),
    `Process exit: ${safeExitCode(diagnostics?.exitCode) ?? 'unavailable'}`,
    ...(signal === undefined ? [] : [`Process signal: ${signal}`]),
    ...(diagnostics?.commandExitCode === undefined ? [] : [`Command exit: ${diagnostics.commandExitCode}`]),
    sanitizeProvisionLog(diagnostics?.log ?? failure.log),
  ].join('\n');
}

export function provisioningInstallFailure(errorCode: string | undefined, diagnostics: ProvisioningDiagnostics | undefined): InstallFailure {
  return {
    kind: classifyInstallFailure(diagnostics?.log ?? '', diagnostics?.stage, undefined, diagnostics?.outcome === 'failed' && killedBySystem(diagnostics)),
    ...(errorCode === undefined ? {} : {errorCode}),
    ...(diagnostics === undefined ? {} : {diagnostics}),
  };
}
