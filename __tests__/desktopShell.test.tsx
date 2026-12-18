import React from 'react';
import {Text} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {DesktopShell, type DesktopShellProps} from '../src/desktop/DesktopShell';
import {ThemeProvider, useDesktopPreferences} from '../src/desktop/ThemeContext';
import type {DesktopWindowEntry} from '../src/desktop/desktopTypes';
import type {DeviceSnapshot} from '../src/device/deviceSnapshot';
import type {ProfileUser} from '../src/profile/profileStore';

const GIB = 1024 ** 3;

const SAMPLE_USER: ProfileUser = {
  distro: 'alpine',
  username: 'horus',
  avatar: 'moth',
};

const OTHER_USER: ProfileUser = {
  distro: 'debian',
  username: 'nefer',
  avatar: 'bird-skull',
};

const SAMPLE_SNAPSHOT: DeviceSnapshot = {
  freeStorageBytes: 24 * GIB,
  totalStorageBytes: 128 * GIB,
  freeMemoryBytes: 2.5 * GIB,
  totalMemoryBytes: 6 * GIB,
  wifiConnected: true,
  online: true,
  networkType: 'wifi',
  batteryPercent: 82,
  batteryCharging: true,
  batteryTempC: 34.6,
  cpuCores: 8,
  cpuArch: 'arm64',
  kernelVersion: '4.14.357-perf-g10ff71ad6aa0',
  uptimeSeconds: 3 * 86400 + 14 * 3600,
  deviceModel: 'M2101K6P',
  androidVersion: '16',
  capturedAtMs: 1_700_000_000_000,
};

const SAMPLE_WINDOWS: readonly DesktopWindowEntry[] = [
  {
    id: 'win-claude',
    kind: 'terminal',
    title: 'Claude Code',
    subtitle: '~/workspace',
    icon: 'claude',
    toolchain: 'claude',
    sessionId: 'sess-1',
    cwd: '/workspace',
    state: 'minimized',
    startedAtMs: 1_700_000_000_000,
  },
  {
    id: 'win-opencode',
    kind: 'terminal',
    title: 'OpenCode',
    subtitle: 'parked',
    icon: 'opencode',
    toolchain: 'opencode',
    cwd: '/workspace/app',
    state: 'hibernated',
    startedAtMs: 1_700_000_010_000,
  },
];

function collectText(node: ReactTestRenderer.ReactTestInstance): string {
  return node
    .findAllByType(Text)
    .map(t => (Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children ?? '')))
    .join(' ');
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

function LayoutSetter({layout}: Readonly<{layout: 'mac' | 'xp'}>): null {
  const {setLayout} = useDesktopPreferences();
  React.useEffect(() => {
    setLayout(layout);
  }, [layout, setLayout]);
  return null;
}

function makeProps(overrides: Partial<DesktopShellProps> = {}): DesktopShellProps {
  return {
    user: SAMPLE_USER,
    otherUsers: [OTHER_USER],
    windows: SAMPLE_WINDOWS,
    initialSnapshot: SAMPLE_SNAPSHOT,
    loadDeviceSnapshot: jest.fn(async () => SAMPLE_SNAPSHOT),
    loadSshStatus: jest.fn(async () => 'listening' as const),
    onLaunch: jest.fn(),
    onFocusWindow: jest.fn(),
    onMinimizeWindow: jest.fn(),
    onCloseWindow: jest.fn(),
    onOpenGithub: jest.fn(),
    onOpenAccount: jest.fn(),
    onSwitchDistro: jest.fn(),
    onConfirmLogout: jest.fn(),
    ...overrides,
  };
}

describe('DesktopShell', () => {
  test('default macOS layout renders top bar, Omarchy widgets, Glass Dock, and NO desktop icons', async () => {
    const props = makeProps();
    let renderer!: ReactTestRenderer.ReactTestRenderer;

    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <DesktopShell {...props} />
        </ThemeProvider>,
      );
      await flushMicrotasks();
    });

    const root = renderer.root;
    expect(root.findByProps({testID: 'mac-desktop-view'})).toBeDefined();
    expect(root.findByProps({testID: 'mac-top-bar'})).toBeDefined();
    expect(root.findByProps({testID: 'mac-menu-trigger'})).toBeDefined();
    expect(root.findByProps({testID: 'mac-omarchy-widgets'})).toBeDefined();
    expect(root.findByProps({testID: 'mac-glass-dock'})).toBeDefined();

    // All 6 dock icons exist
    expect(root.findByProps({testID: 'dock-app-claude'})).toBeDefined();
    expect(root.findByProps({testID: 'dock-app-codex'})).toBeDefined();
    expect(root.findByProps({testID: 'dock-app-opencode'})).toBeDefined();
    expect(root.findByProps({testID: 'dock-app-shell'})).toBeDefined();
    expect(root.findByProps({testID: 'dock-app-files'})).toBeDefined();
    expect(root.findByProps({testID: 'dock-app-settings'})).toBeDefined();

    // NO desktop icon stacks on macOS layout
    expect(root.findAllByProps({testID: 'xp-desktop-view'})).toHaveLength(0);
    expect(root.findAllByProps({testID: 'xp-harness-stack'})).toHaveLength(0);
    expect(root.findAllByProps({testID: 'xp-utility-stack'})).toHaveLength(0);
    expect(root.findAllByProps({testID: 'xp-icon-claude'})).toHaveLength(0);

    // NO logout button on top bar
    const topBarText = collectText(root.findByProps({testID: 'mac-top-bar'}));
    expect(topBarText.toLowerCase()).not.toContain('log out');
    expect(topBarText.toLowerCase()).not.toContain('logout');

    // Dock launches work; Claude already has a window, so its icon reopens it
    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'dock-app-claude'}).props.onPress();
      root.findByProps({testID: 'dock-app-codex'}).props.onPress();
      root.findByProps({testID: 'dock-app-files'}).props.onPress();
      root.findByProps({testID: 'dock-app-settings'}).props.onPress();
    });
    expect(props.onFocusWindow).toHaveBeenCalledWith('win-claude');
    expect(props.onLaunch).toHaveBeenNthCalledWith(1, 'codex');
    expect(props.onLaunch).toHaveBeenNthCalledWith(2, 'files');
    expect(props.onLaunch).toHaveBeenNthCalledWith(3, 'settings');

    // Window strip focuses running and parked windows
    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'mac-window-pill-win-opencode'}).props.onPress();
    });
    expect(props.onFocusWindow).toHaveBeenCalledWith('win-opencode');

    // GitHub widget invokes onOpenGithub
    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'mac-widget-github'}).props.onPress();
    });
    expect(props.onOpenGithub).toHaveBeenCalledTimes(1);

    // Enriched telemetry widgets render live hardware/system readouts and open quick targets
    const widgetsText = collectText(root.findByProps({testID: 'mac-omarchy-widgets'}));
    expect(widgetsText).toContain('8c · arm64');
    expect(widgetsText).toContain('4.14.357');
    expect(widgetsText).toContain('Android 16');
    expect(widgetsText).toContain('UP 3d 14h');
    expect(widgetsText).toContain('34.6°C');
    expect(widgetsText).toContain('Charging');
    expect(widgetsText).toContain('SSH :8022');
    expect(root.findByProps({testID: 'mac-widget-memory'})).toBeDefined();
    expect(root.findByProps({testID: 'mac-widget-storage'})).toBeDefined();
    expect(root.findByProps({testID: 'mac-widget-power'})).toBeDefined();

    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'mac-widget-storage'}).props.onPress();
      root.findByProps({testID: 'mac-widget-memory'}).props.onPress();
    });
    expect(props.onLaunch).toHaveBeenNthCalledWith(4, 'files');
    expect(props.onLaunch).toHaveBeenNthCalledWith(5, 'settings');
    expect(
      root.findByProps({testID: 'mac-widget-memory'}).props.accessibilityLabel,
    ).toContain('Open memory settings');

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await Promise.resolve();
    });
  });

  test('XP layout renders telemetry bar, bottom-anchored icon stacks, and clean Start taskbar with NO Settings/Logout buttons', async () => {
    const props = makeProps();
    let renderer!: ReactTestRenderer.ReactTestRenderer;

    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider initialPreferences={{layout: 'xp'}}>
          <LayoutSetter layout="xp" />
          <DesktopShell {...props} />
        </ThemeProvider>,
      );
      await flushMicrotasks();
    });

    const root = renderer.root;
    expect(root.findByProps({testID: 'xp-desktop-view'})).toBeDefined();
    expect(root.findAllByProps({testID: 'mac-desktop-view'})).toHaveLength(0);

    // Top telemetry bar shows RAM and DISK and NO logout button
    const statusBar = root.findByProps({testID: 'xp-status-bar'});
    const statusText = collectText(statusBar);
    expect(statusText).toContain('RAM');
    expect(statusText).toContain('DISK');
    expect(statusText.toLowerCase()).not.toContain('log out');
    expect(statusText.toLowerCase()).not.toContain('logout');

    // Bottom-left harness stack
    const harnessStack = root.findByProps({testID: 'xp-harness-stack'});
    expect(harnessStack.findByProps({testID: 'xp-icon-claude'})).toBeDefined();
    expect(harnessStack.findByProps({testID: 'xp-icon-codex'})).toBeDefined();
    expect(harnessStack.findByProps({testID: 'xp-icon-opencode'})).toBeDefined();
    expect(harnessStack.findByProps({testID: 'xp-icon-shell'})).toBeDefined();

    // Bottom-right utility stack
    const utilityStack = root.findByProps({testID: 'xp-utility-stack'});
    expect(utilityStack.findByProps({testID: 'xp-icon-files'})).toBeDefined();
    expect(utilityStack.findByProps({testID: 'xp-icon-settings'})).toBeDefined();

    // Clean bottom Start taskbar with window tabs and STRICTLY NO Settings/Logout buttons
    const taskbar = root.findByProps({testID: 'xp-taskbar'});
    expect(taskbar.findByProps({testID: 'xp-start-button'})).toBeDefined();
    expect(taskbar.findByProps({testID: 'xp-window-tab-win-claude'})).toBeDefined();
    expect(taskbar.findByProps({testID: 'xp-window-tab-win-opencode'})).toBeDefined();
    const taskbarText = collectText(taskbar).toLowerCase();
    expect(taskbarText).not.toContain('settings');
    expect(taskbarText).not.toContain('log out');
    expect(taskbarText).not.toContain('logout');

    // Clicking XP icon and window tab
    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'xp-icon-codex'}).props.onPress();
      root.findByProps({testID: 'xp-window-tab-win-claude'}).props.onPress();
    });
    expect(props.onLaunch).toHaveBeenCalledWith('codex');
    expect(props.onFocusWindow).toHaveBeenCalledWith('win-claude');

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await Promise.resolve();
    });
  });

  test('opening Horus Menu exposes Logout & Lock, which opens LogoutConfirmModal and invokes onConfirmLogout', async () => {
    const onConfirmLogout = jest.fn();
    const props = makeProps({onConfirmLogout});
    let renderer!: ReactTestRenderer.ReactTestRenderer;

    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <DesktopShell {...props} />
        </ThemeProvider>,
      );
      await flushMicrotasks();
    });

    const root = renderer.root;
    expect(root.findAllByProps({testID: 'horus-menu-popover'})).toHaveLength(0);
    expect(root.findAllByProps({testID: 'logout-confirm-modal'})).toHaveLength(0);

    // Open Horus Menu from top bar trigger
    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'mac-menu-trigger'}).props.onPress();
    });
    expect(root.findByProps({testID: 'horus-menu-popover'})).toBeDefined();
    expect(root.findByProps({testID: 'horus-menu-logout'})).toBeDefined();
    expect(root.findByProps({testID: 'horus-menu-switch-debian'})).toBeDefined();

    // Settings and Files live in the dock, not the menu.
    expect(root.findAllByProps({testID: 'horus-menu-settings'})).toHaveLength(0);
    expect(root.findAllByProps({testID: 'horus-menu-files'})).toHaveLength(0);

    // Tap Modify account inside Horus Menu -> invokes onOpenAccount and closes the menu
    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'horus-menu-account'}).props.onPress();
    });
    expect(props.onOpenAccount).toHaveBeenCalled();
    expect(root.findAllByProps({testID: 'horus-menu-popover'})).toHaveLength(0);

    // Reopen Horus Menu -> tap Log Out & Lock -> opens LogoutConfirmModal
    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'mac-menu-trigger'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'horus-menu-logout'}).props.onPress();
    });
    expect(root.findByProps({testID: 'logout-confirm-modal'})).toBeDefined();
    expect(onConfirmLogout).not.toHaveBeenCalled();

    // Cancel closes without logging out
    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'logout-cancel'}).props.onPress();
    });
    expect(root.findAllByProps({testID: 'logout-confirm-modal'})).toHaveLength(0);
    expect(onConfirmLogout).not.toHaveBeenCalled();

    // Reopen menu -> Log Out & Lock -> Confirm invokes onConfirmLogout
    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'mac-menu-trigger'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'horus-menu-logout'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'logout-confirm'}).props.onPress();
      await Promise.resolve();
    });
    expect(onConfirmLogout).toHaveBeenCalledTimes(1);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await Promise.resolve();
    });
  });

  test('focusing a window renders DesktopWindowFrame with working Minimize and Close buttons', async () => {
    const onMinimizeWindow = jest.fn();
    const onCloseWindow = jest.fn();
    const activeWindow: DesktopWindowEntry = {
      ...SAMPLE_WINDOWS[0],
      state: 'active',
    };
    const props = makeProps({
      windows: [activeWindow, SAMPLE_WINDOWS[1]],
      activeWindowId: activeWindow.id,
      onMinimizeWindow,
      onCloseWindow,
    });
    let renderer!: ReactTestRenderer.ReactTestRenderer;

    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <DesktopShell {...props}>
            <Text testID="mock-window-body">Terminal Content</Text>
          </DesktopShell>
        </ThemeProvider>,
      );
      await flushMicrotasks();
    });

    const root = renderer.root;
    expect(root.findByProps({testID: 'desktop-background-layer'}).props.pointerEvents).toBe('none');
    expect(root.findByProps({testID: 'desktop-window-frame'})).toBeDefined();
    expect(root.findByProps({testID: 'mock-window-body'}).props.children).toBe('Terminal Content');

    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'window-minimize'}).props.onPress();
    });
    expect(onMinimizeWindow).toHaveBeenCalledWith('win-claude');
    expect(root.findAllByProps({testID: 'horus-menu-popover'})).toHaveLength(0);

    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'window-close'}).props.onPress();
    });
    expect(onCloseWindow).toHaveBeenCalledWith('win-claude');

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await Promise.resolve();
    });
  });

  test('terminal windows open fullscreen without the dock; other windows keep it', async () => {
    const terminalWindow: DesktopWindowEntry = {...SAMPLE_WINDOWS[0], state: 'active'};
    const filesWindow: DesktopWindowEntry = {
      id: 'win-files',
      kind: 'files',
      title: 'Files',
      icon: 'files',
      state: 'active',
    };
    let renderer!: ReactTestRenderer.ReactTestRenderer;

    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <DesktopShell
            {...makeProps({windows: [terminalWindow], activeWindowId: terminalWindow.id})}>
            <Text>Terminal Content</Text>
          </DesktopShell>
        </ThemeProvider>,
      );
      await flushMicrotasks();
    });

    expect(renderer.root.findAllByProps({testID: 'window-bottom-chrome'})).toHaveLength(0);
    expect(renderer.root.findByProps({testID: 'window-minimize'})).toBeDefined();

    await ReactTestRenderer.act(async () => {
      renderer.update(
        <ThemeProvider>
          <DesktopShell
            {...makeProps({windows: [filesWindow], activeWindowId: filesWindow.id})}>
            <Text>Files Content</Text>
          </DesktopShell>
        </ThemeProvider>,
      );
      await flushMicrotasks();
    });

    expect(renderer.root.findAllByProps({testID: 'window-bottom-chrome'}).length).toBeGreaterThan(0);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await Promise.resolve();
    });
  });

  test('renders hibernationNotice toast and accountIntro banner when provided', async () => {
    const onOpenIntro = jest.fn();
    const onDismissIntro = jest.fn();
    const onDismissNotice = jest.fn();
    const props = makeProps({
      accountIntro: {
        onOpen: onOpenIntro,
        onDismiss: onDismissIntro,
        addableDistro: 'debian',
      },
      hibernationNotice: 'Parked idle OpenCode to free RAM',
      onDismissHibernationNotice: onDismissNotice,
    });
    let renderer!: ReactTestRenderer.ReactTestRenderer;

    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <DesktopShell {...props} />
        </ThemeProvider>,
      );
      await flushMicrotasks();
    });

    const root = renderer.root;
    const notice = root.findByProps({testID: 'desktop-hibernation-notice'});
    expect(collectText(notice)).toContain('Parked idle OpenCode to free RAM');
    await ReactTestRenderer.act(async () => {
      notice.props.onPress();
    });
    expect(onDismissNotice).toHaveBeenCalledTimes(1);

    expect(root.findByProps({testID: 'desktop-account-intro'})).toBeDefined();
    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'desktop-account-intro-open'}).props.onPress();
      root.findByProps({testID: 'desktop-account-intro-dismiss'}).props.onPress();
    });
    expect(onOpenIntro).toHaveBeenCalledTimes(1);
    expect(onDismissIntro).toHaveBeenCalledTimes(1);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await Promise.resolve();
    });
  });

  test('macOS telemetry widgets degrade gracefully with minimal or null DeviceSnapshot', async () => {
    const minimalSnapshot: DeviceSnapshot = {
      freeStorageBytes: 12 * GIB,
      totalStorageBytes: 64 * GIB,
      freeMemoryBytes: 1.5 * GIB,
      totalMemoryBytes: 4 * GIB,
      wifiConnected: false,
      online: false,
      batteryPercent: 45,
      capturedAtMs: 1_700_000_000_000,
    };
    const props = makeProps({
      initialSnapshot: minimalSnapshot,
      loadDeviceSnapshot: jest.fn(async () => minimalSnapshot),
      loadSshStatus: jest.fn(async () => 'off' as const),
    });
    let renderer!: ReactTestRenderer.ReactTestRenderer;

    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <DesktopShell {...props} />
        </ThemeProvider>,
      );
      await flushMicrotasks();
    });

    const widgetsText = collectText(renderer.root.findByProps({testID: 'mac-omarchy-widgets'}));
    expect(widgetsText).not.toContain('NaN');
    expect(widgetsText).not.toContain('undefined');
    expect(widgetsText).toContain('Offline');
    expect(widgetsText).toContain('SSH off');
    expect(widgetsText).toContain('Battery');
    expect(widgetsText).toContain('Linux');

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await Promise.resolve();
    });
  });
});
