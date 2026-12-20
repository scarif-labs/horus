import React from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import type {TerminalToolchainTarget} from '../native/NativeTerminalRuntime';
import {InteractivePressable as Pressable} from '../ui/InteractivePressable';
import {UI_FONT_FAMILY} from '../ui/typography';
import {appExitKind, exitDetail, safeAppExitStage, type AppExit, type AppExitKind} from './appExit';
import {HarnessMark} from './harnessLogos';
import {uiColors} from './palette';
import {safeExitCode, safeExitSignal} from './provisioningDiagnostics';
import {toolchainInstallLabel} from './toolchainLabels';

export {appExitedCleanly, appExitKind, type AppExit} from './appExit';
export const HORUS_ISSUES_URL = 'https://github.com/scarif-labs/horus/issues/new';

export function commandExitAdvice(toolchain: TerminalToolchainTarget, exit: AppExit): string {
  const output = exit.output ?? '';
  if (/no space left on device/i.test(output)) return 'Free device storage, then open the command again. A failed clone may have left a partial destination folder.';
  if (/HTTP 401|bad credentials|error validating token/i.test(output)) return 'Check your credentials. Run gh auth login --hostname github.com to sign in again.';
  if (/hostname:|invalid host|no such host|could not resolve|failed to resolve/i.test(output)) return 'Use github.com or your GitHub Enterprise hostname, then run gh auth login --hostname <hostname> again.';
  if (toolchain === 'github' && /cloning into|receiving objects/i.test(output)) return 'Check your connection and the destination folder before retrying the clone. Use a new empty folder if the clone was incomplete.';
  return 'Review the command output, correct the error, and open it again to retry.';
}

const TRUST_ADVICE = 'Choose another folder from the desktop, or open Claude Code again and review its trust prompt. Approve access only for a folder you trust.';

const EXIT_COPY: Record<AppExitKind, Readonly<{
  title: string;
  cause: string;
  advice?: string;
  report?: true;
}>> = {
  closed: {title: 'closed', cause: 'Clean close'},
  command_failed: {title: 'command failed', cause: 'Command error'},
  interrupted: {title: 'interrupted', cause: 'Interrupt', advice: 'Open it again when you are ready to continue.'},
  authentication: {title: 'needs you to sign in again', cause: 'Authentication required'},
  trust_declined: {title: 'requires a trusted folder', cause: 'Folder trust declined', advice: TRUST_ADVICE},
  trust_prompt: {title: 'closed at the folder trust prompt', cause: 'Folder trust prompt visible', advice: TRUST_ADVICE, report: true},
  configuration: {title: 'could not load its configuration', cause: 'Incompatible configuration'},
  network: {
    title: 'could not connect', cause: 'Network or service timeout',
    advice: 'Check your connection and the service status, then retry.',
  },
  service: {
    title: 'was denied access by the service', cause: 'Service HTTP 403',
    advice: 'Check your provider’s supported regions and any proxy settings before retrying.',
  },
  killed: {title: 'was stopped', cause: 'SIGKILL', advice: 'Open it again to continue. Report repeated stops.', report: true},
  possible_kill: {
    title: 'stopped with exit code 137', cause: 'Possible SIGKILL', advice: 'Open it again to continue. Report repeated stops.', report: true,
  },
  signal: {title: 'was stopped', cause: 'Process signal', report: true},
  fault: {title: 'encountered a runtime fault', cause: 'Runtime fault', report: true},
  unexpected: {title: 'quit unexpectedly', cause: 'Unknown exit', report: true},
  launch_failed: {title: 'could not start', cause: 'Launch failure', advice: 'Try a fresh launch. Report the issue if it fails again.', report: true},
  claude_socket: {
    title: 'could not restart its messaging session', cause: 'Claude messaging socket already in use',
    advice: 'Start a new Claude Code session from Horus to get a fresh messaging socket.', report: true,
  },
  codex_package: {
    title: 'could not start', cause: 'Codex ARM64 package missing',
    advice: 'Open Codex again so Horus can check and repair its installation.', report: true,
  },
  codex_update: {
    title: 'could not update', cause: 'Codex npm update package unavailable',
    advice: 'Check the npm source in Horus Settings under Downloads, then reopen Codex.', report: true,
  },
};

function configExitAdvice(toolchain: TerminalToolchainTarget): string {
  return toolchain === 'codex'
    ? 'Review the reported provider in your Codex config.toml. For the retired chat API, use wire_api = "responses" with a provider that supports Responses.'
    : 'Review the reported setting in opencode.json or opencode.jsonc and check that it is supported by your installed OpenCode version.';
}

function authExitAdvice(toolchain: TerminalToolchainTarget): string {
  if (toolchain === 'claude') return 'Open Claude Code again and run /login to sign in.';
  if (toolchain === 'opencode') return 'In a terminal using the same OpenCode home, run opencode auth login for the affected provider. Then open OpenCode again.';
  return 'In a terminal using the same Codex home, run codex logout, then codex login. Open Codex again after signing in.';
}

function safeVersion(value: string | undefined): string {
  const match = value?.match(/^v?(\d{1,6}(?:\.\d{1,6}){0,3}(?:-(?:alpha|beta|rc|dev)\.?\d{0,6})?)$/i);
  return match?.[1] ?? 'unknown';
}

/** A new-issue link prefilled with what Horus knows about the exit. */
export function appExitIssueUrl(
  toolchain: TerminalToolchainTarget,
  exit: AppExit,
  environment: Readonly<{appVersion?: string; androidVersion: string}>,
): string {
  const label = toolchainInstallLabel(toolchain);
  const kind = appExitKind(toolchain, exit);
  const copy = EXIT_COPY[kind];
  const title = `${label} ${copy.title}`;
  const distro = exit.distro === 'alpine' || exit.distro === 'debian' ? exit.distro : 'unknown';
  const pressure = exit.memoryPressure === true && (kind === 'killed' || kind === 'possible_kill');
  const commandExitCode = safeExitCode(exit.commandExitCode);
  const body = [
    `- Horus: ${safeVersion(environment.appVersion)}`,
    `- Android: ${safeVersion(environment.androidVersion)}`,
    `- Linux distribution: ${distro}`,
    `- Tool version: ${safeVersion(exit.agentVersion)}`,
    `- Phase: ${safeAppExitStage(exit.stage) ?? 'unknown'}`,
    `- Exit cause: ${copy.cause}`,
    `- Exit code: ${safeExitCode(exit.exitCode) ?? 'unavailable'}`,
    `- Signal: ${safeExitSignal(exit.signal)?.toUpperCase() ?? 'unavailable'}`,
    ...(commandExitCode === undefined ? [] : [`- Provisioning command exit code: ${commandExitCode}`]),
    ...(pressure ? ['- Memory pressure: evidence recorded'] : []),
    '',
    'What were you doing when the session ended? You can add relevant lines from the last screen after removing private information.',
    '',
  ].join('\n');
  const query = `title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  return `${HORUS_ISSUES_URL}?${query}`;
}

type AppExitedOverlayProps = Readonly<{
  exit: AppExit;
  toolchain: TerminalToolchainTarget;
  oomSummary?: string;
  onRestart: () => void;
  onReport: () => void;
  onBack?: () => void;
}>;

/** Covers the terminal after an app quits, with its last screen and next steps. */
export function AppExitedOverlay({exit, toolchain, oomSummary, onRestart, onReport, onBack}: AppExitedOverlayProps): React.JSX.Element {
  const label = toolchainInstallLabel(toolchain);
  const kind = appExitKind(toolchain, exit);
  const copy = EXIT_COPY[kind];
  const detail = exitDetail(exit, kind);
  let advice = copy.advice;
  if (kind === 'command_failed') advice = commandExitAdvice(toolchain, exit);
  if (kind === 'configuration') advice = configExitAdvice(toolchain);
  if (kind === 'authentication') advice = authExitAdvice(toolchain);
  const trimmedOomSummary = kind === 'killed' || kind === 'possible_kill' ? oomSummary?.trim() : undefined;
  const restartLabel = kind === 'claude_socket' ? 'START NEW CLAUDE CODE SESSION'
    : kind === 'network' ? 'RETRY'
    : `OPEN ${label.toUpperCase()} AGAIN`;
  return (
    <View style={styles.overlay} testID="terminal-app-exited">
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.content}>
          <HarnessMark size={48} toolchain={toolchain} />
          <Text style={styles.title}>{`${label} ${copy.title}`}</Text>
          {detail === undefined ? null : <Text style={styles.detail} testID="terminal-app-exited-detail">{detail}</Text>}
          {!trimmedOomSummary ? null : (
            <View style={styles.oomBox} testID="terminal-app-exited-oom-box">
              <Text style={styles.oomLabel}>MEMORY PRESSURE</Text>
              <Text style={styles.oomText} testID="terminal-app-exited-oom">{trimmedOomSummary}</Text>
            </View>
          )}
          {advice === undefined ? null : <Text style={styles.advice} testID="terminal-app-exited-advice">{advice}</Text>}
          {exit.output === undefined ? null : (
            <View style={styles.outputBox}>
              <Text style={styles.outputLabel}>LAST SCREEN</Text>
              <ScrollView
                nestedScrollEnabled
                ref={scroll => { scroll?.scrollToEnd({animated: false}); }}
                style={styles.outputScroll}>
                <Text selectable style={styles.output} testID="terminal-app-exited-output">{exit.output}</Text>
              </ScrollView>
            </View>
          )}
          <Pressable accessibilityRole="button" onPress={onRestart} style={styles.primary} testID="terminal-app-restart">
            <Text style={styles.primaryText}>{restartLabel}</Text>
          </Pressable>
          <View style={styles.secondaryRow}>
            {copy.report !== true ? null : (
              <Pressable accessibilityLabel="Report an issue on GitHub" accessibilityRole="link" onPress={onReport} style={styles.secondary} testID="terminal-app-report">
                <Text style={styles.secondaryText}>REPORT ISSUE ↗</Text>
              </Pressable>
            )}
            {onBack === undefined ? null : (
              <Pressable accessibilityRole="button" onPress={onBack} style={styles.secondary} testID="terminal-app-back">
                <Text style={styles.secondaryText}>BACK</Text>
              </Pressable>
            )}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {backgroundColor: uiColors.background, bottom: 0, left: 0, position: 'absolute', right: 0, top: 0, zIndex: 9, elevation: 9},
  scroll: {flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 24},
  content: {alignItems: 'center', alignSelf: 'center', maxWidth: 420, width: '100%'},
  title: {color: uiColors.ink, fontFamily: UI_FONT_FAMILY, fontSize: 18, fontWeight: '800', marginTop: 16, textAlign: 'center'},
  detail: {color: uiColors.danger, fontFamily: UI_FONT_FAMILY, fontSize: 11, marginTop: 6},
  oomBox: {alignSelf: 'stretch', backgroundColor: uiColors.panel, borderColor: uiColors.warning, borderRadius: 10, borderWidth: 1, marginTop: 14, paddingHorizontal: 12, paddingVertical: 10},
  oomLabel: {color: uiColors.warning, fontFamily: UI_FONT_FAMILY, fontSize: 9, fontWeight: '800', letterSpacing: 0.9, marginBottom: 4},
  oomText: {color: uiColors.ink, fontFamily: UI_FONT_FAMILY, fontSize: 11, lineHeight: 16},
  advice: {color: uiColors.ink, fontFamily: UI_FONT_FAMILY, fontSize: 12, lineHeight: 18, marginTop: 12, textAlign: 'center'},
  outputBox: {alignSelf: 'stretch', backgroundColor: uiColors.panel, borderColor: uiColors.border, borderRadius: 10, borderWidth: 1, marginTop: 20, paddingHorizontal: 12, paddingVertical: 10},
  outputLabel: {color: uiColors.muted, fontFamily: UI_FONT_FAMILY, fontSize: 9, letterSpacing: 0.9, marginBottom: 6},
  outputScroll: {maxHeight: 220},
  output: {color: uiColors.ink, fontFamily: UI_FONT_FAMILY, fontSize: 10, lineHeight: 15},
  primary: {alignItems: 'center', alignSelf: 'stretch', backgroundColor: uiColors.accent, borderRadius: 10, justifyContent: 'center', marginTop: 20, minHeight: 46},
  primaryText: {color: uiColors.background, fontFamily: UI_FONT_FAMILY, fontSize: 11, fontWeight: '800', letterSpacing: 0.6},
  secondaryRow: {alignSelf: 'stretch', flexDirection: 'row', gap: 10, marginTop: 10},
  secondary: {alignItems: 'center', borderColor: uiColors.border, borderRadius: 10, borderWidth: 1, flex: 1, justifyContent: 'center', minHeight: 42},
  secondaryText: {color: uiColors.ink, fontFamily: UI_FONT_FAMILY, fontSize: 10, fontWeight: '800', letterSpacing: 0.6},
});
