import {NativeModules} from 'react-native';
import type {TerminalToolchainTarget} from '../native/NativeTerminalRuntime';
import {DEFAULT_THEME_ID, isThemeId, type ThemeId} from '../terminal/palette';

/** 'custom' is a photo the user picked from their gallery; see pickWallpaper. */
export const WALLPAPER_MODES = ['theme', 'solid', 'custom'] as const;
export type WallpaperMode = (typeof WALLPAPER_MODES)[number];

/** The imported photo: the full wallpaper and the small pre-blurred lock-screen copy. */
export type CustomWallpaper = Readonly<{uri: string; blurUri: string}>;

export type DesktopPreferences = Readonly<{
  themeId: ThemeId;
  wallpaperMode: WallpaperMode;
  /** Set by the native store once a photo has been imported; never written from JS. */
  customWallpaper?: CustomWallpaper;
}>;

export type DesktopPreferencesPatch = Partial<Omit<DesktopPreferences, 'customWallpaper'>>;

export const DEFAULT_DESKTOP_PREFERENCES: DesktopPreferences = {
  themeId: DEFAULT_THEME_ID,
  wallpaperMode: 'theme',
};

export const LOW_MEMORY_MODES = ['auto', 'on', 'off'] as const;
export type LowMemoryMode = (typeof LOW_MEMORY_MODES)[number];

export const MEMORY_TIERS = ['ultra_low', 'mid_low', 'high'] as const;
export type MemoryTier = (typeof MEMORY_TIERS)[number];

export type MemoryPolicy = Readonly<{
  lowMemoryMode: LowMemoryMode;
  effectiveTier: MemoryTier;
  isLowMemoryActive: boolean;
  autoHibernateIdle: boolean;
  maxConcurrentSessions: number;
  totalMemoryBytes: number;
  availMemoryBytes: number;
  scrollbackMaxBytes: number;
}>;

export type MemoryPolicyPatch = Readonly<{
  lowMemoryMode?: LowMemoryMode;
  autoHibernateIdle?: boolean;
  maxConcurrentSessions?: number;
}>;

export type OomExitDiagnostic = Readonly<{
  sessionId?: string;
  toolchain?: TerminalToolchainTarget;
  processName?: string;
  exitCode?: number;
  signal?: string;
  peakRssBytes: number;
  rssAnonBytes?: number;
  availMemoryBytes?: number;
  likelyOom: boolean;
  exitReason?: string;
  recordedAtMs: number;
}>;

export type NativeDesktopDeviceModule = Readonly<{
  getDesktopPreferences?: () => Promise<unknown>;
  pickWallpaper?: () => Promise<unknown>;
  setDesktopPreferences?: (request: DesktopPreferencesPatch) => Promise<unknown>;
  saveDesktopPreferences?: (request: DesktopPreferencesPatch) => Promise<unknown>;
  getMemoryPolicy?: () => Promise<unknown>;
  setMemoryPolicy?: (request: MemoryPolicyPatch) => Promise<unknown>;
  saveMemoryPolicy?: (request: MemoryPolicyPatch) => Promise<unknown>;
  getLastOomDiagnostic?: (sessionId: string | null) => Promise<unknown>;
  readLastOomDiagnostic?: (sessionId: string | null) => Promise<unknown>;
}>;

const ONE_MIB = 1024 * 1024;
const ONE_GIB = 1024 * ONE_MIB;
const THREE_GIB = 3 * ONE_GIB;
const FOUR_GIB = 4 * ONE_GIB;
const SIX_GIB = 6 * ONE_GIB;
const MIN_CONCURRENT_SESSIONS = 1;
const DEFAULT_CONCURRENT_SESSIONS = 2;
const MAX_CONCURRENT_SESSIONS = 4;
const MAX_SESSION_ID_LENGTH = 128;

const TOOLCHAIN_TARGETS: readonly TerminalToolchainTarget[] = [
  'shell',
  'github',
  'claude',
  'codex',
  'opencode',
];

export const DEFAULT_MEMORY_POLICY: MemoryPolicy = {
  lowMemoryMode: 'auto',
  effectiveTier: 'mid_low',
  isLowMemoryActive: true,
  autoHibernateIdle: true,
  maxConcurrentSessions: DEFAULT_CONCURRENT_SESSIONS,
  totalMemoryBytes: 0,
  availMemoryBytes: 0,
  scrollbackMaxBytes: 6 * ONE_MIB,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isBoundedSessionLimit(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= MIN_CONCURRENT_SESSIONS &&
    value <= MAX_CONCURRENT_SESSIONS
  );
}

export function isWallpaperMode(value: unknown): value is WallpaperMode {
  return typeof value === 'string' && (WALLPAPER_MODES as readonly string[]).includes(value);
}

export function isLowMemoryMode(value: unknown): value is LowMemoryMode {
  return typeof value === 'string' && (LOW_MEMORY_MODES as readonly string[]).includes(value);
}

export function isMemoryTier(value: unknown): value is MemoryTier {
  return typeof value === 'string' && (MEMORY_TIERS as readonly string[]).includes(value);
}

function isToolchainTarget(value: unknown): value is TerminalToolchainTarget {
  return typeof value === 'string' && (TOOLCHAIN_TARGETS as readonly string[]).includes(value);
}

function normalizeLowMemoryMode(value: unknown): LowMemoryMode | undefined {
  if (typeof value !== 'string') return undefined;
  const lowered = value.trim().toLowerCase();
  return isLowMemoryMode(lowered) ? lowered : undefined;
}

function normalizeMemoryTier(value: unknown): MemoryTier | undefined {
  if (typeof value !== 'string') return undefined;
  const lowered = value.trim().toLowerCase();
  return isMemoryTier(lowered) ? lowered : undefined;
}

function deriveEffectiveTier(mode: LowMemoryMode, totalMemoryBytes: number): MemoryTier {
  if (mode === 'off') return 'high';
  if (mode === 'on') {
    return totalMemoryBytes > 0 && totalMemoryBytes <= FOUR_GIB ? 'ultra_low' : 'mid_low';
  }
  if (totalMemoryBytes <= 0) return 'mid_low';
  if (totalMemoryBytes <= THREE_GIB) return 'ultra_low';
  if (totalMemoryBytes <= SIX_GIB) return 'mid_low';
  return 'high';
}

function defaultScrollbackBytesForTier(tier: MemoryTier): number {
  if (tier === 'ultra_low') return 4 * ONE_MIB;
  if (tier === 'mid_low') return 6 * ONE_MIB;
  return 10 * ONE_MIB;
}

function defaultMaxSessionsForTier(tier: MemoryTier): number {
  return tier === 'ultra_low' ? MIN_CONCURRENT_SESSIONS : DEFAULT_CONCURRENT_SESSIONS;
}

export function sanitizeDesktopPreferencesPatch(
  partial: DesktopPreferencesPatch | null | undefined,
): DesktopPreferencesPatch {
  if (!isRecord(partial)) return {};
  const sanitized: {
    themeId?: ThemeId;
    wallpaperMode?: WallpaperMode;
  } = {};
  if (isThemeId(partial.themeId)) sanitized.themeId = partial.themeId;
  if (isWallpaperMode(partial.wallpaperMode)) sanitized.wallpaperMode = partial.wallpaperMode;
  return sanitized;
}

function isAppFileUri(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('file:///') && value.length <= 1024;
}

export function parseDesktopPreferences(
  value: unknown,
  fallback: DesktopPreferences = DEFAULT_DESKTOP_PREFERENCES,
): DesktopPreferences {
  if (!isRecord(value)) return fallback;
  const customWallpaper = isAppFileUri(value.customWallpaperUri) && isAppFileUri(value.customWallpaperBlurUri)
    ? {uri: value.customWallpaperUri, blurUri: value.customWallpaperBlurUri}
    : undefined;
  const wallpaperMode = isWallpaperMode(value.wallpaperMode) ? value.wallpaperMode : fallback.wallpaperMode;
  return {
    themeId: isThemeId(value.themeId) ? value.themeId : fallback.themeId,
    // A photo mode with no photo behind it shows the theme artwork.
    wallpaperMode: wallpaperMode === 'custom' && customWallpaper === undefined ? 'theme' : wallpaperMode,
    ...(customWallpaper === undefined ? {} : {customWallpaper}),
  };
}

export type PickWallpaperResult =
  | Readonly<{kind: 'picked' | 'cancelled'; preferences: DesktopPreferences}>
  | Readonly<{kind: 'error'; code: string}>;

/** Opens the system photo picker; on a pick the native store saves the photo and switches to it. */
export async function pickWallpaper(module?: NativeDesktopDeviceModule | null): Promise<PickWallpaperResult> {
  const native = nativeDesktopDeviceModule(module);
  if (native === null || typeof native.pickWallpaper !== 'function') return {kind: 'error', code: 'wallpaper_unavailable'};
  try {
    const raw = await native.pickWallpaper();
    if (!isRecord(raw)) return {kind: 'error', code: 'wallpaper_unavailable'};
    return {kind: raw.status === 'picked' ? 'picked' : 'cancelled', preferences: parseDesktopPreferences(raw)};
  } catch (error) {
    const code = isRecord(error) && typeof error.code === 'string' ? error.code : 'wallpaper_unreadable';
    return {kind: 'error', code};
  }
}

export function sanitizeMemoryPolicyPatch(
  partial: MemoryPolicyPatch | null | undefined,
): MemoryPolicyPatch {
  if (!isRecord(partial)) return {};
  const sanitized: {
    lowMemoryMode?: LowMemoryMode;
    autoHibernateIdle?: boolean;
    maxConcurrentSessions?: number;
  } = {};
  const mode = normalizeLowMemoryMode(partial.lowMemoryMode);
  if (mode !== undefined) sanitized.lowMemoryMode = mode;
  if (typeof partial.autoHibernateIdle === 'boolean') {
    sanitized.autoHibernateIdle = partial.autoHibernateIdle;
  }
  if (isBoundedSessionLimit(partial.maxConcurrentSessions)) {
    sanitized.maxConcurrentSessions = partial.maxConcurrentSessions;
  }
  return sanitized;
}

export function parseMemoryPolicy(
  value: unknown,
  fallback: MemoryPolicy = DEFAULT_MEMORY_POLICY,
): MemoryPolicy {
  if (!isRecord(value)) return fallback;
  const lowMemoryMode = normalizeLowMemoryMode(value.lowMemoryMode) ?? fallback.lowMemoryMode;
  const totalMemoryBytes = isNonNegativeNumber(value.totalMemoryBytes)
    ? Math.trunc(value.totalMemoryBytes)
    : fallback.totalMemoryBytes;
  const rawAvail = value.availMemoryBytes ?? value.availableMemoryBytes;
  const availMemoryBytes = isNonNegativeNumber(rawAvail)
    ? Math.trunc(rawAvail)
    : fallback.availMemoryBytes;
  const effectiveTier =
    normalizeMemoryTier(value.effectiveTier) ??
    normalizeMemoryTier(value.tier) ??
    deriveEffectiveTier(lowMemoryMode, totalMemoryBytes);
  const isLowMemoryActive =
    typeof value.isLowMemoryActive === 'boolean'
      ? value.isLowMemoryActive
      : effectiveTier !== 'high';
  const autoHibernateIdle =
    typeof value.autoHibernateIdle === 'boolean'
      ? value.autoHibernateIdle
      : fallback.autoHibernateIdle;
  const rawMaxSessions = value.maxConcurrentSessions ?? value.defaultMaxConcurrentSessions;
  const maxConcurrentSessions = isBoundedSessionLimit(rawMaxSessions)
    ? rawMaxSessions
    : defaultMaxSessionsForTier(effectiveTier);
  const scrollbackMaxBytes =
    isNonNegativeNumber(value.scrollbackMaxBytes) && value.scrollbackMaxBytes > 0
      ? Math.trunc(value.scrollbackMaxBytes)
      : defaultScrollbackBytesForTier(effectiveTier);

  return {
    lowMemoryMode,
    effectiveTier,
    isLowMemoryActive,
    autoHibernateIdle,
    maxConcurrentSessions,
    totalMemoryBytes,
    availMemoryBytes,
    scrollbackMaxBytes,
  };
}

/**
 * Free memory just before the kill, estimated as what was free afterwards minus
 * what the killed process had held. Below this, SIGKILL reads as a low-memory kill.
 */
export const LOW_MEMORY_HEADROOM_BYTES = 384 * ONE_MIB;

/**
 * A SIGKILL alone is not OOM evidence (`kill -9` gives the same exit 137), so
 * only call it a low-memory exit when the post-mortem reading shows pressure.
 */
function memoryWasTight(peakRssBytes: number, availMemoryBytes: number | undefined): boolean {
  if (availMemoryBytes === undefined) return false;
  return availMemoryBytes - peakRssBytes < LOW_MEMORY_HEADROOM_BYTES;
}

export function parseOomExitDiagnostic(value: unknown): OomExitDiagnostic | null {
  if (!isRecord(value)) return null;
  if (value.status === 'none' || value.status === 'error') return null;

  const rawPeak = value.peakRssBytes ?? value.vmHwmBytes;
  const rawAvail = value.availMemoryBytes ?? value.memAvailableBytes ?? value.freeMemoryBytes;
  const rawAnon = value.rssAnonBytes;
  const rawRecordedAt = value.recordedAtMs ?? value.timestampMs ?? value.capturedAtMs;
  const rawProcessName =
    typeof value.processName === 'string' && value.processName.trim().length > 0
      ? value.processName.trim()
      : typeof value.comm === 'string' && value.comm.trim().length > 0
        ? value.comm.trim()
        : undefined;

  const peakRssBytes = isNonNegativeNumber(rawPeak) ? Math.trunc(rawPeak) : 0;
  const availMemoryBytes = isNonNegativeNumber(rawAvail) ? Math.trunc(rawAvail) : undefined;
  const rssAnonBytes = isNonNegativeNumber(rawAnon) ? Math.trunc(rawAnon) : undefined;
  const exitCode =
    typeof value.exitCode === 'number' && Number.isSafeInteger(value.exitCode)
      ? value.exitCode
      : undefined;
  const signal =
    typeof value.signal === 'string' && value.signal.trim().length > 0
      ? value.signal.trim().toLowerCase()
      : undefined;
  const rawReason = value.exitReason ?? value.reason;
  const exitReason =
    typeof rawReason === 'string' && rawReason.trim().length > 0
      ? rawReason.trim()
      : undefined;
  const sessionId =
    typeof value.sessionId === 'string' && value.sessionId.trim().length > 0
      ? value.sessionId.trim()
      : undefined;
  const toolchain = isToolchainTarget(value.toolchain) ? value.toolchain : undefined;
  const recordedAtMs = isNonNegativeNumber(rawRecordedAt) ? Math.trunc(rawRecordedAt) : 0;

  const hasTelemetry =
    peakRssBytes > 0 ||
    availMemoryBytes !== undefined ||
    exitCode !== undefined ||
    signal !== undefined ||
    exitReason !== undefined ||
    typeof value.likelyOom === 'boolean';
  if (!hasTelemetry) return null;

  const likelyOom =
    typeof value.likelyOom === 'boolean'
      ? value.likelyOom
      : (exitReason !== undefined && /oom|low_memory|lmk/i.test(exitReason)) ||
        ((exitCode === 137 || signal === 'sigkill') &&
          memoryWasTight(peakRssBytes, availMemoryBytes));

  return {
    ...(sessionId === undefined ? {} : {sessionId}),
    ...(toolchain === undefined ? {} : {toolchain}),
    ...(rawProcessName === undefined ? {} : {processName: rawProcessName}),
    ...(exitCode === undefined ? {} : {exitCode}),
    ...(signal === undefined ? {} : {signal}),
    peakRssBytes,
    ...(rssAnonBytes === undefined ? {} : {rssAnonBytes}),
    ...(availMemoryBytes === undefined ? {} : {availMemoryBytes}),
    likelyOom,
    ...(exitReason === undefined ? {} : {exitReason}),
    recordedAtMs,
  };
}

function nativeDesktopDeviceModule(
  override?: NativeDesktopDeviceModule | null,
): NativeDesktopDeviceModule | null {
  if (override !== undefined) return override;
  const module = NativeModules.HorusDevice as NativeDesktopDeviceModule | undefined;
  return module === undefined ? null : module;
}

/** Reads UI-only desktop appearance preferences, falling back safely to defaults. */
export async function readDesktopPreferences(
  module?: NativeDesktopDeviceModule | null,
): Promise<DesktopPreferences> {
  const native = nativeDesktopDeviceModule(module);
  if (native === null || typeof native.getDesktopPreferences !== 'function') {
    return DEFAULT_DESKTOP_PREFERENCES;
  }
  try {
    return parseDesktopPreferences(await native.getDesktopPreferences());
  } catch {
    return DEFAULT_DESKTOP_PREFERENCES;
  }
}

/** Validates and persists partial desktop appearance preferences. */
export async function writeDesktopPreferences(
  partial: DesktopPreferencesPatch,
  module?: NativeDesktopDeviceModule | null,
): Promise<DesktopPreferences> {
  const sanitized = sanitizeDesktopPreferencesPatch(partial);
  const fallback: DesktopPreferences = {
    ...DEFAULT_DESKTOP_PREFERENCES,
    ...sanitized,
  };
  if (Object.keys(sanitized).length === 0) {
    return readDesktopPreferences(module);
  }
  const native = nativeDesktopDeviceModule(module);
  const writer = native?.setDesktopPreferences ?? native?.saveDesktopPreferences;
  if (typeof writer !== 'function') {
    return fallback;
  }
  try {
    const response = await writer.call(native, sanitized);
    return parseDesktopPreferences(response, fallback);
  } catch {
    return fallback;
  }
}

export type MemoryPolicyResult =
  | Readonly<{kind: 'success'; policy: MemoryPolicy}>
  | Readonly<{kind: 'error'}>;

/** Reads the adaptive memory policy and surfaces load errors instead of silently falling back. */
export async function readMemoryPolicyResult(
  module?: NativeDesktopDeviceModule | null,
): Promise<MemoryPolicyResult> {
  const native = nativeDesktopDeviceModule(module);
  if (native === null || typeof native.getMemoryPolicy !== 'function') {
    return {kind: 'error'};
  }
  try {
    const raw = await native.getMemoryPolicy();
    if (!isRecord(raw)) return {kind: 'error'};
    return {kind: 'success', policy: parseMemoryPolicy(raw)};
  } catch {
    return {kind: 'error'};
  }
}

/** Saves an adaptive memory policy patch and surfaces write errors instead of faking success. */
export async function writeMemoryPolicyResult(
  partial: MemoryPolicyPatch,
  module?: NativeDesktopDeviceModule | null,
): Promise<MemoryPolicyResult> {
  const sanitized = sanitizeMemoryPolicyPatch(partial);
  if (Object.keys(sanitized).length === 0) {
    return readMemoryPolicyResult(module);
  }
  const native = nativeDesktopDeviceModule(module);
  const writer = native?.setMemoryPolicy ?? native?.saveMemoryPolicy;
  if (typeof writer !== 'function') {
    return {kind: 'error'};
  }
  try {
    const raw = await writer.call(native, sanitized);
    if (!isRecord(raw)) return {kind: 'error'};
    return {kind: 'success', policy: parseMemoryPolicy(raw)};
  } catch {
    return {kind: 'error'};
  }
}

/** Reads the cross-process adaptive memory policy snapshot, falling back safely to defaults. */
export async function readMemoryPolicy(
  module?: NativeDesktopDeviceModule | null,
): Promise<MemoryPolicy> {
  const native = nativeDesktopDeviceModule(module);
  if (native === null || typeof native.getMemoryPolicy !== 'function') {
    return DEFAULT_MEMORY_POLICY;
  }
  try {
    return parseMemoryPolicy(await native.getMemoryPolicy());
  } catch {
    return DEFAULT_MEMORY_POLICY;
  }
}

/** Validates and persists partial adaptive memory policy updates. */
export async function writeMemoryPolicy(
  partial: MemoryPolicyPatch,
  module?: NativeDesktopDeviceModule | null,
): Promise<MemoryPolicy> {
  const sanitized = sanitizeMemoryPolicyPatch(partial);
  if (Object.keys(sanitized).length === 0) {
    return readMemoryPolicy(module);
  }
  const derivedFallback = parseMemoryPolicy(sanitized, DEFAULT_MEMORY_POLICY);
  const native = nativeDesktopDeviceModule(module);
  const writer = native?.setMemoryPolicy ?? native?.saveMemoryPolicy;
  if (typeof writer !== 'function') {
    return derivedFallback;
  }
  try {
    const response = await writer.call(native, sanitized);
    return parseMemoryPolicy(response, derivedFallback);
  } catch {
    return derivedFallback;
  }
}

/** Reads the most recent native OOM/SIGKILL telemetry record, optionally scoped to one session. */
export async function readLastOomDiagnostic(
  sessionId?: string,
  module?: NativeDesktopDeviceModule | null,
): Promise<OomExitDiagnostic | null> {
  const native = nativeDesktopDeviceModule(module);
  const reader = native?.getLastOomDiagnostic ?? native?.readLastOomDiagnostic;
  if (typeof reader !== 'function') {
    return null;
  }
  const normalizedSessionId =
    typeof sessionId === 'string' && sessionId.trim().length > 0 && sessionId.trim().length <= MAX_SESSION_ID_LENGTH
      ? sessionId.trim()
      : null;
  try {
    return parseOomExitDiagnostic(await reader.call(native, normalizedSessionId));
  } catch {
    return null;
  }
}

/** The first-minimize coachmark ("your session is still running") shows at most this often per user. */
export const MINIMIZE_COACHMARK_MAX_SHOWS = 2;

export type NativeCoachmarkModule = Readonly<{
  getMinimizeCoachmarkCount?: (userKey: string) => Promise<unknown>;
  recordMinimizeCoachmarkShown?: (userKey: string) => Promise<unknown>;
}>;

// Fallback when the native store is missing (tests, old builds): counts last
// for the process so the hint still stops after MINIMIZE_COACHMARK_MAX_SHOWS.
const memoryCoachmarkCounts = new Map<string, number>();

/** Stable per-Horus-user key: each Linux account is one distro + username. */
export function coachmarkUserKey(user: Readonly<{distro: string; username: string}>): string {
  return `${user.distro}:${user.username}`.replace(/[^A-Za-z0-9._@:-]/g, '_').slice(0, 96);
}

function nativeCoachmarkModule(
  override?: NativeCoachmarkModule | null,
): NativeCoachmarkModule | null {
  if (override !== undefined) return override;
  const module = NativeModules.HorusDevice as NativeCoachmarkModule | undefined;
  return module === undefined ? null : module;
}

function parseCoachmarkCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

/** Reads how many times this user has seen the minimize coachmark. */
export async function readMinimizeCoachmarkCount(
  userKey: string,
  module?: NativeCoachmarkModule | null,
): Promise<number> {
  const native = nativeCoachmarkModule(module);
  const fallback = memoryCoachmarkCounts.get(userKey) ?? 0;
  if (native === null || typeof native.getMinimizeCoachmarkCount !== 'function') {
    return fallback;
  }
  try {
    return parseCoachmarkCount(await native.getMinimizeCoachmarkCount(userKey)) ?? fallback;
  } catch {
    return fallback;
  }
}

/** Records one more showing of the minimize coachmark and returns the new count. */
export async function recordMinimizeCoachmarkShown(
  userKey: string,
  module?: NativeCoachmarkModule | null,
): Promise<number> {
  const next = (memoryCoachmarkCounts.get(userKey) ?? 0) + 1;
  memoryCoachmarkCounts.set(userKey, next);
  const native = nativeCoachmarkModule(module);
  if (native === null || typeof native.recordMinimizeCoachmarkShown !== 'function') {
    return next;
  }
  try {
    return parseCoachmarkCount(await native.recordMinimizeCoachmarkShown(userKey)) ?? next;
  } catch {
    return next;
  }
}

/** Test-only: forget in-memory coachmark counts. */
export function resetMinimizeCoachmarkMemoryForTests(): void {
  memoryCoachmarkCounts.clear();
}
