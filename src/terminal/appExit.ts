import type {TerminalToolchainTarget} from '../native/NativeTerminalRuntime';
import {safeExitCode, safeExitSignal, safeProvisionStage} from './provisioningDiagnostics';

export type AppExit = Readonly<{
  exitCode?: number;
  signal?: string;
  /** The app's last screen, as plain text. Kept on the device by default. */
  output?: string;
  stage?: string;
  distro?: string;
  agentVersion?: string;
  commandExitCode?: number;
  memoryPressure?: boolean;
}>;

export type AppExitKind =
  | 'closed' | 'command_failed' | 'interrupted'
  | 'authentication' | 'trust_declined' | 'trust_prompt' | 'configuration' | 'network' | 'service'
  | 'killed' | 'possible_kill' | 'signal' | 'fault' | 'unexpected'
  | 'launch_failed' | 'claude_socket' | 'codex_package' | 'codex_update';

const FAULT_SIGNALS = new Set(['sigill', 'sigabrt', 'sigbus', 'sigsegv', 'sigsys']);
const MAX_DIAGNOSTIC_CHARS = 4096;

/** Only explicit exit code 0 without a signal establishes a clean close. */
export function appExitedCleanly(exit: AppExit): boolean {
  return exit.signal === undefined && exit.exitCode === 0;
}

export function safeAppExitStage(stage: unknown): string | undefined {
  return stage === 'session' || stage === 'user_switch' ? stage : safeProvisionStage(stage);
}

function finalScreen(output: string | undefined): string {
  const tail = output?.slice(-MAX_DIAGNOSTIC_CHARS) ?? '';
  // Exclude the first partial line when the bound cuts through the screen.
  const firstNewline = tail.indexOf('\n');
  const screen = output !== undefined && output.length > tail.length
    ? firstNewline < 0 ? '' : tail.slice(firstNewline + 1)
    : tail;
  return screen.split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean).join('\n');
}

function agentExitKind(toolchain: TerminalToolchainTarget, screen: string): AppExitKind {
  if (toolchain === 'claude') {
    // Claude's own login diagnostics, distinct from a provider's generic HTTP 401.
    if (/^(?:⎿\s*)?(?:Login expired · Please run \/login|Failed to authenticate: OAuth session expired and could not be refreshed)(?![\s\S])/im.test(screen)) {
      return 'authentication';
    }
    if (/^--messaging-socket-path points to a live socket: [^\n]+\. Another process is listening there\.(?:\s+Remove it or choose a different path\.)?(?![\s\S])/im.test(screen)) {
      return 'claude_socket';
    }
    if (/^\S{0,8}--messaging-socket-path: cannot bind at [^\n]+ \(EINVAL\): the socket could not be created there\.(?![\s\S])/im.test(screen)) {
      return 'launch_failed';
    }
    if (/^Claude Code didn't start because this folder isn't trusted\.(?:\s+Run claude again and choose Yes, or run it\s+in another\s+folder\.)?(?![\s\S])/im.test(screen)) {
      return 'trust_declined';
    }
    // The menu can remain visible after an unrelated error, even when "No" is selected.
    if (/^(?:Accessing workspace:|Quick safety check:)[\s\S]+?^(?:❯ )?No, exit\n(?:❯ )?Yes, I trust this folder\nEnter to confirm · Esc to cancel(?![\s\S])/im.test(screen)) {
      return 'trust_prompt';
    }
    const serviceFailure = screen.match(/^Unable to connect to Anthropic services\nFailed to connect to api\.anthropic\.com:\s*(Status 403|EAI_AGAIN|ENOTFOUND|ETIMEDOUT|ECONNRESET)(?:\nCheck your internet connection and network\s+settings\.)?(?:\nClaude Code might not be available in your\s+country\. Check supported countries at\s+https:\/\/(?:www\.)?anthropic\.com\/supported-countries\/?)?(?![\s\S])/im);
    if (serviceFailure !== null) return /^Status/i.test(serviceFailure[1]) ? 'service' : 'network';
  }
  if (toolchain === 'codex') {
    if (/^(?:Error: )?account\/read failed:\s*(?:account\/read failed:\s*)?Your access\s+token could not be refreshed because your refresh token was\s+revoked\.\s+Please log out\s+and sign in again\. \(code -32603\)(?![\s\S])/im.test(screen)) {
      return 'authentication';
    }
    if (/^Error: account\/read failed:\s*(?:account\/read failed:\s*)?workspace routing discovery timed out \(code -32603\)(?![\s\S])/im.test(screen)) {
      return 'network';
    }
    if (/^Error: `wire_api = "chat"` is no longer supported\.(?:\nHow to fix: [^\n]+)?(?:\nMore info: [^\n]+)?(?:\nin `model_providers\.[^\n]+\.wire_api`)?(?![\s\S])/im.test(screen)) {
      return 'configuration';
    }
    // Older narrow terminals split the package name and Node stack in the middle of words.
    const nodeFailure = screen.slice(screen.lastIndexOf('Error: Missing optional dependency')).replace(/\n/g, '');
    if (/^Error: Missing optional dependency @openai\/codex-linux-arm64\. Reinstall Codex: npm install -g @openai\/codex@latestat findCodexExecutable .+Node\.js v[\d.]+$/i.test(nodeFailure)) {
      return 'codex_package';
    }
    if (/^Error: Missing optional dependency @openai\/codex-linux-arm64\.(?: Reinstall Codex: npm install -g @openai\/codex@latest)?(?:\n(?:at [^\n]+|Node\.js v[\d.]+|\^+))*(?![\s\S])/im.test(screen)) {
      return 'codex_package';
    }
    if (/^Updating Codex via `npm install -g @openai\/codex`\.\.\.\nnpm (?:error|ERR!) code E404\n[\s\S]*?^Error: `npm install -g @openai\/codex` failed with stat\s*us exit status: 1(?![\s\S])/im.test(screen)) {
      return 'codex_update';
    }
  }
  if (toolchain === 'opencode') {
    // OpenCode adds the reauthentication instruction when a gateway returns HTTP 401.
    if (/^(?:Error: )?Unauthorized: request was blocked by a gateway or proxy\.\s+Your authentication token[^—\n]{1,100}—\s+try running `opencode auth login <your provider URL>` to re-authenticate\.(?![\s\S])/im.test(screen)) {
      return 'authentication';
    }
    if (/^(?:Error: )?Configuration is invalid at [^\n]+\/opencode\.jsonc?(?:\n↳ [^\n]+)*(?![\s\S])/im.test(screen)) {
      return 'configuration';
    }
  }
  return 'unexpected';
}

/** Interpret status first. Screen text alone can be stale, truncated or echoed by a command. */
export function appExitKind(toolchain: TerminalToolchainTarget, exit: AppExit): AppExitKind {
  if (exit.signal !== undefined) {
    const signal = safeExitSignal(exit.signal);
    if (signal === 'sigint') return 'interrupted';
    if (signal === 'sigkill') return 'killed';
    return signal !== undefined && FAULT_SIGNALS.has(signal) ? 'fault' : 'signal';
  }
  const stage = safeAppExitStage(exit.stage);
  const beforeSession = stage !== undefined && stage !== 'session';
  if (appExitedCleanly(exit)) return beforeSession ? 'launch_failed' : 'closed';
  const code = safeExitCode(exit.exitCode);
  if (code === undefined) return 'unexpected';

  const screen = finalScreen(exit.output);
  const cli = toolchain === 'github' || toolchain === 'shell';
  if (code === 130 && (toolchain === 'github' || /^(?:\^[A-Z])*proot info: vpid 1: terminated with signal\s+2(?![\s\S])/im.test(screen))) {
    return 'interrupted';
  }
  const tail = screen.split('\n').slice(-12).join('\n');
  if (code === 137 && /^(?:┃\s+)?proot info: vpid 1: terminated with signal\s+9(?:\s+┃)?$/im.test(tail)) {
    return 'killed';
  }
  if (/^(?:panic:|fatal error:|segmentation fault\b|aborted \(core dumped\))|unexpected escape sequence/im.test(tail) ||
      /^proot error:(?![^\n]*no space left on device)/im.test(tail)) {
    return 'fault';
  }
  if (code === 137) return 'possible_kill';
  if (beforeSession) return 'launch_failed';
  if (cli) return code <= 128 ? 'command_failed' : 'unexpected';
  if (stage === undefined && code === 127 && /^setpriv: setgroups failed: Operation not permitted(?![\s\S])/im.test(screen)) {
    return 'launch_failed';
  }
  if (code === 127 && /^zsh: (?:no such file or directory|command not found): [^\n]+\n┌─\[[^\n]+\]\n└─\[\$\] exit(?![\s\S])/m.test(screen)) {
    return 'command_failed';
  }
  return code === 1 ? agentExitKind(toolchain, screen) : 'unexpected';
}

export function exitDetail(exit: AppExit, kind: AppExitKind): string | undefined {
  if (exit.signal !== undefined) {
    const signal = safeExitSignal(exit.signal);
    return signal !== undefined ? `Stopped by ${signal.toUpperCase()}` : 'Stopped by an unrecognized signal';
  }
  const code = safeExitCode(exit.exitCode);
  if (code === undefined) return 'Exit status unavailable';
  if (kind === 'possible_kill') return 'Exit code 137 · possible SIGKILL';
  if (kind === 'killed') return 'Exit code 137 · PRoot reported SIGKILL';
  return kind === 'closed' ? undefined : `Exit code ${code}`;
}
