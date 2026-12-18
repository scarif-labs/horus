import {NativeModules} from 'react-native';
import {githubRepositoryFromFullName} from './githubRepositories';
import type {ProjectSummary} from './projectTypes';

/**
 * The last GitHub repository list per login, kept so the project picker can
 * show it at once and refresh in the background. Only `owner/name` lines are
 * stored; tokens stay with gh. One login's list at a time.
 */
export type CachedGithubRepositories = Readonly<{
  username: string;
  fetchedAtMs: number;
  repositories: readonly ProjectSummary[];
}>;

type NativeGithubRepositoryCacheModule = Readonly<{
  getGithubRepositoryCache: (username: string) => Promise<unknown>;
  saveGithubRepositoryCache: (request: {username: string; fetchedAtMs: number; repositories: string}) => Promise<unknown>;
}>;

/** A list fetched this recently is not re-fetched just because the picker opened again. */
export const GITHUB_REPOSITORY_LIST_FRESH_MS = 2 * 60_000;

const GITHUB_USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
// Matches the native cap (MAX_GITHUB_REPOSITORY_CACHE_CHARS).
const MAX_SERIALIZED_CHARS = 256 * 1024;

function nativeCacheModule(): NativeGithubRepositoryCacheModule | null {
  const module = NativeModules.HorusDevice as Partial<NativeGithubRepositoryCacheModule> | undefined;
  if (typeof module?.getGithubRepositoryCache !== 'function' || typeof module.saveGithubRepositoryCache !== 'function') return null;
  return module as NativeGithubRepositoryCacheModule;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One `owner/name` per line, in display order. */
export function serializeGithubRepositoryCache(repositories: readonly ProjectSummary[]): string {
  return repositories.map(repository => repository.path).join('\n');
}

/** Rebuilds a stored list, rejecting it whole if any line is not a safe repository. */
export function parseGithubRepositoryCache(username: string, value: unknown): CachedGithubRepositories | undefined {
  if (!isRecord(value) || value.username !== username || typeof value.repositories !== 'string') return undefined;
  const fetchedAtMs = value.fetchedAtMs;
  if (typeof fetchedAtMs !== 'number' || !Number.isFinite(fetchedAtMs) || fetchedAtMs <= 0) return undefined;
  if (value.repositories.length > MAX_SERIALIZED_CHARS) return undefined;
  const repositories: ProjectSummary[] = [];
  const seen = new Set<string>();
  for (const line of value.repositories.length === 0 ? [] : value.repositories.split('\n')) {
    const repository = githubRepositoryFromFullName(line);
    if (repository === undefined) return undefined;
    if (seen.has(repository.path)) continue;
    seen.add(repository.path);
    repositories.push(repository);
  }
  return {username, fetchedAtMs, repositories};
}

/** Whether the picker should query GitHub again on open, given the last fetch time. */
export function isGithubRepositoryListStale(fetchedAtMs: number | undefined, nowMs: number): boolean {
  return fetchedAtMs === undefined || nowMs - fetchedAtMs < 0 || nowMs - fetchedAtMs >= GITHUB_REPOSITORY_LIST_FRESH_MS;
}

export async function readGithubRepositoryCache(username: string): Promise<CachedGithubRepositories | undefined> {
  if (!GITHUB_USERNAME_PATTERN.test(username)) return undefined;
  const module = nativeCacheModule();
  if (module === null) return undefined;
  try {
    return parseGithubRepositoryCache(username, await module.getGithubRepositoryCache(username));
  } catch {
    return undefined;
  }
}

export async function saveGithubRepositoryCache(
  username: string,
  repositories: readonly ProjectSummary[],
  fetchedAtMs: number,
): Promise<boolean> {
  if (!GITHUB_USERNAME_PATTERN.test(username) || !Number.isFinite(fetchedAtMs) || fetchedAtMs <= 0) return false;
  const serialized = serializeGithubRepositoryCache(repositories);
  if (serialized.length > MAX_SERIALIZED_CHARS) return false;
  const module = nativeCacheModule();
  if (module === null) return false;
  try {
    const response = await module.saveGithubRepositoryCache({username, fetchedAtMs, repositories: serialized});
    return isRecord(response) && response.status === 'success';
  } catch {
    return false;
  }
}
