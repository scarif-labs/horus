import React from 'react';
import {
  AppState,
  Keyboard,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {readDeviceSnapshot, type DeviceSnapshot} from '../device/deviceSnapshot';
import {DISTRO_NAMES, type ProfileUser} from '../profile/profileStore';
import type {GithubAccount} from '../projects/githubRepositories';
import {readRemoteAccess} from '../remote/remoteAccess';
import {InteractivePressable as Pressable} from '../ui/InteractivePressable';
import {UI_FONT_FAMILY} from '../ui/typography';
import {useHardwareBack} from '../ui/useHardwareBack';
import {DesktopWindowFrame} from './DesktopWindowFrame';
import {HorusMenuPopover} from './HorusMenuPopover';
import {LogoutConfirmModal} from './LogoutConfirmModal';
import {MAC_DOCK_HEIGHT, MacDesktopView, MacGlassDock} from './MacDesktopView';
import {useDesktopPreferences} from './ThemeContext';
import {WallpaperBackdrop} from './WallpaperBackdrop';
import {XP_TASKBAR_HEIGHT, XpDesktopView, XpTaskbar} from './XpDesktopView';
import {
  MINIMIZE_COACHMARK_MAX_SHOWS,
  coachmarkUserKey,
  readMinimizeCoachmarkCount,
  recordMinimizeCoachmarkShown,
} from './desktopPreferences';
import type {
  DesktopAccountIntro,
  DesktopLaunchAction,
  DesktopSshStatus,
  DesktopWindowEntry,
} from './desktopTypes';

export type DesktopShellProps = Readonly<{
  user?: ProfileUser;
  otherUsers?: readonly ProfileUser[];
  githubAccount?: GithubAccount;
  windows: readonly DesktopWindowEntry[];
  activeWindowId?: string;
  maxWindows?: number;
  canMinimizeActiveWindow?: boolean;
  canCloseActiveWindow?: boolean;
  accountIntro?: DesktopAccountIntro;
  hibernationNotice?: string;
  onDismissHibernationNotice?: () => void;
  onLaunch: (action: DesktopLaunchAction) => void;
  onFocusWindow: (windowId: string) => void;
  onMinimizeWindow: (windowId: string) => void;
  onCloseWindow: (windowId: string) => void;
  onOpenGithub: () => void;
  /** Opens Settings straight on the memory page (MEM widget). */
  onOpenMemorySettings?: () => void;
  onOpenAccount: () => void;
  onSwitchDistro?: (user: ProfileUser) => void;
  onConfirmLogout: () => void | Promise<void>;
  /** Horus version, shown on the right of the top bar. */
  appVersion?: string;
  /** Active window content rendered inside DesktopWindowFrame when activeWindowId matches an open window. */
  children?: React.ReactNode;
  /** Optional initial device telemetry snapshot (useful for tests or hydrated state). */
  initialSnapshot?: DeviceSnapshot | null;
  /** Optional custom telemetry reader; defaults to readDeviceSnapshot. */
  loadDeviceSnapshot?: () => Promise<DeviceSnapshot | null>;
  /** Optional custom SSH status reader; defaults to readRemoteAccess. */
  loadSshStatus?: () => Promise<DesktopSshStatus>;
  /** Per-user first-minimize coachmark counter; defaults to the native desktop prefs store. */
  loadCoachmarkCount?: (userKey: string) => Promise<number>;
  recordCoachmarkShown?: (userKey: string) => Promise<number>;
  testID?: string;
}>;

const TELEMETRY_POLL_MS = 8_000;
const CLOCK_TICK_MS = 30_000;
const WINDOW_DISMISS_TOUCH_GUARD_MS = 250;

/** Harness and shell terminals keep running when minimized, so they get the coachmark. */
function isRunningSessionWindow(entry: DesktopWindowEntry): boolean {
  return (
    entry.kind === 'terminal' &&
    (entry.icon === 'claude' ||
      entry.icon === 'codex' ||
      entry.icon === 'opencode' ||
      entry.icon === 'shell')
  );
}

async function defaultLoadSshStatus(): Promise<DesktopSshStatus> {
  try {
    const result = await readRemoteAccess();
    if (result.kind !== 'success' || !result.snapshot.enabled) return 'off';
    if (result.snapshot.state === 'running') return 'listening';
    if (result.snapshot.state === 'starting' || result.snapshot.state === 'installing') {
      return 'starting';
    }
    return 'on';
  } catch {
    return 'off';
  }
}

/**
 * Root authenticated desktop orchestrator for Horus.
 *
 * Switches between the macOS / Glass OS (`mac`) and Classic XP (`xp`) layouts
 * from ThemeContext, frames focused windows in DesktopWindowFrame, hides the
 * dock/taskbar while the soft keyboard is visible so terminal sessions lose
 * zero rows, and hosts the Horus Menu popover, Logout confirmation modal,
 * upgrade account intro banner, and App Nap hibernation notices.
 */
export function DesktopShell({
  user,
  otherUsers,
  githubAccount,
  windows,
  activeWindowId,
  maxWindows = 4,
  canMinimizeActiveWindow = true,
  canCloseActiveWindow = true,
  accountIntro,
  hibernationNotice,
  onDismissHibernationNotice,
  onLaunch,
  onFocusWindow,
  onMinimizeWindow,
  onCloseWindow,
  onOpenGithub,
  onOpenMemorySettings,
  onOpenAccount,
  onSwitchDistro,
  onConfirmLogout,
  appVersion,
  children,
  initialSnapshot = null,
  loadDeviceSnapshot = readDeviceSnapshot,
  loadSshStatus = defaultLoadSshStatus,
  loadCoachmarkCount = readMinimizeCoachmarkCount,
  recordCoachmarkShown = recordMinimizeCoachmarkShown,
  testID,
}: DesktopShellProps): React.JSX.Element {
  const {preferences, theme} = useDesktopPreferences();
  const layout = preferences.layout;

  const [snapshot, setSnapshot] = React.useState<DeviceSnapshot | null>(initialSnapshot);
  const [sshStatus, setSshStatus] = React.useState<DesktopSshStatus>('off');
  const [now, setNow] = React.useState<Date>(() => new Date());
  const [keyboardVisible, setKeyboardVisible] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [logoutVisible, setLogoutVisible] = React.useState(false);
  const [logoutBusy, setLogoutBusy] = React.useState(false);
  const [logoutError, setLogoutError] = React.useState<string | undefined>();

  const mountedRef = React.useRef(true);
  const refreshingRef = React.useRef(false);
  const lastWindowDismissAtRef = React.useRef(0);

  const topInset = Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0;

  const activeWindow = React.useMemo(
    () =>
      activeWindowId === undefined
        ? undefined
        : windows.find(entry => entry.id === activeWindowId),
    [activeWindowId, windows],
  );

  // First-minimize coachmark: at most MINIMIZE_COACHMARK_MAX_SHOWS per user.
  const [coachmarkWindowId, setCoachmarkWindowId] = React.useState<string | undefined>();
  const coachmarkCountRef = React.useRef<number | undefined>(undefined);
  const previousActiveWindowRef = React.useRef(activeWindow);
  const coachmarkKey = user === undefined ? undefined : coachmarkUserKey(user);

  React.useEffect(() => {
    coachmarkCountRef.current = undefined;
    setCoachmarkWindowId(undefined);
    if (coachmarkKey === undefined) return undefined;
    let cancelled = false;
    loadCoachmarkCount(coachmarkKey)
      .then(count => {
        if (!cancelled) coachmarkCountRef.current = count;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [coachmarkKey, loadCoachmarkCount]);

  const liveWindowCount = React.useMemo(
    () => windows.filter(entry => entry.state !== 'hibernated').length,
    [windows],
  );

  // Soft keyboard visibility listener: hides dock/taskbar so terminal loses zero rows.
  React.useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => {
      setKeyboardVisible(true);
      setMenuOpen(false);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardVisible(false);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // Poll device telemetry and SSH status only while foregrounded.
  React.useEffect(() => {
    mountedRef.current = true;
    const refresh = async (): Promise<void> => {
      if (refreshingRef.current) return;
      refreshingRef.current = true;
      const [deviceResult, sshResult] = await Promise.allSettled([
        loadDeviceSnapshot(),
        loadSshStatus(),
      ]);
      if (mountedRef.current) {
        if (deviceResult.status === 'fulfilled' && deviceResult.value !== null) {
          setSnapshot(deviceResult.value);
        }
        if (sshResult.status === 'fulfilled') {
          setSshStatus(sshResult.value);
        }
      }
      refreshingRef.current = false;
    };

    let telemetryTimer: ReturnType<typeof setInterval> | undefined;
    let clockTimer: ReturnType<typeof setInterval> | undefined;

    const startPolling = () => {
      if (telemetryTimer === undefined) {
        void refresh();
        telemetryTimer = setInterval(() => {
          void refresh();
        }, TELEMETRY_POLL_MS);
      }
      if (clockTimer === undefined) {
        setNow(new Date());
        clockTimer = setInterval(() => {
          if (mountedRef.current) setNow(new Date());
        }, CLOCK_TICK_MS);
      }
    };

    const stopPolling = () => {
      if (telemetryTimer !== undefined) {
        clearInterval(telemetryTimer);
        telemetryTimer = undefined;
      }
      if (clockTimer !== undefined) {
        clearInterval(clockTimer);
        clockTimer = undefined;
      }
    };

    if (AppState.currentState !== 'background') startPolling();
    const appStateSub = AppState.addEventListener('change', state => {
      if (state === 'active') startPolling();
      else stopPolling();
    });

    return () => {
      mountedRef.current = false;
      appStateSub.remove();
      stopPolling();
    };
  }, [loadDeviceSnapshot, loadSshStatus]);

  // Detect "a running session window was just minimized" from the window list
  // so the titlebar button and hardware back both count; closing never does.
  React.useEffect(() => {
    const previous = previousActiveWindowRef.current;
    previousActiveWindowRef.current = activeWindow;
    if (activeWindow !== undefined) {
      setCoachmarkWindowId(undefined);
      return;
    }
    if (previous === undefined || !isRunningSessionWindow(previous)) return;
    const minimized = windows.find(entry => entry.id === previous.id);
    if (minimized?.state !== 'minimized') return;
    if (layout !== 'mac' || coachmarkKey === undefined || menuOpen || logoutVisible) return;
    const count = coachmarkCountRef.current;
    if (count === undefined || count >= MINIMIZE_COACHMARK_MAX_SHOWS) return;
    coachmarkCountRef.current = count + 1;
    setCoachmarkWindowId(current => current ?? previous.id);
    void recordCoachmarkShown(coachmarkKey).catch(() => undefined);
  }, [activeWindow, coachmarkKey, layout, logoutVisible, menuOpen, recordCoachmarkShown, windows]);

  const dismissCoachmark = React.useCallback(() => {
    setCoachmarkWindowId(undefined);
  }, []);

  const coachmarkVisible =
    coachmarkWindowId !== undefined &&
    activeWindow === undefined &&
    windows.some(entry => entry.id === coachmarkWindowId);

  useHardwareBack(coachmarkVisible, dismissCoachmark);

  const handleToggleMenu = React.useCallback(() => {
    if (Date.now() - lastWindowDismissAtRef.current < WINDOW_DISMISS_TOUCH_GUARD_MS) {
      return;
    }
    setMenuOpen(open => !open);
  }, []);

  const handleMinimizeActiveWindow = React.useCallback(
    (windowId: string) => {
      lastWindowDismissAtRef.current = Date.now();
      onMinimizeWindow(windowId);
    },
    [onMinimizeWindow],
  );

  const handleCloseActiveWindow = React.useCallback(
    (windowId: string) => {
      lastWindowDismissAtRef.current = Date.now();
      onCloseWindow(windowId);
    },
    [onCloseWindow],
  );

  const handleRequestLogout = React.useCallback(() => {
    setMenuOpen(false);
    setLogoutError(undefined);
    setLogoutVisible(true);
  }, []);

  const handleCancelLogout = React.useCallback(() => {
    if (logoutBusy) return;
    setLogoutVisible(false);
    setLogoutError(undefined);
  }, [logoutBusy]);

  const handleConfirmLogout = React.useCallback(async () => {
    if (logoutBusy) return;
    setLogoutBusy(true);
    setLogoutError(undefined);
    try {
      await onConfirmLogout();
      if (mountedRef.current) {
        setLogoutVisible(false);
      }
    } catch (error) {
      if (mountedRef.current) {
        setLogoutError(
          error instanceof Error && error.message.length > 0
            ? error.message
            : 'Could not log out right now. Try again.',
        );
      }
    } finally {
      if (mountedRef.current) {
        setLogoutBusy(false);
      }
    }
  }, [logoutBusy, onConfirmLogout]);

  // Terminal windows (harnesses + shell) run fullscreen: no dock/taskbar, no
  // wallpaper peek. Minimize/close in the titlebar returns to the desktop.
  const activeWindowFullscreen = activeWindow?.kind === 'terminal';

  const bottomChromeHeight =
    keyboardVisible || activeWindowFullscreen
      ? 0
      : layout === 'mac'
        ? MAC_DOCK_HEIGHT
        : XP_TASKBAR_HEIGHT;

  const showAccountIntro =
    accountIntro !== undefined && user !== undefined && activeWindow === undefined;

  return (
    <>
      <StatusBar barStyle="light-content" />
      <WallpaperBackdrop testID={testID ?? 'desktop-shell'}>
        <View
          accessibilityElementsHidden={activeWindow !== undefined}
          importantForAccessibility={
            activeWindow !== undefined ? 'no-hide-descendants' : 'auto'
          }
          pointerEvents={activeWindow !== undefined ? 'none' : 'auto'}
          style={[
            styles.desktopLayer,
            activeWindow !== undefined && styles.desktopLayerHidden,
          ]}
          testID="desktop-background-layer">
          {layout === 'xp' ? (
            <XpDesktopView
              activeWindowId={activeWindowId}
              githubAccount={githubAccount}
              keyboardVisible={keyboardVisible}
              maxWindows={maxWindows}
              menuOpen={menuOpen}
              now={now}
              onFocusWindow={onFocusWindow}
              onLaunch={onLaunch}
              onOpenGithub={onOpenGithub}
              onToggleMenu={handleToggleMenu}
              snapshot={snapshot}
              sshStatus={sshStatus}
              topInset={topInset}
              user={user}
              windows={windows}
            />
          ) : (
            <MacDesktopView
              activeWindowId={activeWindowId}
              appVersion={appVersion}
              coachmarkWindowId={coachmarkVisible ? coachmarkWindowId : undefined}
              githubAccount={githubAccount}
              keyboardVisible={keyboardVisible}
              maxWindows={maxWindows}
              menuOpen={menuOpen}
              now={now}
              onFocusWindow={onFocusWindow}
              onDismissCoachmark={dismissCoachmark}
              onLaunch={onLaunch}
              onOpenGithub={onOpenGithub}
              onOpenMemorySettings={onOpenMemorySettings}
              onToggleMenu={handleToggleMenu}
              snapshot={snapshot}
              sshStatus={sshStatus}
              topInset={topInset}
              user={user}
              windows={windows}
            />
          )}
        </View>

        {activeWindow !== undefined ? (
          <View style={[StyleSheet.absoluteFill, styles.windowHost]}>
            <DesktopWindowFrame
              bottomOffset={bottomChromeHeight}
              canClose={canCloseActiveWindow}
              canMinimize={canMinimizeActiveWindow}
              fullscreen={activeWindowFullscreen}
              icon={activeWindow.icon}
              onClose={() => handleCloseActiveWindow(activeWindow.id)}
              onMinimize={() => handleMinimizeActiveWindow(activeWindow.id)}
              subtitle={activeWindow.subtitle}
              title={activeWindow.title}>
              {children}
            </DesktopWindowFrame>

            {keyboardVisible || activeWindowFullscreen ? null : (
              <View
                pointerEvents="box-none"
                style={styles.bottomChromeOverlay}
                testID="window-bottom-chrome">
                {layout === 'xp' ? (
                  <XpTaskbar
                    activeWindowId={activeWindowId}
                    menuOpen={menuOpen}
                    onFocusWindow={onFocusWindow}
                    onToggleMenu={handleToggleMenu}
                    windows={windows}
                  />
                ) : (
                  <MacGlassDock
                    activeWindowId={activeWindowId}
                    maxWindows={maxWindows}
                    onFocusWindow={onFocusWindow}
                    onLaunch={onLaunch}
                    windows={windows}
                  />
                )}
              </View>
            )}
          </View>
        ) : null}

        {/* Upgrade account intro banner (shown on desktop only) */}
        {showAccountIntro ? (
          <View
            style={[
              styles.accountIntroBanner,
              {
                backgroundColor: theme.surfaceStrong,
                borderColor: theme.accent,
                bottom: bottomChromeHeight + 12,
              },
            ]}
            testID="desktop-account-intro">
            <View style={styles.accountIntroBody}>
              <Text style={[styles.accountIntroTitle, {color: theme.ink}]}>
                {`Signed in as ${user.username} (${DISTRO_NAMES[user.distro]})`}
              </Text>
              <Text style={[styles.accountIntroText, {color: theme.muted}]}>
                {accountIntro.addableDistro === undefined
                  ? 'Manage your Linux account and avatar anytime from the Horus menu.'
                  : `Manage your Linux account or create a ${DISTRO_NAMES[accountIntro.addableDistro]} account from the Horus menu.`}
              </Text>
            </View>
            <View style={styles.accountIntroActions}>
              <Pressable
                accessibilityRole="button"
                onPress={accountIntro.onOpen}
                style={[
                  styles.introButton,
                  {
                    backgroundColor: theme.accentDim,
                    borderColor: theme.accent,
                  },
                ]}
                testID="desktop-account-intro-open">
                <Text style={[styles.introButtonText, {color: theme.accent}]}>
                  Account
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={accountIntro.onDismiss}
                style={[
                  styles.introButton,
                  {
                    backgroundColor: theme.panelRaised,
                    borderColor: theme.borderSolid,
                  },
                ]}
                testID="desktop-account-intro-dismiss">
                <Text style={[styles.introButtonText, {color: theme.muted}]}>
                  Dismiss
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Subtle App Nap / hibernation notice toast pill */}
        {hibernationNotice ? (
          <Pressable
            accessibilityLabel={hibernationNotice}
            accessibilityRole="button"
            disabled={onDismissHibernationNotice === undefined}
            onPress={onDismissHibernationNotice}
            style={[
              styles.hibernationToast,
              {
                backgroundColor: theme.surfaceStrong,
                borderColor: theme.warning,
                bottom: bottomChromeHeight + 10,
              },
            ]}
            testID="desktop-hibernation-notice">
            <View
              style={[
                styles.hibernationDot,
                {backgroundColor: theme.warning},
              ]}
            />
            <Text
              numberOfLines={2}
              style={[styles.hibernationText, {color: theme.ink}]}>
              {hibernationNotice}
            </Text>
          </Pressable>
        ) : null}

        <HorusMenuPopover
          anchor={layout === 'mac' ? 'top-left' : 'bottom-left'}
          githubAccount={githubAccount}
          onClose={() => setMenuOpen(false)}
          onOpenAccount={onOpenAccount}
          onOpenGithub={onOpenGithub}
          onRequestLogout={handleRequestLogout}
          onSwitchDistro={onSwitchDistro}
          otherUsers={otherUsers}
          user={user}
          visible={menuOpen}
        />

        <LogoutConfirmModal
          activeWindowCount={liveWindowCount}
          busy={logoutBusy}
          error={logoutError}
          onCancel={handleCancelLogout}
          onConfirm={() => {
            void handleConfirmLogout();
          }}
          visible={logoutVisible}
        />
      </WallpaperBackdrop>
    </>
  );
}

const styles = StyleSheet.create({
  desktopLayer: {
    flex: 1,
  },
  desktopLayerHidden: {
    opacity: 0,
  },
  windowHost: {
    flex: 1,
    zIndex: 10,
  },
  bottomChromeOverlay: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
  },
  accountIntroBanner: {
    borderRadius: 12,
    borderWidth: 1,
    left: 14,
    padding: 12,
    position: 'absolute',
    right: 14,
    zIndex: 20,
  },
  accountIntroBody: {
    gap: 4,
  },
  accountIntroTitle: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '700',
  },
  accountIntroText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11,
    lineHeight: 16,
  },
  accountIntroActions: {
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'flex-end',
    marginTop: 10,
  },
  introButton: {
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  introButtonText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11,
    fontWeight: '700',
  },
  hibernationToast: {
    alignItems: 'center',
    alignSelf: 'center',
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 8,
    maxWidth: '88%',
    paddingHorizontal: 14,
    paddingVertical: 8,
    position: 'absolute',
    zIndex: 25,
  },
  hibernationDot: {
    borderRadius: 4,
    height: 7,
    width: 7,
  },
  hibernationText: {
    flexShrink: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11,
    fontWeight: '600',
  },
});
