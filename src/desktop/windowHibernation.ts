import type {TerminalToolchainTarget} from '../native/NativeTerminalRuntime';
import {
  buildZshCommand,
  buildZshScriptCommand,
  CLAUDE_COMMAND,
  shellQuote,
} from '../terminal/commandFactory';
import {toolchainInstallLabel} from '../terminal/toolchainLabels';
import type {MemoryPolicy, OomExitDiagnostic} from './desktopPreferences';

export const DESKTOP_APP_IDS = [
  'claude',
  'codex',
  'opencode',
  'shell',
  'files',
  'settings',
  'account',
  'github',
] as const;

export type DesktopAppId = (typeof DESKTOP_APP_IDS)[number];

export type DesktopWindowState = 'active' | 'minimized' | 'hibernated';

export type HarnessTurnState = 'idle' | 'working';

export type DesktopWindowRecord = Readonly<{
  id: string;
  appId: DesktopAppId;
  title: string;
  eyebrow?: string;
  toolchain?: TerminalToolchainTarget;
  sessionId?: string;
  cwd?: string;
  command?: string;
  state: DesktopWindowState;
  turnState?: HarnessTurnState;
  startedAtMs: number;
  hibernatedAtMs?: number;
}>;

const ONE_MIB = 1024 * 1024;

/** Available RAM threshold below which launching another heavy Bun harness parks an idle one. */
export const HIBERNATION_AVAIL_MEMORY_THRESHOLD_BYTES = 700 * ONE_MIB;

export const DEFAULT_RESUME_DIRECTORY = '/workspace';

/** Returns true for Bun-based AI coding harnesses whose idle RSS is 300-500+ MB. */
export function isHeavyBunHarness(
  toolchain: TerminalToolchainTarget | DesktopAppId | undefined | null,
): boolean {
  return toolchain === 'claude' || toolchain === 'opencode';
}

function normalizeResumeDirectory(cwd?: string): string {
  if (typeof cwd !== 'string') return DEFAULT_RESUME_DIRECTORY;
  const trimmed = cwd.trim();
  return trimmed.length > 0 ? trimmed : DEFAULT_RESUME_DIRECTORY;
}

/**
 * Builds the guest shell invocation used to resume a hibernated ("App Nap")
 * window cleanly in its saved working directory.
 */
export function buildResumeCommand(
  toolchain: TerminalToolchainTarget,
  cwd?: string,
): string {
  const dir = normalizeResumeDirectory(cwd);
  const quotedDir = shellQuote(dir);
  switch (toolchain) {
    case 'claude':
      return buildZshCommand(
        `mkdir -p ${quotedDir} && cd ${quotedDir} && exec ${CLAUDE_COMMAND} --continue`,
      );
    case 'codex':
      return buildZshCommand(
        `mkdir -p ${quotedDir} && cd ${quotedDir} && exec codex resume --last`,
      );
    case 'opencode':
      return buildZshScriptCommand(
        `mkdir -p ${quotedDir} && cd ${quotedDir} && exec opencode --continue`,
      );
    case 'shell':
    case 'github':
    default:
      return buildZshCommand(
        `mkdir -p ${quotedDir} && cd ${quotedDir} && exec zsh -l`,
      );
  }
}

/** Why a window was parked: RAM pressure, or "Apps at once" being full. */
export type HibernationReason = 'memory' | 'session_limit';

export type HibernationChoice = Readonly<{
  window: DesktopWindowRecord;
  reason: HibernationReason;
}>;

/**
 * Pure, deterministic Smart Window Hibernation ("App Nap") selector.
 *
 * Returns the oldest minimized, non-working heavy Bun harness window to park
 * when launching (or resuming) another heavy Bun harness under memory
 * pressure, ultra-low RAM tier, or a full "Apps at once" limit. Working
 * harnesses are never hibernated.
 *
 * A parked window holds no session, so resuming one needs a free slot like
 * any new launch. When more sessions run than the limit allows (the limit was
 * lowered while they ran), parking one would not make room: the launch is
 * refused by the limit check either way, so nothing is parked.
 */
export function pickHibernation(
  windows: readonly DesktopWindowRecord[],
  launchingToolchain: TerminalToolchainTarget,
  availMemoryBytes: number,
  policy: MemoryPolicy,
): HibernationChoice | null {
  if (!policy.autoHibernateIdle) return null;
  if (!isHeavyBunHarness(launchingToolchain)) return null;

  const candidates = windows.filter(
    window =>
      window.state === 'minimized' &&
      window.turnState !== 'working' &&
      isHeavyBunHarness(window.toolchain),
  );
  if (candidates.length === 0) return null;

  const liveSessionCount = windows.filter(
    window =>
      window.state !== 'hibernated' &&
      (window.toolchain !== undefined || window.sessionId !== undefined),
  ).length;

  const limit = policy.maxConcurrentSessions;
  if (limit > 0 && liveSessionCount > limit) return null;

  const lowAvailableMemory =
    Number.isFinite(availMemoryBytes) &&
    availMemoryBytes > 0 &&
    availMemoryBytes < HIBERNATION_AVAIL_MEMORY_THRESHOLD_BYTES;
  const ultraLowTier = policy.effectiveTier === 'ultra_low';
  const wouldExceedSessionLimit = limit > 0 && liveSessionCount + 1 > limit;

  if (!lowAvailableMemory && !ultraLowTier && !wouldExceedSessionLimit) {
    return null;
  }

  let oldest = candidates[0];
  for (let index = 1; index < candidates.length; index++) {
    const candidate = candidates[index];
    if (candidate.startedAtMs < oldest.startedAtMs) {
      oldest = candidate;
    }
  }
  return {window: oldest, reason: wouldExceedSessionLimit ? 'session_limit' : 'memory'};
}

/** Same as {@link pickHibernation}, returning only the window to park. */
export function pickHibernationCandidate(
  windows: readonly DesktopWindowRecord[],
  launchingToolchain: TerminalToolchainTarget,
  availMemoryBytes: number,
  policy: MemoryPolicy,
): DesktopWindowRecord | null {
  return pickHibernation(windows, launchingToolchain, availMemoryBytes, policy)?.window ?? null;
}

/** Short toast text telling the user which window was parked and why. */
export function hibernationNoticeText(
  title: string,
  reason: HibernationReason,
  maxConcurrentSessions: number,
): string {
  return reason === 'session_limit'
    ? `Parked idle ${title} to stay within ${maxConcurrentSessions === 1 ? '1 app' : `${maxConcurrentSessions} apps`} at once`
    : `Parked idle ${title} to free RAM`;
}

/** Returns an updated window record representing a parked ("App Nap") window ready for 1-tap resume. */
export function hibernateWindowRecord(
  window: DesktopWindowRecord,
  hibernatedAtMs: number = Date.now(),
): DesktopWindowRecord {
  const resumeCommand =
    window.toolchain === undefined
      ? window.command
      : buildResumeCommand(window.toolchain, window.cwd);
  return {
    ...window,
    state: 'hibernated',
    sessionId: undefined,
    turnState: 'idle',
    command: resumeCommand,
    hibernatedAtMs,
  };
}

/** Returns an updated window record after a parked window has been relaunched. */
export function resumeWindowRecord(
  window: DesktopWindowRecord,
  sessionId: string,
  startedAtMs: number = Date.now(),
): DesktopWindowRecord {
  return {
    ...window,
    state: 'active',
    sessionId,
    turnState: 'idle',
    startedAtMs,
    hibernatedAtMs: undefined,
  };
}

function formatMegabytes(bytes: number): number {
  return Math.max(1, Math.round(bytes / ONE_MIB));
}

/** Formats post-mortem OOM/SIGKILL telemetry into a concise, human-readable sentence. */
export function formatOomDiagnosticSummary(diag: OomExitDiagnostic): string {
  const name =
    diag.toolchain !== undefined
      ? toolchainInstallLabel(diag.toolchain)
      : diag.processName !== undefined && diag.processName.trim().length > 0
        ? diag.processName.trim()
        : 'This session';

  const hasPeak = Number.isFinite(diag.peakRssBytes) && diag.peakRssBytes > 0;
  const hasAvail =
    diag.availMemoryBytes !== undefined &&
    Number.isFinite(diag.availMemoryBytes) &&
    diag.availMemoryBytes > 0;

  if (hasPeak && hasAvail) {
    return `${name} peaked at ${formatMegabytes(diag.peakRssBytes)} MB with ${formatMegabytes(diag.availMemoryBytes!)} MB free when Android stopped it.`;
  }
  if (hasPeak) {
    return `${name} peaked at ${formatMegabytes(diag.peakRssBytes)} MB when Android stopped it.`;
  }
  if (hasAvail) {
    return `Android stopped ${name} with ${formatMegabytes(diag.availMemoryBytes!)} MB free.`;
  }
  return `Android stopped ${name} due to low memory.`;
}
