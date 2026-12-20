import React from 'react';
import {Text} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {DesktopShell, type DesktopShellProps} from '../src/desktop/DesktopShell';
import {MacGlassDock} from '../src/desktop/MacDesktopView';
import {ThemeProvider} from '../src/desktop/ThemeContext';
import {
  coachmarkUserKey,
  readMinimizeCoachmarkCount,
  recordMinimizeCoachmarkShown,
  resetMinimizeCoachmarkMemoryForTests,
} from '../src/desktop/desktopPreferences';
import {
  mostRecentWindowForAction,
  windowsForAction,
  type DesktopWindowEntry,
} from '../src/desktop/desktopTypes';
import type {ProfileUser} from '../src/profile/profileStore';

const USER: ProfileUser = {distro: 'alpine', username: 'horus', avatar: 'moth'};

const CLAUDE_OLD: DesktopWindowEntry = {
  id: 'win-claude-old',
  kind: 'terminal',
  title: 'Claude Code',
  subtitle: 'api',
  icon: 'claude',
  toolchain: 'claude',
  state: 'minimized',
  startedAtMs: 1_000,
  lastActiveAtMs: 2_000,
};

const CLAUDE_RECENT: DesktopWindowEntry = {
  id: 'win-claude-recent',
  kind: 'terminal',
  title: 'Claude Code',
  subtitle: 'web',
  icon: 'claude',
  toolchain: 'claude',
  state: 'minimized',
  startedAtMs: 500,
  lastActiveAtMs: 5_000,
};

const CODEX: DesktopWindowEntry = {
  id: 'win-codex',
  kind: 'terminal',
  title: 'Codex',
  icon: 'codex',
  toolchain: 'codex',
  state: 'minimized',
  startedAtMs: 9_000,
};

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

async function render(element: React.ReactElement): Promise<ReactTestRenderer.ReactTestRenderer> {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(<ThemeProvider>{element}</ThemeProvider>);
    await flushMicrotasks();
  });
  return renderer;
}

async function unmount(renderer: ReactTestRenderer.ReactTestRenderer): Promise<void> {
  await ReactTestRenderer.act(async () => {
    renderer.unmount();
    await Promise.resolve();
  });
}

function textOf(node: ReactTestRenderer.ReactTestInstance): string {
  return node
    .findAllByType(Text)
    .map(t => (Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children ?? '')))
    .join(' ');
}

describe('dock window recency helpers', () => {
  test('orders a harness window list active first, then by last use', () => {
    const windows = [CLAUDE_OLD, CODEX, CLAUDE_RECENT];
    expect(windowsForAction(windows, 'claude').map(w => w.id)).toEqual([
      'win-claude-recent',
      'win-claude-old',
    ]);
    expect(
      windowsForAction(windows, 'claude', 'win-claude-old').map(w => w.id),
    ).toEqual(['win-claude-old', 'win-claude-recent']);
    expect(mostRecentWindowForAction(windows, 'codex')?.id).toBe('win-codex');
    expect(mostRecentWindowForAction(windows, 'opencode')).toBeUndefined();
  });
});

describe('MacGlassDock', () => {
  test('tapping a harness with windows reopens the latest; without windows starts a new session', async () => {
    const onLaunch = jest.fn();
    const onFocusWindow = jest.fn();
    const renderer = await render(
      <MacGlassDock
        onFocusWindow={onFocusWindow}
        onLaunch={onLaunch}
        windows={[CLAUDE_OLD, CLAUDE_RECENT]}
      />,
    );
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'dock-app-claude'}).props.onPress();
      renderer.root.findByProps({testID: 'dock-app-codex'}).props.onPress();
    });
    expect(onFocusWindow).toHaveBeenCalledTimes(1);
    expect(onFocusWindow).toHaveBeenCalledWith('win-claude-recent');
    expect(onLaunch).toHaveBeenCalledTimes(1);
    expect(onLaunch).toHaveBeenCalledWith('codex');
    await unmount(renderer);
  });

  test('long-press opens a window menu with New Session; selecting a row switches to it', async () => {
    const onLaunch = jest.fn();
    const onFocusWindow = jest.fn();
    const renderer = await render(
      <MacGlassDock
        maxWindows={4}
        onFocusWindow={onFocusWindow}
        onLaunch={onLaunch}
        windows={[CLAUDE_OLD, CLAUDE_RECENT]}
      />,
    );
    const root = renderer.root;
    expect(root.findAllByProps({testID: 'dock-context-menu'})).toHaveLength(0);
    // Utility items keep plain tap only.
    expect(root.findByProps({testID: 'dock-app-files'}).props.onLongPress).toBeUndefined();

    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'dock-app-claude'}).props.onLongPress();
    });
    const card = root.findByProps({testID: 'dock-context-menu-card'});
    const rows = card
      .findAll(node => typeof node.props.testID === 'string' && node.props.testID.startsWith('dock-menu-window-') && node.props.onPress !== undefined)
      .map(node => node.props.testID);
    expect([...new Set(rows)]).toEqual([
      'dock-menu-window-win-claude-recent',
      'dock-menu-window-win-claude-old',
    ]);
    expect(textOf(card)).toContain('New Session');
    expect(root.findByProps({testID: 'dock-menu-new-session'}).props.disabled).toBe(false);

    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'dock-menu-window-win-claude-old'}).props.onPress();
    });
    expect(onFocusWindow).toHaveBeenCalledWith('win-claude-old');
    expect(root.findAllByProps({testID: 'dock-context-menu'})).toHaveLength(0);

    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'dock-app-claude'}).props.onLongPress();
    });
    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'dock-menu-new-session'}).props.onPress();
    });
    expect(onLaunch).toHaveBeenCalledWith('claude');
    expect(root.findAllByProps({testID: 'dock-context-menu'})).toHaveLength(0);

    // Tap outside dismisses without acting.
    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'dock-app-claude'}).props.onLongPress();
    });
    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'dock-context-menu-backdrop'}).props.onPress();
    });
    expect(root.findAllByProps({testID: 'dock-context-menu'})).toHaveLength(0);
    expect(onLaunch).toHaveBeenCalledTimes(1);
    await unmount(renderer);
  });

  test('New Session is disabled with a reason once the app limit is reached', async () => {
    const onLaunch = jest.fn();
    const renderer = await render(
      <MacGlassDock
        maxWindows={2}
        onFocusWindow={jest.fn()}
        onLaunch={onLaunch}
        windows={[CLAUDE_RECENT, CODEX]}
      />,
    );
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'dock-app-claude'}).props.onLongPress();
    });
    const newSession = renderer.root.findByProps({testID: 'dock-menu-new-session'});
    expect(newSession.props.disabled).toBe(true);
    expect(textOf(renderer.root.findByProps({testID: 'dock-context-menu-card'}))).toContain(
      'App limit reached (2/2)',
    );
    await unmount(renderer);
  });
});

function shellProps(overrides: Partial<DesktopShellProps> = {}): DesktopShellProps {
  return {
    user: USER,
    windows: [],
    initialSnapshot: null,
    loadDeviceSnapshot: jest.fn(async () => null),
    loadSshStatus: jest.fn(async () => 'off' as const),
    loadCoachmarkCount: jest.fn(async () => 0),
    recordCoachmarkShown: jest.fn(async () => 1),
    onLaunch: jest.fn(),
    onFocusWindow: jest.fn(),
    onMinimizeWindow: jest.fn(),
    onCloseWindow: jest.fn(),
    onOpenGithub: jest.fn(),
    onOpenAccount: jest.fn(),
    onConfirmLogout: jest.fn(),
    ...overrides,
  };
}

const ACTIVE_CLAUDE: DesktopWindowEntry = {...CLAUDE_RECENT, state: 'active'};

async function minimizeClaude(
  props: DesktopShellProps,
  after: readonly DesktopWindowEntry[] = [CLAUDE_RECENT],
): Promise<ReactTestRenderer.ReactTestRenderer> {
  const renderer = await render(
    <DesktopShell {...props} activeWindowId={ACTIVE_CLAUDE.id} windows={[ACTIVE_CLAUDE]} />,
  );
  await ReactTestRenderer.act(async () => {
    renderer.update(
      <ThemeProvider>
        <DesktopShell {...props} activeWindowId={undefined} windows={after} />
      </ThemeProvider>,
    );
    await flushMicrotasks();
  });
  return renderer;
}

describe('first-minimize coachmark', () => {
  test('shows after minimizing a harness, records it per user, and dismisses on tap', async () => {
    const props = shellProps();
    const renderer = await minimizeClaude(props);
    const root = renderer.root;
    expect(root.findByProps({testID: 'minimize-coachmark'})).toBeDefined();
    expect(textOf(root.findByProps({testID: 'minimize-coachmark'}))).toContain(
      'Your session is still running.',
    );
    expect(props.loadCoachmarkCount).toHaveBeenCalledWith('alpine:horus');
    expect(props.recordCoachmarkShown).toHaveBeenCalledWith('alpine:horus');

    await ReactTestRenderer.act(async () => {
      root.findByProps({testID: 'minimize-coachmark-backdrop'}).props.onPress();
    });
    expect(root.findAllByProps({testID: 'minimize-coachmark'})).toHaveLength(0);
    await unmount(renderer);
  });

  test('tapping the highlighted chip reopens the window and clears the coachmark', async () => {
    const props = shellProps();
    const renderer = await minimizeClaude(props);
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: `mac-window-pill-${CLAUDE_RECENT.id}`}).props.onPress();
    });
    expect(props.onFocusWindow).toHaveBeenCalledWith(CLAUDE_RECENT.id);
    expect(renderer.root.findAllByProps({testID: 'minimize-coachmark'})).toHaveLength(0);
    await unmount(renderer);
  });

  test('is skipped once the user has seen it twice, and when the window was closed', async () => {
    const seenTwice = shellProps({loadCoachmarkCount: jest.fn(async () => 2)});
    const first = await minimizeClaude(seenTwice);
    expect(first.root.findAllByProps({testID: 'minimize-coachmark'})).toHaveLength(0);
    expect(seenTwice.recordCoachmarkShown).not.toHaveBeenCalled();
    await unmount(first);

    const closed = shellProps();
    const second = await minimizeClaude(closed, []);
    expect(second.root.findAllByProps({testID: 'minimize-coachmark'})).toHaveLength(0);
    expect(closed.recordCoachmarkShown).not.toHaveBeenCalled();
    await unmount(second);
  });
});

describe('MEM widget', () => {
  test('opens memory settings when the shell provides it', async () => {
    const props = shellProps({onOpenMemorySettings: jest.fn()});
    const renderer = await render(<DesktopShell {...props} />);
    const widget = renderer.root.findByProps({testID: 'mac-widget-memory'});
    expect(widget.props.accessibilityRole).toBe('button');
    await ReactTestRenderer.act(async () => {
      widget.props.onPress();
    });
    expect(props.onOpenMemorySettings).toHaveBeenCalledTimes(1);
    expect(props.onLaunch).not.toHaveBeenCalled();
    await unmount(renderer);
  });
});

describe('coachmark persistence', () => {
  beforeEach(() => resetMinimizeCoachmarkMemoryForTests());

  test('keys counts per Linux user and uses the native store when present', async () => {
    expect(coachmarkUserKey(USER)).toBe('alpine:horus');
    const store = new Map<string, number>();
    const native = {
      getMinimizeCoachmarkCount: jest.fn(async (key: string) => store.get(key) ?? 0),
      recordMinimizeCoachmarkShown: jest.fn(async (key: string) => {
        const next = (store.get(key) ?? 0) + 1;
        store.set(key, next);
        return next;
      }),
    };
    expect(await recordMinimizeCoachmarkShown('alpine:horus', native)).toBe(1);
    expect(await recordMinimizeCoachmarkShown('alpine:horus', native)).toBe(2);
    expect(await readMinimizeCoachmarkCount('alpine:horus', native)).toBe(2);
    expect(await readMinimizeCoachmarkCount('debian:nefer', native)).toBe(0);
  });

  test('falls back to an in-memory count without the native store', async () => {
    expect(await readMinimizeCoachmarkCount('alpine:horus', null)).toBe(0);
    await recordMinimizeCoachmarkShown('alpine:horus', null);
    expect(await readMinimizeCoachmarkCount('alpine:horus', null)).toBe(1);
  });

  test('Files, Settings, the picker and napped apps do not use up the app limit', async () => {
    const renderer = await render(
      <MacGlassDock
        maxWindows={2}
        onFocusWindow={jest.fn()}
        onLaunch={jest.fn()}
        windows={[
          CLAUDE_RECENT,
          {...CODEX, state: 'hibernated'},
          {id: 'win-files', kind: 'files', title: 'Files', icon: 'files', state: 'minimized'},
          {id: 'win-settings', kind: 'settings', title: 'Settings', icon: 'settings', state: 'minimized'},
          {id: 'win-projects', kind: 'projects', title: 'Claude Code', icon: 'projects', state: 'minimized'},
        ]}
      />,
    );
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'dock-app-claude'}).props.onLongPress();
    });
    expect(renderer.root.findByProps({testID: 'dock-menu-new-session'}).props.disabled).toBe(false);
    await unmount(renderer);
  });
});

describe('window strip', () => {
  test('pills share the strip so a 4th window is not scrolled out of sight', async () => {
    const windows = [
      CLAUDE_RECENT,
      CODEX,
      {...CODEX, id: 'win-shell', title: 'Bare terminal', icon: 'shell' as const, toolchain: 'shell' as const},
      {...CODEX, id: 'win-opencode', title: 'OpenCode', icon: 'opencode' as const, toolchain: 'opencode' as const},
    ];
    const renderer = await render(<DesktopShell {...shellProps({windows})} />);
    const strip = renderer.root.findAll(node => node.props.horizontal === true && typeof node.props.onLayout === 'function')[0];
    await ReactTestRenderer.act(async () => {
      strip.props.onLayout({nativeEvent: {layout: {x: 90, y: 0, width: 300, height: 30}}});
    });
    const maxWidth = (id: string) => {
      const pill = renderer.root.findAll(node => node.props.testID === `mac-window-pill-${id}` && node.props.style !== undefined)[0];
      return ([] as unknown[]).concat(pill.props.style).flat(Infinity)
        .reduce<number | undefined>((width, entry) => (entry !== null && typeof entry === 'object' && 'maxWidth' in entry ? (entry as {maxWidth: number}).maxWidth : width), undefined);
    };
    // (300 - 3 gaps of 6) / 4 = 70
    for (const win of windows) expect(maxWidth(win.id)).toBe(70);
    await unmount(renderer);
  });

  test('a lowered app limit leaves apps running and marks the count as over', async () => {
    const windows = [CLAUDE_RECENT, CODEX];
    const colorOf = (renderer: ReactTestRenderer.ReactTestRenderer) =>
      ([] as unknown[]).concat(renderer.root.findByProps({testID: 'mac-windows-count'}).props.style).flat(Infinity)
        .reduce<string | undefined>((color, entry) => (entry !== null && typeof entry === 'object' && 'color' in entry ? (entry as {color: string}).color : color), undefined);

    const within = await render(<DesktopShell {...shellProps({windows, maxWindows: 2})} />);
    const withinCount = within.root.findByProps({testID: 'mac-windows-count'});
    expect(textOf(withinCount)).toBe('APPS 2 / 2');
    expect(withinCount.props.accessibilityLabel).toBe('2 of 2 apps running');
    const normalColor = colorOf(within);
    await unmount(within);

    const over = await render(<DesktopShell {...shellProps({windows, maxWindows: 1})} />);
    const overCount = over.root.findByProps({testID: 'mac-windows-count'});
    expect(textOf(overCount)).toBe('APPS 2 / 1');
    expect(overCount.props.accessibilityLabel).toBe('2 apps running, limit 1. New apps wait until one closes.');
    expect(colorOf(over)).not.toBe(normalColor);
    // Nothing is closed for the user: both windows keep their pills.
    expect(over.root.findAll(node => node.props.testID === 'mac-window-pill-win-codex').length).toBeGreaterThan(0);
    expect(over.root.findAll(node => node.props.testID === `mac-window-pill-${CLAUDE_RECENT.id}`).length).toBeGreaterThan(0);
    await unmount(over);
  });
});
