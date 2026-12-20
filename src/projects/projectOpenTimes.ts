import {NativeModules} from 'react-native';
import {workspaceProjectDirectory} from './projectCommands';

/** When each project folder was last opened, per harness (`claude`, `opencode`, ...). */
export type ProjectOpenTimes = Readonly<Record<string, Readonly<Record<string, number>>>>;

/** Stored per Linux user, since each has its own projects folder. */
type StoredProjectOpenTimes = Readonly<Record<string, ProjectOpenTimes>>;

type NativeProjectOpenTimesModule = Readonly<{
  getProjectOpenTimes: () => Promise<unknown>;
  saveProjectOpenTimes: (json: string) => Promise<unknown>;
}>;

/** Only the newest folders per harness are kept; the picker needs just the last one. */
export const MAX_PROJECTS_PER_HARNESS = 20;
const HARNESS_PATTERN = /^[a-z]{1,16}$/;
const USER_KEY_PATTERN = /^[a-z0-9_-]{1,32}$/;

function nativeModule(): NativeProjectOpenTimesModule | null {
  const module = NativeModules.HorusDevice as Partial<NativeProjectOpenTimesModule> | undefined;
  if (typeof module?.getProjectOpenTimes !== 'function' || typeof module.saveProjectOpenTimes !== 'function') return null;
  return module as NativeProjectOpenTimesModule;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Keeps valid folder names and times, newest first, up to [MAX_PROJECTS_PER_HARNESS] per harness. */
export function sanitizeProjectOpenTimes(value: unknown): ProjectOpenTimes {
  if (!isRecord(value)) return {};
  const result: Record<string, Record<string, number>> = {};
  for (const [harness, projects] of Object.entries(value)) {
    if (!HARNESS_PATTERN.test(harness) || !isRecord(projects)) continue;
    const entries = Object.entries(projects)
      .filter((entry): entry is [string, number] =>
        workspaceProjectDirectory(entry[0]) !== undefined &&
        typeof entry[1] === 'number' && Number.isSafeInteger(entry[1]) && entry[1] > 0)
      .sort((left, right) => right[1] - left[1])
      .slice(0, MAX_PROJECTS_PER_HARNESS);
    if (entries.length > 0) result[harness] = Object.fromEntries(entries);
  }
  return result;
}

function parseStored(raw: unknown): StoredProjectOpenTimes {
  if (typeof raw !== 'string') return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!isRecord(value)) return {};
  const result: Record<string, ProjectOpenTimes> = {};
  for (const [user, times] of Object.entries(value)) {
    if (USER_KEY_PATTERN.test(user)) result[user] = sanitizeProjectOpenTimes(times);
  }
  return result;
}

export async function readProjectOpenTimes(user: string): Promise<ProjectOpenTimes> {
  const native = nativeModule();
  if (native === null || !USER_KEY_PATTERN.test(user)) return {};
  try {
    return parseStored(await native.getProjectOpenTimes())[user] ?? {};
  } catch {
    return {};
  }
}

export async function saveProjectOpenTimes(user: string, times: ProjectOpenTimes): Promise<void> {
  const native = nativeModule();
  if (native === null || !USER_KEY_PATTERN.test(user)) return;
  try {
    const stored = parseStored(await native.getProjectOpenTimes());
    await native.saveProjectOpenTimes(JSON.stringify({...stored, [user]: sanitizeProjectOpenTimes(times)}));
  } catch {
    // Losing the picker's preselection is harmless; it falls back to the newest folder.
  }
}
