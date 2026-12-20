import React from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';
import type {TerminalToolchainTarget} from '../native/NativeTerminalRuntime';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from '../ui/typography';
import {HarnessMark} from './harnessLogos';
import {THEMES, type ThemeTokens} from './palette';
import {toolchainInstallLabel} from './toolchainLabels';

/**
 * The provisioning script prints `HORUS_INSTALL_STAGE=<stage>` as it goes
 * (see ProotSessionLauncher's TOOLCHAIN_PROVISION_SCRIPT). This maps those
 * stages onto four user-facing steps.
 */
export function installStepForStage(stage: string, toolchain: TerminalToolchainTarget): number {
  if (stage === 'start') return 0;
  if (stage === 'apk') return 1;
  if (stage === 'github') return toolchain === 'github' ? 2 : 1;
  if (stage === 'ready') return 3;
  return 2;
}

const STAGE_PATTERN = /HORUS_INSTALL_STAGE=([a-z_]+)/g;

/** The last install stage named in [text], if any. */
export function lastInstallStage(text: string): string | undefined {
  let stage: string | undefined;
  for (const match of text.matchAll(STAGE_PATTERN)) stage = match[1];
  return stage;
}

// "Downloading Codex… 37% (90 of 243 MB)" when the script knows the download
// size, else "… 84 MB"; system packages report "Downloading packages… 37%"
// and then "Installing packages… 64%".
const PROGRESS_PATTERN = /(Downloading|Installing) [^\r\n]*… (?:(\d+)%|(\d+) MB)/g;

/** The latest progress the provisioning script reported in [text], e.g. "37% downloaded" or "64% installed". */
export function lastDownloadProgress(text: string): string | undefined {
  let progress: string | undefined;
  for (const match of text.matchAll(PROGRESS_PATTERN)) {
    const amount = match[2] !== undefined ? `${match[2]}%` : `${match[3]} MB`;
    progress = `${amount} ${match[1] === 'Installing' ? 'installed' : 'downloaded'}`;
  }
  return progress;
}

function overallProgressPercent(step: number, download: string | undefined): number {
  const clamped = Math.max(0, Math.min(3, step));
  const baseByStep = [10, 28, 56, 92];
  const spanByStep = [16, 26, 34, 8];
  const match = download?.match(/(\d{1,3})%/);
  const subRatio =
    match !== undefined && match !== null
      ? Math.max(0, Math.min(100, Number(match[1]))) / 100
      : 0.35;
  return Math.min(99, Math.round(baseByStep[clamped] + spanByStep[clamped] * subRatio));
}

type InstallProgressOverlayProps = Readonly<{
  /** Undefined for an app that is already installed and only starting. */
  step?: number;
  toolchain: TerminalToolchainTarget;
  /** The active step's progress so far, e.g. "37% downloaded" or "64% installed". */
  download?: string;
  /** Active desktop theme tokens; defaults to Horus obsidian. */
  theme?: ThemeTokens;
}>;

/**
 * Covers the terminal while an app installs (four steps) or starts (one
 * compact status pill). The screen draws the SHOW LOG / SHOW PROGRESS toggle
 * above it, so both labels sit in the same spot.
 */
export function InstallProgressOverlay({
  download,
  step,
  toolchain,
  theme = THEMES.horus,
}: InstallProgressOverlayProps): React.JSX.Element {
  const label = toolchainInstallLabel(toolchain);
  const steps = [
    'Preparing workspace',
    'Installing system packages',
    `Installing ${label}`,
    `Starting ${label}`,
  ];

  if (step === undefined) {
    return (
      <View
        collapsable={false}
        style={[styles.overlay, {backgroundColor: theme.terminalBg}]}
        testID="terminal-startup-progress">
        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.startupCard,
            {backgroundColor: theme.panel, borderColor: theme.borderSoft},
          ]}>
          <View
            style={[
              styles.markFrame,
              {backgroundColor: theme.panelRaised, borderColor: theme.border},
            ]}>
            <HarnessMark size={38} toolchain={toolchain} />
          </View>
          <Text style={[styles.startupTitle, {color: theme.ink}]}>{`Starting ${label}`}</Text>
          <View style={styles.startupStatusRow}>
            <ActivityIndicator color={theme.accent} size="small" style={styles.smallSpinner} />
            <Text style={[styles.startupStatusText, {color: theme.muted}]}>Opening session…</Text>
          </View>
        </View>
      </View>
    );
  }

  const percent = overallProgressPercent(step, download);

  return (
    <View
      collapsable={false}
      style={[styles.overlay, {backgroundColor: theme.terminalBg}]}
      testID="terminal-install-progress">
      <View style={styles.installWrap}>
        <View style={styles.installHeader}>
          <View
            style={[
              styles.markFrame,
              {backgroundColor: theme.panelRaised, borderColor: theme.border},
            ]}>
            <HarnessMark size={38} toolchain={toolchain} />
          </View>
          <Text style={[styles.title, {color: theme.ink}]}>{`Setting up ${label}`}</Text>
          <Text style={[styles.subtitle, {color: theme.muted}]}>
            First launch only. This can take a few minutes on a slow connection.
          </Text>
        </View>

        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.stepsCard,
            {backgroundColor: theme.panel, borderColor: theme.borderSoft},
          ]}>
          <View style={styles.progressHeader}>
            <Text style={[styles.progressEyebrow, {color: theme.subdued}]}>
              INSTALLING TOOLCHAIN
            </Text>
            <Text style={[styles.progressPercent, {color: theme.accent}]}>{`${percent}%`}</Text>
          </View>
          <View style={[styles.progressTrack, {backgroundColor: theme.inset}]}>
            <View
              style={[
                styles.progressFill,
                {backgroundColor: theme.accent, width: `${percent}%`},
              ]}
            />
          </View>

          <View style={styles.steps}>
            {steps.map((text, index) => {
              const done = index < step;
              const active = index === step;
              return (
                <View
                  key={text}
                  style={[styles.stepRow, {borderTopColor: theme.borderSoft}]}
                  testID={`terminal-install-step-${index}`}>
                  <View
                    style={[
                      styles.marker,
                      done
                        ? {backgroundColor: theme.accent, borderColor: theme.accent}
                        : active
                          ? {borderColor: theme.accent}
                          : {borderColor: theme.borderSolid},
                    ]}>
                    {done ? (
                      <View style={[styles.check, {borderColor: theme.inset}]} />
                    ) : active ? (
                      <ActivityIndicator
                        color={theme.accent}
                        size="small"
                        style={styles.stepSpinner}
                      />
                    ) : null}
                  </View>
                  <View style={styles.stepLabel}>
                    <Text
                      style={[
                        styles.stepText,
                        {color: active ? theme.ink : done ? theme.muted : theme.subdued},
                        active && styles.stepTextActive,
                      ]}>
                      {text}
                    </Text>
                    {active && download !== undefined ? (
                      <Text
                        style={[styles.stepDetail, {color: theme.muted}]}
                        testID="terminal-install-download">
                        {download}
                      </Text>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    alignItems: 'center',
    bottom: 0,
    elevation: 4,
    justifyContent: 'center',
    left: 0,
    // Clears the SHOW LOG toggle the screen pins 24 px from the bottom.
    paddingBottom: 76,
    paddingHorizontal: 22,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: 4,
  },
  // Startup card
  startupCard: {
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 300,
    paddingHorizontal: 24,
    paddingVertical: 22,
    width: '100%',
  },
  markFrame: {
    alignItems: 'center',
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    height: 60,
    justifyContent: 'center',
    width: 60,
  },
  startupTitle: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 16.5,
    fontWeight: '700',
    letterSpacing: -0.2,
    marginTop: 14,
    textAlign: 'center',
  },
  startupStatusRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  smallSpinner: {
    transform: [{scale: 0.78}],
  },
  startupStatusText: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 11.5,
  },
  // First-launch install card
  installWrap: {
    alignSelf: 'center',
    maxWidth: 380,
    width: '100%',
  },
  installHeader: {
    alignItems: 'center',
    marginBottom: 18,
  },
  title: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.2,
    marginTop: 14,
    textAlign: 'center',
  },
  subtitle: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 6,
    maxWidth: 300,
    textAlign: 'center',
  },
  stepsCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  progressHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  progressEyebrow: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  progressPercent: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
  },
  progressTrack: {
    borderRadius: 3,
    height: 4.5,
    marginBottom: 10,
    overflow: 'hidden',
  },
  progressFill: {
    borderRadius: 3,
    height: '100%',
  },
  steps: {
    marginTop: 2,
  },
  stepRow: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 12,
    minHeight: 42,
    paddingVertical: 7,
  },
  stepLabel: {
    flex: 1,
    minWidth: 0,
  },
  marker: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1.5,
    height: 20,
    justifyContent: 'center',
    width: 20,
  },
  stepSpinner: {
    transform: [{scale: 0.68}],
  },
  // Drawn, not a ✓ character: crisp across every Android font metric.
  check: {
    borderBottomWidth: 2,
    borderRightWidth: 2,
    height: 9,
    marginTop: -2,
    transform: [{rotate: '45deg'}],
    width: 5,
  },
  stepText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 13,
    fontWeight: '500',
  },
  stepTextActive: {
    fontWeight: '700',
  },
  stepDetail: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 10.5,
    marginTop: 2,
  },
});
