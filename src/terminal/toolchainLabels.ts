import type {TerminalToolchainTarget} from '../native/NativeTerminalRuntime';
import type {ActiveTerminalSession} from './session/sessionContract';

function toolchainName(target: TerminalToolchainTarget, shellLabel: string): string {
  if (target === 'claude') return 'Claude Code';
  if (target === 'codex') return 'Codex';
  if (target === 'opencode') return 'OpenCode';
  if (target === 'github') return 'GitHub CLI';
  return shellLabel;
}

/** Label used while a toolchain is being installed or started. */
export function toolchainInstallLabel(target: TerminalToolchainTarget): string {
  return toolchainName(target, 'Linux shell');
}

/** Title shown for a running session in recents and the session-limit list. */
export function sessionTitle(session: ActiveTerminalSession): string {
  return toolchainName(session.toolchain, 'Bare terminal');
}

export type WindowLabelEntry = Readonly<{
  id: string;
  title: string;
  sessionId?: string;
  startedAtMs?: number;
  openedAtMs?: number;
}>;

/** Same-named windows get numbered in their original launch order. */
export function distinctWindowLabels(windows: readonly WindowLabelEntry[]): ReadonlyMap<string, string> {
  const byTitle = new Map<string, WindowLabelEntry[]>();
  for (const win of windows) byTitle.set(win.title, [...(byTitle.get(win.title) ?? []), win]);
  const labels = new Map<string, string>();
  for (const [title, group] of byTitle) {
    const ordered = [...group].sort((left, right) =>
      (left.openedAtMs ?? left.startedAtMs ?? 0) - (right.openedAtMs ?? right.startedAtMs ?? 0) ||
      (left.sessionId ?? left.id).localeCompare(right.sessionId ?? right.id),
    );
    ordered.forEach((win, index) => labels.set(win.id, index === 0 ? title : `${title} ${index + 1}`));
  }
  return labels;
}

/** Coarse running time for a session, e.g. "just started", "5 min", "2 hr 3 min". */
export function formatSessionAge(startedAtMs: number): string {
  const minutes = Math.max(0, Math.floor((Date.now() - startedAtMs) / 60_000));
  if (minutes < 1) return 'just started';
  if (minutes === 1) return '1 min';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return remaining === 0 ? `${hours} hr` : `${hours} hr ${remaining} min`;
}
