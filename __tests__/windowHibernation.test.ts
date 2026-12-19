import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import {
  DEFAULT_MEMORY_POLICY,
  type MemoryPolicy,
  type OomExitDiagnostic,
} from '../src/desktop/desktopPreferences';
import {
  buildResumeCommand,
  formatOomDiagnosticSummary,
  HIBERNATION_AVAIL_MEMORY_THRESHOLD_BYTES,
  hibernateWindowRecord,
  isHeavyBunHarness,
  pickHibernationCandidate,
  resumeWindowRecord,
  type DesktopWindowRecord,
} from '../src/desktop/windowHibernation';
import {AppExitedOverlay} from '../src/terminal/AppExitedOverlay';
import {
  buildZshCommand,
  buildZshScriptCommand,
  CLAUDE_COMMAND,
  shellQuote,
} from '../src/terminal/commandFactory';

const ONE_MIB = 1024 * 1024;

function makePolicy(overrides: Partial<MemoryPolicy> = {}): MemoryPolicy {
  return {
    ...DEFAULT_MEMORY_POLICY,
    ...overrides,
  };
}

function makeWindow(
  overrides: Partial<DesktopWindowRecord> & Pick<DesktopWindowRecord, 'id' | 'appId'>,
): DesktopWindowRecord {
  return {
    title: overrides.appId,
    state: 'minimized',
    startedAtMs: 1_000,
    ...overrides,
  };
}

describe('isHeavyBunHarness', () => {
  test('identifies Claude Code and OpenCode as heavy Bun harnesses', () => {
    expect(isHeavyBunHarness('claude')).toBe(true);
    expect(isHeavyBunHarness('opencode')).toBe(true);
    expect(isHeavyBunHarness('codex')).toBe(false);
    expect(isHeavyBunHarness('shell')).toBe(false);
    expect(isHeavyBunHarness('github')).toBe(false);
    expect(isHeavyBunHarness('files')).toBe(false);
    expect(isHeavyBunHarness('settings')).toBe(false);
    expect(isHeavyBunHarness(undefined)).toBe(false);
    expect(isHeavyBunHarness(null)).toBe(false);
  });
});

describe('buildResumeCommand', () => {
  test('builds native resume commands with properly quoted directories', () => {
    const dir = "/workspace/projects/it's a repo";
    const quoted = shellQuote(dir);

    expect(buildResumeCommand('claude', dir)).toBe(
      buildZshCommand(`mkdir -p ${quoted} && cd ${quoted} && exec ${CLAUDE_COMMAND} --continue`),
    );
    expect(buildResumeCommand('codex', dir)).toBe(
      buildZshCommand(`mkdir -p ${quoted} && cd ${quoted} && exec codex resume --last`),
    );
    expect(buildResumeCommand('opencode', dir)).toBe(
      buildZshScriptCommand(`mkdir -p ${quoted} && cd ${quoted} && exec opencode --continue`),
    );
    expect(buildResumeCommand('shell', dir)).toBe(
      buildZshCommand(`mkdir -p ${quoted} && cd ${quoted} && exec zsh -l`),
    );
  });

  test('defaults missing or blank cwd to /workspace', () => {
    const quotedDefault = shellQuote('/workspace');
    expect(buildResumeCommand('claude')).toBe(
      buildZshCommand(
        `mkdir -p ${quotedDefault} && cd ${quotedDefault} && exec ${CLAUDE_COMMAND} --continue`,
      ),
    );
    expect(buildResumeCommand('shell', '   ')).toBe(
      buildZshCommand(`mkdir -p ${quotedDefault} && cd ${quotedDefault} && exec zsh -l`),
    );
  });
});

describe('pickHibernationCandidate', () => {
  test('returns null when autoHibernateIdle is disabled or launching a lightweight target', () => {
    const claudeMinimized = makeWindow({
      id: 'w-claude',
      appId: 'claude',
      toolchain: 'claude',
      sessionId: 's-1',
      state: 'minimized',
      turnState: 'idle',
      startedAtMs: 1_000,
    });

    expect(
      pickHibernationCandidate(
        [claudeMinimized],
        'opencode',
        300 * ONE_MIB,
        makePolicy({autoHibernateIdle: false, effectiveTier: 'ultra_low'}),
      ),
    ).toBeNull();

    expect(
      pickHibernationCandidate(
        [claudeMinimized],
        'codex',
        300 * ONE_MIB,
        makePolicy({effectiveTier: 'ultra_low'}),
      ),
    ).toBeNull();

    expect(
      pickHibernationCandidate(
        [claudeMinimized],
        'shell',
        300 * ONE_MIB,
        makePolicy({effectiveTier: 'ultra_low'}),
      ),
    ).toBeNull();
  });

  test('never hibernates a working harness, even on ultra-low RAM or at session limit', () => {
    const workingClaude = makeWindow({
      id: 'w-claude',
      appId: 'claude',
      toolchain: 'claude',
      sessionId: 's-1',
      state: 'minimized',
      turnState: 'working',
      startedAtMs: 1_000,
    });

    expect(
      pickHibernationCandidate(
        [workingClaude],
        'opencode',
        150 * ONE_MIB,
        makePolicy({effectiveTier: 'ultra_low', maxConcurrentSessions: 1}),
      ),
    ).toBeNull();
  });

  test('picks the oldest idle minimized heavy Bun harness under 700 MiB free RAM', () => {
    const workingOldest = makeWindow({
      id: 'w-working',
      appId: 'claude',
      toolchain: 'claude',
      sessionId: 's-1',
      state: 'minimized',
      turnState: 'working',
      startedAtMs: 500,
    });
    const idleNewer = makeWindow({
      id: 'w-newer',
      appId: 'opencode',
      toolchain: 'opencode',
      sessionId: 's-2',
      state: 'minimized',
      turnState: 'idle',
      startedAtMs: 3_000,
    });
    const idleOlder = makeWindow({
      id: 'w-older',
      appId: 'claude',
      toolchain: 'claude',
      sessionId: 's-3',
      state: 'minimized',
      turnState: undefined,
      startedAtMs: 2_000,
    });
    const shellOldest = makeWindow({
      id: 'w-shell',
      appId: 'shell',
      toolchain: 'shell',
      sessionId: 's-4',
      state: 'minimized',
      turnState: 'idle',
      startedAtMs: 100,
    });

    const chosen = pickHibernationCandidate(
      [workingOldest, idleNewer, idleOlder, shellOldest],
      'opencode',
      HIBERNATION_AVAIL_MEMORY_THRESHOLD_BYTES - 1,
      makePolicy({effectiveTier: 'mid_low', maxConcurrentSessions: 4}),
    );
    expect(chosen?.id).toBe('w-older');
  });

  test('skips unknown availMemoryBytes (<= 0) and respects exact 700 MiB threshold when not ultra-low or over limit', () => {
    const claudeMinimized = makeWindow({
      id: 'w-claude',
      appId: 'claude',
      toolchain: 'claude',
      sessionId: 's-1',
      state: 'minimized',
      turnState: 'idle',
      startedAtMs: 1_000,
    });
    const policy = makePolicy({effectiveTier: 'mid_low', maxConcurrentSessions: 2});

    expect(pickHibernationCandidate([claudeMinimized], 'opencode', 0, policy)).toBeNull();
    expect(pickHibernationCandidate([claudeMinimized], 'opencode', -1, policy)).toBeNull();
    expect(
      pickHibernationCandidate(
        [claudeMinimized],
        'opencode',
        HIBERNATION_AVAIL_MEMORY_THRESHOLD_BYTES,
        policy,
      ),
    ).toBeNull();
    expect(
      pickHibernationCandidate(
        [claudeMinimized],
        'opencode',
        HIBERNATION_AVAIL_MEMORY_THRESHOLD_BYTES - 1,
        policy,
      )?.id,
    ).toBe('w-claude');
  });

  test('triggers hibernation on ultra_low tier even when free RAM is unknown or above 700 MiB', () => {
    const claudeMinimized = makeWindow({
      id: 'w-claude',
      appId: 'claude',
      toolchain: 'claude',
      sessionId: 's-1',
      state: 'minimized',
      turnState: 'idle',
      startedAtMs: 1_000,
    });
    const ultraLowPolicy = makePolicy({effectiveTier: 'ultra_low', maxConcurrentSessions: 2});

    expect(pickHibernationCandidate([claudeMinimized], 'opencode', 0, ultraLowPolicy)?.id).toBe(
      'w-claude',
    );
    expect(
      pickHibernationCandidate([claudeMinimized], 'opencode', 900 * ONE_MIB, ultraLowPolicy)?.id,
    ).toBe('w-claude');
  });

  test('triggers hibernation when launching would exceed maxConcurrentSessions, ignoring already-hibernated windows', () => {
    const alreadyHibernated = makeWindow({
      id: 'w-parked',
      appId: 'claude',
      toolchain: 'claude',
      state: 'hibernated',
      startedAtMs: 500,
      hibernatedAtMs: 900,
    });
    const liveMinimized = makeWindow({
      id: 'w-live',
      appId: 'opencode',
      toolchain: 'opencode',
      sessionId: 's-live',
      state: 'minimized',
      turnState: 'idle',
      startedAtMs: 1_500,
    });

    // Limit 2 with 1 live + 1 parked: 1 + 1 <= 2 -> does NOT exceed limit on high tier with ample RAM
    expect(
      pickHibernationCandidate(
        [alreadyHibernated, liveMinimized],
        'claude',
        2_000 * ONE_MIB,
        makePolicy({effectiveTier: 'high', maxConcurrentSessions: 2}),
      ),
    ).toBeNull();

    // Limit 1 with 1 live: 1 + 1 > 1 -> exceeds limit -> hibernates the live minimized window
    expect(
      pickHibernationCandidate(
        [alreadyHibernated, liveMinimized],
        'claude',
        2_000 * ONE_MIB,
        makePolicy({effectiveTier: 'high', maxConcurrentSessions: 1}),
      )?.id,
    ).toBe('w-live');
  });

  test('ignores active windows and non-heavy minimized windows', () => {
    const activeClaude = makeWindow({
      id: 'w-active',
      appId: 'claude',
      toolchain: 'claude',
      sessionId: 's-1',
      state: 'active',
      turnState: 'idle',
      startedAtMs: 1_000,
    });
    const minimizedFiles = makeWindow({
      id: 'w-files',
      appId: 'files',
      state: 'minimized',
      startedAtMs: 500,
    });

    expect(
      pickHibernationCandidate(
        [activeClaude, minimizedFiles],
        'opencode',
        200 * ONE_MIB,
        makePolicy({effectiveTier: 'ultra_low', maxConcurrentSessions: 1}),
      ),
    ).toBeNull();
  });
});

describe('hibernateWindowRecord & resumeWindowRecord', () => {
  test('transitions window cleanly between hibernated and resumed states', () => {
    const active = makeWindow({
      id: 'w-1',
      appId: 'claude',
      title: 'Claude Code',
      eyebrow: 'horus-fdroid',
      toolchain: 'claude',
      sessionId: 'sess-1',
      cwd: '/workspace/projects/horus-fdroid',
      state: 'minimized',
      turnState: 'idle',
      startedAtMs: 10_000,
    });

    const hibernated = hibernateWindowRecord(active, 20_000);
    expect(hibernated.state).toBe('hibernated');
    expect(hibernated.sessionId).toBeUndefined();
    expect(hibernated.hibernatedAtMs).toBe(20_000);
    expect(hibernated.command).toBe(
      buildResumeCommand('claude', '/workspace/projects/horus-fdroid'),
    );

    const resumed = resumeWindowRecord(hibernated, 'sess-2', 30_000);
    expect(resumed.state).toBe('active');
    expect(resumed.sessionId).toBe('sess-2');
    expect(resumed.startedAtMs).toBe(30_000);
    expect(resumed.hibernatedAtMs).toBeUndefined();
  });
});

describe('formatOomDiagnosticSummary & AppExitedOverlay OOM rendering', () => {
  test('formats full and partial OOM telemetry summaries cleanly', () => {
    const fullDiag: OomExitDiagnostic = {
      sessionId: 'sess-1',
      toolchain: 'opencode',
      exitCode: 137,
      signal: 'sigkill',
      peakRssBytes: 690 * ONE_MIB,
      availMemoryBytes: 180 * ONE_MIB,
      likelyOom: true,
      recordedAtMs: 100,
    };
    expect(formatOomDiagnosticSummary(fullDiag)).toBe(
      'OpenCode peaked at 690 MB with 180 MB free when Android stopped it.',
    );

    expect(
      formatOomDiagnosticSummary({
        toolchain: 'claude',
        peakRssBytes: 512 * ONE_MIB,
        likelyOom: true,
        recordedAtMs: 100,
      }),
    ).toBe('Claude Code peaked at 512 MB when Android stopped it.');

    expect(
      formatOomDiagnosticSummary({
        processName: 'node',
        peakRssBytes: 0,
        availMemoryBytes: 95 * ONE_MIB,
        likelyOom: true,
        recordedAtMs: 100,
      }),
    ).toBe('Android stopped node with 95 MB free.');

    expect(
      formatOomDiagnosticSummary({
        peakRssBytes: 0,
        likelyOom: true,
        recordedAtMs: 100,
      }),
    ).toBe('Android stopped This session due to low memory.');
  });

  test('AppExitedOverlay renders oomSummary when provided and omits it when absent', async () => {
    const oomSummary = formatOomDiagnosticSummary({
      toolchain: 'opencode',
      peakRssBytes: 690 * ONE_MIB,
      availMemoryBytes: 180 * ONE_MIB,
      likelyOom: true,
      recordedAtMs: 100,
    });

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        React.createElement(AppExitedOverlay, {
          exit: {signal: 'sigkill', exitCode: 137},
          toolchain: 'opencode',
          oomSummary,
          onRestart: jest.fn(),
          onReport: jest.fn(),
        }),
      );
    });
    expect(renderer.root.findByProps({testID: 'terminal-app-exited-oom'}).props.children).toBe(
      'OpenCode peaked at 690 MB with 180 MB free when Android stopped it.',
    );
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });

    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        React.createElement(AppExitedOverlay, {
          exit: {signal: 'sigkill'},
          toolchain: 'opencode',
          onRestart: jest.fn(),
          onReport: jest.fn(),
        }),
      );
    });
    expect(renderer.root.findAllByProps({testID: 'terminal-app-exited-oom'})).toHaveLength(0);
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('AppExitedOverlay shows a neutral signal detail for exit 137 without OOM evidence', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        React.createElement(AppExitedOverlay, {
          exit: {exitCode: 137},
          toolchain: 'shell',
          onRestart: jest.fn(),
          onReport: jest.fn(),
        }),
      );
    });
    expect(renderer.root.findByProps({testID: 'terminal-app-exited-detail'}).props.children).toBe(
      'Exit code 137 · killed (signal 9)',
    );
    expect(renderer.root.findAllByProps({testID: 'terminal-app-exited-oom-box'})).toHaveLength(0);
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });
});
