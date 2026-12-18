import {NativeModules} from 'react-native';
import {
  GITHUB_REPOSITORY_LIST_FRESH_MS,
  isGithubRepositoryListStale,
  parseGithubRepositoryCache,
  readGithubRepositoryCache,
  saveGithubRepositoryCache,
  serializeGithubRepositoryCache,
} from '../src/projects/githubRepositoryCache';

const nativeModules = NativeModules as unknown as {
  HorusDevice?: {
    getGithubRepositoryCache?: jest.Mock;
    saveGithubRepositoryCache?: jest.Mock;
  };
};

const repo = (fullName: string) => ({
  name: fullName.slice(fullName.indexOf('/') + 1),
  path: fullName,
  remote: `https://github.com/${fullName}.git`,
});

afterEach(() => {
  delete nativeModules.HorusDevice;
});

describe('GitHub repository cache', () => {
  test('stores one owner/name per line and reads the same list back', () => {
    const repositories = [repo('octocat/hello-world'), repo('scarif-labs/.github'), repo('octocat/-notes')];
    const serialized = serializeGithubRepositoryCache(repositories);
    expect(serialized).toBe('octocat/hello-world\nscarif-labs/.github\noctocat/-notes');
    expect(parseGithubRepositoryCache('octocat', {username: 'octocat', fetchedAtMs: 1_000, repositories: serialized})).toEqual({
      username: 'octocat',
      fetchedAtMs: 1_000,
      repositories,
    });
    expect(parseGithubRepositoryCache('octocat', {username: 'octocat', fetchedAtMs: 1_000, repositories: ''})).toEqual({
      username: 'octocat',
      fetchedAtMs: 1_000,
      repositories: [],
    });
  });

  test('rejects another login, a bad timestamp, or any unsafe line', () => {
    const valid = {username: 'octocat', fetchedAtMs: 1_000, repositories: 'octocat/hello-world'};
    expect(parseGithubRepositoryCache('hubot', valid)).toBeUndefined();
    expect(parseGithubRepositoryCache('octocat', {...valid, fetchedAtMs: 0})).toBeUndefined();
    expect(parseGithubRepositoryCache('octocat', {...valid, fetchedAtMs: Number.NaN})).toBeUndefined();
    expect(parseGithubRepositoryCache('octocat', {...valid, repositories: 'octocat/hello-world\noctocat/..'})).toBeUndefined();
    expect(parseGithubRepositoryCache('octocat', {...valid, repositories: 'octocat/hello-world\n'})).toBeUndefined();
    expect(parseGithubRepositoryCache('octocat', null)).toBeUndefined();
    expect(parseGithubRepositoryCache('octocat', {...valid, repositories: 'octocat/a\noctocat/a'})?.repositories).toEqual([repo('octocat/a')]);
  });

  test('refreshes on open unless the list was fetched moments ago', () => {
    const now = 10_000_000;
    expect(isGithubRepositoryListStale(undefined, now)).toBe(true);
    expect(isGithubRepositoryListStale(now - 1_000, now)).toBe(false);
    expect(isGithubRepositoryListStale(now - GITHUB_REPOSITORY_LIST_FRESH_MS, now)).toBe(true);
    // A clock that went backwards cannot keep an old list forever.
    expect(isGithubRepositoryListStale(now + 60_000, now)).toBe(true);
  });

  test('reads nothing and saves nothing without the native module', async () => {
    await expect(readGithubRepositoryCache('octocat')).resolves.toBeUndefined();
    await expect(saveGithubRepositoryCache('octocat', [repo('octocat/a')], 1_000)).resolves.toBe(false);
  });

  test('round-trips through the native module and tolerates its failures', async () => {
    let stored: unknown = null;
    const saveGithubRepositoryCacheNative = jest.fn(async (request: {username: string; fetchedAtMs: number; repositories: string}) => {
      stored = request;
      return {status: 'success'};
    });
    const getGithubRepositoryCache = jest.fn(async () => stored);
    nativeModules.HorusDevice = {getGithubRepositoryCache, saveGithubRepositoryCache: saveGithubRepositoryCacheNative};

    await expect(saveGithubRepositoryCache('octocat', [repo('octocat/a'), repo('acme/b')], 1_234)).resolves.toBe(true);
    expect(saveGithubRepositoryCacheNative).toHaveBeenCalledWith({username: 'octocat', fetchedAtMs: 1_234, repositories: 'octocat/a\nacme/b'});
    await expect(readGithubRepositoryCache('octocat')).resolves.toEqual({
      username: 'octocat',
      fetchedAtMs: 1_234,
      repositories: [repo('octocat/a'), repo('acme/b')],
    });
    expect(getGithubRepositoryCache).toHaveBeenCalledWith('octocat');

    await expect(saveGithubRepositoryCache('not a login', [], 1_234)).resolves.toBe(false);
    await expect(readGithubRepositoryCache('not a login')).resolves.toBeUndefined();
    getGithubRepositoryCache.mockRejectedValueOnce(new Error('boom'));
    await expect(readGithubRepositoryCache('octocat')).resolves.toBeUndefined();
    saveGithubRepositoryCacheNative.mockRejectedValueOnce(new Error('boom'));
    await expect(saveGithubRepositoryCache('octocat', [], 1_234)).resolves.toBe(false);
  });
});
