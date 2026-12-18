import React from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type {DesktopLayoutId} from '../../desktop/desktopPreferences';
import {WidgetSurface} from '../../desktop/MacSystemWidgets';
import {useDesktopPreferences, useTheme} from '../../desktop/ThemeContext';
import {THEME_WALLPAPERS} from '../../desktop/wallpapers';
import {DISTRO_NAMES, type LinuxDistro, type NewProfileUser} from '../../profile/profileStore';
import {ALPINE_ROOTFS, DEBIAN_ROOTFS} from '../../terminal/distroContract';
import {ALPINE_MIRRORS, npmRegistryFor, rootfsUrl} from '../../terminal/downloadSources';
import {installFailureDetails, provisioningInstallFailure} from '../../terminal/installFailure';
import {installFailureIssueUrl} from '../../terminal/InstallFailedOverlay';
import {THEME_IDS, THEME_META, THEMES} from '../../terminal/palette';
import {readTerminalRuntimeStatus} from '../../terminal/runtimeStatus';
import {TerminalControls, type TerminalArrow} from '../../terminal/TerminalControls';
import {AccountBeats, type AccountBeat} from '../AccountBeats';
import type {AccountDraftState} from '../AccountForm';
import {useBackgroundPermissions, type BackgroundPermissionActions} from '../BackgroundPermissions';
import {HorusButton} from '../controls/HorusButton';
import {Notice} from '../controls/Notice';
import {Segmented, type SegmentedOption} from '../controls/Segmented';
import {EntryIcon} from '../EntryIcon';
import {InteractivePressable as Pressable} from '../InteractivePressable';
import {MirrorPicker} from '../MirrorPicker';
import {ProfileAvatar} from '../ProfileAvatar';
import {HORUS_WORDMARK_FONT_FAMILY, MONO_FONT_FAMILY, UI_FONT_FAMILY} from '../typography';
import {WelcomeDemo} from '../WelcomeDemo';
import {
  FirstBootHeading,
  FirstBootShell,
  type BackgroundDownloadPill,
} from './FirstBootShell';
import type {OnboardingActions, ProfileSetupResult, RootfsState} from './types';

const TOTAL_STEPS = 5;

export function WelcomeStep({
  onContinue,
}: Readonly<{onContinue: () => void}>): React.JSX.Element {
  const theme = useTheme();
  return (
    <FirstBootShell
      footer={
        <HorusButton
          label="Set up Horus  →"
          onPress={onContinue}
          style={styles.ctaButton}
          testID="welcome-continue"
          variant="primary"
        />
      }
      mode="hero"
      screenTestID="onboarding-welcome"
      step={1}
      totalSteps={TOTAL_STEPS}>
      <View style={styles.heroHeader}>
        <View style={styles.heroLogoWrap}>
          <Image
            accessibilityElementsHidden
            blurRadius={16}
            importantForAccessibility="no"
            resizeMode="contain"
            source={require('../../terminal/horus.png')}
            style={[styles.heroLogo, styles.heroLogoGlow]}
          />
          <Image
            accessibilityElementsHidden
            blurRadius={6}
            importantForAccessibility="no"
            resizeMode="contain"
            source={require('../../terminal/horus.png')}
            style={[styles.heroLogo, styles.heroLogoShadow]}
          />
          <Image
            accessibilityLabel="Horus eye logo"
            fadeDuration={0}
            resizeMode="contain"
            source={require('../../terminal/horus.png')}
            style={styles.heroLogo}
            testID="setup-logo"
          />
        </View>
        <Text style={[styles.heroWordmark, {color: theme.ink}]} testID="setup-wordmark">
          HORUS
        </Text>
        <Text style={[styles.heroTitle, {color: theme.ink}]}>
          Coding agents in your pocket
        </Text>
      </View>

      <View style={styles.demoWrap}>
        <WelcomeDemo />
      </View>
    </FirstBootShell>
  );
}

type DistroOption = Readonly<{
  distro: LinuxDistro;
  tagline: string;
  facts: string;
  badge: string;
  badgeTone: 'accent' | 'warning';
}>;

const DISTRO_OPTIONS: readonly DistroOption[] = [
  {
    distro: 'alpine',
    tagline: 'Small, fast, and battery-friendly.',
    facts: `${Math.round(ALPINE_ROOTFS.sizeBytes / 1e6)} MB · musl · apk`,
    badge: 'RECOMMENDED',
    badgeTone: 'accent',
  },
  {
    distro: 'debian',
    tagline: 'Runs more prebuilt glibc tools.',
    facts: `${Math.round(DEBIAN_ROOTFS.sizeBytes / 1e6)} MB · glibc · apt`,
    badge: 'EXPERIMENTAL',
    badgeTone: 'warning',
  },
];

const LAYOUT_OPTIONS: readonly SegmentedOption<DesktopLayoutId>[] = [
  {value: 'mac', label: 'Glass OS', testID: 'onboarding-layout-mac'},
  {value: 'xp', label: 'Classic XP', testID: 'onboarding-layout-xp'},
];

export function EnvironmentStep({
  step,
  distro,
  onChoose,
  onBack,
  onContinue,
}: Readonly<{
  step: number;
  distro: LinuxDistro;
  onChoose: (distro: LinuxDistro) => void;
  onBack: () => void;
  onContinue: () => void;
}>): React.JSX.Element {
  const {preferences, theme, setThemeId, setLayout} = useDesktopPreferences();

  return (
    <FirstBootShell
      consequence={`Starts downloading ${DISTRO_NAMES[distro]} in the background while you finish setup.`}
      footer={
        <HorusButton
          label="Continue  →"
          onPress={onContinue}
          style={styles.ctaButton}
          testID="distro-continue"
          variant="primary"
        />
      }
      mode="assistant"
      onBack={onBack}
      screenTestID="onboarding-distro"
      step={step}
      totalSteps={TOTAL_STEPS}>
      <FirstBootHeading
        detail="Pick your Linux environment and desktop look. You can change themes anytime or add the other Linux later."
        eyebrow="SYSTEM & APPEARANCE"
        title="Choose your system"
      />

      <Text style={[styles.sectionLabel, {color: theme.subdued}]}>LINUX DISTRIBUTION</Text>
      <View accessibilityRole="radiogroup" style={styles.distroList}>
        {DISTRO_OPTIONS.map(option => {
          const selected = option.distro === distro;
          const badgeColor = option.badgeTone === 'warning' ? theme.warning : theme.accent;
          const badgeBg = option.badgeTone === 'warning' ? theme.warningSurface : theme.accentDim;
          const badgeBorder = option.badgeTone === 'warning' ? theme.warningBorder : theme.border;
          return (
            <Pressable
              key={option.distro}
              accessibilityLabel={`${DISTRO_NAMES[option.distro]}. ${option.tagline} ${option.facts}`}
              accessibilityRole="radio"
              accessibilityState={{checked: selected}}
              onPress={() => onChoose(option.distro)}
              style={[
                styles.distroCard,
                {
                  backgroundColor: selected ? theme.accentSurface : theme.surface,
                  borderColor: selected ? theme.accent : theme.borderSoft,
                },
              ]}
              testID={`distro-${option.distro}${selected ? '-selected' : ''}`}>
              <View style={styles.distroHead}>
                <Text style={[styles.distroName, {color: theme.ink}]}>
                  {DISTRO_NAMES[option.distro]}
                </Text>
                <View
                  style={[
                    styles.distroBadge,
                    {backgroundColor: badgeBg, borderColor: badgeBorder},
                  ]}>
                  <Text style={[styles.distroBadgeText, {color: badgeColor}]}>
                    {option.badge}
                  </Text>
                </View>
                <View
                  style={[
                    styles.radioCircle,
                    selected
                      ? {backgroundColor: theme.accent, borderColor: theme.accent}
                      : {borderColor: theme.borderSolid},
                  ]}>
                  {selected ? (
                    <EntryIcon
                      kind="check"
                      size={12}
                      style={styles.zeroMarginIcon}
                      tint={theme.inset}
                    />
                  ) : null}
                </View>
              </View>
              <Text style={[styles.distroTagline, {color: theme.ink}]}>{option.tagline}</Text>
              <Text style={[styles.distroFacts, {color: theme.muted}]}>{option.facts}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.sectionLabel, styles.sectionGap, {color: theme.subdued}]}>
        COLOUR THEME & DESKTOP
      </Text>
      <WidgetSurface style={styles.appearanceCard}>
        <View accessibilityRole="radiogroup" style={styles.themeGrid}>
          {THEME_IDS.map(id => {
            const meta = THEME_META[id];
            const tileTheme = THEMES[id];
            const wallpaper = THEME_WALLPAPERS[id];
            const selected = preferences.themeId === id;
            return (
              <Pressable
                key={id}
                accessibilityLabel={`${meta.name} theme. ${meta.tagline}`}
                accessibilityRole="radio"
                accessibilityState={{checked: selected}}
                onPress={() => setThemeId(id)}
                style={[
                  styles.themeTile,
                  {
                    backgroundColor: tileTheme.panelRaised,
                    borderColor: selected ? tileTheme.accent : tileTheme.borderSoft,
                  },
                ]}
                testID={`onboarding-theme-${id}`}>
                <View style={[styles.themeStrip, {backgroundColor: tileTheme.bg}]}>
                  <Image
                    accessibilityElementsHidden
                    importantForAccessibility="no"
                    resizeMode="cover"
                    source={wallpaper.loginBlur}
                    style={styles.themeStripImage}
                  />
                  <View
                    style={[
                      styles.themeMiniAccent,
                      {backgroundColor: tileTheme.accent},
                    ]}
                  />
                </View>
                <View style={styles.themeTileFooter}>
                  <View style={[styles.themeSwatchDot, {backgroundColor: tileTheme.accent}]} />
                  <Text numberOfLines={1} style={[styles.themeTileName, {color: tileTheme.ink}]}>
                    {meta.name}
                  </Text>
                  {selected ? (
                    <View
                      style={[styles.themeCheck, {backgroundColor: tileTheme.accent}]}
                      testID={`onboarding-theme-${id}-selected`}>
                      <EntryIcon
                        kind="check"
                        size={9}
                        style={styles.zeroMarginIcon}
                        tint={tileTheme.inset}
                      />
                    </View>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.layoutRow, {borderTopColor: theme.borderSoft}]}>
          <Text style={[styles.layoutLabel, {color: theme.muted}]}>Desktop style</Text>
          <Segmented
            compact
            onChange={setLayout}
            options={LAYOUT_OPTIONS}
            role="radiogroup"
            testID="onboarding-layout"
            value={preferences.layout}
          />
        </View>
      </WidgetSurface>
    </FirstBootShell>
  );
}

/**
 * Beat 3 in two halves (seal + name, then password) so each fits above the
 * keyboard. The top bar stays on step 3 for both; the caller owns `beat` so
 * hardware Back steps from the password back to the name.
 */
export function AccountStep({
  step,
  distro,
  draft,
  beat,
  onBeatChange,
  backgroundStatus,
  onSubmit,
}: Readonly<{
  step: number;
  distro: LinuxDistro;
  draft: AccountDraftState;
  beat: AccountBeat;
  onBeatChange: (beat: AccountBeat) => void;
  backgroundStatus?: BackgroundDownloadPill;
  onSubmit: () => void;
}>): React.JSX.Element {
  return (
    <FirstBootShell
      backgroundStatus={backgroundStatus}
      fill
      mode="assistant"
      screenTestID="onboarding-account"
      step={step}
      totalSteps={TOTAL_STEPS}
      wallpaper="crisp">
      <AccountBeats
        beat={beat}
        distroName={DISTRO_NAMES[distro]}
        draft={draft}
        onBeatChange={onBeatChange}
        onSubmit={onSubmit}
      />
    </FirstBootShell>
  );
}

export function PermissionsStep({
  step,
  permissions,
  backgroundStatus,
  onBack,
  onContinue,
}: Readonly<{
  step: number;
  permissions: BackgroundPermissionActions;
  backgroundStatus?: BackgroundDownloadPill;
  onBack: () => void;
  onContinue: () => void;
}>): React.JSX.Element {
  const theme = useTheme();
  const state = useBackgroundPermissions(permissions);
  const notificationsAllowed = state.granted?.notifications === true;
  const batteryAllowed = state.granted?.batteryUnrestricted === true;

  const primaryAction = state.allGranted
    ? onContinue
    : !notificationsAllowed
      ? state.requestNotifications
      : state.requestBattery;

  const primaryLabel = state.allGranted
    ? 'Continue  →'
    : !notificationsAllowed
      ? 'Allow notifications'
      : 'Allow unrestricted battery';

  const remaining = (notificationsAllowed ? 0 : 1) + (batteryAllowed ? 0 : 1);
  const consequence = state.allGranted
    ? 'All set — agents can keep running freely with the screen off.'
    : `${remaining === 1 ? '1 permission left' : '2 permissions recommended'}. You can change these anytime in Settings.`;

  return (
    <FirstBootShell
      backgroundStatus={backgroundStatus}
      consequence={consequence}
      footer={
        <View style={styles.permissionsFooter}>
          <HorusButton
            label={primaryLabel}
            onPress={primaryAction}
            style={styles.ctaButton}
            testID="permissions-continue"
            variant="primary"
          />
          {state.allGranted ? null : (
            <HorusButton
              label="Skip for now"
              onPress={onContinue}
              style={styles.skipButton}
              testID="permissions-skip"
              variant="quiet"
            />
          )}
        </View>
      }
      mode="assistant"
      onBack={onBack}
      screenTestID="onboarding-permissions"
      step={step}
      totalSteps={TOTAL_STEPS}>
      <FirstBootHeading
        detail="Android pauses background apps by default. Allow these so coding agents finish runs with the screen off."
        eyebrow="BACKGROUND RUNTIME"
        title="Keep agents running"
      />

      <WidgetSurface style={styles.checklistCard}>
        <PermissionRow
          allowed={notificationsAllowed}
          detail="Alerts when an agent finishes or needs your input."
          icon="bell"
          label="Notifications"
          onPress={state.requestNotifications}
          testID="permission-notifications"
        />
        <View style={[styles.rowDivider, {backgroundColor: theme.borderSoft}]} />
        <PermissionRow
          allowed={batteryAllowed}
          detail="Stops Android from pausing active terminals."
          icon="battery"
          label="Unrestricted battery"
          onPress={state.requestBattery}
          testID="permission-battery"
        />
      </WidgetSurface>
    </FirstBootShell>
  );
}

function PermissionRow({
  allowed,
  detail,
  icon,
  label,
  onPress,
  testID,
}: Readonly<{
  allowed: boolean;
  detail: string;
  icon: 'bell' | 'battery';
  label: string;
  onPress: () => void;
  testID: string;
}>): React.JSX.Element {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityLabel={allowed ? `${label}, allowed` : `Allow ${label.toLowerCase()}`}
      accessibilityRole="button"
      accessibilityState={{checked: allowed, disabled: allowed}}
      disabled={allowed}
      onPress={onPress}
      style={styles.permissionRow}
      testID={allowed ? `${testID}-granted` : `${testID}-allow`}>
      <View
        style={[
          styles.permissionIconBox,
          {
            backgroundColor: allowed ? theme.accentDim : theme.panelRaised,
            borderColor: allowed ? theme.border : theme.borderSoft,
          },
        ]}>
        <EntryIcon
          kind={icon}
          size={19}
          style={styles.zeroMarginIcon}
          tint={allowed ? theme.accent : theme.ink}
        />
      </View>
      <View style={styles.permissionBody}>
        <Text style={[styles.permissionLabel, {color: theme.ink}]}>{label}</Text>
        <Text style={[styles.permissionDetail, {color: theme.muted}]}>{detail}</Text>
      </View>
      <View
        style={[
          styles.permissionPill,
          {
            backgroundColor: allowed ? theme.accent : theme.panelRaised,
            borderColor: allowed ? theme.accent : theme.borderSoft,
          },
        ]}>
        {allowed ? (
          <EntryIcon
            kind="check"
            size={11}
            style={styles.zeroMarginIcon}
            tint={theme.inset}
          />
        ) : null}
        <Text
          style={[
            styles.permissionPillText,
            {color: allowed ? theme.inset : theme.ink},
          ]}>
          {allowed ? 'Allowed' : 'Allow'}
        </Text>
      </View>
    </Pressable>
  );
}

type ProfileState =
  | Readonly<{kind: 'idle' | 'tools' | 'saving' | 'done'}>
  | (Omit<Extract<ProfileSetupResult, {kind: 'error'}>, 'kind'> & Readonly<{kind: 'failed'}>);

type TaskStatus = 'waiting' | 'working' | 'done' | 'failed';

function parsePercent(detail: string | undefined): number | undefined {
  if (detail === undefined) return undefined;
  const match = detail.match(/(\d{1,3})%/);
  if (match === null) return undefined;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return undefined;
  return Math.max(0, Math.min(100, value)) / 100;
}

function computeSetupProgress(
  rootfs: RootfsState,
  profile: ProfileState,
  rootfsDetail: string | undefined,
  toolsDetail: string | undefined,
): number {
  if (profile.kind === 'done') return 1;
  if (rootfs.kind !== 'ready') {
    const pct = parsePercent(rootfsDetail);
    return pct === undefined ? 0.16 : 0.08 + pct * 0.30;
  }
  if (profile.kind === 'saving') return 0.92;
  if (profile.kind === 'failed' && profile.stage === 'profile') return 0.92;
  const pct = parsePercent(toolsDetail);
  return pct === undefined ? 0.52 : 0.40 + pct * 0.46;
}

type KeyInfo = Readonly<{label: string; detail: string}>;

const KEY_INFO = {
  esc: {label: 'ESC', detail: 'Interrupts an agent or closes a menu.'},
  slash: {label: '/', detail: 'Starts a slash command, like /help.'},
  dash: {label: '―', detail: 'A dash, for command options.'},
  keyboard: {label: 'KEYBOARD', detail: 'Shows or hides the keyboard.'},
  up: {label: '↑', detail: 'Moves up a menu, or back through earlier commands.'},
  down: {label: '↓', detail: 'Moves down a menu.'},
  left: {label: '←', detail: 'Moves the cursor left.'},
  right: {label: '→', detail: 'Moves the cursor right.'},
  paste: {label: 'PASTE', detail: 'Pastes from the clipboard, like a sign-in code.'},
  tab: {label: 'TAB', detail: 'Completes file and command names.'},
  ctrl: {label: 'CTRL', detail: 'Applies to the next key. CTRL then C stops a command.'},
  alt: {label: 'ALT', detail: 'Applies to the next key, for shortcuts.'},
  return: {label: 'RETURN', detail: 'Sends what you typed.'},
} satisfies Record<string, KeyInfo>;

const ARROW_INFO: Readonly<Record<TerminalArrow, KeyInfo>> = {
  A: KEY_INFO.up,
  B: KEY_INFO.down,
  C: KEY_INFO.right,
  D: KEY_INFO.left,
};
const TERMINAL_KEY_INFO: Readonly<Record<string, KeyInfo>> = {
  '/': KEY_INFO.slash,
  '-': KEY_INFO.dash,
  '\t': KEY_INFO.tab,
};

const GESTURES: readonly Readonly<{glyph: string; label: string}>[] = [
  {glyph: '↕', label: 'Swipe to scroll'},
  {glyph: '↗', label: 'Tap links to open'},
  {glyph: '←', label: 'Back keeps agents running'},
];

const NOOP = () => undefined;

/**
 * Beat 5: Unified provisioning status + interactive terminal keybar playground.
 * Users can explore the real TerminalControls while Linux and tools install;
 * when setup completes, the top card transforms into a Ready banner and the
 * bottom CTA unlocks "Boot into Horus →".
 */
export function SetupAndKeysStep({
  step,
  distro,
  user,
  rootfs,
  rootfsProgress,
  actions,
  onRootfs,
  onDone,
}: Readonly<{
  step: number;
  distro: LinuxDistro;
  user: NewProfileUser;
  rootfs: RootfsState;
  rootfsProgress?: string;
  actions: OnboardingActions;
  onRootfs: (source: 'download' | 'import') => void;
  onDone: () => void;
}>): React.JSX.Element {
  const theme = useTheme();
  const [profile, setProfile] = React.useState<ProfileState>({kind: 'idle'});
  const [mirror, setMirror] = React.useState<string | undefined>();
  const runningRef = React.useRef(false);
  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const saveProfile = React.useCallback(
    (skipTools: boolean) => {
      if (runningRef.current) return;
      runningRef.current = true;
      setProfile({kind: skipTools ? 'saving' : 'tools'});
      actions
        .saveProfile(user, {
          skipTools,
          onToolsReady: () => {
            if (mountedRef.current) setProfile({kind: 'saving'});
          },
        })
        .catch((): ProfileSetupResult => ({kind: 'error', stage: 'profile'}))
        .then(result => {
          runningRef.current = false;
          if (!mountedRef.current) return;
          if (result.kind === 'success') setProfile({kind: 'done'});
          else setProfile({...result, kind: 'failed'});
        });
    },
    [actions, user],
  );

  React.useEffect(() => {
    actions
      .readDownloadSources()
      .then(sources => {
        if (mountedRef.current) setMirror(sources.alpineMirror);
      })
      .catch(() => undefined);
  }, [actions]);

  // A mirror chosen here also sets the matching npm registry, then retries.
  const chooseMirror = React.useCallback(
    (url: string | undefined) => {
      actions
        .saveDownloadSources({alpineMirror: url, npmRegistry: npmRegistryFor(url)})
        .then(saved => {
          if (!saved || !mountedRef.current) return;
          setMirror(url);
          onRootfs('download');
        })
        .catch(() => undefined);
    },
    [actions, onRootfs],
  );

  // Start the download if it never began, and carry on once the rootfs is in.
  React.useEffect(() => {
    if (rootfs.kind === 'idle') onRootfs('download');
    if (rootfs.kind === 'ready' && profile.kind === 'idle') saveProfile(false);
  }, [onRootfs, profile.kind, rootfs.kind, saveProfile]);

  // Poll the package manager's progress while shell tools install.
  const [toolsProgress, setToolsProgress] = React.useState<string | undefined>();
  const toolsRunning =
    rootfs.kind === 'ready' && (profile.kind === 'tools' || profile.kind === 'idle');
  React.useEffect(() => {
    const read = actions.readToolsProgress;
    if (!toolsRunning || read === undefined) {
      setToolsProgress(undefined);
      return undefined;
    }
    const timer = setInterval(() => {
      read()
        .then(line => {
          if (mountedRef.current) setToolsProgress(line);
        })
        .catch(() => undefined);
    }, 1000);
    return () => clearInterval(timer);
  }, [actions.readToolsProgress, toolsRunning]);

  // Interactive keybar sandbox state.
  const [keyInfo, setKeyInfo] = React.useState<KeyInfo | undefined>();
  const [ctrl, setCtrl] = React.useState(false);
  const [alt, setAlt] = React.useState(false);
  const [keyboard, setKeyboard] = React.useState(false);
  const showKey = React.useCallback((next: KeyInfo) => {
    setCtrl(false);
    setAlt(false);
    setKeyInfo(next);
  }, []);

  const toolsFailure =
    profile.kind === 'failed' && profile.stage === 'alpine-tools'
      ? provisioningInstallFailure(profile.errorCode, profile.diagnostics)
      : undefined;

  const reportToolsFailure = () => {
    if (toolsFailure === undefined) return;
    void (async () => {
      const status = await readTerminalRuntimeStatus().catch(() => undefined);
      await Linking.openURL(
        installFailureIssueUrl('shell', toolsFailure, {
          ...(status !== undefined && status.kind !== 'error'
            ? {appVersion: status.appVersion}
            : {}),
          androidVersion: String(Platform.Version),
        }),
      ).catch(() => undefined);
    })();
  };

  const setupDone = profile.kind === 'done';
  const hasFailure = rootfs.kind === 'failed' || profile.kind === 'failed';

  const linuxStatus: TaskStatus =
    rootfs.kind === 'ready' ? 'done' : rootfs.kind === 'failed' ? 'failed' : 'working';
  const toolsStatus: TaskStatus =
    rootfs.kind !== 'ready'
      ? 'waiting'
      : profile.kind === 'tools' || profile.kind === 'idle'
        ? 'working'
        : profile.kind === 'failed' && profile.stage === 'alpine-tools'
          ? 'failed'
          : 'done';
  const saveStatus: TaskStatus =
    profile.kind === 'done'
      ? 'done'
      : profile.kind === 'saving'
        ? 'working'
        : profile.kind === 'failed' && profile.stage === 'profile'
          ? 'failed'
          : 'waiting';

  const linuxLabel =
    rootfs.kind === 'working' && rootfs.source === 'import'
      ? `Installing ${DISTRO_NAMES[distro]} from file`
      : `Downloading ${DISTRO_NAMES[distro]}`;

  const progress = computeSetupProgress(rootfs, profile, rootfsProgress, toolsProgress);
  const progressPercent = `${Math.round(progress * 100)}%`;

  const footer = hasFailure ? undefined : setupDone ? (
    <HorusButton
      label="Boot into Horus  →"
      onPress={onDone}
      style={styles.ctaButton}
      testID="onboarding-done"
      variant="primary"
    />
  ) : (
    <HorusButton
      disabled
      label={`Installing ${DISTRO_NAMES[distro]}…`}
      loading
      onPress={NOOP}
      style={styles.ctaButton}
      testID="onboarding-done"
      variant="primary"
    />
  );

  const consequence = hasFailure
    ? undefined
    : setupDone
      ? 'Your pocket Linux desktop is ready. Tap below whenever you’re done exploring.'
      : 'Try the terminal keybar above while Linux finishes installing.';

  return (
    <FirstBootShell
      consequence={consequence}
      footer={footer}
      mode="assistant"
      screenTestID="onboarding-setup"
      step={step}
      totalSteps={TOTAL_STEPS}>
      <FirstBootHeading
        detail={
          setupDone
            ? `${DISTRO_NAMES[distro]} and your shell tools are installed.`
            : hasFailure
              ? 'Setup hit a snag. Fix it below to continue.'
              : 'This takes a minute or two. You can test your terminal keys while it runs.'
        }
        eyebrow={setupDone ? 'SYSTEM READY' : hasFailure ? 'ACTION NEEDED' : 'FIRST BOOT'}
        title={
          setupDone
            ? 'Ready to boot'
            : hasFailure
              ? 'Setup paused'
              : `Setting up ${DISTRO_NAMES[distro]}`
        }
      />

      {setupDone ? (
        <WidgetSurface
          borderColor={theme.accent}
          style={[styles.readyCard, {backgroundColor: theme.accentSurface}]}
          testID="onboarding-ready">
          <View style={styles.readyTop}>
            <ProfileAvatar avatar={user.avatar} size={46} />
            <View style={styles.readyCopy}>
              <Text numberOfLines={1} style={[styles.readyTitle, {color: theme.ink}]}>
                {`${DISTRO_NAMES[distro]} is ready`}
              </Text>
              <Text numberOfLines={1} style={[styles.readyMeta, {color: theme.muted}]}>
                {`${user.username}@horus  ·  /home/${user.username}`}
              </Text>
            </View>
            <View style={[styles.readyCheck, {backgroundColor: theme.accent}]}>
              <EntryIcon
                kind="check"
                size={14}
                style={styles.zeroMarginIcon}
                tint={theme.inset}
              />
            </View>
          </View>
        </WidgetSurface>
      ) : (
        <WidgetSurface style={styles.setupCard}>
          <View style={styles.progressHeader}>
            <Text style={[styles.progressLabel, {color: theme.muted}]}>
              {hasFailure ? 'PROVISIONING PAUSED' : 'PROVISIONING SYSTEM'}
            </Text>
            <Text
              style={[
                styles.progressPercent,
                {color: hasFailure ? theme.warning : theme.accent},
              ]}>
              {progressPercent}
            </Text>
          </View>
          <View style={[styles.progressBarTrack, {backgroundColor: theme.inset}]}>
            <View
              style={[
                styles.progressBarFill,
                {
                  backgroundColor: hasFailure ? theme.warning : theme.accent,
                  width: `${Math.round(progress * 100)}%`,
                },
              ]}
            />
          </View>
          <View accessibilityLiveRegion="polite" style={styles.taskList}>
            <SetupTask
              detail={linuxStatus === 'working' ? rootfsProgress : undefined}
              label={linuxLabel}
              status={linuxStatus}
              testID="setup-task-linux"
            />
            <SetupTask
              detail={toolsStatus === 'working' ? toolsProgress : undefined}
              label="Installing tools"
              status={toolsStatus}
              testID="setup-task-tools"
            />
            <SetupTask
              label={`Creating ${user.username}`}
              status={saveStatus}
              testID="setup-task-profile"
            />
          </View>
        </WidgetSurface>
      )}

      {rootfs.kind === 'failed' ? (
        <RootfsFailure
          distro={distro}
          errorCode={rootfs.errorCode}
          mirror={mirror}
          onImport={() => onRootfs('import')}
          onMirror={chooseMirror}
          onRetry={() => onRootfs('download')}
        />
      ) : profile.kind === 'failed' && profile.stage === 'alpine-tools' ? (
        <WidgetSurface style={styles.recoveryCard} testID="setup-tools-failed">
          <Notice
            body="Skip for now and they’ll install when you first open a terminal."
            title="Tools couldn’t be installed"
            tone="warning"
          />
          <Text
            selectable
            style={[
              styles.urlBox,
              styles.diagBox,
              {
                backgroundColor: theme.inset,
                borderColor: theme.borderSoft,
                color: theme.muted,
              },
            ]}
            testID="setup-tools-diagnostics">
            {installFailureDetails(toolsFailure ?? {kind: 'unknown'})}
          </Text>
          <View style={styles.recoveryButtons}>
            <HorusButton
              label="Try again"
              onPress={() => saveProfile(false)}
              style={styles.ctaButton}
              testID="setup-tools-retry"
              variant="primary"
            />
            <View style={styles.recoverySecondaryRow}>
              <HorusButton
                label="Report issue ↗"
                onPress={reportToolsFailure}
                style={styles.flexButton}
                testID="setup-tools-report"
                variant="secondary"
              />
              <HorusButton
                label="Skip for now"
                onPress={() => saveProfile(true)}
                style={styles.flexButton}
                testID="setup-tools-skip"
                variant="secondary"
              />
            </View>
          </View>
        </WidgetSurface>
      ) : profile.kind === 'failed' && profile.stage === 'profile' ? (
        <WidgetSurface style={styles.recoveryCard} testID="setup-profile-failed">
          <Notice
            body="Something prevented Horus from saving your local user. Try once more."
            title="Your user couldn’t be created"
            tone="danger"
          />
          <HorusButton
            label="Try again"
            onPress={() => saveProfile(true)}
            style={[styles.ctaButton, styles.recoveryRetryGap]}
            testID="setup-profile-retry"
            variant="primary"
          />
        </WidgetSurface>
      ) : (
        <View style={styles.playground} testID="onboarding-keys">
          <Text style={[styles.sectionLabel, {color: theme.subdued}]}>
            {setupDone ? 'TERMINAL KEYS CHEAT SHEET' : 'WHILE YOU WAIT  ·  TRY TERMINAL KEYS'}
          </Text>
          <WidgetSurface style={styles.keyStage}>
            <View
              accessibilityLiveRegion="polite"
              style={[
                styles.keyInspector,
                {backgroundColor: theme.inset, borderColor: theme.borderSoft},
              ]}
              testID="onboarding-key-card">
              <Text
                style={[
                  styles.keyInfoLabel,
                  {color: keyInfo === undefined ? theme.subdued : theme.accent},
                  keyInfo === undefined && styles.keyInfoPrompt,
                ]}
                testID="onboarding-key-label">
                {keyInfo?.label ?? 'TAP A KEY'}
              </Text>
              <Text
                numberOfLines={2}
                style={[styles.keyInfoDetail, {color: theme.ink}]}
                testID="onboarding-key-detail">
                {keyInfo?.detail ?? 'Your phone’s missing terminal keys sit above the keyboard.'}
              </Text>
            </View>

            <View style={[styles.keyRowFrame, {borderColor: theme.border}]}>
              <TerminalControls
                altActive={alt}
                ctrlActive={ctrl}
                keyboardVisible={keyboard}
                onArrow={direction => showKey(ARROW_INFO[direction])}
                onEscape={() => showKey(KEY_INFO.esc)}
                onKeyboardToggle={() => {
                  setKeyboard(value => !value);
                  showKey(KEY_INFO.keyboard);
                }}
                onPaste={() => showKey(KEY_INFO.paste)}
                onReturn={() => showKey(KEY_INFO.return)}
                onTerminalKey={value => {
                  const next = TERMINAL_KEY_INFO[value];
                  if (next !== undefined) showKey(next);
                }}
                onToggleAlt={() => {
                  setAlt(value => !value);
                  setCtrl(false);
                  setKeyInfo(KEY_INFO.alt);
                }}
                onToggleCtrl={() => {
                  setCtrl(value => !value);
                  setAlt(false);
                  setKeyInfo(KEY_INFO.ctrl);
                }}
                onToggleTranscriptPager={NOOP}
                running
                toolchain="shell"
                transcriptPagerOpen={false}
              />
            </View>

            <View style={[styles.gestureStrip, {borderTopColor: theme.borderSoft}]}>
              {GESTURES.map(gesture => (
                <View key={gesture.label} style={styles.gestureItem}>
                  <Text style={[styles.gestureGlyph, {color: theme.accent}]}>{gesture.glyph}</Text>
                  <Text numberOfLines={2} style={[styles.gestureLabel, {color: theme.muted}]}>
                    {gesture.label}
                  </Text>
                </View>
              ))}
            </View>
          </WidgetSurface>
        </View>
      )}
    </FirstBootShell>
  );
}

function SetupTask({
  label,
  detail,
  status,
  testID,
}: Readonly<{
  label: string;
  detail?: string;
  status: TaskStatus;
  testID: string;
}>): React.JSX.Element {
  const theme = useTheme();
  return (
    <View
      accessibilityLabel={`${label}, ${detail ?? status}`}
      style={[styles.taskRow, {borderTopColor: theme.borderSoft}]}
      testID={`${testID}-${status}`}>
      <View style={styles.taskIconBox}>
        {status === 'working' ? (
          <ActivityIndicator color={theme.accent} size="small" />
        ) : status === 'done' ? (
          <View style={[styles.taskCheck, {backgroundColor: theme.accent}]}>
            <EntryIcon
              kind="check"
              size={11}
              style={styles.zeroMarginIcon}
              tint={theme.inset}
            />
          </View>
        ) : (
          <View
            style={[
              styles.taskDot,
              status === 'failed'
                ? {backgroundColor: theme.danger, borderColor: theme.danger}
                : {borderColor: theme.borderSolid},
            ]}
          />
        )}
      </View>
      <View style={styles.taskBody}>
        <Text
          style={[
            styles.taskLabel,
            {
              color:
                status === 'waiting'
                  ? theme.subdued
                  : status === 'failed'
                    ? theme.danger
                    : theme.ink,
            },
          ]}>
          {label}
        </Text>
        {detail === undefined ? null : (
          <Text style={[styles.taskDetail, {color: theme.muted}]} testID={`${testID}-detail`}>
            {detail}
          </Text>
        )}
      </View>
    </View>
  );
}

function RootfsFailure({
  distro,
  errorCode,
  mirror,
  onMirror,
  onRetry,
  onImport,
}: Readonly<{
  distro: LinuxDistro;
  errorCode: string;
  mirror: string | undefined;
  onMirror: (url: string | undefined) => void;
  onRetry: () => void;
  onImport: () => void;
}>): React.JSX.Element {
  const theme = useTheme();
  const badFile = errorCode === 'import_failed' || errorCode === 'digest_mismatch';
  const offline = errorCode === 'download_failed' || errorCode === 'import_cancelled';
  const alpine = distro === 'alpine';
  const url = alpine ? rootfsUrl(mirror) : DEBIAN_ROOTFS.url;

  const title = badFile
    ? 'Wrong file'
    : offline
      ? 'Couldn’t download Linux'
      : 'Linux couldn’t be installed';

  const body = badFile
    ? 'Its checksum didn’t match. Download it again from the link below.'
    : offline
      ? alpine
        ? 'Check your connection, or try a mirror closer to you.'
        : 'Check your connection and try again.'
      : errorCode === 'runtime_busy'
        ? 'Linux is in use. Close its terminals and turn off SSH access, then try again.'
        : `Something went wrong (${errorCode}).`;

  return (
    <WidgetSurface style={styles.recoveryCard} testID="setup-linux-failed">
      <Notice body={body} title={title} tone="warning" />

      {alpine ? (
        <View style={styles.mirrorSection}>
          <Text style={[styles.sectionLabel, {color: theme.subdued}]}>DOWNLOAD MIRROR</Text>
          <View
            style={[
              styles.mirrorBox,
              {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
            ]}>
            <MirrorPicker
              onSelect={onMirror}
              options={ALPINE_MIRRORS}
              placeholder="https://mirror.example/alpine"
              testID="setup-mirror"
              value={mirror}
            />
          </View>
        </View>
      ) : null}

      <HorusButton
        label="Try again"
        onPress={onRetry}
        style={[styles.ctaButton, styles.recoveryRetryGap]}
        testID="setup-linux-retry"
        variant="primary"
      />

      <View style={[styles.offlineSection, {borderTopColor: theme.borderSoft}]}>
        <Text style={[styles.sectionLabel, {color: theme.subdued}]}>
          OR IMPORT A DOWNLOADED FILE
        </Text>
        <Text
          selectable
          style={[
            styles.urlBox,
            {
              backgroundColor: theme.inset,
              borderColor: theme.borderSoft,
              color: theme.ink,
            },
          ]}
          testID="setup-rootfs-url">
          {url}
        </Text>
        <View style={styles.recoverySecondaryRow}>
          <HorusButton
            label="Open link ↗"
            onPress={() => {
              void Linking.openURL(url).catch(() => undefined);
            }}
            style={styles.flexButton}
            testID="setup-linux-open-url"
            variant="secondary"
          />
          <HorusButton
            label="Choose file"
            onPress={onImport}
            style={styles.flexButton}
            testID="setup-linux-import"
            variant="secondary"
          />
        </View>
      </View>
    </WidgetSurface>
  );
}

const styles = StyleSheet.create({
  ctaButton: {
    borderRadius: 12,
    minHeight: 48,
    width: '100%',
  },
  skipButton: {
    marginTop: 6,
    minHeight: 40,
  },
  zeroMarginIcon: {
    marginRight: 0,
  },
  // Beat 1: Wake Hero
  heroHeader: {
    alignItems: 'center',
  },
  heroLogoWrap: {
    alignItems: 'center',
    height: 136,
    justifyContent: 'center',
    width: 136,
  },
  heroLogo: {
    height: 136,
    width: 136,
  },
  heroLogoGlow: {
    opacity: 0.9,
    position: 'absolute',
    tintColor: '#000000',
    transform: [{scale: 1.06}, {translateY: 4}],
  },
  heroLogoShadow: {
    opacity: 0.85,
    position: 'absolute',
    tintColor: '#000000',
    transform: [{translateY: 4}],
  },
  heroWordmark: {
    fontFamily: HORUS_WORDMARK_FONT_FAMILY,
    fontSize: 28,
    includeFontPadding: false,
    letterSpacing: 3.4,
    marginTop: 6,
    textShadowColor: 'rgba(0, 0, 0, 0.98)',
    textShadowOffset: {width: 0, height: 3},
    textShadowRadius: 16,
  },
  heroTitle: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.2,
    marginTop: 10,
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.98)',
    textShadowOffset: {width: 0, height: 2},
    textShadowRadius: 14,
  },
  demoWrap: {
    marginTop: 26,
  },
  // Beat 2: Environment & Appearance
  sectionLabel: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  sectionGap: {
    marginTop: 18,
  },
  distroList: {
    gap: 10,
  },
  distroCard: {
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 15,
  },
  distroHead: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  distroName: {
    flex: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 15.5,
    fontWeight: '800',
  },
  distroBadge: {
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  distroBadgeText: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  radioCircle: {
    alignItems: 'center',
    borderRadius: 11,
    borderWidth: 1.5,
    height: 22,
    justifyContent: 'center',
    width: 22,
  },
  distroTagline: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12.5,
    marginTop: 7,
  },
  distroFacts: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 10.5,
    marginTop: 4,
  },
  appearanceCard: {
    padding: 12,
  },
  themeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  themeTile: {
    borderRadius: 11,
    borderWidth: 1.5,
    flexBasis: '47%',
    flexGrow: 1,
    minWidth: 132,
    overflow: 'hidden',
  },
  themeStrip: {
    height: 30,
    overflow: 'hidden',
  },
  themeStripImage: {
    bottom: 0,
    height: '100%',
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    width: '100%',
  },
  themeMiniAccent: {
    borderRadius: 2,
    bottom: 6,
    height: 3.5,
    left: 8,
    position: 'absolute',
    width: 22,
  },
  themeTileFooter: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    height: 32,
    paddingHorizontal: 9,
  },
  themeSwatchDot: {
    borderRadius: 3.5,
    height: 7,
    width: 7,
  },
  themeTileName: {
    flex: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '600',
  },
  themeCheck: {
    alignItems: 'center',
    borderRadius: 8,
    height: 16,
    justifyContent: 'center',
    width: 16,
  },
  layoutRow: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 11,
  },
  layoutLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12.5,
    fontWeight: '600',
  },
  // Beat 3: Account
  // Beat 4: Permissions
  checklistCard: {
    overflow: 'hidden',
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
  },
  permissionRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    minHeight: 70,
    paddingVertical: 12,
  },
  permissionIconBox: {
    alignItems: 'center',
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  permissionBody: {
    flex: 1,
    minWidth: 0,
  },
  permissionLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 14,
    fontWeight: '700',
  },
  permissionDetail: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 2,
  },
  permissionPill: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  permissionPillText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    fontWeight: '700',
  },
  permissionsFooter: {
    alignItems: 'stretch',
  },
  // Beat 5: Setup + Keys
  readyCard: {
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  readyTop: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
  },
  readyCopy: {
    flex: 1,
    minWidth: 0,
  },
  readyTitle: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 15,
    fontWeight: '800',
  },
  readyMeta: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 10.5,
    marginTop: 3,
  },
  readyCheck: {
    alignItems: 'center',
    borderRadius: 14,
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
  setupCard: {
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  progressHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  progressLabel: {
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
  progressBarTrack: {
    borderRadius: 3,
    height: 5,
    marginBottom: 10,
    overflow: 'hidden',
  },
  progressBarFill: {
    borderRadius: 3,
    height: '100%',
  },
  taskList: {
    marginTop: 2,
  },
  taskRow: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 12,
    minHeight: 44,
    paddingVertical: 7,
  },
  taskIconBox: {
    alignItems: 'center',
    height: 20,
    justifyContent: 'center',
    width: 20,
  },
  taskCheck: {
    alignItems: 'center',
    borderRadius: 10,
    height: 20,
    justifyContent: 'center',
    width: 20,
  },
  taskDot: {
    borderRadius: 9,
    borderWidth: 1.5,
    height: 18,
    width: 18,
  },
  taskBody: {
    flex: 1,
    minWidth: 0,
  },
  taskLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 13,
    fontWeight: '600',
  },
  taskDetail: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 10.5,
    marginTop: 2,
  },
  // Playground
  playground: {
    marginTop: 18,
  },
  keyStage: {
    padding: 12,
  },
  keyInspector: {
    alignItems: 'center',
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    height: 92,
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  keyInfoLabel: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 19,
    fontWeight: '800',
    lineHeight: 24,
  },
  keyInfoPrompt: {
    fontSize: 12,
    letterSpacing: 1,
  },
  keyInfoDetail: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    height: 34,
    lineHeight: 17,
    marginTop: 5,
    textAlign: 'center',
    textAlignVertical: 'center',
  },
  keyRowFrame: {
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 12,
    overflow: 'hidden',
  },
  gestureStrip: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
  },
  gestureItem: {
    alignItems: 'center',
    flex: 1,
    gap: 3,
  },
  gestureGlyph: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 13,
    fontWeight: '700',
  },
  gestureLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10.5,
    lineHeight: 14,
    textAlign: 'center',
  },
  // Failure recovery
  recoveryCard: {
    marginTop: 14,
    padding: 14,
  },
  diagBox: {
    marginTop: 10,
  },
  recoveryButtons: {
    gap: 10,
    marginTop: 14,
  },
  recoveryRetryGap: {
    marginTop: 14,
  },
  recoverySecondaryRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  flexButton: {
    flex: 1,
    minHeight: 42,
  },
  mirrorSection: {
    marginTop: 14,
  },
  mirrorBox: {
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 6,
  },
  offlineSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 16,
    paddingTop: 14,
  },
  urlBox: {
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 10.5,
    lineHeight: 16,
    padding: 10,
  },
});
