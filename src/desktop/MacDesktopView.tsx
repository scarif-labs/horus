import React from 'react';
import {
  Image,
  Pressable as PlainPressable,
  ScrollView,
  StyleSheet,
  Text,
  ToastAndroid,
  Vibration,
  View,
} from 'react-native';
import {DISTRO_NAMES} from '../profile/profileStore';
import {BrandMark} from '../terminal/BrandMark';
import {HARNESS_LOGO_SOURCES} from '../terminal/harnessLogos';
import {EntryIcon} from '../ui/EntryIcon';
import {InteractivePressable as Pressable} from '../ui/InteractivePressable';
import {UI_FONT_FAMILY} from '../ui/typography';
import {AnchoredMenu, AnchoredMenuItem, type MenuAnchor} from './AnchoredMenu';
import {DockContextMenu, type DockMenuAnchor} from './DockContextMenu';
import {
  RadialTickGauge,
  StatusPill,
  TelemetrySpecRow,
  WidgetSurface,
  WindowTrafficDots,
} from './MacSystemWidgets';
import {useTheme} from './ThemeContext';
import {WallpaperContextMenu, type WallpaperMenuAnchor} from './WallpaperContextMenu';
import {
  actionWindowIndicator,
  computeRamPressure,
  computeStorageUsage,
  computeThermalSummary,
  formatClockDate,
  formatClockParts,
  formatCompactBytes,
  formatCpuSummary,
  formatKernelRelease,
  formatNetworkSummary,
  formatUptime,
  formatUserHost,
  mostRecentWindowForAction,
  distinctWindowLabels,
  runningSessionCount,
  windowsForAction,
  type DesktopLaunchAction,
  type DesktopViewProps,
  type DesktopWindowEntry,
  type RamPressureLevel,
} from './desktopTypes';

const GITHUB_MARK_SOURCE = require('../../assets/ui/github-mark.png');

/** Height reserved at the bottom of the screen for the floating macOS Dock. */
export const MAC_DOCK_HEIGHT = 76;

type DockAppItem = Readonly<{
  action: DesktopLaunchAction;
  label: string;
  testID: string;
}>;

const HARNESS_DOCK_ITEMS: readonly DockAppItem[] = [
  {action: 'claude', label: 'Claude', testID: 'dock-app-claude'},
  {action: 'codex', label: 'Codex', testID: 'dock-app-codex'},
  {action: 'opencode', label: 'OpenCode', testID: 'dock-app-opencode'},
  {action: 'shell', label: 'Terminal', testID: 'dock-app-shell'},
];

const UTILITY_DOCK_ITEMS: readonly DockAppItem[] = [
  {action: 'files', label: 'Files', testID: 'dock-app-files'},
  {action: 'settings', label: 'Settings', testID: 'dock-app-settings'},
];

export type MacGlassDockProps = Readonly<{
  windows: readonly DesktopWindowEntry[];
  /** Starts the app's new-session flow (project picker for harnesses). */
  onLaunch: (action: DesktopLaunchAction) => void;
  /** When set, tapping a harness with open windows reopens the latest one instead. */
  onFocusWindow?: (windowId: string) => void;
  activeWindowId?: string;
  maxWindows?: number;
}>;

const LONG_PRESS_HAPTIC_MS = 18;

function isHarnessDockItem(item: DockAppItem): boolean {
  return HARNESS_DOCK_ITEMS.includes(item);
}

function DockIconGlyph({action}: Readonly<{action: DesktopLaunchAction}>): React.JSX.Element {
  const theme = useTheme();
  if (action === 'claude' || action === 'codex' || action === 'opencode') {
    return (
      <Image
        accessibilityElementsHidden
        importantForAccessibility="no"
        resizeMode="contain"
        source={HARNESS_LOGO_SOURCES[action]}
        style={[
          styles.dockLogo,
          action === 'codex' ? {tintColor: theme.ink} : null,
        ]}
      />
    );
  }
  if (action === 'shell') {
    return (
      <Text
        accessibilityElementsHidden
        style={[styles.dockTerminalGlyph, {color: theme.accent}]}>
        {'\u003E_'}
      </Text>
    );
  }
  if (action === 'files') {
    return (
      <EntryIcon
        kind="folder"
        size={22}
        style={styles.dockEntryIcon}
        tint={theme.accent}
      />
    );
  }
  return (
    <EntryIcon
      kind="gear"
      size={21}
      style={styles.dockEntryIcon}
      tint={theme.ink}
    />
  );
}

/**
 * Floating centered macOS dock. Exported so DesktopShell can keep it reachable
 * beneath a focused window when the soft keyboard is hidden.
 */
export function MacGlassDock({
  windows,
  onLaunch,
  onFocusWindow,
  activeWindowId,
  maxWindows = 4,
}: MacGlassDockProps): React.JSX.Element {
  const theme = useTheme();
  const tileRefs = React.useRef<
    Partial<Record<DesktopLaunchAction, React.ElementRef<typeof View> | null>>
  >({});
  const [menu, setMenu] = React.useState<
    Readonly<{item: DockAppItem; anchor?: DockMenuAnchor}> | undefined
  >();

  const handlePress = (item: DockAppItem): void => {
    if (onFocusWindow !== undefined && isHarnessDockItem(item)) {
      const latest = mostRecentWindowForAction(windows, item.action, activeWindowId);
      if (latest !== undefined) {
        onFocusWindow(latest.id);
        return;
      }
    }
    onLaunch(item.action);
  };

  const handleLongPress = (item: DockAppItem): void => {
    Vibration.vibrate(LONG_PRESS_HAPTIC_MS);
    setMenu({item});
    tileRefs.current[item.action]?.measureInWindow((x, y, width) => {
      setMenu(current =>
        current?.item === item ? {item, anchor: {x, y, width}} : current,
      );
    });
  };

  const menuWindows =
    menu === undefined ? [] : windowsForAction(windows, menu.item.action, activeWindowId);
  const sessionCount = runningSessionCount(windows);

  const renderDockButton = (item: DockAppItem): React.JSX.Element => {
    const indicator = actionWindowIndicator(windows, item.action);
    const accessibilityHint =
      indicator === 'running'
        ? 'Window open'
        : indicator === 'hibernated'
          ? 'Parked to save RAM'
          : undefined;
    const harness = isHarnessDockItem(item) && onFocusWindow !== undefined;

    return (
      <Pressable
        key={item.action}
        accessibilityActions={harness ? [{label: 'Show windows', name: 'longpress'}] : undefined}
        accessibilityHint={accessibilityHint}
        accessibilityLabel={item.label}
        accessibilityRole="button"
        delayLongPress={380}
        onAccessibilityAction={
          harness
            ? event => {
                if (event.nativeEvent.actionName === 'longpress') handleLongPress(item);
              }
            : undefined
        }
        onLongPress={harness ? () => handleLongPress(item) : undefined}
        onPress={() => handlePress(item)}
        style={styles.dockItem}
        testID={item.testID}>
        <View
          collapsable={false}
          ref={node => {
            tileRefs.current[item.action] = node;
          }}
          style={[
            styles.dockIconTile,
            {
              backgroundColor:
                indicator === 'running' ? theme.accentSurface : theme.panelRaised,
              borderColor:
                indicator === 'running'
                  ? theme.accent
                  : indicator === 'hibernated'
                    ? theme.warning
                    : theme.borderSoft,
            },
          ]}>
          <DockIconGlyph action={item.action} />
        </View>
        <View
          style={[
            styles.dockIndicator,
            indicator === 'running'
              ? [styles.dockIndicatorRunning, {backgroundColor: theme.accent}]
              : indicator === 'hibernated'
                ? [styles.dockIndicatorHibernated, {borderColor: theme.warning}]
                : styles.dockIndicatorHidden,
          ]}
        />
      </Pressable>
    );
  };

  return (
    <View pointerEvents="box-none" style={styles.dockContainer}>
      <View
        style={[
          styles.dockTray,
          {
            backgroundColor: theme.surfaceStrong,
            borderColor: theme.border,
          },
        ]}
        testID="mac-glass-dock">
        <View style={styles.dockGroup}>
          {HARNESS_DOCK_ITEMS.map(renderDockButton)}
        </View>
        <View style={[styles.dockDivider, {backgroundColor: theme.borderSolid}]} />
        <View style={styles.dockGroup}>
          {UTILITY_DOCK_ITEMS.map(renderDockButton)}
        </View>
      </View>
      <DockContextMenu
        anchor={menu?.anchor}
        appLabel={menu?.item.label ?? ''}
        fallbackBottom={MAC_DOCK_HEIGHT + 8}
        newSessionDisabledReason={
          sessionCount >= maxWindows
            ? `App limit reached (${sessionCount}/${maxWindows})`
            : undefined
        }
        onClose={() => setMenu(undefined)}
        onNewSession={() => {
          if (menu !== undefined) onLaunch(menu.item.action);
        }}
        onSelectWindow={windowId => onFocusWindow?.(windowId)}
        visible={menu !== undefined}
        windows={menuWindows}
      />
    </View>
  );
}

function levelColor(
  level: RamPressureLevel,
  accent: string,
  warning: string,
  danger: string,
  subdued: string,
): string {
  if (level === 'low') return danger;
  if (level === 'mid') return warning;
  if (level === 'ok') return accent;
  return subdued;
}

/**
 * Default Horus macOS desktop layout:
 * - Unified matte translucent top menu bar (Horus Eye + user@distro left,
 *   live net/battery status + Avatar & DISTRO right; strictly no logout button)
 * - Upper bento telemetry grid:
 *     Row 1: Hero Clock + Net/SSH/Uptime card | System specs + GitHub card
 *     Row 2: Three precision radial dial cards (MEMORY, STORAGE, POWER)
 * - Unobstructed center wallpaper canvas with NO desktop icons
 * - Thumb-reachable dock-side Windows shelf + floating centered macOS Dock
 */
export function MacDesktopView({
  user,
  githubAccount,
  snapshot,
  sshStatus = 'off',
  windows,
  activeWindowId,
  maxWindows = 4,
  now,
  keyboardVisible,
  compactLandscape = false,
  menuOpen,
  topInset,
  onToggleMenu,
  onLaunch,
  onFocusWindow,
  onOpenGithub,
  onOpenMemorySettings,
  coachmarkWindowId,
  onDismissCoachmark,
  appVersion,
}: DesktopViewProps): React.JSX.Element {
  const theme = useTheme();
  const sessionCount = runningSessionCount(windows);
  const windowLabels = React.useMemo(() => distinctWindowLabels(windows), [windows]);
  // Lowering "Apps at once" closes nothing; the count can sit above it until apps close.
  const overSessionLimit = maxWindows > 0 && sessionCount > maxWindows;
  const [wallpaperMenu, setWallpaperMenu] = React.useState<WallpaperMenuAnchor | undefined>();
  const [windowsMenu, setWindowsMenu] = React.useState<MenuAnchor | undefined>();
  const gaugeSize = compactLandscape ? 46 : 58;
  const coachmarkWindow =
    coachmarkWindowId === undefined
      ? undefined
      : windows.find(win => win.id === coachmarkWindowId);
  const coachmarkActive = coachmarkWindow !== undefined;

  React.useEffect(() => {
    if (!compactLandscape || activeWindowId !== undefined || windows.length === 0) {
      setWindowsMenu(undefined);
    }
  }, [activeWindowId, compactLandscape, windows.length]);
  const windowsScrollRef = React.useRef<React.ElementRef<typeof ScrollView>>(null);
  const pillLayoutsRef = React.useRef(new Map<string, Readonly<{x: number; width: number}>>());
  const [stripLayout, setStripLayout] = React.useState<Readonly<{y: number}>>({y: 0});
  const [scrollFrameX, setScrollFrameX] = React.useState(0);
  const [scrollFrameWidth, setScrollFrameWidth] = React.useState(0);
  const [scrollOffsetX, setScrollOffsetX] = React.useState(0);
  // Pills share the strip so every window shows; past the minimum it scrolls.
  const pillMaxWidth = scrollFrameWidth > 0 && windows.length > 0
    ? Math.max(
        WINDOW_PILL_MIN_WIDTH,
        Math.min(
          WINDOW_PILL_MAX_WIDTH,
          Math.floor((scrollFrameWidth - WINDOW_PILL_GAP * (windows.length - 1)) / windows.length),
        ),
      )
    : undefined;
  const [coachmarkPillLayout, setCoachmarkPillLayout] = React.useState<
    Readonly<{x: number; width: number}> | undefined
  >();

  // Bring the minimized window's chip into view so the coachmark can point at it.
  React.useEffect(() => {
    if (coachmarkWindowId === undefined) {
      setCoachmarkPillLayout(undefined);
      return;
    }
    const pill = pillLayoutsRef.current.get(coachmarkWindowId);
    if (pill === undefined) return;
    setCoachmarkPillLayout(pill);
    windowsScrollRef.current?.scrollTo({x: Math.max(0, pill.x - 12), animated: false});
  }, [coachmarkWindowId, windows]);

  const dismissCoachmark = React.useCallback(() => {
    onDismissCoachmark?.();
  }, [onDismissCoachmark]);
  const userHost = formatUserHost(user);
  const distroLabel = user === undefined ? 'Linux' : DISTRO_NAMES[user.distro];

  const clockParts = formatClockParts(now);
  const dateLabel = formatClockDate(now);
  const uptimeLabel = formatUptime(snapshot?.uptimeSeconds);

  const network = formatNetworkSummary(snapshot);
  const cpuSummary = formatCpuSummary(snapshot);
  const kernelLabel = formatKernelRelease(snapshot?.kernelVersion);
  const platformLabel =
    snapshot?.androidVersion !== undefined && snapshot.androidVersion.length > 0
      ? `Android ${snapshot.androidVersion}`
      : snapshot?.deviceModel ?? 'PRoot';

  const ramPressure = computeRamPressure(snapshot);
  const ramColor = levelColor(
    ramPressure.level,
    theme.accent,
    theme.warning,
    theme.danger,
    theme.subdued,
  );
  const ramPctText =
    snapshot === null || snapshot.totalMemoryBytes <= 0
      ? '--'
      : String(Math.round(ramPressure.usedRatio * 100));
  const ramFreeText =
    snapshot === null ? '--' : `${formatCompactBytes(snapshot.freeMemoryBytes)} free`;
  const ramTotalText =
    snapshot === null ? 'waiting' : `of ${formatCompactBytes(snapshot.totalMemoryBytes)}`;

  const storage = computeStorageUsage(snapshot);
  const storageColor = levelColor(
    storage.level,
    theme.accent,
    theme.warning,
    theme.danger,
    theme.subdued,
  );
  const storagePctText =
    snapshot === null || snapshot.totalStorageBytes <= 0
      ? '--'
      : String(Math.round(storage.usedRatio * 100));
  const storageTotalTag =
    snapshot === null || snapshot.totalStorageBytes <= 0
      ? '--'
      : formatCompactBytes(storage.totalBytes);
  const storageFreeText =
    snapshot === null ? '--' : `${formatCompactBytes(storage.freeBytes)} free`;
  const storageUsedText =
    snapshot === null ? 'waiting' : `${formatCompactBytes(storage.usedBytes)} used`;

  const batteryRatio =
    snapshot === null ? null : Math.max(0, Math.min(1, snapshot.batteryPercent / 100));
  const batteryPct = snapshot === null ? null : Math.round(snapshot.batteryPercent);
  const batteryCharging = snapshot?.batteryCharging === true;
  const batteryColor =
    batteryPct === null
      ? theme.subdued
      : !batteryCharging && batteryPct <= 15
        ? theme.danger
        : !batteryCharging && batteryPct <= 25
          ? theme.warning
          : theme.accent;
  const thermal = computeThermalSummary(snapshot?.batteryTempC);
  const thermalColor = levelColor(
    thermal.level,
    theme.muted,
    theme.warning,
    theme.danger,
    theme.subdued,
  );

  const sshChipLabel =
    sshStatus === 'listening'
      ? 'SSH :8022'
      : sshStatus === 'on'
        ? 'SSH on'
        : sshStatus === 'starting'
          ? 'SSH ...'
          : 'SSH off';
  const sshDotColor =
    sshStatus === 'listening' || sshStatus === 'on'
      ? theme.accent
      : sshStatus === 'starting'
        ? theme.warning
        : theme.subdued;

  return (
    <View
      style={[styles.root, {paddingTop: topInset + 6}]}
      testID="mac-desktop-view">
      {/* Top bar: the whole bar opens the Horus menu; version sits on the right. */}
      <WidgetSurface
        borderColor={menuOpen ? theme.accent : theme.border}
        style={styles.topBar}
        testID="mac-top-bar"
        variant="bar">
        <Pressable
          accessibilityHint="Opens the Horus menu"
          accessibilityLabel={`Horus menu, ${userHost}`}
          accessibilityRole="button"
          accessibilityState={{expanded: menuOpen}}
          hitSlop={{bottom: 6, left: 6, right: 6, top: 6}}
          onPress={onToggleMenu}
          style={[
            styles.menuTrigger,
            {
              backgroundColor: menuOpen ? theme.accentSurface : theme.panelRaised,
              borderColor: menuOpen ? theme.accent : theme.borderSolid,
            },
          ]}
          testID="mac-menu-trigger">
          <BrandMark accessible={false} size={16} />
          <Text
            numberOfLines={1}
            style={[styles.menuHost, {color: theme.ink}]}>
            {userHost}
          </Text>
          <Text
            accessibilityElementsHidden
            style={[styles.menuChevron, {color: theme.accent}]}>
            {menuOpen ? '\u25B4' : '\u25BE'}
          </Text>
        </Pressable>

        <View style={styles.topBarActions}>
          {compactLandscape && windows.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{expanded: windowsMenu !== undefined}}
              onPress={({nativeEvent: {pageX, pageY}}) => setWindowsMenu({x: pageX, y: pageY})}
              style={[styles.menuTrigger, {backgroundColor: theme.panelRaised, borderColor: theme.borderSolid}]}
              testID="mac-open-apps-trigger">
              <Text style={[styles.menuHost, {color: theme.ink}]}>Open apps</Text>
            </Pressable>
          ) : null}
          {appVersion === undefined || appVersion.length === 0 ? null : (
            <Text
              numberOfLines={1}
              style={[styles.topVersion, {color: theme.subdued}]}
              testID="mac-top-version">
              {`v${appVersion}`}
            </Text>
          )}
        </View>
      </WidgetSurface>

      {compactLandscape && windowsMenu !== undefined ? (
        <AnchoredMenu
          anchor={windowsMenu}
          onClose={() => setWindowsMenu(undefined)}
          testID="mac-open-apps-menu"
          title="Open apps"
          visible>
          <ScrollView style={styles.compactWindowsList}>
            {windows.map(win => (
              <AnchoredMenuItem
                key={win.id}
                detail={win.state === 'hibernated' ? 'Parked' : win.subtitle}
                onPress={() => {
                  setWindowsMenu(undefined);
                  onFocusWindow(win.id);
                }}
                testID={`mac-open-app-${win.id}`}
                title={windowLabels.get(win.id) ?? win.title}
              />
            ))}
          </ScrollView>
        </AnchoredMenu>
      ) : null}

      {/* Workspace Bento: Upper Clock/System + Open Center Wallpaper + Lower Telemetry Dials */}
      <View style={styles.widgetsRegion} testID="mac-omarchy-widgets">
        {/* Upper Bento Row: Hero Clock & Environment | System Identity & GitHub */}
        <View style={styles.bentoRow}>
          <WidgetSurface style={[styles.bentoHalfCard, styles.clockCard]}>
            <View style={styles.cardHeaderRow}>
              <Text style={[styles.cardEyebrow, {color: theme.accent}]}>
                CLOCK
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.uptimeCaption, {color: theme.subdued}]}>
                {uptimeLabel === '--' ? 'LIVE' : `UP ${uptimeLabel}`}
              </Text>
            </View>

            <View style={styles.clockHeroBlock}>
              <Text
                adjustsFontSizeToFit
                minimumFontScale={0.75}
                numberOfLines={1}
                style={[styles.clockTimeText, {color: theme.ink}]}>
                {clockParts.hours}
                <Text style={{color: theme.accent}}>:</Text>
                {clockParts.minutes}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.clockDateText, {color: theme.muted}]}>
                {dateLabel}
              </Text>
            </View>

            <View style={styles.clockChipRow}>
              <View
                style={[
                  styles.metaChip,
                  {
                    backgroundColor: theme.panelRaised,
                    borderColor: theme.borderSoft,
                  },
                ]}>
                <View
                  style={[
                    styles.chipDot,
                    {backgroundColor: network.online ? theme.accent : theme.subdued},
                  ]}
                />
                <Text
                  numberOfLines={1}
                  style={[styles.metaChipText, {color: theme.ink}]}>
                  {network.label}
                </Text>
              </View>

              <View
                style={[
                  styles.metaChip,
                  {
                    backgroundColor:
                      sshStatus === 'listening' || sshStatus === 'on'
                        ? theme.accentDim
                        : theme.panelRaised,
                    borderColor:
                      sshStatus === 'listening' || sshStatus === 'on'
                        ? theme.accent
                        : theme.borderSoft,
                  },
                ]}>
                <View style={[styles.chipDot, {backgroundColor: sshDotColor}]} />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.metaChipText,
                    {
                      color:
                        sshStatus === 'listening' || sshStatus === 'on'
                          ? theme.accent
                          : sshStatus === 'starting'
                            ? theme.warning
                            : theme.subdued,
                    },
                  ]}>
                  {sshChipLabel}
                </Text>
              </View>
            </View>
          </WidgetSurface>

          <WidgetSurface style={[styles.bentoHalfCard, styles.systemCard]}>
            <View style={styles.cardHeaderRow}>
              <View style={styles.systemHeaderLeft}>
                <BrandMark accessible={false} size={12} />
                <Text style={[styles.cardEyebrow, {color: theme.accent}]}>
                  SYSTEM
                </Text>
              </View>
              <WindowTrafficDots />
            </View>

            <View style={[styles.cardRule, {backgroundColor: theme.borderSoft}]} />

            <View style={styles.specList}>
              <TelemetrySpecRow label="OS" value={distroLabel} />
              <TelemetrySpecRow label="CPU" value={cpuSummary} />
              <TelemetrySpecRow label="KER" value={kernelLabel} />
              <TelemetrySpecRow label="SYS" value={platformLabel} />
            </View>

            <Pressable
              accessibilityLabel={
                githubAccount === undefined
                  ? 'Connect GitHub'
                  : `GitHub account @${githubAccount.username}`
              }
              accessibilityRole="button"
              android_ripple={{color: theme.accentDim, borderless: false}}
              onPress={onOpenGithub}
              style={[
                styles.githubPill,
                {
                  backgroundColor: theme.panelRaised,
                  borderColor:
                    githubAccount === undefined ? theme.border : theme.borderSoft,
                },
              ]}
              testID="mac-widget-github">
              <Image
                accessibilityElementsHidden
                importantForAccessibility="no"
                resizeMode="contain"
                source={GITHUB_MARK_SOURCE}
                style={[
                  styles.githubMark,
                  {
                    tintColor:
                      githubAccount === undefined ? theme.accent : theme.ink,
                  },
                ]}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.githubText,
                  {
                    color:
                      githubAccount === undefined ? theme.accent : theme.ink,
                  },
                ]}>
                {githubAccount === undefined
                  ? 'Connect GitHub'
                  : `@${githubAccount.username}`}
              </Text>
              <Text
                accessibilityElementsHidden
                style={[styles.githubArrow, {color: theme.subdued}]}>
                {'\u203A'}
              </Text>
            </Pressable>
          </WidgetSurface>
        </View>

        {/* Wide-open center wallpaper canvas — NO desktop icons. Long-press picks a photo from the gallery. */}
        <PlainPressable
          accessibilityHint="Long-press to change the wallpaper"
          accessibilityLabel="Wallpaper"
          delayLongPress={450}
          onLongPress={event => {
            Vibration.vibrate(LONG_PRESS_HAPTIC_MS);
            setWallpaperMenu({x: event.nativeEvent.pageX, y: event.nativeEvent.pageY});
          }}
          style={styles.wallpaperCanvas}
          testID="desktop-wallpaper-canvas"
        />
        <WallpaperContextMenu
          anchor={wallpaperMenu ?? {x: 0, y: 0}}
          onClose={() => setWallpaperMenu(undefined)}
          onPickFailed={() => ToastAndroid.show('Couldn’t use that photo as the wallpaper.', ToastAndroid.SHORT)}
          visible={wallpaperMenu !== undefined}
        />

        {/* Lower Bento Row: Three Precision Telemetry Dial Cards (Memory · Storage · Power) */}
        <View style={[styles.bentoRow, styles.lowerTelemetryRow]}>
          <Pressable
            accessibilityHint="Opens memory and app settings"
            accessibilityLabel={`Memory usage ${ramPctText} percent, ${ramFreeText}. Open memory settings`}
            accessibilityRole="button"
            android_ripple={{color: theme.accentDim, borderless: false}}
            onPress={onOpenMemorySettings ?? (() => onLaunch('settings'))}
            style={styles.gaugeCardPressable}
            testID="mac-widget-memory">
            <WidgetSurface style={[styles.gaugeCard, compactLandscape && styles.compactGaugeCard]}>
              <View style={[styles.gaugeHeader, compactLandscape && styles.compactGaugeHeader]}>
                <Text style={[styles.gaugeEyebrow, {color: theme.muted}]}>
                  MEM
                </Text>
                <StatusPill
                  color={ramColor}
                  highlighted={ramPressure.level === 'low'}
                  label={ramPressure.label}
                />
              </View>
              <View style={[styles.gaugeBody, compactLandscape && styles.compactGaugeBody]}>
                <RadialTickGauge
                  color={ramColor}
                  ratio={
                    snapshot === null || snapshot.totalMemoryBytes <= 0
                      ? null
                      : ramPressure.usedRatio
                  }
                  size={gaugeSize}
                  valueText={ramPctText}
                />
              </View>
              <View style={[styles.gaugeFooter, compactLandscape && styles.compactGaugeFooter]}>
                <Text
                  numberOfLines={1}
                  style={[styles.gaugePrimary, {color: theme.ink}]}>
                  {ramFreeText}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[styles.gaugeSecondary, {color: theme.subdued}]}>
                  {ramTotalText}
                </Text>
              </View>
            </WidgetSurface>
          </Pressable>

          <Pressable
            accessibilityLabel={`Storage usage ${storagePctText} percent, ${storageFreeText}. Open files`}
            accessibilityRole="button"
            android_ripple={{color: theme.accentDim, borderless: false}}
            onPress={() => onLaunch('files')}
            style={styles.gaugeCardPressable}
            testID="mac-widget-storage">
            <WidgetSurface style={[styles.gaugeCard, compactLandscape && styles.compactGaugeCard]}>
              <View style={[styles.gaugeHeader, compactLandscape && styles.compactGaugeHeader]}>
                <Text style={[styles.gaugeEyebrow, {color: theme.muted}]}>
                  DISK
                </Text>
                <StatusPill color={theme.muted} label={storageTotalTag} />
              </View>
              <View style={[styles.gaugeBody, compactLandscape && styles.compactGaugeBody]}>
                <RadialTickGauge
                  color={storageColor}
                  ratio={
                    snapshot === null || snapshot.totalStorageBytes <= 0
                      ? null
                      : storage.usedRatio
                  }
                  size={gaugeSize}
                  valueText={storagePctText}
                />
              </View>
              <View style={[styles.gaugeFooter, compactLandscape && styles.compactGaugeFooter]}>
                <Text
                  numberOfLines={1}
                  style={[styles.gaugePrimary, {color: theme.ink}]}>
                  {storageFreeText}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[styles.gaugeSecondary, {color: theme.subdued}]}>
                  {storageUsedText}
                </Text>
              </View>
            </WidgetSurface>
          </Pressable>

          <View style={styles.gaugeCardPressable} testID="mac-widget-power">
            <WidgetSurface style={[styles.gaugeCard, compactLandscape && styles.compactGaugeCard]}>
              <View style={[styles.gaugeHeader, compactLandscape && styles.compactGaugeHeader]}>
                <Text style={[styles.gaugeEyebrow, {color: theme.muted}]}>
                  PWR
                </Text>
                <StatusPill
                  color={thermalColor}
                  highlighted={thermal.level === 'low'}
                  label={thermal.label}
                />
              </View>
              <View style={[styles.gaugeBody, compactLandscape && styles.compactGaugeBody]}>
                <RadialTickGauge
                  badgeText={batteryCharging ? '\u26A1' : undefined}
                  color={batteryColor}
                  ratio={batteryRatio}
                  size={gaugeSize}
                  valueText={batteryPct === null ? '--' : String(batteryPct)}
                />
              </View>
              <View style={[styles.gaugeFooter, compactLandscape && styles.compactGaugeFooter]}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.gaugePrimary,
                    {color: batteryCharging ? theme.accent : theme.ink},
                  ]}>
                  {batteryPct === null
                    ? '--'
                    : batteryCharging
                      ? 'Charging'
                      : 'Battery'}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[styles.gaugeSecondary, {color: theme.subdued}]}>
                  {thermal.status}
                </Text>
              </View>
            </WidgetSurface>
          </View>
        </View>
      </View>

      {/* Dock-Side Active Windows Shelf (thumb-reachable) */}
      {compactLandscape ? null : (
        <View
          onLayout={event => setStripLayout({y: event.nativeEvent.layout.y})}
          onTouchEnd={coachmarkActive ? dismissCoachmark : undefined}
          style={coachmarkActive ? styles.coachmarkRaised : null}>
          <WidgetSurface
            borderColor={coachmarkActive ? theme.accent : undefined}
            style={styles.windowsStrip}
            testID="mac-windows-strip"
            variant="bar">
            <View style={styles.windowsCountWrap}>
              <Text
                // Always set: Android keeps a stale label when it goes back to undefined.
                accessibilityLabel={
                  overSessionLimit
                    ? `${sessionCount} apps running, limit ${maxWindows}. New apps wait until one closes.`
                    : `${sessionCount} of ${maxWindows} apps running`
                }
                style={[
                  styles.windowsStripLabel,
                  {color: overSessionLimit ? theme.warning : theme.muted},
                ]}
                testID="mac-windows-count">
                {`APPS ${sessionCount} / ${maxWindows}`}
              </Text>
            </View>
            <View style={[styles.windowsDivider, {backgroundColor: theme.borderSoft}]} />
            {windows.length === 0 ? (
              <Text
                numberOfLines={1}
                style={[styles.windowsEmptyText, {color: theme.subdued}]}>
                Tap dock to launch
              </Text>
            ) : (
              <ScrollView
                ref={windowsScrollRef}
                contentContainerStyle={styles.windowsPillList}
                horizontal
                onLayout={event => {
                  setScrollFrameX(event.nativeEvent.layout.x);
                  setScrollFrameWidth(event.nativeEvent.layout.width);
                }}
                onScroll={event => setScrollOffsetX(event.nativeEvent.contentOffset.x)}
                scrollEventThrottle={32}
                showsHorizontalScrollIndicator={false}
                style={styles.windowsScroll}>
                {windows.map(win => {
                  const isFocused = win.id === activeWindowId || win.state === 'active';
                  const isHibernated = win.state === 'hibernated';
                  const label = windowLabels.get(win.id) ?? win.title;
                  const isCoachmarkTarget = coachmarkActive && win.id === coachmarkWindowId;
                  return (
                    <Pressable
                      key={win.id}
                      accessibilityLabel={
                        isHibernated
                          ? `Resume parked window ${label}`
                          : `Focus window ${label}`
                      }
                      accessibilityRole="button"
                      onLayout={event => {
                        const {x, width} = event.nativeEvent.layout;
                        pillLayoutsRef.current.set(win.id, {x, width});
                        if (win.id === coachmarkWindowId) setCoachmarkPillLayout({x, width});
                      }}
                      onPress={() => {
                        if (coachmarkActive) dismissCoachmark();
                        onFocusWindow(win.id);
                      }}
                      style={[
                        styles.windowPill,
                        pillMaxWidth === undefined ? null : {maxWidth: pillMaxWidth},
                        {
                          backgroundColor: isFocused || isCoachmarkTarget
                            ? theme.accentDim
                            : theme.panelRaised,
                          borderColor: isFocused || isCoachmarkTarget
                            ? theme.accent
                            : isHibernated
                              ? theme.warning
                              : theme.borderSolid,
                        },
                        isCoachmarkTarget ? {boxShadow: `0 0 10px ${theme.accent}`} : null,
                      ]}
                      testID={`mac-window-pill-${win.id}`}>
                      <View
                        style={[
                          styles.windowPillDot,
                          isHibernated
                            ? [styles.hibernatedDot, {borderColor: theme.warning}]
                            : {
                                backgroundColor: isFocused
                                  ? theme.accent
                                  : theme.muted,
                              },
                        ]}
                      />
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.windowPillTitle,
                          {color: isHibernated ? theme.muted : theme.ink},
                        ]}>
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </WidgetSurface>
        </View>
      )}

      {/* Bottom Centered Floating macOS Dock */}
      {keyboardVisible ? null : (
        <MacGlassDock
          activeWindowId={activeWindowId}
          maxWindows={maxWindows}
          onFocusWindow={onFocusWindow}
          onLaunch={onLaunch}
          windows={windows}
        />
      )}

      {/* First-minimize coachmark: dims the desktop and points at the window chip */}
      {coachmarkActive ? (
        <View style={styles.coachmarkLayer} testID="minimize-coachmark">
          <Pressable
            accessibilityLabel="Dismiss tip"
            accessibilityRole="button"
            onPress={dismissCoachmark}
            style={[StyleSheet.absoluteFill, styles.coachmarkBackdrop]}
            testID="minimize-coachmark-backdrop"
          />
          <View
            pointerEvents="none"
            style={[styles.coachmarkCalloutBox, {height: Math.max(0, stripLayout.y - 10)}]}>
            <View
              accessibilityLiveRegion="polite"
              style={[
                styles.coachmarkCallout,
                {backgroundColor: theme.panelRaised, borderColor: theme.accent},
              ]}>
              <Text style={[styles.coachmarkTitle, {color: theme.ink}]}>
                Your session is still running.
              </Text>
              <Text style={[styles.coachmarkBody, {color: theme.muted}]}>
                {`Tap ${coachmarkWindow.title} here to reopen it.`}
              </Text>
            </View>
            {coachmarkPillLayout === undefined ? null : (
              <View
                style={[
                  styles.coachmarkCaret,
                  {
                    backgroundColor: theme.panelRaised,
                    borderColor: theme.accent,
                    marginLeft: Math.max(
                      14,
                      scrollFrameX + coachmarkPillLayout.x + coachmarkPillLayout.width / 2 - scrollOffsetX - 7,
                    ),
                  },
                ]}
              />
            )}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const WINDOW_PILL_GAP = 6;
const WINDOW_PILL_MAX_WIDTH = 136;
/** Dot plus a few letters of the title: enough to tell windows apart. */
const WINDOW_PILL_MIN_WIDTH = 64;

const styles = StyleSheet.create({
  root: {
    flex: 1,
    paddingHorizontal: 12,
  },
  topBar: {
    alignItems: 'center',
    flexDirection: 'row',
    height: 36,
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingHorizontal: 10,
  },
  menuTrigger: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    flexShrink: 1,
    gap: 6,
    minHeight: 28,
    minWidth: 0,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  topBarActions: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  compactWindowsList: {
    maxHeight: 196,
  },
  menuHost: {
    flexShrink: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11,
    fontWeight: '700',
  },
  menuChevron: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    marginLeft: 1,
  },
  topVersion: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    letterSpacing: 0.4,
    marginLeft: 8,
  },
  widgetsRegion: {
    flex: 1,
    justifyContent: 'space-between',
  },
  bentoRow: {
    alignItems: 'stretch',
    flexDirection: 'row',
    gap: 8,
  },
  lowerTelemetryRow: {
    marginBottom: 8,
  },
  bentoHalfCard: {
    flex: 1,
    paddingHorizontal: 11,
    paddingVertical: 10,
  },
  clockCard: {
    justifyContent: 'space-between',
  },
  systemCard: {
    justifyContent: 'space-between',
  },
  cardHeaderRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  systemHeaderLeft: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 5,
  },
  cardEyebrow: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  uptimeCaption: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 8.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
  },
  clockHeroBlock: {
    marginVertical: 6,
  },
  clockTimeText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 32,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
    letterSpacing: -0.8,
    lineHeight: 36,
  },
  clockDateText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10.5,
    marginTop: 2,
  },
  clockChipRow: {
    flexDirection: 'row',
    gap: 5,
  },
  metaChip: {
    alignItems: 'center',
    borderRadius: 7,
    borderWidth: 1,
    flex: 1,
    flexDirection: 'row',
    gap: 4,
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 3.5,
  },
  chipDot: {
    borderRadius: 3,
    height: 5,
    width: 5,
  },
  metaChipText: {
    flexShrink: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 9,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
  },
  cardRule: {
    height: 1,
    marginVertical: 6,
  },
  specList: {
    gap: 2.5,
  },
  githubPill: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    marginTop: 7,
    paddingHorizontal: 7,
    paddingVertical: 4.5,
  },
  githubMark: {
    height: 11,
    width: 11,
  },
  githubText: {
    flex: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 9.5,
    fontWeight: '600',
  },
  githubArrow: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 13,
  },
  gaugeCardPressable: {
    flex: 1,
  },
  gaugeCard: {
    alignItems: 'stretch',
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 9,
    width: '100%',
  },
  compactGaugeCard: {
    gap: 4,
    justifyContent: 'center',
    minHeight: 66,
    paddingRight: 60,
    paddingVertical: 6,
  },
  compactGaugeHeader: {
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
  },
  compactGaugeBody: {
    bottom: 0,
    justifyContent: 'center',
    marginVertical: 0,
    position: 'absolute',
    right: 8,
    top: 0,
  },
  compactGaugeFooter: {
    alignItems: 'flex-start',
  },
  gaugeHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 4,
  },
  gaugeEyebrow: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  gaugeBody: {
    alignItems: 'center',
    marginVertical: 6,
  },
  gaugeFooter: {
    alignItems: 'center',
    gap: 1,
  },
  gaugePrimary: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 9.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
  },
  gaugeSecondary: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 8.5,
    fontVariant: ['tabular-nums'],
  },
  wallpaperCanvas: {
    flex: 1,
  },
  windowsStrip: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    marginBottom: 2,
    minHeight: 36,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  windowsCountWrap: {
    flexShrink: 0,
  },
  windowsStripLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 9.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  windowsDivider: {
    height: 14,
    width: 1,
  },
  windowsEmptyText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 9.5,
  },
  windowsScroll: {
    flex: 1,
  },
  windowsPillList: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: WINDOW_PILL_GAP,
  },
  windowPill: {
    alignItems: 'center',
    borderRadius: 7,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 5,
    maxWidth: WINDOW_PILL_MAX_WIDTH,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  windowPillDot: {
    borderRadius: 3,
    height: 6,
    width: 6,
  },
  windowPillTitle: {
    flexShrink: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '600',
  },
  dockContainer: {
    alignItems: 'center',
    paddingBottom: 12,
    paddingTop: 6,
  },
  dockTray: {
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    boxShadow: '0 8px 22px rgba(0, 0, 0, 0.36)',
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  dockGroup: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 7,
  },
  dockDivider: {
    height: 28,
    width: 1,
  },
  dockItem: {
    alignItems: 'center',
    gap: 4,
  },
  dockIconTile: {
    alignItems: 'center',
    borderRadius: 11,
    borderWidth: 1,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  dockLogo: {
    height: 23,
    width: 23,
  },
  dockTerminalGlyph: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 16,
    fontWeight: '700',
  },
  dockEntryIcon: {
    marginRight: 0,
  },
  dockIndicator: {
    borderRadius: 2,
    height: 3,
    width: 10,
  },
  dockIndicatorRunning: {
    opacity: 1,
  },
  dockIndicatorHibernated: {
    backgroundColor: 'transparent',
    borderRadius: 3,
    borderWidth: 1.5,
    height: 5,
    width: 5,
  },
  dockIndicatorHidden: {
    backgroundColor: 'transparent',
  },
  hibernatedDot: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
  },
  coachmarkRaised: {
    zIndex: 31,
  },
  coachmarkLayer: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: 30,
  },
  coachmarkBackdrop: {
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  coachmarkCalloutBox: {
    justifyContent: 'flex-end',
    left: 12,
    position: 'absolute',
    right: 12,
    top: 0,
  },
  coachmarkCallout: {
    borderRadius: 12,
    borderWidth: 1,
    boxShadow: '0 6px 18px rgba(0, 0, 0, 0.40)',
    gap: 3,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  coachmarkTitle: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 14,
    fontWeight: '700',
  },
  coachmarkBody: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 13,
    lineHeight: 18,
  },
  coachmarkCaret: {
    borderBottomWidth: 1,
    borderRightWidth: 1,
    height: 14,
    marginTop: -8,
    transform: [{rotate: '45deg'}],
    width: 14,
  },
});
