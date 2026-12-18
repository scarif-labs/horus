import React from 'react';
import {BackHandler, Linking, Text} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {ThemeProvider} from '../src/desktop/ThemeContext';
import {setupOnboardingProfile} from '../src/profile/onboardingSetup';
import * as runtimeStatus from '../src/terminal/runtimeStatus';
import type {LinuxDistro, NewProfileUser} from '../src/profile/profileStore';
import type {DownloadSources} from '../src/terminal/downloadSources';
import {
  OnboardingScreen,
  onboardingRootfsInstallDetail,
  type OnboardingActions,
  type ProfileSetupResult,
  type RootfsSetupResult,
} from '../src/ui/OnboardingScreen';

function fakePermissions(initial: {notifications: boolean; batteryUnrestricted: boolean}) {
  const state = {...initial};
  return {
    read: jest.fn(async () => ({...state})),
    requestNotifications: jest.fn(async () => {
      state.notifications = true;
    }),
    requestBattery: jest.fn(async () => {
      state.batteryUnrestricted = true;
    }),
  };
}

type Deferred<T> = {promise: Promise<T>; resolve: (value: T) => void};
function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>(done => {
    resolve = done;
  });
  return {promise, resolve};
}

function fakeActions(overrides: Partial<OnboardingActions> = {}) {
  return {
    installRootfs: jest.fn(
      async (_distro: LinuxDistro): Promise<RootfsSetupResult> => ({kind: 'success'}),
    ),
    importRootfs: jest.fn(
      async (_distro: LinuxDistro): Promise<RootfsSetupResult> => ({kind: 'success'}),
    ),
    saveProfile: jest.fn(
      async (
        _user: NewProfileUser,
        _options: {skipTools: boolean; onToolsReady: () => void},
      ): Promise<ProfileSetupResult> => ({kind: 'success'}),
    ),
    readDownloadSources: jest.fn(async (): Promise<DownloadSources> => ({})),
    saveDownloadSources: jest.fn(async (_sources: DownloadSources) => true),
    done: jest.fn(),
    ...overrides,
  };
}

async function render(
  actions: OnboardingActions,
  {rootfsInstalled = false, granted = true, withThemeProvider = false} = {},
) {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  const permissions = fakePermissions({notifications: granted, batteryUnrestricted: granted});
  const element = (
    <OnboardingScreen
      actions={actions}
      permissions={permissions}
      rootfsInstalled={rootfsInstalled}
    />
  );
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(
      withThemeProvider ? <ThemeProvider>{element}</ThemeProvider> : element,
    );
  });
  const has = (testID: string) => renderer.root.findAllByProps({testID}).length > 0;
  const press = async (testID: string) => {
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID}).props.onPress();
      for (let index = 0; index < 4; index += 1) await Promise.resolve();
    });
  };
  const type = async (testID: string, text: string) => {
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID}).props.onChangeText(text);
    });
  };
  const enterAccount = async ({
    username = 'vishesh',
    password = 'correct horse',
    confirmation,
  }: {username?: string; password?: string; confirmation?: string} = {}) => {
    // First half: seal + name. A refused name keeps the user there with its error.
    if (has('account-username')) {
      await type('account-username', username);
      await press('account-next');
      if (has('account-username')) return;
    }
    await type('account-password', password);
    await type('account-password-confirm', confirmation ?? password);
    await press('profile-continue');
  };
  /** Welcome, then the distribution (Alpine unless named), which starts the download. */
  const startWith = async (distro: LinuxDistro = 'alpine') => {
    await press('welcome-continue');
    if (distro !== 'alpine') await press(`distro-${distro}`);
    await press('distro-continue');
  };
  return {renderer, permissions, has, press, type, enterAccount, startWith};
}

describe('OnboardingScreen (First Boot)', () => {
  test('walks through the 5 First Boot beats including live appearance, identity, permissions and unified setup/keys', async () => {
    const actions = fakeActions();
    const {renderer, has, press, type, enterAccount} = await render(actions, {
      withThemeProvider: true,
    });

    // Beat 1: Wake Hero + interactive agent demo
    expect(has('onboarding-welcome')).toBe(true);
    expect(has('welcome-demo-agent-codex')).toBe(true);
    await press('welcome-demo-agent-codex');
    expect(
      renderer.root.findByProps({testID: 'welcome-demo-agent-codex'}).props.accessibilityState
        ?.selected,
    ).toBe(true);
    await press('welcome-continue');

    // Beat 2: Linux distribution + live Theme & Desktop Style preview
    expect(has('onboarding-distro')).toBe(true);
    expect(renderer.root.findByProps({testID: 'onboarding-step'}).props.accessibilityLabel).toBe(
      'Step 2 of 5',
    );
    expect(has('distro-alpine-selected')).toBe(true);
    expect(actions.installRootfs).not.toHaveBeenCalled();

    // Live theme & layout switching updates immediately
    await press('onboarding-theme-tokyo-night');
    expect(has('onboarding-theme-tokyo-night-selected')).toBe(true);
    await press('onboarding-layout-xp');
    expect(
      renderer.root.findByProps({testID: 'onboarding-layout-xp'}).props.accessibilityState
        ?.checked,
    ).toBe(true);

    // Back button returns to Welcome before download starts
    await press('onboarding-back');
    expect(has('onboarding-welcome')).toBe(true);
    await press('welcome-continue');
    await press('distro-continue');

    // Beat 3: Local account — download starts behind the scenes with live status pill
    expect(actions.installRootfs).toHaveBeenCalledWith('alpine');
    expect(has('onboarding-account')).toBe(true);
    expect(has('onboarding-bg-status-ready')).toBe(true);
    expect(renderer.root.findByProps({testID: 'onboarding-step'}).props.accessibilityLabel).toBe(
      'Step 3 of 5',
    );

    // 3a: swipe or tap a seal, then name the user
    expect(has('account-avatar-moon-selected')).toBe(true);
    await press('account-avatar-bird-skull');
    expect(has('account-avatar-bird-skull-selected')).toBe(true);
    await type('account-username', 'vishesh');
    await press('account-next');

    // 3b: the identity shrinks to a chip; the progress bar stays on step 3
    expect(has('account-identity-chip')).toBe(true);
    expect(has('account-username')).toBe(false);
    expect(renderer.root.findByProps({testID: 'onboarding-step'}).props.accessibilityLabel).toBe(
      'Step 3 of 5',
    );

    // Password visibility toggle works
    expect(renderer.root.findByProps({testID: 'account-password'}).props.secureTextEntry).toBe(
      true,
    );
    await press('account-password-toggle');
    expect(renderer.root.findByProps({testID: 'account-password'}).props.secureTextEntry).toBe(
      false,
    );

    await enterAccount();

    // Beat 4: Permissions (can navigate back to account)
    expect(has('onboarding-permissions')).toBe(true);
    await press('onboarding-back');
    expect(has('onboarding-account')).toBe(true);
    await press('profile-continue');
    expect(has('onboarding-permissions')).toBe(true);
    await press('permissions-continue');

    // Beat 5: Unified Setup + Ready + Interactive Keybar Playground
    expect(actions.saveProfile).toHaveBeenCalledWith(
      {distro: 'alpine', username: 'vishesh', avatar: 'bird-skull', password: 'correct horse'},
      expect.objectContaining({skipTools: false}),
    );
    expect(actions.installRootfs).toHaveBeenCalledTimes(1);
    expect(has('onboarding-setup')).toBe(true);
    expect(has('onboarding-ready')).toBe(true);
    expect(has('onboarding-keys')).toBe(true);
    expect(has('onboarding-key-card')).toBe(true);
    const keyLabels = renderer.root.findAllByType(Text).map(node => node.props.children);
    for (const key of ['ESC', 'CTRL', 'ALT', 'TAB', 'PASTE', '↑']) expect(keyLabels).toContain(key);

    // The key row is the terminal's own; tapping a key explains it.
    expect(renderer.root.findByProps({testID: 'onboarding-key-label'}).props.children).toBe(
      'TAP A KEY',
    );
    await press('terminal-key-esc');
    expect(renderer.root.findByProps({testID: 'onboarding-key-label'}).props.children).toBe('ESC');
    const ctrlSelected = () =>
      renderer.root
        .findAllByProps({testID: 'terminal-key-ctrl'})
        .some(node => node.props.accessibilityState?.selected === true);
    await press('terminal-key-ctrl');
    expect(ctrlSelected()).toBe(true);
    await press('terminal-key-arrow-up');
    expect(renderer.root.findByProps({testID: 'onboarding-key-label'}).props.children).toBe('↑');
    expect(ctrlSelected()).toBe(false);

    // Boot CTA is enabled once ready
    expect(renderer.root.findByProps({testID: 'onboarding-done'}).props.disabled).toBeFalsy();
    await press('onboarding-done');
    expect(actions.done).toHaveBeenCalledTimes(1);
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('lets users test terminal keys while Linux and tools install, then unlocks Boot into Horus', async () => {
    const download = deferred<RootfsSetupResult>();
    const save = deferred<ProfileSetupResult>();
    let toolsReady: () => void = () => undefined;
    const readRootfsProgress = jest.fn(async () => 'Downloading Linux… 42%');
    const actions = fakeActions({
      installRootfs: jest.fn(() => download.promise),
      readRootfsProgress,
      saveProfile: jest.fn((_user: NewProfileUser, options: {onToolsReady: () => void}) => {
        toolsReady = options.onToolsReady;
        return save.promise;
      }),
    });
    const {renderer, has, press, enterAccount, startWith} = await render(actions);
    await startWith();

    // Background download pill shows live progress while filling account
    expect(has('onboarding-bg-status-working')).toBe(true);
    await enterAccount();
    await press('permissions-continue');

    // On Beat 5 while installing: task list, live keybar playground, and disabled Boot CTA
    expect(has('setup-task-linux-working')).toBe(true);
    expect(has('setup-task-tools-waiting')).toBe(true);
    expect(has('onboarding-keys')).toBe(true);
    expect(has('onboarding-ready')).toBe(false);
    expect(renderer.root.findByProps({testID: 'onboarding-done'}).props.disabled).toBe(true);
    expect(actions.saveProfile).not.toHaveBeenCalled();

    // User can explore terminal keys while waiting
    await press('terminal-key-tab');
    expect(renderer.root.findByProps({testID: 'onboarding-key-label'}).props.children).toBe('TAB');

    await ReactTestRenderer.act(async () => {
      download.resolve({kind: 'success'});
      await Promise.resolve();
    });
    expect(has('setup-task-linux-done')).toBe(true);
    expect(has('setup-task-tools-working')).toBe(true);

    await ReactTestRenderer.act(async () => {
      toolsReady();
    });
    expect(has('setup-task-tools-done')).toBe(true);
    expect(has('setup-task-profile-working')).toBe(true);

    await ReactTestRenderer.act(async () => {
      save.resolve({kind: 'success'});
      await Promise.resolve();
    });
    expect(has('onboarding-ready')).toBe(true);
    expect(has('onboarding-keys')).toBe(true);
    // Selected key stays intact when setup completes
    expect(renderer.root.findByProps({testID: 'onboarding-key-label'}).props.children).toBe('TAB');
    expect(renderer.root.findByProps({testID: 'onboarding-done'}).props.disabled).toBeFalsy();
    await press('onboarding-done');
    expect(actions.done).toHaveBeenCalledTimes(1);
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('carries a controlled native failure through setup, UI and a sanitized issue draft', async () => {
    const actual = runtimeStatus.provisionAlpineToolchain;
    const provision = jest
      .spyOn(runtimeStatus, 'provisionAlpineToolchain')
      .mockImplementation((requestId, target) =>
        actual(requestId, target, {
          provisionToolchain: async () => ({
            requestId,
            status: 'error',
            errorCode: 'toolchain_install_failed',
            outcome: 'failed',
            stage: 'apk_failed',
            exitCode: 23,
            commandExitCode: 7,
            log: 'ENOSPC --password SYNTHETIC_SECRET /private/user',
          }),
        }),
      );
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    const actions = fakeActions({
      saveProfile: (user, options) => setupOnboardingProfile(user, 'failure-path', options),
    });
    const {renderer, has, startWith, enterAccount, press} = await render(actions);
    try {
      await startWith('debian');
      await enterAccount({password: 'SYNTHETIC_ACCOUNT_PASSWORD'});
      await press('permissions-continue');
      expect(has('setup-tools-failed')).toBe(true);
      expect(has('onboarding-keys')).toBe(false);
      expect(has('onboarding-ready')).toBe(false);
      expect(has('onboarding-done')).toBe(false);
      const text = renderer.root.findByProps({testID: 'setup-tools-diagnostics'}).props.children;
      for (const value of [
        'toolchain_install_failed',
        'failed',
        'apk_failed',
        'Process exit: 23',
        'Command exit: 7',
        'No space left on device.',
      ]) {
        expect(text).toContain(value);
      }
      expect(text).not.toContain('SYNTHETIC');
      await press('setup-tools-report');
      const report = decodeURIComponent(String(open.mock.calls[0][0]));
      expect(report).toContain('Process exit: 23');
      expect(report).toContain('No space left on device.');
      expect(report).not.toContain('SYNTHETIC');
      expect(report).not.toContain('/private');
      expect(actions.done).not.toHaveBeenCalled();
    } finally {
      provision.mockRestore();
      open.mockRestore();
      await ReactTestRenderer.act(async () => {
        renderer.unmount();
      });
    }
  });

  test('installs Debian and creates the Debian user when Debian is picked', async () => {
    const actions = fakeActions();
    const {renderer, has, press, enterAccount, startWith} = await render(actions);
    await startWith('debian');
    expect(actions.installRootfs).toHaveBeenCalledWith('debian');
    expect(has('onboarding-account')).toBe(true);
    await enterAccount({username: 'deb'});
    await press('permissions-continue');
    expect(actions.saveProfile).toHaveBeenCalledWith(
      {distro: 'debian', username: 'deb', avatar: 'moon', password: 'correct horse'},
      expect.objectContaining({skipTools: false}),
    );
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('checks the username, the password length, and that both entries match', async () => {
    const {renderer, has, press, type, enterAccount, startWith} = await render(fakeActions());
    await startWith();
    const error = () => renderer.root.findByProps({testID: 'account-error'}).props.children;

    await enterAccount({username: 'root'});
    expect(error()).toBe('That name belongs to a system account. Pick another.');
    await enterAccount({username: '9lives'});
    expect(error()).toBe('Use lowercase letters, digits, _ or -, starting with a letter.');
    await enterAccount({password: '123'});
    expect(error()).toBe('Use at least 4 characters for the password.');
    await enterAccount({password: '1234', confirmation: '1235'});
    expect(error()).toBe('Passwords don’t match.');
    expect(has('onboarding-permissions')).toBe(false);
    // Usernames are Linux logins: typing folds to lowercase without spaces.
    await press('account-beat-back');
    await type('account-username', 'Vi Shesh');
    expect(renderer.root.findByProps({testID: 'account-username'}).props.value).toBe('vishesh');
    await enterAccount({password: '1234'});
    expect(has('onboarding-permissions')).toBe(true);
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('splits the account step into seal + name, then password, with Back between them', async () => {
    const subscriptions: Array<{handler: Parameters<typeof BackHandler.addEventListener>[1]; removed: boolean}> = [];
    const addListener = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      const entry = {handler, removed: false};
      subscriptions.push(entry);
      return {remove: () => { entry.removed = true; }};
    });
    const hardwareBack = async () => {
      let handled: ReturnType<Parameters<typeof BackHandler.addEventListener>[1]> | undefined;
      await ReactTestRenderer.act(async () => {
        handled = subscriptions.filter(entry => !entry.removed).at(-1)?.handler({} as never);
      });
      return handled;
    };
    const actions = fakeActions();
    const {renderer, has, press, type, enterAccount, startWith} = await render(actions, {
      withThemeProvider: true,
    });
    const text = (testID: string) => renderer.root.findByProps({testID}).props.children;
    try {
      await startWith();

      // All fifteen seals are in the carousel; a swipe that settles on a seal picks it.
      const seals = renderer.root.findAll(
        node =>
          typeof node.type === 'string' &&
          typeof node.props.testID === 'string' &&
          node.props.testID.startsWith('account-avatar-'),
      );
      expect(seals).toHaveLength(15);
      const carousel = renderer.root.findByProps({testID: 'account-avatars'});
      const interval = renderer.root.findByProps({testID: 'account-avatar-quill'}).props.style
        .find((style: {width?: number}) => style?.width !== undefined).width;
      await ReactTestRenderer.act(async () => {
        carousel.props.onMomentumScrollEnd({nativeEvent: {contentOffset: {x: interval * 14 + 3, y: 0}}});
      });
      expect(has('account-avatar-scales-selected')).toBe(true);
      // The edge arrows step one seal at a time and stop at the ends.
      expect(renderer.root.findByProps({testID: 'account-seal-next'}).props.disabled).toBe(true);
      expect(renderer.root.findByProps({testID: 'account-seal-previous'}).props.disabled).toBe(false);
      await press('account-seal-previous');
      expect(has('account-avatar-scales-selected')).toBe(false);
      await press('account-avatar-bell-jar');
      expect(has('account-avatar-bell-jar-selected')).toBe(true);

      // Next is held back until the name is a valid login, and says why.
      expect(text('account-home-hint')).toBe('/home/… · Alpine');
      await press('account-next');
      expect(has('account-identity-chip')).toBe(false);
      expect(text('account-error')).toBe('Choose a username.');
      await type('account-username', 'root');
      expect(text('account-error')).toBe('That name belongs to a system account. Pick another.');
      await press('account-next');
      expect(has('account-password')).toBe(false);
      await type('account-username', 'alex');
      expect(has('account-error')).toBe(false);
      expect(text('account-home-hint')).toBe('/home/alex · Alpine');
      expect(text('account-username-count')).toBe('4/32');
      await press('account-next');

      // 3b focuses the password; hardware Back returns to 3a with everything kept.
      expect(renderer.root.findByProps({testID: 'account-password'}).props.autoFocus).toBe(true);
      expect(await hardwareBack()).toBe(true);
      expect(renderer.root.findByProps({testID: 'account-username'}).props.value).toBe('alex');
      expect(has('account-avatar-bell-jar-selected')).toBe(true);
      expect(has('onboarding-account')).toBe(true);
      // On 3a Back stays put: the download for the chosen distribution has started.
      expect(await hardwareBack()).toBe(true);
      expect(has('account-username')).toBe(true);

      // The back button and the identity chip both step back too.
      await press('account-next');
      await press('account-beat-back');
      expect(has('account-username')).toBe(true);
      await press('account-next');
      await press('account-identity-chip');
      expect(has('account-username')).toBe(true);
      await press('account-next');

      // The chosen name sits under the seal; there is no strength meter, only the live match badge.
      expect(text('account-identity-name')).toBe('alex');
      await type('account-password', 'correct horse');
      expect(renderer.root.findAll(node => typeof node.props.testID === 'string' && node.props.testID.startsWith('account-password-meter')).length).toBe(0);
      await type('account-password-confirm', 'correct hors');
      expect(text('account-password-match')).toBe('Doesn’t match');
      await type('account-password-confirm', 'correct horse');
      expect(text('account-password-match')).toBe('✓ Matches');
      await enterAccount();
      expect(has('onboarding-permissions')).toBe(true);

      // Back from permissions lands on the password half.
      expect(await hardwareBack()).toBe(true);
      expect(has('account-identity-chip')).toBe(true);
      await press('profile-continue');
      await press('permissions-continue');
      expect(actions.saveProfile).toHaveBeenCalledWith(
        {distro: 'alpine', username: 'alex', avatar: 'bell-jar', password: 'correct horse'},
        expect.objectContaining({skipTools: false}),
      );
    } finally {
      addListener.mockRestore();
      await ReactTestRenderer.act(async () => {
        renderer.unmount();
      });
    }
  });

  test('asks for each missing permission with contextual labels, and Skip for now skips them', async () => {
    const {renderer, permissions, has, press, enterAccount, startWith} = await render(
      fakeActions(),
      {granted: false},
    );
    await startWith();
    await enterAccount();
    const continueText = () =>
      renderer.root.findByProps({testID: 'permissions-continue'}).findByType(Text).props.children;
    expect(continueText()).toBe('Allow notifications');

    await press('permissions-continue');
    expect(permissions.requestNotifications).toHaveBeenCalledTimes(1);
    expect(has('permission-notifications-granted')).toBe(true);
    expect(continueText()).toBe('Allow unrestricted battery');
    expect(has('permissions-skip')).toBe(true);

    await press('permissions-skip');
    expect(permissions.requestBattery).not.toHaveBeenCalled();
    expect(has('onboarding-setup')).toBe(true);
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('shows the package manager progress under Installing tools and stops polling once done', async () => {
    const save = deferred<ProfileSetupResult>();
    const readToolsProgress = jest.fn(async () => 'Installing packages… 64%');
    const actions = fakeActions({readToolsProgress, saveProfile: jest.fn(() => save.promise)});
    const {renderer, has, press, enterAccount, startWith} = await render(actions);
    await startWith('debian');
    await enterAccount();
    await press('permissions-continue');
    expect(has('setup-task-tools-working')).toBe(true);
    expect(has('setup-task-tools-detail')).toBe(false);

    // The row polls once a second.
    await ReactTestRenderer.act(async () => {
      await new Promise(done => setTimeout(done, 1100));
    });
    expect(renderer.root.findByProps({testID: 'setup-task-tools-detail'}).props.children).toBe(
      'Installing packages… 64%',
    );

    await ReactTestRenderer.act(async () => {
      save.resolve({kind: 'success'});
      await Promise.resolve();
    });
    const polls = readToolsProgress.mock.calls.length;
    await ReactTestRenderer.act(async () => {
      await new Promise(done => setTimeout(done, 1100));
    });
    // Polling stops once the tools are done.
    expect(readToolsProgress.mock.calls.length).toBe(polls);
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('offers mirrors and the file picker when Alpine cannot be downloaded', async () => {
    const actions = fakeActions({
      installRootfs: jest.fn(
        async (): Promise<RootfsSetupResult> => ({kind: 'error', errorCode: 'download_failed'}),
      ),
    });
    jest
      .mocked(actions.importRootfs)
      .mockResolvedValueOnce({kind: 'error', errorCode: 'import_cancelled'})
      .mockResolvedValueOnce({kind: 'success'});
    const {renderer, has, press, enterAccount, startWith} = await render(actions);
    await startWith();
    await enterAccount();
    await press('permissions-continue');

    expect(has('setup-linux-failed')).toBe(true);
    expect(has('setup-task-linux-failed')).toBe(true);
    expect(has('setup-linux-import')).toBe(true);
    expect(has('onboarding-keys')).toBe(false);
    expect(actions.saveProfile).not.toHaveBeenCalled();

    // Picking a mirror saves it with the matching npm registry and retries.
    await press('setup-mirror-tuna');
    expect(actions.saveDownloadSources).toHaveBeenCalledWith({
      alpineMirror: 'https://mirrors.tuna.tsinghua.edu.cn/alpine',
      npmRegistry: 'https://registry.npmmirror.com',
    });
    expect(actions.installRootfs).toHaveBeenCalledTimes(2);
    expect(renderer.root.findByProps({testID: 'setup-rootfs-url'}).props.children).toBe(
      'https://mirrors.tuna.tsinghua.edu.cn/alpine/v3.24/releases/aarch64/alpine-minirootfs-3.24.0-aarch64.tar.gz',
    );

    // Cancelling the picker keeps the offline explanation up.
    await press('setup-linux-import');
    expect(has('setup-linux-failed')).toBe(true);

    await press('setup-linux-import');
    expect(actions.importRootfs).toHaveBeenCalledTimes(2);
    expect(actions.saveProfile).toHaveBeenCalledTimes(1);
    expect(has('onboarding-ready')).toBe(true);
    expect(has('onboarding-keys')).toBe(true);
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('lets the user skip the tools when they cannot be downloaded', async () => {
    const actions = fakeActions();
    jest.mocked(actions.saveProfile).mockResolvedValueOnce({kind: 'error', stage: 'alpine-tools'});
    const {renderer, has, press, enterAccount, startWith} = await render(actions, {
      rootfsInstalled: true,
    });
    // Alpine left installed by a profile reset is used as it is.
    await startWith();
    expect(actions.installRootfs).not.toHaveBeenCalled();
    await enterAccount();
    await press('permissions-continue');

    expect(has('setup-tools-failed')).toBe(true);
    await press('setup-tools-skip');
    expect(actions.saveProfile).toHaveBeenLastCalledWith(
      expect.objectContaining({username: 'vishesh', password: 'correct horse'}),
      expect.objectContaining({skipTools: true}),
    );
    expect(has('onboarding-ready')).toBe(true);
    expect(has('onboarding-keys')).toBe(true);
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('formats native rootfs install progress for onboarding request IDs', () => {
    expect(
      onboardingRootfsInstallDetail(
        {
          status: 'working',
          requestId: 'horus-bootstrap-1',
          stage: 'download',
          downloadedBytes: 50,
          totalBytes: 100,
        },
        ['horus-bootstrap-1', 'horus-import-1'],
      ),
    ).toBe('Downloading Linux… 50%');
    expect(
      onboardingRootfsInstallDetail(
        {status: 'working', requestId: 'horus-import-1', stage: 'extract'},
        ['horus-bootstrap-1', 'horus-import-1'],
      ),
    ).toBe('Unpacking Linux…');
    expect(
      onboardingRootfsInstallDetail(
        {status: 'working', requestId: 'other-request', stage: 'download'},
        ['horus-bootstrap-1', 'horus-import-1'],
      ),
    ).toBeUndefined();
    expect(
      onboardingRootfsInstallDetail({status: 'idle'}, ['horus-bootstrap-1']),
    ).toBeUndefined();
  });
});
