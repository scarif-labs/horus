import type {DeviceSnapshot} from '../device/deviceSnapshot';
import type {TerminalToolchainTarget} from '../native/NativeTerminalRuntime';
import type {LinuxDistro, ProfileUser} from '../profile/profileStore';
import type {GithubAccount} from '../projects/githubRepositories';

export type DesktopWindowKind =
  | 'terminal'
  | 'projects'
  | 'files'
  | 'settings'
  | 'user'
  | 'add-user'
  | 'github-account';

export type DesktopWindowIcon =
  | 'claude'
  | 'codex'
  | 'opencode'
  | 'shell'
  | 'files'
  | 'settings'
  | 'projects'
  | 'account'
  | 'github';

export type DesktopWindowState = 'active' | 'minimized' | 'hibernated';

export type DesktopWindowEntry = Readonly<{
  id: string;
  kind: DesktopWindowKind;
  title: string;
  subtitle?: string;
  icon: DesktopWindowIcon;
  toolchain?: TerminalToolchainTarget;
  sessionId?: string;
  cwd?: string;
  state: DesktopWindowState;
  startedAtMs?: number;
  /** When the window was last brought to the front; drives dock "reopen latest". */
  lastActiveAtMs?: number;
}>;

export type DesktopLaunchAction =
  | 'claude'
  | 'codex'
  | 'opencode'
  | 'shell'
  | 'files'
  | 'settings';

export type DesktopAccountIntro = Readonly<{
  onOpen: () => void;
  onDismiss: () => void;
  addableDistro?: LinuxDistro;
}>;

export type DesktopSshStatus = 'listening' | 'on' | 'starting' | 'off';

/** Props for MacDesktopView. */
export type DesktopViewProps = Readonly<{
  user?: ProfileUser;
  githubAccount?: GithubAccount;
  snapshot: DeviceSnapshot | null;
  sshStatus?: DesktopSshStatus;
  windows: readonly DesktopWindowEntry[];
  activeWindowId?: string;
  maxWindows?: number;
  now: Date;
  keyboardVisible: boolean;
  menuOpen: boolean;
  topInset: number;
  onToggleMenu: () => void;
  onLaunch: (action: DesktopLaunchAction) => void;
  onFocusWindow: (windowId: string) => void;
  onOpenGithub: () => void;
  /** Opens Settings on the memory page; falls back to plain Settings when absent. */
  onOpenMemorySettings?: () => void;
  /** Window whose strip chip the first-minimize coachmark points at, if showing. */
  coachmarkWindowId?: string;
  onDismissCoachmark?: () => void;
  /** Horus version, shown on the right of the top bar. */
  appVersion?: string;
}>;

const ONE_KIB = 1024;
const ONE_MIB = ONE_KIB * 1024;
const ONE_GIB = ONE_MIB * 1024;
const LOW_RAM_BYTES = 700 * ONE_MIB;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function formatClockParts(date: Date): Readonly<{hours: string; minutes: string}> {
  return {
    hours: String(date.getHours()).padStart(2, '0'),
    minutes: String(date.getMinutes()).padStart(2, '0'),
  };
}

export function formatClockTime(date: Date): string {
  const {hours, minutes} = formatClockParts(date);
  return `${hours}:${minutes}`;
}

export function formatClockDate(date: Date): string {
  const weekday = WEEKDAYS[date.getDay()] ?? 'Mon';
  const month = MONTHS[date.getMonth()] ?? 'Jan';
  return `${weekday}, ${month} ${date.getDate()}`;
}

export function formatUptime(uptimeSeconds?: number): string {
  if (typeof uptimeSeconds !== 'number' || !Number.isFinite(uptimeSeconds) || uptimeSeconds < 0) {
    return '--';
  }
  const totalMinutes = Math.floor(uptimeSeconds / 60);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export function formatKernelRelease(kernelVersion?: string): string {
  if (typeof kernelVersion !== 'string') return 'Linux';
  const trimmed = kernelVersion.trim();
  if (trimmed.length === 0) return 'Linux';
  const semverMatch = /^\d+\.\d+(?:\.\d+)?/.exec(trimmed);
  if (semverMatch !== null) return semverMatch[0];
  return trimmed.slice(0, 12);
}

export function formatCpuSummary(snapshot: DeviceSnapshot | null): string {
  if (snapshot === null) return '--';
  const hasCores = typeof snapshot.cpuCores === 'number' && snapshot.cpuCores > 0;
  const arch = typeof snapshot.cpuArch === 'string' && snapshot.cpuArch.trim().length > 0
    ? snapshot.cpuArch.trim()
    : undefined;
  if (hasCores && arch !== undefined) return `${snapshot.cpuCores}c · ${arch}`;
  if (hasCores) return `${snapshot.cpuCores} cores`;
  if (arch !== undefined) return arch;
  return '--';
}

export type NetworkSummary = Readonly<{
  label: string;
  online: boolean;
}>;

export function formatNetworkSummary(snapshot: DeviceSnapshot | null): NetworkSummary {
  if (snapshot === null) return {label: '--', online: false};
  if (snapshot.networkType === 'wifi') return {label: 'Wi-Fi', online: true};
  if (snapshot.networkType === 'ethernet') return {label: 'Eth', online: true};
  if (snapshot.networkType === 'cellular') return {label: 'Cell', online: true};
  if (snapshot.networkType === 'offline') {
    if (snapshot.online === true) return {label: 'Online', online: true};
    return {label: 'Offline', online: false};
  }
  if (snapshot.wifiConnected) return {label: 'Wi-Fi', online: true};
  if (snapshot.online === true) return {label: 'Online', online: true};
  return {label: 'Offline', online: false};
}

export type StorageUsageSummary = Readonly<{
  level: RamPressureLevel;
  usedRatio: number;
  usedBytes: number;
  freeBytes: number;
  totalBytes: number;
}>;

export function computeStorageUsage(snapshot: DeviceSnapshot | null): StorageUsageSummary {
  if (snapshot === null || snapshot.totalStorageBytes <= 0) {
    return {level: 'unknown', usedRatio: 0, usedBytes: 0, freeBytes: 0, totalBytes: 0};
  }
  const totalBytes = snapshot.totalStorageBytes;
  const freeBytes = Math.max(0, Math.min(snapshot.freeStorageBytes, totalBytes));
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  const usedRatio = Math.max(0, Math.min(1, usedBytes / totalBytes));
  const level: RamPressureLevel = usedRatio >= 0.92 ? 'low' : usedRatio >= 0.8 ? 'mid' : 'ok';
  return {level, usedRatio, usedBytes, freeBytes, totalBytes};
}

export type ThermalSummary = Readonly<{
  level: RamPressureLevel;
  label: string;
  status: string;
}>;

export function computeThermalSummary(tempC?: number): ThermalSummary {
  if (typeof tempC !== 'number' || !Number.isFinite(tempC)) {
    return {level: 'unknown', label: 'BAT', status: 'Power'};
  }
  const label = `${tempC.toFixed(1)}°C`;
  if (tempC >= 42) return {level: 'low', label, status: 'Hot'};
  if (tempC >= 36.5) return {level: 'mid', label, status: 'Warm'};
  return {level: 'ok', label, status: 'Cool'};
}

export function formatCompactBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '--';
  if (bytes >= ONE_GIB) return `${(bytes / ONE_GIB).toFixed(1)}G`;
  if (bytes >= ONE_MIB) return `${Math.round(bytes / ONE_MIB)}M`;
  return `${Math.round(bytes / ONE_KIB)}K`;
}

export type RamPressureLevel = 'ok' | 'mid' | 'low' | 'unknown';

export type RamPressureSummary = Readonly<{
  level: RamPressureLevel;
  label: string;
  usedRatio: number;
}>;

export function computeRamPressure(snapshot: DeviceSnapshot | null): RamPressureSummary {
  if (snapshot === null || snapshot.totalMemoryBytes <= 0) {
    return {level: 'unknown', label: '--', usedRatio: 0};
  }
  const free = Math.max(0, Math.min(snapshot.freeMemoryBytes, snapshot.totalMemoryBytes));
  const usedRatio = Math.max(0, Math.min(1, 1 - free / snapshot.totalMemoryBytes));
  if (free < LOW_RAM_BYTES || usedRatio >= 0.85) {
    return {level: 'low', label: 'TIGHT', usedRatio};
  }
  if (usedRatio >= 0.68) {
    return {level: 'mid', label: 'WARM', usedRatio};
  }
  return {level: 'ok', label: 'OK', usedRatio};
}

export function windowMatchesAction(
  entry: DesktopWindowEntry,
  action: DesktopLaunchAction,
): boolean {
  if (action === 'files') return entry.kind === 'files' || entry.icon === 'files';
  if (action === 'settings') return entry.kind === 'settings' || entry.icon === 'settings';
  return entry.icon === action || entry.toolchain === action;
}

export function actionWindowIndicator(
  windows: readonly DesktopWindowEntry[],
  action: DesktopLaunchAction,
): 'running' | 'hibernated' | 'none' {
  let hasHibernated = false;
  for (const win of windows) {
    if (!windowMatchesAction(win, action)) continue;
    if (win.state === 'active' || win.state === 'minimized') return 'running';
    if (win.state === 'hibernated') hasHibernated = true;
  }
  return hasHibernated ? 'hibernated' : 'none';
}

/**
 * Sessions counted against "Apps at once": running terminals. Files, Settings
 * and the project picker hold no session, and a napped app has stopped its own.
 */
export function runningSessionCount(windows: readonly DesktopWindowEntry[]): number {
  return windows.filter(win => win.kind === 'terminal' && win.state !== 'hibernated').length;
}

function windowRecency(entry: DesktopWindowEntry): number {
  return entry.lastActiveAtMs ?? entry.startedAtMs ?? 0;
}

/**
 * Open windows belonging to a dock action, most recently used first. The
 * active window always leads; ties keep the later-opened window first.
 */
export function windowsForAction(
  windows: readonly DesktopWindowEntry[],
  action: DesktopLaunchAction,
  activeWindowId?: string,
): readonly DesktopWindowEntry[] {
  const indexed = windows
    .map((entry, index) => ({entry, index}))
    .filter(({entry}) => windowMatchesAction(entry, action));
  indexed.sort((a, b) => {
    const aActive = a.entry.id === activeWindowId || a.entry.state === 'active';
    const bActive = b.entry.id === activeWindowId || b.entry.state === 'active';
    if (aActive !== bActive) return aActive ? -1 : 1;
    const byRecency = windowRecency(b.entry) - windowRecency(a.entry);
    return byRecency !== 0 ? byRecency : b.index - a.index;
  });
  return indexed.map(({entry}) => entry);
}

/** The window a plain dock tap should bring back, or undefined to start a new session. */
export function mostRecentWindowForAction(
  windows: readonly DesktopWindowEntry[],
  action: DesktopLaunchAction,
  activeWindowId?: string,
): DesktopWindowEntry | undefined {
  return windowsForAction(windows, action, activeWindowId)[0];
}

/**
 * Window labels that tell same-named windows apart: the first one opened
 * keeps its title, later ones get "Bare terminal 2", "Bare terminal 3".
 */
export function distinctWindowLabels(windows: readonly DesktopWindowEntry[]): ReadonlyMap<string, string> {
  const byTitle = new Map<string, DesktopWindowEntry[]>();
  for (const win of windows) byTitle.set(win.title, [...(byTitle.get(win.title) ?? []), win]);
  const labels = new Map<string, string>();
  for (const [title, group] of byTitle) {
    const ordered = [...group].sort((left, right) => (left.startedAtMs ?? 0) - (right.startedAtMs ?? 0));
    ordered.forEach((win, index) => labels.set(win.id, index === 0 ? title : `${title} ${index + 1}`));
  }
  return labels;
}

export function formatUserHost(user?: ProfileUser): string {
  if (user === undefined) return 'horus@linux';
  return `${user.username}@${user.distro}`;
}
