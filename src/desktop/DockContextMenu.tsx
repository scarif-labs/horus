import React from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {formatSessionAge} from '../terminal/toolchainLabels';
import {InteractivePressable} from '../ui/InteractivePressable';
import {UI_FONT_FAMILY} from '../ui/typography';
import {useTheme} from './ThemeContext';
import {distinctWindowLabels, type DesktopWindowEntry} from './desktopTypes';

/** Window-space rect of the dock icon the menu hangs above. */
export type DockMenuAnchor = Readonly<{x: number; y: number; width: number}>;

export type DockContextMenuProps = Readonly<{
  visible: boolean;
  appLabel: string;
  anchor?: DockMenuAnchor;
  /** Open windows of this app, most recently used first. */
  windows: readonly DesktopWindowEntry[];
  newSessionDisabledReason?: string;
  onSelectWindow: (windowId: string) => void;
  onNewSession: () => void;
  onClose: () => void;
  /** Bottom offset used until the icon has been measured. */
  fallbackBottom: number;
}>;

const MENU_WIDTH = 236;
const SCREEN_MARGIN = 8;
const ANCHOR_GAP = 8;
const CARET_SIZE = 10;

function projectName(cwd: string | undefined): string | undefined {
  const name = cwd?.replace(/\/+$/, '').split('/').pop();
  return name === undefined || name.length === 0 ? undefined : name;
}

/**
 * What tells this app's windows apart: the project folder, else how long a
 * live session has run (sessions restored after a restart have no folder),
 * else the subtitle, which is often just the harness name.
 */
function windowDetail(win: DesktopWindowEntry): string | undefined {
  const project = projectName(win.cwd);
  if (project !== undefined) return project;
  if (win.state !== 'hibernated' && win.startedAtMs !== undefined) {
    const age = formatSessionAge(win.startedAtMs);
    return age === 'just started' ? age : `running ${age}`;
  }
  return win.subtitle;
}

/**
 * Compact macOS-style dock menu: the app's open windows (latest checked),
 * a divider, then New Session. Tap outside or hardware back dismisses it.
 */
export function DockContextMenu({
  visible,
  appLabel,
  anchor,
  windows,
  newSessionDisabledReason,
  onSelectWindow,
  onNewSession,
  onClose,
  fallbackBottom,
}: DockContextMenuProps): React.JSX.Element | null {
  const theme = useTheme();
  const {width: screenWidth} = useWindowDimensions();
  if (!visible) return null;
  const labels = distinctWindowLabels(windows);

  const anchorCenterX = anchor === undefined ? screenWidth / 2 : anchor.x + anchor.width / 2;
  const left = Math.max(
    SCREEN_MARGIN,
    Math.min(anchorCenterX - MENU_WIDTH / 2, screenWidth - MENU_WIDTH - SCREEN_MARGIN),
  );
  const caretLeft = Math.max(
    12,
    Math.min(anchorCenterX - left - CARET_SIZE / 2, MENU_WIDTH - 12 - CARET_SIZE),
  );
  // Hang the card from the icon's top edge so it never depends on the nav bar inset.
  const placement =
    anchor === undefined
      ? {bottom: fallbackBottom, left}
      : {height: Math.max(0, anchor.y - ANCHOR_GAP), left, top: 0};
  const newSessionDisabled = newSessionDisabledReason !== undefined;

  const runAndClose = (action: () => void) => () => {
    onClose();
    action();
  };

  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      transparent
      visible>
      <View style={StyleSheet.absoluteFill} testID="dock-context-menu">
        <Pressable
          accessibilityLabel={`Close ${appLabel} menu`}
          accessibilityRole="button"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
          testID="dock-context-menu-backdrop"
        />
        <View pointerEvents="box-none" style={[styles.placement, placement]}>
          <View
            accessibilityLabel={`${appLabel} windows`}
            onStartShouldSetResponder={() => true}
            style={[
              styles.card,
              {backgroundColor: theme.panelRaised, borderColor: theme.border},
            ]}
            testID="dock-context-menu-card">
            <Text style={[styles.heading, {color: theme.subdued}]}>
              {appLabel.toUpperCase()}
            </Text>
            {windows.map((win, index) => {
              const latest = index === 0;
              const parked = win.state === 'hibernated';
              const detail = windowDetail(win);
              const label = labels.get(win.id) ?? win.title;
              return (
                <InteractivePressable
                  key={win.id}
                  accessibilityLabel={`${parked ? 'Resume' : 'Switch to'} ${label}${detail ? `, ${detail}` : ''}`}
                  accessibilityRole="menuitem"
                  accessibilityState={{selected: latest}}
                  onPress={runAndClose(() => onSelectWindow(win.id))}
                  style={styles.row}
                  testID={`dock-menu-window-${win.id}`}>
                  <Text
                    accessibilityElementsHidden
                    style={[styles.check, {color: theme.accent}]}>
                    {latest ? '✓' : ''}
                  </Text>
                  <View style={styles.rowText}>
                    <Text numberOfLines={1} style={[styles.rowTitle, {color: theme.ink}]}>
                      {label}
                    </Text>
                    {detail ? (
                      <Text numberOfLines={1} style={[styles.rowDetail, {color: theme.muted}]}>
                        {detail}
                      </Text>
                    ) : null}
                  </View>
                  {parked ? (
                    <Text style={[styles.parked, {color: theme.warning}]}>Parked</Text>
                  ) : null}
                </InteractivePressable>
              );
            })}
            {windows.length > 0 ? (
              <View style={[styles.divider, {backgroundColor: theme.borderSoft}]} />
            ) : null}
            <InteractivePressable
              accessibilityHint={newSessionDisabledReason}
              accessibilityLabel={`New ${appLabel} session`}
              accessibilityRole="menuitem"
              accessibilityState={{disabled: newSessionDisabled}}
              disabled={newSessionDisabled}
              onPress={runAndClose(onNewSession)}
              style={styles.row}
              testID="dock-menu-new-session">
              <Text accessibilityElementsHidden style={[styles.check, {color: theme.accent}]}>
                +
              </Text>
              <View style={styles.rowText}>
                <Text
                  style={[
                    styles.rowTitle,
                    {color: newSessionDisabled ? theme.subdued : theme.ink},
                  ]}>
                  New Session
                </Text>
                {newSessionDisabled ? (
                  <Text numberOfLines={1} style={[styles.rowDetail, {color: theme.warning}]}>
                    {newSessionDisabledReason}
                  </Text>
                ) : null}
              </View>
            </InteractivePressable>
          </View>
          {anchor === undefined ? null : (
            <View
              style={[
                styles.caret,
                {
                  backgroundColor: theme.panelRaised,
                  borderColor: theme.border,
                  marginLeft: caretLeft,
                },
              ]}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

/** Shared with the other long-press menus (see WallpaperContextMenu) so they look like one family. */
export const contextMenuStyles = StyleSheet.create({
  placement: {
    justifyContent: 'flex-end',
    position: 'absolute',
    width: MENU_WIDTH,
  },
  card: {
    borderRadius: 10,
    borderWidth: 1,
    boxShadow: '0 6px 18px rgba(0, 0, 0, 0.40)',
    paddingVertical: 4,
  },
  heading: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    paddingBottom: 2,
    paddingHorizontal: 12,
    paddingTop: 4,
  },
  row: {
    alignItems: 'center',
    borderRadius: 7,
    flexDirection: 'row',
    gap: 6,
    marginHorizontal: 4,
    minHeight: 48,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  check: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
    width: 14,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 13,
    fontWeight: '600',
  },
  rowDetail: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    marginTop: 1,
  },
  parked: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '700',
  },
  divider: {
    height: 1,
    marginHorizontal: 10,
    marginVertical: 3,
  },
  caret: {
    borderBottomWidth: 1,
    borderRightWidth: 1,
    height: CARET_SIZE,
    marginTop: -CARET_SIZE / 2 - 1,
    transform: [{rotate: '45deg'}],
    width: CARET_SIZE,
  },
});
const styles = contextMenuStyles;
