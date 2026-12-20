import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import type {TerminalToolchainTarget} from '../src/native/NativeTerminalRuntime';
import {AppExitedOverlay, appExitIssueUrl, appExitKind, type AppExit} from '../src/terminal/AppExitedOverlay';
import type {AppExitKind} from '../src/terminal/appExit';

test.each([
  ['HTTP 401: Bad credentials', 'gh auth login --hostname github.com'],
  ['? Hostname: invalid-host', 'GitHub Enterprise hostname'],
  ["Cloning into '/workspace/project'...\nReceiving objects: 81%", 'new empty folder'],
  ["proot error: can't create temporary file: No space left on device", 'Free device storage'],
])('GitHub CLI error offers retry advice without a crash report: %s', async (output, advice) => {
  const restart = jest.fn();
  const report = jest.fn();
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(<AppExitedOverlay exit={{exitCode: 1, output}} toolchain="github" onRestart={restart} onReport={report} />);
  });
  expect(renderer.root.findAllByProps({children: 'GitHub CLI command failed'}).length).toBeGreaterThan(0);
  expect(renderer.root.findByProps({testID: 'terminal-app-exited-advice'}).props.children).toContain(advice);
  expect(renderer.root.findAllByProps({testID: 'terminal-app-report'})).toHaveLength(0);
  expect(renderer.root.findByProps({testID: 'terminal-app-exited-output'}).props.children).toBe(output);
  await ReactTestRenderer.act(async () => { renderer.root.findByProps({testID: 'terminal-app-restart'}).props.onPress(); });
  expect(restart).toHaveBeenCalledTimes(1);
  expect(report).not.toHaveBeenCalled();
  await ReactTestRenderer.act(async () => { renderer.unmount(); });
});

test.each<AppExit>([
  {signal: 'sigsegv'},
  {exitCode: 2, output: 'panic: invalid memory address'},
  {exitCode: 1, output: 'proot error: ptrace failed'},
  {exitCode: 1, output: "could not prompt: unexpected escape sequence: ['\\x1b' '\\t']"},
])('real process faults remain reportable: %j', exit => {
  expect(appExitKind('github', exit)).toBe('fault');
});

test('normal exits, ordinary shell command errors and GitHub interrupts stay distinct', () => {
  expect(appExitKind('shell', {exitCode: 0, output: 'Build failed\nexit'})).toBe('closed');
  expect(appExitKind('shell', {exitCode: 1, output: 'Build failed'})).toBe('command_failed');
  expect(appExitKind('github', {exitCode: 130})).toBe('interrupted');
  expect(appExitKind('github', {signal: 'sigint'})).toBe('interrupted');
  expect(appExitKind('codex', {exitCode: 1})).toBe('unexpected');
});

const trustPrompt = 'Accessing workspace:\n/workspace/projects/example\n\n' +
  'Quick safety check: Is this a project you created or one you trust?\n' +
  '❯ No, exit\nYes, I trust this folder\n\nEnter to confirm · Esc to cancel';
const revoked = 'Error: account/read failed: account/read failed:\n' +
  ' Your access token could not be refreshed because your refresh token was\n' +
  ' revoked. Please log out and sign in again. (code -32603)';
const liveSocket = '--messaging-socket-path points to a live socket: /tmp/claude-messaging-61001/example.sock. ' +
  'Another process is listening there. Remove it or choose a different path.';
const missingPackage = 'Error: Missing optional dependency @openai/codex-linux-arm64. Reinstall Codex: npm install -g @openai/codex@latest\n' +
  '  at findCodexExecutable (file:///path/to/codex.js:108:9)\n' +
  '  at async node:internal/modules/esm/loader:643:26\nNode.js v22.13.0';
const timeout = 'Error: account/read failed: account/read failed:\nworkspace routing discovery timed out (code -32603)';
const claudeLogin = '⎿ Login expired · Please run /login';
const openCodeLogin = 'Error: Unauthorized: request was blocked by a gateway or proxy. ' +
  'Your authentication token may be missing — try running `opencode auth login <your provider URL>` to re-authenticate.';
const service = (status: string) => 'Welcome to Claude Code v2.1.332\n\n' +
  `Unable to connect to Anthropic services\nFailed to connect to api.anthropic.com: ${status}\n\n` +
  'Check your internet connection and network\nsettings.\n\n' +
  'Claude Code might not be available in your\ncountry. Check supported countries at\nhttps://anthropic.com/supported-countries';

// Representative, sanitized screens for the 55 tracker entries in docs/maintainers/harness-issues.csv.
const historical: ReadonlyArray<readonly [readonly number[], TerminalToolchainTarget, AppExitKind, AppExit]> = [
  [[6, 27, 32, 33, 37, 72, 80, 82, 143, 144, 148, 390], 'codex', 'codex_package', {exitCode: 1, output: missingPackage}],
  [[18, 19, 35, 158], 'codex', 'codex_package', {exitCode: 1, output: missingPackage.replace('codex-linux', 'codex-l\ninux').replace('openai/codex@latest', 'opena\ni/codex@latest')}],
  [[28], 'claude', 'launch_failed', {exitCode: 1, output: 'he--messaging-socket-path: cannot bind at /tmp/example.sock (EINVAL): the socket could not be created there.'}],
  [[20], 'claude', 'launch_failed', {exitCode: 1, output: '--messaging-socket-path: cannot bind at /tmp/example.sock (EINVAL): the socket could not be created there.'}],
  [[73, 75, 142, 178, 226, 230, 257], 'claude', 'trust_prompt', {exitCode: 1, output: trustPrompt}],
  [[76], 'codex', 'command_failed', {exitCode: 127, output: 'zsh: no such file or directory: /exit\n┌─[harness_codex@localhost] - [/workspace] - [3]\n└─[$] exit'}],
  [[85], 'opencode', 'killed', {exitCode: 137, output: 'proot info: vpid 1: terminated with signal 9'}],
  [[121], 'opencode', 'configuration', {exitCode: 1, output: 'Configuration is invalid at /workspace/example/opencode.json\n↳ Expected string for model'}],
  [[222], 'codex', 'launch_failed', {exitCode: 127, output: 'setpriv: setgroups failed: Operation not permitted'}],
  [[223], 'opencode', 'launch_failed', {exitCode: 127, output: 'setpriv: setgroups failed: Operation not permitted'}],
  [[266, 277, 278, 356, 388], 'codex', 'authentication', {exitCode: 1, output: revoked}],
  [[285], 'claude', 'killed', {signal: 'sigkill', output: 'Rendering video'}],
  [[310], 'opencode', 'killed', {exitCode: 137, output: '┃  proot info: vpid 1: terminated with signal\n9 ┃\n┃  Build · OpenCode'}],
  [[312], 'opencode', 'interrupted', {exitCode: 130, output: '^X^Z^Cproot info: vpid 1: terminated with signal 2'}],
  [[324], 'codex', 'killed', {signal: 'sigkill', stage: 'codex', output: 'Downloading Codex… 51%'}],
  [[332, 334], 'codex', 'possible_kill', {exitCode: 137, output: '› Ask Codex to do anything'}],
  [[343], 'claude', 'claude_socket', {exitCode: 1, output: `Press Enter to restart Claude Code\n${liveSocket}`}],
  [[347, 348], 'codex', 'codex_update', {
    exitCode: 1,
    output: 'Updating Codex via `npm install -g @openai/codex`...\nnpm error code E404\n' +
      'npm error 404 Not Found\nError: `npm install -g @openai/codex` failed with stat\nus exit status: 1',
  }],
  [[353, 374, 392, 393], 'claude', 'trust_declined', {
    exitCode: 1,
    output: `${trustPrompt}\nClaude Code didn't start because this folder isn't trusted.\nRun claude again and choose Yes, or run it in another\nfolder.`,
  }],
  [[355], 'claude', 'launch_failed', {exitCode: 127, output: 'setpriv: setgroups failed: Operation not permitted'}],
  [[360, 378], 'codex', 'network', {exitCode: 1, output: timeout}],
  [[368], 'claude', 'service', {exitCode: 1, output: service('Status 403')}],
  [[380], 'codex', 'configuration', {
    exitCode: 1,
    output: 'Error: `wire_api = "chat"` is no longer supported.\nHow to fix: set `wire_api = "responses"` in your provider config.\n' +
      'More info: https://example.test\nin `model_providers.test.wire_api`',
  }],
  [[382], 'claude', 'network', {exitCode: 1, output: service('\n EAI_AGAIN')}],
  [[384], 'opencode', 'configuration', {
    exitCode: 1, output: 'Configuration is invalid at /workspace/example/opencode.jsonc\n↳ V2 permissions are not supported by OpenCode V1.',
  }],
];

test.each(historical)('historical exit(s) %j (%s) are classified as %s', (_issues, toolchain, kind, exit) => {
  expect(appExitKind(toolchain, exit)).toBe(kind);
});

test('actionable diagnoses require the matching agent, status, phase and final diagnostic', () => {
  expect(appExitKind('codex', {exitCode: 0, output: revoked})).toBe('closed');
  expect(appExitKind('codex', {output: revoked})).toBe('unexpected');
  expect(appExitKind('codex', {exitCode: 2, output: revoked})).toBe('unexpected');
  expect(appExitKind('codex', {exitCode: 1, stage: 'user_switch', output: revoked})).toBe('launch_failed');
  expect(appExitKind('codex', {exitCode: 0, stage: 'user_switch'})).toBe('launch_failed');
  expect(appExitKind('codex', {exitCode: 1, stage: 'session', output: revoked})).toBe('authentication');
  expect(appExitKind('codex', {exitCode: 1, output: `${revoked}\nBuild output\nError: unrecognized failure`})).toBe('unexpected');
  expect(appExitKind('codex', {exitCode: 1, output: 'The docs mention refresh token revoked'})).toBe('unexpected');
  expect(appExitKind('opencode', {exitCode: 1, output: revoked})).toBe('unexpected');
  expect(appExitKind('claude', {exitCode: 1, output: 'No, exit\nYes, I trust this folder'})).toBe('unexpected');
  expect(appExitKind('claude', {exitCode: 1, output: 'HTTP 403'})).toBe('unexpected');
  expect(appExitKind('claude', {exitCode: 1, output: `reference: ${liveSocket}`})).toBe('unexpected');
});

test('process signals take precedence over stale diagnostics', () => {
  expect(appExitKind('claude', {signal: 'SIGSEGV', exitCode: 0, output: trustPrompt})).toBe('fault');
  expect(appExitKind('codex', {signal: 'sigkill', output: revoked})).toBe('killed');
  expect(appExitKind('codex', {signal: 'sigint', output: 'panic: prior command failed'})).toBe('interrupted');
  expect(appExitKind('codex', {signal: 'sigterm', output: revoked})).toBe('signal');
  expect(appExitKind('opencode', {exitCode: 130})).toBe('unexpected');
  expect(appExitKind('opencode', {exitCode: 137, output: 'panic: bad state'})).toBe('fault');
});

test.each([
  ['claude', claudeLogin],
  ['opencode', openCodeLogin],
] as const)('%s requires its own final authentication diagnostic', (toolchain, output) => {
  expect(appExitKind(toolchain, {exitCode: 1, output})).toBe('authentication');
  expect(appExitKind(toolchain, {exitCode: 1, output: `echo ${output}`})).toBe('unexpected');
  expect(appExitKind(toolchain, {exitCode: 1, output: `${output}\nNew error`})).toBe('unexpected');
  expect(appExitKind(toolchain, {exitCode: 1, output: 'HTTP 401 Unauthorized'})).toBe('unexpected');
  expect(appExitKind(toolchain === 'claude' ? 'opencode' : 'claude', {exitCode: 1, output})).toBe('unexpected');
});

test.each([
  ['claude', {exitCode: 1, output: trustPrompt}, 'Choose another folder', 'OPEN CLAUDE CODE AGAIN', true],
  ['claude', {exitCode: 1, output: "Claude Code didn't start because this folder isn't trusted."}, 'Choose another folder', 'OPEN CLAUDE CODE AGAIN', false],
  ['claude', {exitCode: 1, output: liveSocket}, 'fresh messaging socket', 'START NEW CLAUDE CODE SESSION', true],
  ['codex', {exitCode: 1, output: revoked}, 'codex logout, then codex login', 'OPEN CODEX AGAIN', false],
  ['claude', {exitCode: 1, output: claudeLogin}, '/login', 'OPEN CLAUDE CODE AGAIN', false],
  ['opencode', {exitCode: 1, output: openCodeLogin}, 'opencode auth login', 'OPEN OPENCODE AGAIN', false],
  ['codex', {exitCode: 1, output: timeout}, 'Check your connection', 'RETRY', false],
] as const)('%s exit recovery matches the evidence', async (toolchain, exit, advice, action, reportable) => {
  const restart = jest.fn();
  const back = jest.fn();
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(<AppExitedOverlay exit={exit} toolchain={toolchain} onRestart={restart} onReport={jest.fn()} onBack={back} />);
  });
  expect(renderer.root.findByProps({testID: 'terminal-app-exited-advice'}).props.children).toContain(advice);
  expect(renderer.root.findAllByProps({children: action}).length).toBeGreaterThan(0);
  expect(renderer.root.findAllByProps({testID: 'terminal-app-report'}).length > 0).toBe(reportable);
  await ReactTestRenderer.act(async () => {
    renderer.root.findByProps({testID: 'terminal-app-restart'}).props.onPress();
    renderer.root.findByProps({testID: 'terminal-app-back'}).props.onPress();
  });
  expect(restart).toHaveBeenCalledTimes(1);
  expect(back).toHaveBeenCalledTimes(1);
  await ReactTestRenderer.act(async () => { renderer.unmount(); });
});

test('issue links share allowlisted metadata and no raw terminal output', () => {
  const privateOutput = 'panic: secret payload \uD800\n/home/alice/private/code.js\nhttps://user:password@example.test';
  const link = decodeURIComponent(appExitIssueUrl('codex', {
    exitCode: 137, signal: 'SIGKILL', output: privateOutput, distro: 'debian',
    agentVersion: '0.116.0-alpha.1', stage: 'session', memoryPressure: true, commandExitCode: 23,
  }, {appVersion: '2.0.0', androidVersion: '36'}));
  expect(link).toContain('title=Codex was stopped');
  for (const text of ['Horus: 2.0.0', 'Android: 36', 'Linux distribution: debian', 'Tool version: 0.116.0-alpha.1', 'Phase: session', 'Exit code: 137', 'Signal: SIGKILL', 'Provisioning command exit code: 23', 'Memory pressure: evidence recorded']) {
    expect(link).toContain(text);
  }
  expect(link).not.toMatch(/alice|payload|password|panic:/);

  const untrusted = '*secret /home/private*';
  const invalid = decodeURIComponent(appExitIssueUrl('codex', {
    exitCode: Infinity, signal: untrusted, output: privateOutput, distro: untrusted,
    agentVersion: untrusted, stage: untrusted,
  }, {appVersion: untrusted, androidVersion: untrusted}));
  expect(invalid).not.toContain(untrusted);
  expect(invalid).toContain('Exit code: unavailable');
  expect(invalid).toContain('Phase: unknown');
  expect(invalid).not.toContain('Memory pressure');
});
