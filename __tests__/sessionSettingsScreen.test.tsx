import React from 'react';
import {BackHandler, Text} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {DEFAULT_MEMORY_POLICY, type MemoryPolicyResult} from '../src/desktop/desktopPreferences';
import {SessionSettingsScreen, type SessionSettingsScreenProps} from '../src/ui/SessionSettingsScreen';
import type {SessionSettingsResult, ZshThemeId} from '../src/terminal/session/sessionSettings';

function settings(limit: number, zshTheme: ZshThemeId = 'duellj'): SessionSettingsResult {
  return {
    kind: 'success',
    settings: {
      maxConcurrentSessions: limit,
      minConcurrentSessions: 1,
      maxSupportedConcurrentSessions: 4,
      zshTheme,
    },
  };
}

function defaultProps(overrides: Partial<SessionSettingsScreenProps> = {}): SessionSettingsScreenProps {
  return {
    onBack: jest.fn(),
    appVersion: '2.0.0',
    readSettings: jest.fn(async () => settings(2, 'duellj')),
    readMemoryPolicy: jest.fn(async (): Promise<MemoryPolicyResult> => ({
      kind: 'success',
      policy: {...DEFAULT_MEMORY_POLICY, lowMemoryMode: 'auto', maxConcurrentSessions: 2},
    })),
    readRemote: jest.fn(async () => ({
      kind: 'success' as const,
      snapshot: {enabled: false, state: 'stopped' as const, detail: '', port: 8022, computers: []},
    })),
    readDownloads: jest.fn(async () => ({kind: 'success' as const, sources: {}})),
    backgroundActions: {
      read: jest.fn(async () => ({notifications: true, batteryUnrestricted: true})),
      requestNotifications: jest.fn(async () => undefined),
      requestBattery: jest.fn(async () => undefined),
    },
    ...overrides,
  };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

async function press(renderer: ReactTestRenderer.ReactTestRenderer, testID: string): Promise<void> {
  await ReactTestRenderer.act(async () => {
    const targets = renderer.root.findAll(
      node => node.props.testID === testID && typeof node.props.onPress === 'function',
    );
    expect(targets.length).toBeGreaterThan(0);
    targets[0].props.onPress();
    await flush();
  });
}

const exists = (renderer: ReactTestRenderer.ReactTestRenderer, testID: string) =>
  renderer.root.findAllByProps({testID}).length > 0;

function textInside(node: ReactTestRenderer.ReactTestInstance): string {
  return node
    .findAllByType(Text)
    .map(t => (Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children ?? '')))
    .join(' ');
}

describe('SessionSettingsScreen (Direction A System Settings)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('renders top-level System Settings list with live summaries and conditional Needs you notice', async () => {
    const props = defaultProps({
      user: {distro: 'alpine', username: 'stan', avatar: 'moth'},
      githubAccount: {username: '0x1379'},
      backgroundActions: {
        read: jest.fn(async () => ({notifications: true, batteryUnrestricted: false})),
        requestNotifications: jest.fn(async () => undefined),
        requestBattery: jest.fn(async () => undefined),
      },
    });
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<SessionSettingsScreen {...props} />);
      await flush();
    });

    expect(exists(renderer, 'settings-list-page')).toBe(true);
    expect(exists(renderer, 'settings-needs-you')).toBe(true);
    expect(renderer.root.findByProps({testID: 'settings-nav-appearance-value'}).props.children).toBe(
      'Horus, art',
    );
    expect(renderer.root.findByProps({testID: 'settings-nav-memory-value'}).props.children).toBe(
      'Auto, 2',
    );
    expect(renderer.root.findByProps({testID: 'settings-nav-terminal-value'}).props.children).toBe(
      'duellj',
    );
    expect(renderer.root.findByProps({testID: 'settings-nav-background-value'}).props.children).toBe(
      '1 of 2 on',
    );
    expect(renderer.root.findByProps({testID: 'settings-nav-remote-value'}).props.children).toBe(
      'Off',
    );
    expect(renderer.root.findByProps({testID: 'settings-nav-downloads-value'}).props.children).toBe(
      'Worldwide',
    );
    expect(renderer.root.findByProps({testID: 'settings-nav-accounts-value'}).props.children).toBe(
      'stan, @0x1379',
    );
    expect(renderer.root.findByProps({testID: 'settings-nav-help-value'}).props.children).toBe(
      '2.0.0',
    );

    // Tapping Allow… in Needs you drills straight into Background page.
    await press(renderer, 'settings-needs-you-allow');
    expect(exists(renderer, 'settings-page-background')).toBe(true);

    // "‹ Settings" returns to the list.
    await press(renderer, 'settings-back');
    expect(exists(renderer, 'settings-list-page')).toBe(true);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('hardware back pops a sub-page before closing Settings', async () => {
    let hardwareBack: (() => boolean | null | undefined) | undefined;
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      hardwareBack = () => handler({} as never);
      return {remove: jest.fn()};
    });

    const onBack = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<SessionSettingsScreen {...defaultProps({onBack})} />);
      await flush();
    });

    await press(renderer, 'settings-nav-appearance');
    expect(exists(renderer, 'settings-page-appearance')).toBe(true);

    await ReactTestRenderer.act(async () => {
      hardwareBack?.();
      await flush();
    });
    expect(onBack).not.toHaveBeenCalled();
    expect(exists(renderer, 'settings-list-page')).toBe(true);

    await ReactTestRenderer.act(async () => {
      hardwareBack?.();
    });
    expect(onBack).toHaveBeenCalledTimes(1);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('reports page changes so a reopened window can restore the page', async () => {
    const onPageChange = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <SessionSettingsScreen {...defaultProps({initialPage: 'memory', onPageChange})} />,
      );
      await flush();
    });
    expect(onPageChange).toHaveBeenLastCalledWith('memory');

    await press(renderer, 'settings-back');
    await press(renderer, 'settings-nav-appearance');
    expect(onPageChange).toHaveBeenLastCalledWith('appearance');

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('Memory & apps page uses Always/Never labels, saves Apps at once, and notifies session limit sync', async () => {
    const readSettings = jest.fn(async () => settings(1));
    const saveLimit = jest.fn(async (limit: number) => settings(limit));
    const onSessionLimitChange = jest.fn();
    const saveMemoryPolicy = jest.fn(async (): Promise<MemoryPolicyResult> => ({kind: 'error'}));

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <SessionSettingsScreen
          {...defaultProps({
            initialPage: 'memory',
            onSessionLimitChange,
            readSettings,
            saveLimit,
            saveMemoryPolicy,
          })}
        />,
      );
      await flush();
    });

    // Low-RAM labels use Always / Never while keeping on / off IDs.
    expect(textInside(renderer.root.findByProps({testID: 'settings-low-ram-on'}))).toContain('Always');
    expect(textInside(renderer.root.findByProps({testID: 'settings-low-ram-off'}))).toContain('Never');

    // Failed memory save shows error Notice instead of faking success.
    await press(renderer, 'settings-low-ram-on');
    expect(exists(renderer, 'settings-memory-error')).toBe(true);

    // Apps at once saves and calls onSessionLimitChange so desktop maxWindows stays synced.
    expect(renderer.root.findByProps({testID: 'settings-session-limit-current'}).props.children).toContain('1 app');
    await press(renderer, 'settings-session-limit-3');
    expect(saveLimit).toHaveBeenCalledWith(3);
    expect(onSessionLimitChange).toHaveBeenCalledWith(3);
    expect(renderer.root.findByProps({testID: 'settings-session-limit-current'}).props.children).toContain('3 apps');

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('Appearance page drops Desktop layout and exposes theme tiles and wallpaper radios', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <SessionSettingsScreen {...defaultProps({initialPage: 'appearance'})} />,
      );
      await flush();
    });

    expect(exists(renderer, 'settings-layout-mac')).toBe(false);
    expect(exists(renderer, 'settings-layout-xp')).toBe(false);
    expect(exists(renderer, 'settings-theme-horus')).toBe(true);
    expect(exists(renderer, 'settings-theme-tokyo-night')).toBe(true);
    expect(exists(renderer, 'settings-wallpaper-toggle')).toBe(true);
    expect(exists(renderer, 'settings-wallpaper-theme')).toBe(true);
    expect(exists(renderer, 'settings-wallpaper-solid')).toBe(true);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('Terminal page shows the saved zsh theme and saves a new one', async () => {
    const saveZshTheme = jest.fn(async (theme: ZshThemeId) => settings(2, theme));
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <SessionSettingsScreen
          {...defaultProps({
            initialPage: 'terminal',
            readSettings: async () => settings(2, 'minimal'),
            saveZshTheme,
          })}
        />,
      );
      await flush();
    });

    const option = (id: string) => renderer.root.findByProps({testID: `settings-zsh-theme-${id}`});
    const options = () =>
      renderer.root.findAll(
        node =>
          typeof node.props.testID === 'string' &&
          /^settings-zsh-theme-(duellj|robbyrussell|minimal|agnoster)$/.test(node.props.testID) &&
          typeof node.type === 'function',
      );

    expect(option('current').props.accessibilityLabel).toBe('Shell theme, minimal');
    expect(options()).toHaveLength(0);

    await press(renderer, 'settings-zsh-theme-current');
    expect(option('minimal').props.accessibilityState).toMatchObject({checked: true});
    expect(option('duellj').props.accessibilityState).toMatchObject({checked: false});

    await press(renderer, 'settings-zsh-theme-minimal');
    expect(saveZshTheme).not.toHaveBeenCalled();

    await press(renderer, 'settings-zsh-theme-current');
    await press(renderer, 'settings-zsh-theme-agnoster');
    expect(saveZshTheme).toHaveBeenCalledWith('agnoster');
    expect(option('current').props.accessibilityLabel).toBe('Shell theme, agnoster');
    expect(options()).toHaveLength(0);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('Accounts opens account windows, and Help & about shows the version and external links', async () => {
    const onOpenAccount = jest.fn();
    const onOpenGithub = jest.fn();
    const openUrl = jest.fn(async () => undefined);

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <SessionSettingsScreen
          {...defaultProps({
            appVersion: '2.4.0',
            githubAccount: {username: '0x1379'},
            onOpenAccount,
            onOpenGithub,
            openUrl,
            user: {distro: 'alpine', username: 'stan', avatar: 'moth'},
          })}
        />,
      );
      await flush();
    });

    await press(renderer, 'settings-nav-accounts');
    await press(renderer, 'settings-account-linux');
    await press(renderer, 'settings-account-github');
    expect(onOpenAccount).toHaveBeenCalledTimes(1);
    expect(onOpenGithub).toHaveBeenCalledTimes(1);

    await press(renderer, 'settings-back');
    await press(renderer, 'settings-nav-help');
    expect(renderer.root.findByProps({testID: 'settings-app-version-value'}).props.children).toBe(
      '2.4.0',
    );
    await press(renderer, 'settings-docs');
    expect(openUrl).toHaveBeenCalledWith('https://www.scariflabs.com/horus/docs');
    await press(renderer, 'settings-wallpaper-credit');
    expect(openUrl).toHaveBeenLastCalledWith('https://twitter.com/_OAK200');

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });
});
