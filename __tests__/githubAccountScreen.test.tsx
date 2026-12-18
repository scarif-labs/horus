import React from 'react';
import {Linking} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {buildGithubProfileCommand, loadGithubProfile, parseGithubProfileOutput, type GithubProfileResult} from '../src/projects/githubProfile';
import type {TerminalSessionAttachment, TerminalSessionClient} from '../src/terminal/session/sessionClient';
import {contributionLevels, GithubAccountScreen, pushedAgo, resetGithubProfileCacheForTests} from '../src/ui/GithubAccountScreen';

const WEEKS = Array.from({length: 53}, (_, index) => [0, index % 3, 2, 0, index % 5, 0, 1]);
const LOADED: GithubProfileResult = {
  kind: 'success',
  profile: {login: 'octocat', name: 'The Octocat', bio: 'Builds things', followers: 95, following: 76, publicRepos: 73, totalContributions: 963, weeks: WEEKS},
  repositories: [
    {name: 'horus', fullName: 'octocat/horus', isPrivate: false, stars: 12, pushedAtMs: Date.now() - 2 * 86_400_000, language: 'TypeScript'},
    {name: 'rove', fullName: 'scarif-labs/rove', isPrivate: true, stars: 0, language: 'Kotlin'},
  ],
};

afterEach(() => {
  resetGithubProfileCacheForTests();
  jest.restoreAllMocks();
});

async function render(props: Partial<React.ComponentProps<typeof GithubAccountScreen>> = {}) {
  const onBack = jest.fn();
  const onLogout = jest.fn();
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(
      <GithubAccountScreen
        account={{username: 'octocat', avatarUrl: 'https://avatars.githubusercontent.com/u/1'}}
        loadProfile={async () => LOADED}
        onBack={onBack}
        onLogout={onLogout}
        {...props}
      />,
    );
  });
  const find = (testID: string) => renderer.root.findByProps({testID});
  const has = (testID: string) => renderer.root.findAllByProps({testID}).length > 0;
  const press = async (testID: string, event: unknown = {nativeEvent: {pageX: 100, pageY: 300}}) => {
    await ReactTestRenderer.act(async () => {
      renderer.root.findAll(node => node.props.testID === testID && typeof node.props.onPress === 'function')[0].props.onPress(event);
      await Promise.resolve();
    });
  };
  return {renderer, find, has, press, onBack, onLogout};
}

describe('github profile query', () => {
  test('parses the profile, the calendar and the repositories, and survives either half failing', () => {
    const output = [
      'noise',
      'HORUS_GITHUB_PROFILE_BEGIN',
      'merkle-groot\tVishnu Prakash\tCypherpunk\\tDeveloper\\nQuizzer\t95\t76\t73\t963\t1:3,2:2;0:0,1:1,2:0,3:2,4:7,5:0',
      'HORUS_GITHUB_PROFILE_END|0',
      'HORUS_GITHUB_RECENT_BEGIN',
      'rove\tscarif-labs/rove\t1\t0\t2026-12-17T10:01:17Z\tKotlin',
      'bad name\tx/bad name\t0\t0\t\t',
      'horus\tmerkle-groot/horus\t0\t12\t\t',
      'HORUS_GITHUB_RECENT_END|0',
    ].join('\r\n');
    const parsed = parseGithubProfileOutput(output);
    expect(parsed).toEqual({
      kind: 'success',
      profile: {
        login: 'merkle-groot', name: 'Vishnu Prakash', bio: 'Cypherpunk\tDeveloper\nQuizzer',
        followers: 95, following: 76, publicRepos: 73, totalContributions: 963,
        weeks: [[undefined, 3, 2, undefined, undefined, undefined, undefined], [0, 1, 0, 2, 7, 0, undefined]],
      },
      repositories: [
        {name: 'rove', fullName: 'scarif-labs/rove', isPrivate: true, stars: 0, pushedAtMs: Date.parse('2026-12-17T10:01:17Z'), language: 'Kotlin'},
        {name: 'horus', fullName: 'merkle-groot/horus', isPrivate: false, stars: 12},
      ],
    });
    // The profile half failing still shows the repositories, and the other way round.
    const reposOnly = output.replace('HORUS_GITHUB_PROFILE_END|0', 'HORUS_GITHUB_PROFILE_END|1');
    expect(parseGithubProfileOutput(reposOnly)).toMatchObject({kind: 'success', repositories: expect.any(Array)});
    expect(parseGithubProfileOutput(reposOnly)).not.toHaveProperty('profile');
    expect(parseGithubProfileOutput(reposOnly.replace('HORUS_GITHUB_RECENT_END|0', 'HORUS_GITHUB_RECENT_END|4'))).toEqual({kind: 'error', errorCode: 'command_failed'});
  });

  test('loads through a guest session with the phone\'s TextDecoder, which rejects streaming', async () => {
    // Hermes uses fast-text-encoding, whose decode() throws on {stream: true}.
    const RealDecoder = globalThis.TextDecoder;
    class PhoneDecoder extends RealDecoder {
      decode(input?: AllowSharedBufferSource, options?: TextDecodeOptions): string {
        if (options?.stream === true) throw new Error('Failed to execute "decode": the "stream" option is unsupported.');
        return super.decode(input);
      }
    }
    globalThis.TextDecoder = PhoneDecoder as typeof TextDecoder;
    const text = 'HORUS_GITHUB_PROFILE_BEGIN\r\noctocat\t\t\t1\t2\t3\t4\t0:1\r\nHORUS_GITHUB_PROFILE_END|0\r\nHORUS_GITHUB_RECENT_BEGIN\r\nhorus\toctocat/horus\t0\t5\t\tGo\r\nHORUS_GITHUB_RECENT_END|0\r\n';
    const bytes = new TextEncoder().encode(text);
    const client = {
      startSession: jest.fn(async () => ({kind: 'started', sessionId: 's1'})),
      attachAndSubscribe: jest.fn(async (_id: string, _session: string, attachment: TerminalSessionAttachment) => {
        // Split mid-stream, as the PTY delivers it.
        attachment.onOutput({sessionId: 's1', seq: 1, bytes: bytes.slice(0, 40)});
        attachment.onOutput({sessionId: 's1', seq: 2, bytes: bytes.slice(40)});
        attachment.onExit({exitCode: 0} as never);
        return {kind: 'subscribed'};
      }),
      stopSession: jest.fn(async () => ({kind: 'stopped'})),
      dispose: jest.fn(),
    } as unknown as TerminalSessionClient;
    try {
      await expect(loadGithubProfile(client)).resolves.toMatchObject({
        kind: 'success',
        profile: {login: 'octocat', followers: 1, totalContributions: 4},
        repositories: [{fullName: 'octocat/horus', stars: 5, language: 'Go'}],
      });
    } finally {
      globalThis.TextDecoder = RealDecoder;
    }
  });

  test('the command asks only for viewer fields over GraphQL and lists repositories over REST', () => {
    const command = buildGithubProfileCommand();
    expect(command).toContain('gh api graphql');
    expect(command).toContain('contributionCalendar');
    expect(command).toContain('user/repos?affiliation=owner,collaborator,organization_member&sort=pushed');
  });

  test('levels follow quartiles of non-zero days, and ages read naturally', () => {
    const level = contributionLevels([[0, 1, 2, 3, 4, 5, 6], [7, 8, undefined, undefined, undefined, undefined, undefined]]);
    // Non-zero days 1–8: quartile edges at 3, 5 and 7.
    expect([0, 3, 4, 6, 8].map(level)).toEqual([0, 1, 2, 3, 4]);
    const now = Date.parse('2026-12-18T12:00:00Z');
    expect(pushedAgo(now - 3600_000, now)).toBe('today');
    expect(pushedAgo(now - 86_400_000, now)).toBe('yesterday');
    expect(pushedAgo(now - 5 * 86_400_000, now)).toBe('5d ago');
    expect(pushedAgo(now - 30 * 86_400_000, now)).toBe('4w ago');
    expect(pushedAgo(now - 400 * 86_400_000, now)).toBe('1y ago');
  });
});

describe('GithubAccountScreen', () => {
  test('shows the profile, stats, contribution graph and recent repositories', async () => {
    const {renderer, find, has, press, onBack, onLogout} = await render({localProjectNames: ['horus']});
    expect(find('github-account-avatar').props.source).toEqual({uri: 'https://avatars.githubusercontent.com/u/1'});
    expect(find('github-account-name').props.children).toBe('The Octocat');
    expect(find('github-account-username').props.children).toEqual(['@', 'octocat']);
    expect(find('github-account-bio').props.children).toBe('Builds things');
    expect(find('github-account-contributions').props.children).toBe('963 contributions in the last year');
    expect(has('github-repo-octocat/horus')).toBe(true);
    expect(has('github-repo-on-phone-horus')).toBe(true);
    expect(has('github-repo-private-rove')).toBe(true);
    expect(has('github-repo-on-phone-rove')).toBe(false);

    await press('github-account-back');
    await press('github-account-logout');
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onLogout).toHaveBeenCalledTimes(1);
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });

  test('tapping a repository offers each harness and GitHub', async () => {
    const onOpenRepo = jest.fn();
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const {renderer, has, press} = await render({onOpenRepo});
    await press('github-repo-scarif-labs/rove');
    expect(has('github-repo-menu-backdrop')).toBe(true);
    expect(has('github-repo-open-claude')).toBe(true);
    await press('github-repo-open-codex');
    expect(onOpenRepo).toHaveBeenCalledWith(expect.objectContaining({fullName: 'scarif-labs/rove'}), 'codex');
    expect(has('github-repo-menu-backdrop')).toBe(false);
    await press('github-repo-octocat/horus');
    await press('github-repo-view');
    expect(openURL).toHaveBeenCalledWith('https://github.com/octocat/horus');
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });

  test('a failed load offers a retry and keeps logout working; accounts without an avatar get a fallback', async () => {
    let calls = 0;
    const loadProfile = jest.fn(async (): Promise<GithubProfileResult> => (++calls === 1 ? {kind: 'error', errorCode: 'timeout'} : LOADED));
    const {renderer, find, has, press} = await render({
      account: {username: 'octocat'},
      error: 'GitHub logout did not complete. The account is still connected.',
      loadProfile,
    });
    expect(find('github-account-error').props.children).toBe('GitHub logout did not complete. The account is still connected.');
    expect(find('github-account-avatar-fallback').props.children).toBe('GH');
    expect(has('github-account-retry')).toBe(true);
    expect(has('github-account-activity')).toBe(false);
    await press('github-account-retry');
    expect(loadProfile).toHaveBeenCalledTimes(2);
    expect(find('github-account-contributions').props.children).toBe('963 contributions in the last year');
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });
});
