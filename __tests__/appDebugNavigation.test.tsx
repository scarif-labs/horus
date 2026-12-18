import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import {BackHandler, Linking} from 'react-native';
import {readTerminalRuntimeStatus} from '../src/terminal/runtimeStatus';
import {copyTextToClipboard, listGuestDirectory} from '../src/files/fileExplorer';
import {openGithubDeviceLoginUrl} from '../src/projects/githubDeviceLogin';
import {listGithubRepositories, type GithubRepositoryListResult} from '../src/projects/githubRepositories';
import {clearStoredGithubAccount, readStoredGithubAccount} from '../src/projects/githubAccountStore';
import {readGithubRepositoryCache, saveGithubRepositoryCache} from '../src/projects/githubRepositoryCache';
import {TerminalSessionClient} from '../src/terminal/session/sessionClient';
import {setRemoteAccessEnabled} from '../src/remote/remoteAccess';
import {readUserProfile} from '../src/profile/profileStore';
import {UserAccountScreen} from '../src/ui/UserAccountScreen';
import {useBackgroundSessionLock} from '../src/profile/sessionTimeout';
import App from '../App';

jest.mock('../src/terminal/runtimeStatus', () => ({
  installRootfs: jest.fn(),
  readTerminalRuntimeStatus: jest.fn(async () => ({
    kind: 'success',
    runtimeState: 'ready',
    prootAvailable: true,
    appVersion: '2.0.0',
  })),
}));

jest.mock('../src/remote/remoteAccess', () => ({setRemoteAccessEnabled: jest.fn()}));

jest.mock('../src/ui/UserAccountScreen', () => ({UserAccountScreen: () => null}));

jest.mock('../src/files/fileExplorer', () => ({
  copyTextToClipboard: jest.fn(async () => true),
  listGuestDirectory: jest.fn(async () => ({kind: 'success', entries: [], truncated: false, hiddenInvalidNameCount: 0})),
}));

jest.mock('../src/terminal/session/sessionClient', () => ({
  TerminalSessionClient: jest.fn().mockImplementation(() => ({
    dispose: jest.fn(),
    listTerminalSessions: jest.fn(async () => ({kind: 'success', sessions: []})),
    stopAllTerminalSessions: jest.fn(async () => ({kind: 'success'})),
    stopSession: jest.fn(async () => ({kind: 'success'})),
  })),
}));

jest.mock('../src/projects/githubRepositories', () => ({
  ...jest.requireActual('../src/projects/githubRepositories'),
  listGithubRepositories: jest.fn(async (_client: unknown, onAccount?: (account: {username: string; avatarUrl?: string}) => void) => {
    const account = {username: 'debug', avatarUrl: 'https://avatars.githubusercontent.com/u/1'};
    onAccount?.(account);
    return {kind: 'success', account, repositories: []};
  }),
}));

jest.mock('../src/projects/githubAccountStore', () => ({
  readStoredGithubAccount: jest.fn(async () => undefined),
  saveGithubAccount: jest.fn(async () => undefined),
  clearStoredGithubAccount: jest.fn(async () => true),
}));

jest.mock('../src/projects/githubRepositoryCache', () => ({
  ...jest.requireActual('../src/projects/githubRepositoryCache'),
  readGithubRepositoryCache: jest.fn(async () => undefined),
  saveGithubRepositoryCache: jest.fn(async () => true),
}));

jest.mock('../src/projects/githubDeviceLogin', () => ({
  GITHUB_AUTH_LOGIN_COMMAND: 'gh auth login',
  openGithubDeviceLoginUrl: jest.fn(async () => undefined),
}));

jest.mock('../src/profile/profileStore', () => ({
  readUserProfile: jest.fn(async () => null),
  saveUserProfile: jest.fn(async () => true),
  verifyUserPassword: jest.fn(async () => ({kind: 'incorrect'})),
  lockedOutMessage: jest.fn(() => 'locked'),
}));

jest.mock('../src/profile/sessionTimeout', () => ({
  useBackgroundSessionLock: jest.fn(),
}));

jest.mock('../src/terminal/TerminalScreen', () => ({
  TerminalScreen: ({runtimeReady, screenTitle, screenEyebrow, sessionCommand, existingSessionId, toolchain, completionMarker, onCompletion, onCommandFailure, onGithubDeviceLogin, onBack, onHome, onSessionStarted, stopSessionOnUnmount}: {runtimeReady?: boolean; screenTitle?: string; screenEyebrow?: string; sessionCommand?: string; existingSessionId?: string; toolchain?: string; completionMarker?: string; onCompletion?: () => void; onCommandFailure?: () => void; onGithubDeviceLogin?: (url: string, code?: string) => Promise<void>; onBack?: () => void; onHome?: () => void; onSessionStarted?: (sessionId: string) => void; stopSessionOnUnmount?: boolean}) => require('react').createElement(
    require('react-native').View,
    {testID: 'debug-terminal', runtimeReady, screenTitle, screenEyebrow, sessionCommand, existingSessionId, toolchain, completionMarker, onBack, onHome, stopSessionOnUnmount},
    onSessionStarted === undefined ? null : require('react').createElement(
      require('react-native').Pressable,
      {testID: 'debug-terminal-session-started', onPress: () => onSessionStarted('s-boot-1')},
    ),
    onCompletion === undefined ? null : require('react').createElement(
      require('react-native').Pressable,
      {testID: 'debug-terminal-completion', onPress: onCompletion},
    ),
    onCommandFailure === undefined ? null : require('react').createElement(
      require('react-native').Pressable,
      {testID: 'debug-terminal-command-failure', onPress: onCommandFailure},
    ),
    onGithubDeviceLogin === undefined ? null : require('react').createElement(
      require('react-native').Pressable,
      {testID: 'debug-terminal-github-device-login', onPress: () => { void onGithubDeviceLogin('https://github.com/login/device', 'ABCD-1234'); }},
    ),
  ),
}));

jest.mock('../src/ui/SessionSettingsScreen', () => ({
  SessionSettingsScreen: ({appVersion, onBack, onSessionLimitChange}: {appVersion?: string; onBack: () => void; onSessionLimitChange?: (limit: number) => void}) => require('react').createElement(
    require('react-native').View,
    {testID: 'session-settings-screen', appVersion},
    require('react').createElement(require('react-native').Pressable, {testID: 'mock-settings-back', onPress: onBack}),
    onSessionLimitChange === undefined ? null : require('react').createElement(
      require('react-native').Pressable,
      {testID: 'mock-settings-set-limit-4', onPress: () => onSessionLimitChange(4)},
    ),
  ),
}));

jest.mock('../src/desktop/DesktopShell', () => ({
  DesktopShell: ({
    activeWindowId,
    maxWindows,
    windows,
    onLaunch,
    onFocusWindow,
    onOpenGithub,
    onOpenAccount,
    githubAccount,
    children,
  }: {
    activeWindowId?: string;
    maxWindows?: number;
    windows: readonly {id: string; sessionId?: string}[];
    onLaunch: (action: 'claude' | 'codex' | 'opencode' | 'shell' | 'files' | 'settings') => void;
    onFocusWindow: (windowId: string) => void;
    onOpenGithub: () => void;
    onOpenAccount: () => void;
    githubAccount?: {username: string; avatarUrl?: string};
    children?: React.ReactNode;
  }) => {
    const ReactMod = require('react');
    const RN = require('react-native');
    if (activeWindowId !== undefined) {
      return ReactMod.createElement(RN.View, {testID: 'desktop-window-host', maxWindows}, children);
    }
    return ReactMod.createElement(
      RN.View,
      {testID: 'desktop-home', maxWindows},
      ReactMod.createElement(RN.Pressable, {testID: 'desktop-open-user', onPress: onOpenAccount}),
      ReactMod.createElement(
        RN.Text,
        {testID: 'desktop-github-account-state'},
        githubAccount?.username ?? 'signed-out',
      ),
      githubAccount?.avatarUrl === undefined ? null : ReactMod.createElement(
        RN.Image,
        {testID: 'desktop-github-avatar', source: {uri: githubAccount.avatarUrl}},
      ),
      ReactMod.createElement(RN.Text, {testID: 'desktop-profile'}, 'HORUS'),
      ReactMod.createElement(RN.Pressable, {testID: 'desktop-open-files', onPress: () => onLaunch('files')}),
      ReactMod.createElement(RN.Pressable, {testID: 'desktop-open-settings', onPress: () => onLaunch('settings')}),
      ReactMod.createElement(RN.Pressable, {testID: 'desktop-open-github', onPress: onOpenGithub}),
      ReactMod.createElement(RN.Pressable, {testID: 'desktop-open-claude', onPress: () => onLaunch('claude')}),
      ...windows.map(win =>
        ReactMod.createElement(RN.Pressable, {
          key: win.id,
          testID: `desktop-window-${win.id}`,
          onPress: () => onFocusWindow(win.id),
        }),
      ),
    );
  },
}));

jest.mock('../src/ui/GithubAccountScreen', () => ({
  GithubAccountScreen: ({account, error, onBack, onLogout}: {account: {username: string}; error?: string; onBack: () => void; onLogout: () => void}) => require('react').createElement(
    require('react-native').View,
    {testID: 'github-account-screen', error},
    require('react').createElement(require('react-native').Text, {testID: 'github-account-name'}, `@${account.username}`),
    require('react').createElement(require('react-native').Pressable, {testID: 'github-account-back', onPress: onBack}),
    require('react').createElement(require('react-native').Pressable, {testID: 'github-account-logout', onPress: onLogout}),
  ),
}));

jest.mock('../src/ui/LoadingScreen', () => ({
  LoadingScreen: ({onDebugTerminal}: {onDebugTerminal?: () => void}) => require('react').createElement(
    require('react-native').View,
    {testID: 'loading-screen'},
    onDebugTerminal === undefined ? null : require('react').createElement(
      require('react-native').Pressable,
      {testID: 'loading-debug-terminal', onPress: onDebugTerminal},
    ),
  ),
}));

jest.mock('../src/ui/OnboardingScreen', () => ({
  OnboardingScreen: ({actions}: {actions: {done: () => void}}) => require('react').createElement(
    require('react-native').View,
    {testID: 'onboarding-screen'},
    require('react').createElement(require('react-native').Pressable, {testID: 'onboarding-finish', onPress: actions.done}),
  ),
}));

jest.mock('../src/ui/LoginScreen', () => ({
  LoginScreen: () => require('react').createElement(
    require('react-native').View,
    {testID: 'login-screen'},
  ),
}));

jest.mock('../src/ui/ProjectHubScreen', () => ({
  ProjectHubScreen: ({toolName, githubError, cloneError, pickerState, projects, onLogin, onConfirmConnected, onCreateProject, onCloneRepo, onOpenProject}: {toolName: string; githubError?: {message: string; authBroken: boolean}; cloneError?: {name: string; source: string; kind: string; windowId?: string; message: string}; pickerState?: {source: string}; onLogin: () => void; onConfirmConnected: () => void; projects: readonly {name: string; path: string; remote?: string}[]; onCreateProject: (name: string) => void; onCloneRepo: (url: string, name: string) => void; onOpenProject: (project: {name: string; path: string; remote?: string}) => void}) => require('react').createElement(
    require('react-native').View,
    {testID: 'project-hub-screen', githubError, cloneError, pickerState, projects},
    require('react').createElement(require('react-native').Text, {testID: 'project-hub-harness'}, toolName),
    require('react').createElement(
      require('react-native').Pressable,
      {testID: 'project-hub-login', onPress: onLogin},
    ),
    require('react').createElement(
      require('react-native').Pressable,
      {testID: 'project-hub-confirm-connected', onPress: onConfirmConnected},
    ),
    require('react').createElement(
      require('react-native').Pressable,
      {testID: 'project-hub-create-sample', onPress: () => onCreateProject('sample')},
    ),
    require('react').createElement(
      require('react-native').Pressable,
      {testID: 'project-hub-clone-sample', onPress: () => onCloneRepo('https://github.com/octocat/hello-world.git', 'hello-world')},
    ),
    require('react').createElement(
      require('react-native').Pressable,
      {testID: 'project-hub-clone-account', onPress: () => onOpenProject({name: 'hello-world', path: 'octocat/hello-world', remote: 'https://github.com/octocat/hello-world.git'})},
    ),
    require('react').createElement(
      require('react-native').Pressable,
      {testID: 'project-hub-open-recovered', onPress: () => { const project = projects.find(item => item.name === 'recovered'); if (project !== undefined) onOpenProject(project); }},
    ),
  ),
}));

jest.mock('../src/ui/FileExplorerScreen', () => ({
  FileExplorerScreen: ({onBack}: {onBack: () => void}) => require('react').createElement(
    require('react-native').Pressable,
    {testID: 'file-explorer-screen', onPress: onBack},
  ),
}));

describe('debug navigation', () => {
  let backHandler: Parameters<typeof BackHandler.addEventListener>[1] | undefined;
  let removeBackSubscription: jest.Mock;

  beforeEach(() => {
    jest.mocked(listGuestDirectory).mockReset().mockResolvedValue({kind: 'success', entries: [], truncated: false, hiddenInvalidNameCount: 0});
    jest.mocked(readStoredGithubAccount).mockReset().mockResolvedValue(undefined);
    jest.mocked(clearStoredGithubAccount).mockReset().mockResolvedValue(true);
    jest.mocked(readGithubRepositoryCache).mockReset().mockResolvedValue(undefined);
    jest.mocked(saveGithubRepositoryCache).mockReset().mockResolvedValue(true);
    jest.mocked(listGithubRepositories).mockClear();
    jest.mocked(readUserProfile).mockReset().mockResolvedValue(null);
    jest.mocked(setRemoteAccessEnabled).mockReset();
    backHandler = undefined;
    removeBackSubscription = jest.fn();
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((eventName, handler) => {
      if (eventName === 'hardwareBackPress') backHandler = handler;
      return {remove: removeBackSubscription};
    });
  });

  afterEach(() => jest.restoreAllMocks());

  test('skips local profile prompts and returns from the terminal to Metro on Back', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });

    expect(renderer.root.findAllByProps({testID: 'debug-terminal'}).length).toBeGreaterThan(0);
    expect(renderer.root.findByProps({testID: 'debug-terminal'}).props.runtimeReady).toBe(true);
    expect(renderer.root.findAllByProps({testID: 'onboarding-screen'})).toHaveLength(0);
    expect(renderer.root.findAllByProps({testID: 'login-screen'})).toHaveLength(0);
    expect(backHandler).toBeDefined();
    await ReactTestRenderer.act(async () => {
      expect(backHandler?.({} as never)).toBe(true);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    expect(renderer.root.findAllByProps({testID: 'desktop-home'}).length).toBeGreaterThan(0);
    expect(renderer.root.findByProps({testID: 'desktop-profile'}).props.children).toBe('HORUS');

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await Promise.resolve();
    });
    expect(removeBackSubscription).toHaveBeenCalled();
  });

  test('finishing onboarding lands on the desktop home and keeps the open terminal running, minimized', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    // Debug boot opens a bare terminal; its session starts before onboarding covers it.
    const client = jest.mocked(TerminalSessionClient).mock.results.at(-1)?.value as {listTerminalSessions: jest.Mock; stopAllTerminalSessions: jest.Mock; stopSession: jest.Mock};
    client.listTerminalSessions.mockResolvedValue({kind: 'success', sessions: [{sessionId: 's-boot-1', toolchain: 'shell', startedAtMs: 0}]});
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'debug-terminal-session-started'}).props.onPress();
      for (let index = 0; index < 4; index += 1) await Promise.resolve();
    });
    const urlHandler = jest.mocked(Linking.addEventListener).mock.calls.filter(([type]) => type === 'url').at(-1)?.[1] as ((event: {url: string}) => void) | undefined;
    expect(urlHandler).toBeDefined();
    await ReactTestRenderer.act(async () => {
      urlHandler?.({url: 'horus://dev/onboarding'});
      for (let index = 0; index < 4; index += 1) await Promise.resolve();
    });
    expect(renderer.root.findAllByProps({testID: 'onboarding-screen'}).length).toBeGreaterThan(0);

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'onboarding-finish'}).props.onPress();
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });

    expect(renderer.root.findAllByProps({testID: 'onboarding-screen'})).toHaveLength(0);
    expect(renderer.root.findAllByProps({testID: 'debug-terminal'})).toHaveLength(0);
    expect(renderer.root.findAllByProps({testID: 'desktop-home'}).length).toBeGreaterThan(0);
    // The terminal stays in the window list and its session keeps running.
    expect(client.stopSession).not.toHaveBeenCalled();
    expect(client.stopAllTerminalSessions).not.toHaveBeenCalled();
    const terminalWindows = renderer.root.findAll(node => typeof node.props.testID === 'string' && node.props.testID.startsWith('desktop-window-win-term-') && typeof node.props.onPress === 'function');
    expect(terminalWindows).toHaveLength(1);

    await ReactTestRenderer.act(async () => {
      terminalWindows[0].props.onPress();
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    const terminal = renderer.root.findByProps({testID: 'debug-terminal'});
    expect(terminal.props.screenTitle).toBe('Bare terminal');
    expect(terminal.props.existingSessionId).toBe('s-boot-1');

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await Promise.resolve();
    });
  });

  // Debug builds never render the login screen; this pins the lock action itself.
  test('locking does not stop running sessions', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    // Open a harness through Metro so a session is in play.
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-claude'}).props.onPress();
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'project-hub-create-sample'}).props.onPress();
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    expect(renderer.root.findByProps({testID: 'debug-terminal'}).props.toolchain).toBe('claude');
    const lockSession = jest.mocked(useBackgroundSessionLock).mock.calls.at(-1)?.[1];
    expect(lockSession).toBeDefined();
    await ReactTestRenderer.act(async () => {
      lockSession?.();
      for (let index = 0; index < 4; index += 1) await Promise.resolve();
    });

    const client = jest.mocked(TerminalSessionClient).mock.results.at(-1)?.value as {stopAllTerminalSessions: jest.Mock; stopSession: jest.Mock};
    expect(client.stopAllTerminalSessions).not.toHaveBeenCalled();
    expect(client.stopSession).not.toHaveBeenCalled();
    expect(setRemoteAccessEnabled).not.toHaveBeenCalled();

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await Promise.resolve();
    });
  });

  test.each(['success', 'error', 'switch'] as const)('logout and user switch stop sessions with the appropriate SSH opt-in (%s)', async kind => {
    jest.mocked(readUserProfile).mockResolvedValue({users: [{distro: 'alpine', username: 'horus', avatar: 'moth'}]});
    const runtime = await readTerminalRuntimeStatus();
    if (runtime.kind !== 'success') throw new Error('runtime fixture unavailable');
    jest.mocked(readTerminalRuntimeStatus).mockResolvedValueOnce({...runtime, activeDistro: 'alpine'});
    let resolveRemote!: (value: Awaited<ReturnType<typeof setRemoteAccessEnabled>>) => void;
    jest.mocked(setRemoteAccessEnabled).mockImplementationOnce(() => new Promise(resolve => { resolveRemote = resolve; }));
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => { backHandler?.({} as never); });
    await ReactTestRenderer.act(async () => { renderer.root.findByProps({testID: 'desktop-open-user'}).props.onPress(); });
    const client = jest.mocked(TerminalSessionClient).mock.results.at(-1)?.value as {stopAllTerminalSessions: jest.Mock};
    client.stopAllTerminalSessions.mockResolvedValue({kind: 'applied'});
    let result!: Promise<boolean>;
    if (kind === 'switch') {
      await ReactTestRenderer.act(async () => {
        expect(await renderer.root.findByType(UserAccountScreen).props.onSwitchTo({distro: 'debian', username: 'other', avatar: 'cat'})).toBe(true);
      });
      expect(setRemoteAccessEnabled).not.toHaveBeenCalled();
      expect(client.stopAllTerminalSessions).toHaveBeenCalledWith(expect.stringContaining('logout'), 'user_stop');
      await ReactTestRenderer.act(async () => { renderer.unmount(); });
      return;
    }
    await ReactTestRenderer.act(async () => { result = renderer.root.findByType(UserAccountScreen).props.onLogout(); });
    expect(setRemoteAccessEnabled).toHaveBeenCalledWith(false);
    expect(client.stopAllTerminalSessions).not.toHaveBeenCalled();
    await ReactTestRenderer.act(async () => {
      resolveRemote(kind === 'error' ? {kind} : {kind, snapshot: {enabled: false, state: 'stopped', detail: '', port: 8022, computers: []}});
      expect(await result).toBe(kind === 'success');
    });
    if (kind === 'success') {
      expect(client.stopAllTerminalSessions).toHaveBeenCalledWith(expect.stringContaining('logout'), 'user_stop');
    } else {
      expect(client.stopAllTerminalSessions).not.toHaveBeenCalled();
      expect(renderer.root.findByType(UserAccountScreen)).toBeDefined();
    }
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });

  test('reopens a recent session with the command it was started with', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    const client = jest.mocked(TerminalSessionClient).mock.results.at(-1)?.value as {listTerminalSessions: jest.Mock};
    client.listTerminalSessions.mockResolvedValue({
      kind: 'success',
      sessions: [{sessionId: 's-1-2', toolchain: 'codex', startedAtMs: 0, command: 'cd /workspace/projects/demo && exec codex'}],
    });
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-window-session-s-1-2'}).props.onPress();
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });

    // "Open again" after Codex quits starts this command, not a plain shell.
    const terminal = renderer.root.findByProps({testID: 'debug-terminal'});
    expect(terminal.props.existingSessionId).toBe('s-1-2');
    expect(terminal.props.toolchain).toBe('codex');
    expect(terminal.props.sessionCommand).toBe('cd /workspace/projects/demo && exec codex');
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await Promise.resolve();
    });
  });

  test('opens Files from Metro and returns there through its back control', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    expect(renderer.root.findAllByProps({testID: 'debug-terminal'}).length).toBeGreaterThan(0);
    expect(backHandler).toBeDefined();
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    expect(renderer.root.findAllByProps({testID: 'desktop-home'}).length).toBeGreaterThan(0);
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-files'}).props.onPress();
      for (let index = 0; index < 4; index += 1) await Promise.resolve();
    });

    expect(renderer.root.findAllByProps({testID: 'file-explorer-screen'}).length).toBeGreaterThan(0);
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-explorer-screen'}).props.onPress();
      await Promise.resolve();
    });
    expect(renderer.root.findAllByProps({testID: 'desktop-home'}).length).toBeGreaterThan(0);
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await Promise.resolve();
    });
  });

  test('debug terminal shortcut waits for bootstrap instead of repeating runtime status', async () => {
    const statusReader = readTerminalRuntimeStatus as jest.Mock;
    statusReader.mockClear();
    let finishStatus: ((value: {kind: 'success'; runtimeState: 'ready'; prootAvailable: boolean}) => void) | undefined;
    statusReader.mockImplementationOnce(() => new Promise(resolve => { finishStatus = resolve; }));
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    expect(renderer.root.findAllByProps({testID: 'loading-screen'}).length).toBeGreaterThan(0);
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'loading-debug-terminal'}).props.onPress();
      await Promise.resolve();
    });
    expect(statusReader).toHaveBeenCalledTimes(1);
    expect(renderer.root.findAllByProps({testID: 'debug-terminal'})).toHaveLength(0);
    await ReactTestRenderer.act(async () => {
      finishStatus?.({kind: 'success', runtimeState: 'ready', prootAvailable: true});
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    expect(renderer.root.findAllByProps({testID: 'debug-terminal'}).length).toBeGreaterThan(0);
    expect(renderer.root.findByProps({testID: 'debug-terminal'}).props.runtimeReady).toBe(true);
    expect(statusReader).toHaveBeenCalledTimes(1);
    await ReactTestRenderer.act(async () => { renderer.unmount(); await Promise.resolve(); });
  });

  test('returns to Metro as soon as GitHub login succeeds and fills the account card when account details arrive', async () => {
    let publishGithubAccount: ((account: {username: string; avatarUrl?: string}) => void) | undefined;
    let finishGithubRefresh: ((result: GithubRepositoryListResult) => void) | undefined;
    let finishPreviousRefresh: ((result: GithubRepositoryListResult) => void) | undefined;
    jest.mocked(listGithubRepositories)
      .mockImplementationOnce(() => new Promise(resolve => { finishPreviousRefresh = resolve; }))
      .mockImplementationOnce((_client, onAccount) => new Promise(resolve => {
        publishGithubAccount = onAccount;
        finishGithubRefresh = resolve;
      }));
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-claude'}).props.onPress();
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    // Signed out, opening the chooser does not query GitHub on its own.
    expect(listGithubRepositories).not.toHaveBeenCalled();
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'project-hub-confirm-connected'}).props.onPress();
      for (let index = 0; index < 4; index += 1) await Promise.resolve();
    });
    expect(listGithubRepositories).toHaveBeenCalledTimes(1);
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-github'}).props.onPress();
      await Promise.resolve();
    });
    const githubLoginTerminal = renderer.root.findByProps({testID: 'debug-terminal'});
    expect(githubLoginTerminal.props.toolchain).toBe('github');
    expect(githubLoginTerminal.props.screenTitle).toBe('GitHub Login');
    expect(githubLoginTerminal.props.sessionCommand).toContain('gh auth login');
    expect(githubLoginTerminal.props.sessionCommand).toContain('/workspace/projects');
    expect(githubLoginTerminal.props.completionMarker).toMatch(/^HORUS_GITHUB_LOGIN_COMPLETE_/);
    expect(githubLoginTerminal.props.sessionCommand).toContain(githubLoginTerminal.props.completionMarker);
    expect(renderer.root.findAllByProps({testID: 'project-hub-screen'})).toHaveLength(0);

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'debug-terminal-completion'}).props.onPress();
      for (let index = 0; index < 4; index += 1) await Promise.resolve();
    });
    expect(listGithubRepositories).toHaveBeenCalledTimes(1);
    expect(renderer.root.findAllByProps({testID: 'desktop-home'}).length).toBeGreaterThan(0);
    expect(renderer.root.findByProps({testID: 'desktop-github-account-state'}).props.children).toBe('signed-out');

    await ReactTestRenderer.act(async () => {
      finishPreviousRefresh?.({kind: 'error', errorCode: 'command_failed', exitCode: 1});
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    expect(listGithubRepositories).toHaveBeenCalledTimes(2);

    await ReactTestRenderer.act(async () => {
      publishGithubAccount?.({username: 'debug', avatarUrl: 'https://avatars.githubusercontent.com/u/1'});
      finishGithubRefresh?.({
        kind: 'success',
        account: {username: 'debug', avatarUrl: 'https://avatars.githubusercontent.com/u/1'},
        repositories: [],
      });
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    expect(renderer.root.findByProps({testID: 'desktop-github-account-state'}).props.children).toBe('debug');
    expect(renderer.root.findByProps({testID: 'desktop-github-avatar'}).props.source.uri).toBe('https://avatars.githubusercontent.com/u/1');

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-claude'}).props.onPress();
      await Promise.resolve();
    });
    expect(renderer.root.findByProps({testID: 'project-hub-harness'}).props.children).toBe('Claude Code');

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'project-hub-create-sample'}).props.onPress();
      await Promise.resolve();
    });
    const terminal = renderer.root.findByProps({testID: 'debug-terminal'});
    expect(terminal.props.toolchain).toBe('claude');
    expect(terminal.props.sessionCommand).toContain('/workspace/projects/sample');
    expect(terminal.props.sessionCommand).toContain('mkdir -p');

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await Promise.resolve();
    });
    expect(removeBackSubscription).toHaveBeenCalled();
  });

  test('does not start a queued GitHub refresh after App unmounts', async () => {
    let finishPreviousRefresh: ((result: GithubRepositoryListResult) => void) | undefined;
    jest.mocked(listGithubRepositories).mockImplementationOnce(() => new Promise(resolve => { finishPreviousRefresh = resolve; }));
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-claude'}).props.onPress();
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    // Signed out, opening the chooser does not query GitHub on its own.
    expect(listGithubRepositories).not.toHaveBeenCalled();
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'project-hub-confirm-connected'}).props.onPress();
      for (let index = 0; index < 4; index += 1) await Promise.resolve();
    });
    expect(listGithubRepositories).toHaveBeenCalledTimes(1);
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-github'}).props.onPress();
      await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'debug-terminal-completion'}).props.onPress();
      for (let index = 0; index < 4; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      finishPreviousRefresh?.({kind: 'error', errorCode: 'command_failed', exitCode: 1});
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    expect(listGithubRepositories).toHaveBeenCalledTimes(1);
  });

  test('shows signed-in details and clears them only after GitHub CLI confirms logout', async () => {
    jest.mocked(readStoredGithubAccount).mockResolvedValue({username: 'octocat', avatarUrl: 'https://avatars.githubusercontent.com/u/1'});
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-github'}).props.onPress();
      await Promise.resolve();
    });
    expect(renderer.root.findByProps({testID: 'github-account-name'}).props.children).toBe('@octocat');
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'github-account-logout'}).props.onPress();
      await Promise.resolve();
    });

    let terminal = renderer.root.findByProps({testID: 'debug-terminal'});
    expect(terminal.props.toolchain).toBe('github');
    expect(terminal.props.screenTitle).toBe('GitHub Logout');
    expect(terminal.props.sessionCommand).toContain('gh auth logout --hostname github.com --user');
    expect(terminal.props.sessionCommand).toContain('octocat');
    expect(terminal.props.completionMarker).toMatch(/^HORUS_GITHUB_LOGOUT_COMPLETE_/);
    expect(terminal.props.stopSessionOnUnmount).toBe(true);
    expect(terminal.props.onBack).toBeUndefined();
    expect(clearStoredGithubAccount).not.toHaveBeenCalled();

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'debug-terminal-completion'}).props.onPress();
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    expect(clearStoredGithubAccount).toHaveBeenCalledTimes(1);
    expect(renderer.root.findAllByProps({testID: 'github-account-screen'})).toHaveLength(0);
    expect(renderer.root.findAllByProps({testID: 'desktop-home'}).length).toBeGreaterThan(0);

    await ReactTestRenderer.act(async () => { renderer.unmount(); await Promise.resolve(); });
  });

  test('keeps the account details available when GitHub logout fails', async () => {
    jest.mocked(readStoredGithubAccount).mockResolvedValue({username: 'octocat'});
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-github'}).props.onPress();
      await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'github-account-logout'}).props.onPress();
      await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'debug-terminal-command-failure'}).props.onPress();
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    expect(clearStoredGithubAccount).not.toHaveBeenCalled();
    expect(renderer.root.findByProps({testID: 'github-account-screen'}).props.error).toBe('GitHub logout failed. The account is still connected.');
    expect(renderer.root.findByProps({testID: 'github-account-name'}).props.children).toBe('@octocat');
    await ReactTestRenderer.act(async () => { renderer.unmount(); await Promise.resolve(); });
  });

  test('waits for the visible clone terminal to finish before launching the selected harness', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-claude'}).props.onPress();
      await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'project-hub-clone-sample'}).props.onPress();
      await Promise.resolve();
    });

    let terminal = renderer.root.findByProps({testID: 'debug-terminal'});
    expect(terminal.props.toolchain).toBe('shell');
    expect(terminal.props.screenTitle).toBe('Clone or reuse hello-world');
    expect(terminal.props.sessionCommand).toContain('git clone');
    expect(terminal.props.sessionCommand).toContain('/workspace/projects/hello-world');
    expect(terminal.props.sessionCommand).toContain('git -C');
    expect(terminal.props.sessionCommand).toContain('remote get-url origin');
    expect(terminal.props.sessionCommand).toContain('normalize_git_remote');
    expect(terminal.props.sessionCommand).toContain('That workspace folder already exists but is not a checkout of this repository. It was left unchanged.');
    expect(terminal.props.stopSessionOnUnmount).toBe(true);
    expect(terminal.props.completionMarker).toMatch(/^HORUS_PROJECT_CLONE_COMPLETE_/);

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'debug-terminal-completion'}).props.onPress();
      await Promise.resolve();
    });
    terminal = renderer.root.findByProps({testID: 'debug-terminal'});
    expect(terminal.props.toolchain).toBe('claude');
    expect(terminal.props.screenTitle).toBe('Claude Code');
    expect(terminal.props.sessionCommand).toContain('/workspace/projects/hello-world');

    await ReactTestRenderer.act(async () => { renderer.unmount(); await Promise.resolve(); });
  });

  test('holds the clone terminal on Back and returns to the chooser after a start failure', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-claude'}).props.onPress();
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'project-hub-clone-sample'}).props.onPress();
      await Promise.resolve();
    });

    let terminal = renderer.root.findByProps({testID: 'debug-terminal'});
    expect(terminal.props.onBack).toBeUndefined();
    expect(terminal.props.onHome).toBeUndefined();
    expect(terminal.props.screenEyebrow).toBe('CLONING / WAIT');
    await ReactTestRenderer.act(async () => { backHandler?.({} as never); });
    expect(renderer.root.findByProps({testID: 'debug-terminal'}).props.screenEyebrow).toBe('CLONING / WAIT');
    expect(renderer.root.findAllByProps({testID: 'project-hub-screen'})).toHaveLength(0);

    const failureCallback = terminal.props.onCommandFailure;
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'debug-terminal-command-failure'}).props.onPress();
      await Promise.resolve();
    });
    terminal = renderer.root.findByProps({testID: 'debug-terminal'});
    expect(terminal.props.onCommandFailure).toBe(failureCallback);
    expect(terminal.props.onBack).toEqual(expect.any(Function));
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      await Promise.resolve();
    });
    expect(renderer.root.findByProps({testID: 'project-hub-screen'}).props.cloneError).toEqual(
      expect.objectContaining({
        name: 'hello-world',
        source: 'https://github.com/octocat/hello-world.git',
        kind: 'url',
        windowId: expect.any(String),
        message: 'Nothing was opened. The terminal shows git’s error.',
      }),
    );
    await ReactTestRenderer.act(async () => { renderer.unmount(); await Promise.resolve(); });
  });

  test('reloads existing manual folders before opening them in the selected harness', async () => {
    jest.mocked(listGuestDirectory).mockResolvedValueOnce({
      kind: 'success',
      entries: [
        {name: 'recovered', kind: 'directory', sizeBytes: 0},
        {name: 'ignored.txt', kind: 'file', sizeBytes: 0},
      ],
      truncated: false,
      hiddenInvalidNameCount: 0,
    });
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-claude'}).props.onPress();
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });

    expect(listGuestDirectory).toHaveBeenCalledWith('workspace', ['projects']);
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'project-hub-open-recovered'}).props.onPress();
      await Promise.resolve();
    });
    const terminal = renderer.root.findByProps({testID: 'debug-terminal'});
    expect(terminal.props.sessionCommand).toContain('mkdir -p');
    expect(terminal.props.sessionCommand).toContain('cd');
    expect(terminal.props.sessionCommand).toContain('/workspace/projects/recovered');
    await ReactTestRenderer.act(async () => { renderer.unmount(); await Promise.resolve(); });
  });

  test('keeps an incomplete GitHub response as an error instead of claiming the account has no repositories', async () => {
    jest.mocked(readStoredGithubAccount).mockResolvedValue({username: 'cached', avatarUrl: 'https://avatars.githubusercontent.com/u/1'});
    jest.mocked(listGithubRepositories).mockResolvedValueOnce({
      kind: 'error',
      errorCode: 'invalid_output',
      outputIssue: 'account_marker_missing_or_incomplete',
    });
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-claude'}).props.onPress();
      for (let index = 0; index < 20; index += 1) await Promise.resolve();
    });

    expect(listGithubRepositories).toHaveBeenCalled();
    expect(renderer.root.findByProps({testID: 'project-hub-screen'}).props.githubError).toEqual({
      message: 'GitHub did not return account data. Reconnect GitHub, then refresh repositories.',
      authBroken: true,
    });
    await ReactTestRenderer.act(async () => { renderer.unmount(); await Promise.resolve(); });
  });

  const githubRepo = (fullName: string) => ({
    name: fullName.slice(fullName.indexOf('/') + 1),
    path: fullName,
    remote: `https://github.com/${fullName}.git`,
  });
  const octocat = {username: 'octocat', avatarUrl: 'https://avatars.githubusercontent.com/u/1'};

  async function openProjectsFromDesktop(renderer: ReactTestRenderer.ReactTestRenderer): Promise<void> {
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-claude'}).props.onPress();
      for (let index = 0; index < 20; index += 1) await Promise.resolve();
    });
  }

  test('shows the cached repository list at once, refreshes it behind, and skips a refresh moments later', async () => {
    jest.mocked(readStoredGithubAccount).mockResolvedValue(octocat);
    jest.mocked(readGithubRepositoryCache).mockResolvedValue({
      username: 'octocat',
      fetchedAtMs: Date.now() - 60 * 60_000,
      repositories: [githubRepo('octocat/cached')],
    });
    let publishProgress: ((progress: {account: typeof octocat; repositories: readonly ReturnType<typeof githubRepo>[]}) => void) | undefined;
    let finishRefresh: ((result: GithubRepositoryListResult) => void) | undefined;
    jest.mocked(listGithubRepositories).mockImplementationOnce((_client, _onAccount, onProgress) => new Promise(resolve => {
      publishProgress = onProgress;
      finishRefresh = resolve;
    }));
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    expect(readGithubRepositoryCache).toHaveBeenCalledWith('octocat');
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await openProjectsFromDesktop(renderer);
    const hubProjects = () => renderer.root.findByProps({testID: 'project-hub-screen'}).props.projects as readonly {path: string; remote?: string}[];
    expect(hubProjects().filter(project => project.remote !== undefined).map(project => project.path)).toEqual(['octocat/cached']);
    expect(listGithubRepositories).toHaveBeenCalledTimes(1);

    // The cached list stays up while pages stream in; it is swapped once, when complete.
    await ReactTestRenderer.act(async () => {
      publishProgress?.({account: octocat, repositories: [githubRepo('octocat/new')]});
      await Promise.resolve();
    });
    expect(hubProjects().filter(project => project.remote !== undefined).map(project => project.path)).toEqual(['octocat/cached']);
    const fresh = [githubRepo('octocat/new'), githubRepo('acme/tool')];
    await ReactTestRenderer.act(async () => {
      finishRefresh?.({kind: 'success', account: octocat, repositories: fresh});
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    expect(hubProjects().filter(project => project.remote !== undefined).map(project => project.path)).toEqual(['octocat/new', 'acme/tool']);
    expect(saveGithubRepositoryCache).toHaveBeenCalledWith('octocat', fresh, expect.any(Number));

    // Reopening right away reuses the list instead of starting another guest gh session.
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await openProjectsFromDesktop(renderer);
    expect(listGithubRepositories).toHaveBeenCalledTimes(1);
    expect(hubProjects().filter(project => project.remote !== undefined)).toHaveLength(2);
    await ReactTestRenderer.act(async () => { renderer.unmount(); await Promise.resolve(); });
  });

  test('streams the first pages when no repository list is on screen yet', async () => {
    jest.mocked(readStoredGithubAccount).mockResolvedValue(octocat);
    let publishProgress: ((progress: {account: typeof octocat; repositories: readonly ReturnType<typeof githubRepo>[]}) => void) | undefined;
    let finishRefresh: ((result: GithubRepositoryListResult) => void) | undefined;
    jest.mocked(listGithubRepositories).mockImplementationOnce((_client, _onAccount, onProgress) => new Promise(resolve => {
      publishProgress = onProgress;
      finishRefresh = resolve;
    }));
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await openProjectsFromDesktop(renderer);
    expect(listGithubRepositories).toHaveBeenCalledTimes(1);
    const githubPaths = () => (renderer.root.findByProps({testID: 'project-hub-screen'}).props.projects as readonly {path: string; remote?: string}[])
      .filter(project => project.remote !== undefined)
      .map(project => project.path);
    expect(githubPaths()).toEqual([]);
    await ReactTestRenderer.act(async () => {
      publishProgress?.({account: octocat, repositories: [githubRepo('octocat/first')]});
      await Promise.resolve();
    });
    expect(githubPaths()).toEqual(['octocat/first']);
    await ReactTestRenderer.act(async () => {
      finishRefresh?.({kind: 'success', account: octocat, repositories: [githubRepo('octocat/first'), githubRepo('octocat/second')]});
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    expect(githubPaths()).toEqual(['octocat/first', 'octocat/second']);
    await ReactTestRenderer.act(async () => { renderer.unmount(); await Promise.resolve(); });
  });

  test('recognizes GitHub account repositories as clone-or-reuse workspace sources', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-claude'}).props.onPress();
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'project-hub-clone-account'}).props.onPress();
      await Promise.resolve();
    });

    const terminal = renderer.root.findByProps({testID: 'debug-terminal'});
    expect(terminal.props.screenTitle).toBe('Clone or reuse hello-world');
    expect(terminal.props.sessionCommand).toContain('gh repo clone');
    expect(terminal.props.sessionCommand).toContain('github.com');
    expect(terminal.props.sessionCommand).toContain('octocat/hello-world');
    expect(terminal.props.sessionCommand).toContain('existing_origin');
    expect(terminal.props.sessionCommand).toContain('existing_root');
    expect(terminal.props.sessionCommand).toContain('Using the existing checkout of this repository.');
    expect(terminal.props.sessionCommand).toContain('That workspace folder already exists but is not a checkout of this repository. It was left unchanged.');
    await ReactTestRenderer.act(async () => { renderer.unmount(); await Promise.resolve(); });
  });

  test('copies the gh one-time code before opening the browser and returns to the GitHub tab after login', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-claude'}).props.onPress();
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'project-hub-login'}).props.onPress();
      await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'debug-terminal-github-device-login'}).props.onPress();
      for (let index = 0; index < 4; index += 1) await Promise.resolve();
    });
    expect(copyTextToClipboard).toHaveBeenCalledWith('ABCD-1234');
    expect(openGithubDeviceLoginUrl).toHaveBeenCalledWith('https://github.com/login/device');

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'debug-terminal-completion'}).props.onPress();
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    expect(renderer.root.findByProps({testID: 'project-hub-screen'}).props.pickerState.source).toBe('github');
    await ReactTestRenderer.act(async () => { renderer.unmount(); await Promise.resolve(); });
  });

  test('passes appVersion to Settings and syncs DesktopShell maxWindows when Apps at once changes', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<App />);
      for (let index = 0; index < 12; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      backHandler?.({} as never);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'desktop-open-settings'}).props.onPress();
      for (let index = 0; index < 6; index += 1) await Promise.resolve();
    });

    expect(renderer.root.findByProps({testID: 'session-settings-screen'}).props.appVersion).toBe('2.0.0');
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'mock-settings-set-limit-4'}).props.onPress();
      await Promise.resolve();
    });
    expect(renderer.root.findByProps({testID: 'desktop-window-host'}).props.maxWindows).toBe(4);
    await ReactTestRenderer.act(async () => { renderer.unmount(); await Promise.resolve(); });
  });
});
