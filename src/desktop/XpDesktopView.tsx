import React from 'react';
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {DISTRO_NAMES} from '../profile/profileStore';
import {BrandMark} from '../terminal/BrandMark';
import {HARNESS_LOGO_SOURCES} from '../terminal/harnessLogos';
import {EntryIcon} from '../ui/EntryIcon';
import {InteractivePressable as Pressable} from '../ui/InteractivePressable';
import {ProfileAvatar} from '../ui/ProfileAvatar';
import {UI_FONT_FAMILY} from '../ui/typography';
import {useTheme} from './ThemeContext';
import {
  actionWindowIndicator,
  formatClockDate,
  formatClockTime,
  formatCompactBytes,
  formatUserHost,
  type DesktopLaunchAction,
  type DesktopViewProps,
  type DesktopWindowEntry,
} from './desktopTypes';

/** Height reserved at the bottom of the screen for the Classic XP Start taskbar. */
export const XP_TASKBAR_HEIGHT = 50;

type XpDesktopIconItem = Readonly<{
  action: DesktopLaunchAction;
  label: string;
  testID: string;
}>;

const HARNESS_STACK_ITEMS: readonly XpDesktopIconItem[] = [
  {action: 'claude', label: 'Claude Code', testID: 'xp-icon-claude'},
  {action: 'codex', label: 'Codex', testID: 'xp-icon-codex'},
  {action: 'opencode', label: 'OpenCode', testID: 'xp-icon-opencode'},
  {action: 'shell', label: 'Terminal', testID: 'xp-icon-shell'},
];

const UTILITY_STACK_ITEMS: readonly XpDesktopIconItem[] = [
  {action: 'files', label: 'Files', testID: 'xp-icon-files'},
  {action: 'settings', label: 'Settings', testID: 'xp-icon-settings'},
];

export type XpTaskbarProps = Readonly<{
  windows: readonly DesktopWindowEntry[];
  activeWindowId?: string;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onFocusWindow: (windowId: string) => void;
}>;

function XpIconGlyph({action}: Readonly<{action: DesktopLaunchAction}>): React.JSX.Element {
  const theme = useTheme();
  if (action === 'claude' || action === 'codex' || action === 'opencode') {
    return (
      <Image
        accessibilityElementsHidden
        importantForAccessibility="no"
        resizeMode="contain"
        source={HARNESS_LOGO_SOURCES[action]}
        style={[
          styles.iconLogo,
          action === 'codex' ? {tintColor: theme.ink} : null,
        ]}
      />
    );
  }
  if (action === 'shell') {
    return (
      <Text
        accessibilityElementsHidden
        style={[styles.iconTerminalGlyph, {color: theme.accent}]}>
        {'\u003E_'}
      </Text>
    );
  }
  if (action === 'files') {
    return (
      <EntryIcon
        kind="folder"
        size={24}
        style={styles.entryIcon}
        tint={theme.accent}
      />
    );
  }
  return (
    <EntryIcon
      kind="layers"
      size={22}
      style={styles.entryIcon}
      tint={theme.ink}
    />
  );
}

/**
 * Clean Classic XP Start taskbar: Horus Eye Start button on the left and
 * horizontally scrollable window tabs on the right. Strictly NO Settings or
 * Logout buttons on the taskbar.
 */
export function XpTaskbar({
  windows,
  activeWindowId,
  menuOpen,
  onToggleMenu,
  onFocusWindow,
}: XpTaskbarProps): React.JSX.Element {
  const theme = useTheme();

  return (
    <View
      style={[
        styles.taskbar,
        {
          backgroundColor: theme.surfaceStrong,
          borderTopColor: theme.border,
        },
      ]}
      testID="xp-taskbar">
      <Pressable
        accessibilityLabel="Start menu"
        accessibilityRole="button"
        accessibilityState={{expanded: menuOpen}}
        onPress={onToggleMenu}
        style={[
          styles.startButton,
          {
            backgroundColor: menuOpen ? theme.accentDim : theme.panelRaised,
            borderColor: menuOpen ? theme.accent : theme.border,
          },
        ]}
        testID="xp-start-button">
        <BrandMark accessible={false} size={18} />
        <Text style={[styles.startLabel, {color: theme.ink}]}>HORUS</Text>
      </Pressable>

      <View style={[styles.taskbarDivider, {backgroundColor: theme.borderSolid}]} />

      <ScrollView
        contentContainerStyle={styles.taskbarTabs}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.taskbarTabsScroll}>
        {windows.map(win => {
          const isFocused = win.id === activeWindowId || win.state === 'active';
          const isHibernated = win.state === 'hibernated';
          return (
            <Pressable
              key={win.id}
              accessibilityLabel={
                isHibernated
                  ? `Resume parked window ${win.title}`
                  : `Switch to ${win.title}`
              }
              accessibilityRole="button"
              accessibilityState={{selected: isFocused}}
              onPress={() => onFocusWindow(win.id)}
              style={[
                styles.windowTab,
                {
                  backgroundColor: isFocused
                    ? theme.accentDim
                    : theme.panel,
                  borderColor: isFocused
                    ? theme.accent
                    : isHibernated
                      ? theme.warning
                      : theme.borderSolid,
                },
              ]}
              testID={`xp-window-tab-${win.id}`}>
              <View
                style={[
                  styles.windowTabDot,
                  isHibernated
                    ? [styles.hibernatedDot, {borderColor: theme.warning}]
                    : {
                        backgroundColor: isFocused ? theme.accent : theme.muted,
                      },
                ]}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.windowTabTitle,
                  {color: isHibernated ? theme.muted : theme.ink},
                ]}>
                {win.title}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/**
 * Classic XP Desktop layout:
 * - Top telemetry status bar (Horus Eye + user@distro left, RAM & DISK center, Avatar + DISTRO right; no logout)
 * - Clean upper minimal clock/date/distro badge so wallpaper breathes
 * - Bottom-anchored thumb-zone icon stacks (left: harnesses, right: Files & Settings)
 * - Clean bottom Start taskbar (hidden when keyboardVisible; NO Settings or Logout buttons)
 */
export function XpDesktopView({
  user,
  githubAccount,
  snapshot,
  windows,
  activeWindowId,
  now,
  keyboardVisible,
  menuOpen,
  topInset,
  onToggleMenu,
  onLaunch,
  onFocusWindow,
  onOpenGithub,
}: DesktopViewProps): React.JSX.Element {
  const theme = useTheme();
  const userHost = formatUserHost(user);
  const distroLabel = user === undefined ? 'Linux' : DISTRO_NAMES[user.distro];
  const distroBadge = distroLabel.toUpperCase();

  const ramText =
    snapshot === null
      ? 'RAM --'
      : `RAM ${formatCompactBytes(snapshot.freeMemoryBytes)}`;
  const diskText =
    snapshot === null
      ? 'DISK --'
      : `DISK ${formatCompactBytes(snapshot.freeStorageBytes)}`;

  const renderDesktopIcon = (item: XpDesktopIconItem): React.JSX.Element => {
    const indicator = actionWindowIndicator(windows, item.action);
    return (
      <Pressable
        key={item.action}
        accessibilityLabel={item.label}
        accessibilityRole="button"
        onPress={() => onLaunch(item.action)}
        style={styles.desktopIcon}
        testID={item.testID}>
        <View
          style={[
            styles.desktopIconTile,
            {
              backgroundColor: theme.surface,
              borderColor:
                indicator === 'running'
                  ? theme.accent
                  : indicator === 'hibernated'
                    ? theme.warning
                    : theme.border,
            },
          ]}>
          <XpIconGlyph action={item.action} />
          {indicator === 'none' ? null : (
            <View
              style={[
                styles.iconBadgeDot,
                indicator === 'running'
                  ? {backgroundColor: theme.accent}
                  : [styles.iconBadgeHibernated, {backgroundColor: theme.bg, borderColor: theme.warning}],
              ]}
            />
          )}
        </View>
        <Text
          numberOfLines={2}
          style={[styles.desktopIconLabel, {color: theme.ink}]}>
          {item.label}
        </Text>
      </Pressable>
    );
  };

  return (
    <View style={styles.root} testID="xp-desktop-view">
      {/* Top Telemetry Status Bar — NO logout button */}
      <View
        style={[
          styles.statusBar,
          {
            backgroundColor: theme.surfaceStrong,
            borderBottomColor: theme.border,
            paddingTop: topInset + 6,
          },
        ]}
        testID="xp-status-bar">
        <Pressable
          accessibilityLabel={`Open Horus menu, ${userHost}`}
          accessibilityRole="button"
          onPress={onToggleMenu}
          style={styles.statusLeft}
          testID="xp-menu-trigger">
          <BrandMark accessible={false} size={16} />
          <Text
            numberOfLines={1}
            style={[styles.statusHost, {color: theme.ink}]}>
            {userHost}
          </Text>
        </Pressable>

        <View style={styles.statusCenter}>
          <Text
            numberOfLines={1}
            style={[styles.statusTelemetry, {color: theme.muted}]}>
            {`${ramText} · ${diskText}`}
          </Text>
        </View>

        <Pressable
          accessibilityLabel={`Account menu, ${distroLabel}`}
          accessibilityRole="button"
          onPress={onToggleMenu}
          style={styles.statusRight}
          testID="xp-user-pill">
          {user === undefined ? null : (
            <ProfileAvatar avatar={user.avatar} size={18} />
          )}
          <Text
            numberOfLines={1}
            style={[styles.statusDistro, {color: theme.accent}]}>
            {distroBadge}
          </Text>
        </Pressable>
      </View>

      {/* Main Desktop Canvas */}
      <View style={styles.desktopCanvas}>
        {/* Clean upper minimal clock/date/distro badge */}
        <View style={styles.upperBadgeRow}>
          <View
            style={[
              styles.clockBadge,
              {
                backgroundColor: theme.surface,
                borderColor: theme.border,
              },
            ]}>
            <Text style={[styles.clockTime, {color: theme.ink}]}>
              {formatClockTime(now)}
            </Text>
            <View style={styles.clockMeta}>
              <Text style={[styles.clockDate, {color: theme.muted}]}>
                {formatClockDate(now)}
              </Text>
              <Pressable
                accessibilityLabel={
                  githubAccount === undefined
                    ? 'Connect GitHub'
                    : `GitHub @${githubAccount.username}`
                }
                accessibilityRole="button"
                onPress={onOpenGithub}
                testID="xp-github-badge">
                <Text
                  numberOfLines={1}
                  style={[styles.clockSubtle, {color: theme.accent}]}>
                  {githubAccount === undefined
                    ? `${distroBadge} · Connect GitHub`
                    : `${distroBadge} · @${githubAccount.username}`}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>

        {/* Bottom-Anchored Thumb-Zone Icon Stacks */}
        <View style={styles.iconStacksRow}>
          <View style={styles.iconStack} testID="xp-harness-stack">
            {HARNESS_STACK_ITEMS.map(renderDesktopIcon)}
          </View>

          <View style={styles.iconStack} testID="xp-utility-stack">
            {UTILITY_STACK_ITEMS.map(renderDesktopIcon)}
          </View>
        </View>
      </View>

      {/* Clean Bottom Start Taskbar */}
      {keyboardVisible ? null : (
        <XpTaskbar
          activeWindowId={activeWindowId}
          menuOpen={menuOpen}
          onFocusWindow={onFocusWindow}
          onToggleMenu={onToggleMenu}
          windows={windows}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  statusBar: {
    alignItems: 'center',
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 6,
    paddingHorizontal: 10,
  },
  statusLeft: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
    gap: 4,
    maxWidth: '34%',
  },
  statusHost: {
    flexShrink: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '700',
  },
  statusCenter: {
    alignItems: 'center',
    flex: 1,
    paddingHorizontal: 6,
  },
  statusTelemetry: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '600',
  },
  statusRight: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 5,
  },
  statusDistro: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  desktopCanvas: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  upperBadgeRow: {
    alignItems: 'flex-start',
  },
  clockBadge: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  clockTime: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 22,
    fontWeight: '700',
  },
  clockMeta: {
    gap: 2,
  },
  clockDate: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11,
  },
  clockSubtle: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '600',
  },
  iconStacksRow: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  iconStack: {
    alignItems: 'center',
    gap: 12,
    width: 78,
  },
  desktopIcon: {
    alignItems: 'center',
    gap: 4,
    width: 76,
  },
  desktopIconTile: {
    alignItems: 'center',
    borderRadius: 13,
    borderWidth: 1,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  iconLogo: {
    height: 26,
    width: 26,
  },
  iconTerminalGlyph: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 18,
    fontWeight: '700',
  },
  entryIcon: {
    marginRight: 0,
  },
  iconBadgeDot: {
    borderRadius: 4,
    bottom: 4,
    height: 7,
    position: 'absolute',
    right: 4,
    width: 7,
  },
  desktopIconLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '600',
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.85)',
    textShadowOffset: {height: 1, width: 0},
    textShadowRadius: 3,
  },
  taskbar: {
    alignItems: 'center',
    borderTopWidth: 1,
    flexDirection: 'row',
    height: XP_TASKBAR_HEIGHT,
    paddingHorizontal: 8,
  },
  startButton: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 4,
    height: 34,
    paddingHorizontal: 9,
  },
  startLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  taskbarDivider: {
    height: 24,
    marginHorizontal: 8,
    width: 1,
  },
  taskbarTabsScroll: {
    flex: 1,
  },
  taskbarTabs: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    paddingRight: 4,
  },
  windowTab: {
    alignItems: 'center',
    borderRadius: 7,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    height: 32,
    maxWidth: 140,
    paddingHorizontal: 9,
  },
  windowTabDot: {
    borderRadius: 3,
    height: 6,
    width: 6,
  },
  hibernatedDot: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
  },
  iconBadgeHibernated: {
    borderWidth: 1.5,
  },
  windowTabTitle: {
    flexShrink: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11,
    fontWeight: '600',
  },
});
