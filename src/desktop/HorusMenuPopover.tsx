import React from 'react';
import {Platform, Pressable, StatusBar, StyleSheet, Text, View} from 'react-native';
import {DISTRO_NAMES, type ProfileUser} from '../profile/profileStore';
import type {GithubAccount} from '../projects/githubRepositories';
import {InteractivePressable} from '../ui/InteractivePressable';
import {ProfileAvatar} from '../ui/ProfileAvatar';
import {UI_FONT_FAMILY} from '../ui/typography';
import {useTheme} from './ThemeContext';

export type HorusMenuPopoverProps = Readonly<{
  visible: boolean;
  anchor: 'top-left' | 'bottom-left';
  user?: ProfileUser;
  otherUsers?: readonly ProfileUser[];
  githubAccount?: GithubAccount;
  onClose: () => void;
  onOpenGithub: () => void;
  onOpenAccount: () => void;
  onSwitchDistro?: (user: ProfileUser) => void;
  onRequestLogout: () => void;
}>;

/**
 * OS-style Horus menu popover anchored below the top bar (macOS layout) or
 * above the Start button (Classic XP layout).
 */
export function HorusMenuPopover({
  visible,
  anchor,
  user,
  otherUsers,
  githubAccount,
  onClose,
  onOpenGithub,
  onOpenAccount,
  onSwitchDistro,
  onRequestLogout,
}: HorusMenuPopoverProps): React.JSX.Element | null {
  const theme = useTheme();
  if (!visible) return null;

  const topInset = Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0;
  const positionStyle = anchor === 'top-left' ? {top: topInset + 52} : {bottom: 62};
  const switchableUsers = onSwitchDistro && otherUsers ? otherUsers : [];

  const runAndClose = (action: () => void) => () => {
    onClose();
    action();
  };

  return (
    <View style={[StyleSheet.absoluteFill, styles.overlay]} testID="horus-menu-popover">
      <Pressable
        accessibilityLabel="Close Horus menu"
        accessibilityRole="button"
        onPress={onClose}
        style={[StyleSheet.absoluteFill, styles.backdrop]}
        testID="horus-menu-backdrop"
      />
      <View
        collapsable={false}
        onStartShouldSetResponder={() => true}
        style={[
          styles.card,
          positionStyle,
          {backgroundColor: theme.panelRaised, borderColor: theme.border},
        ]}
        testID="horus-menu-card">
        {user !== undefined ? (
          <>
            <View style={styles.userCard} testID="horus-menu-user">
              <ProfileAvatar avatar={user.avatar} size={36} />
              <View style={styles.userMeta}>
                <Text numberOfLines={1} style={[styles.username, {color: theme.ink}]}>
                  {user.username}
                </Text>
                <View style={styles.userSubRow}>
                  <Text style={[styles.distroBadge, {color: theme.accent}]}>
                    {DISTRO_NAMES[user.distro].toUpperCase()}
                  </Text>
                  <Text numberOfLines={1} style={[styles.workspacePath, {color: theme.muted}]}>
                    {' · /workspace/projects'}
                  </Text>
                </View>
              </View>
            </View>
            <View style={[styles.divider, {backgroundColor: theme.borderSoft}]} />
          </>
        ) : null}

        <View style={styles.menuList}>
          <InteractivePressable
            accessibilityRole="button"
            onPress={runAndClose(onOpenGithub)}
            style={styles.menuItem}
            testID="horus-menu-github">
            <Text numberOfLines={1} style={[styles.menuLabel, {color: theme.ink}]}>
              {githubAccount ? `GitHub · @${githubAccount.username}` : 'Connect GitHub'}
            </Text>
          </InteractivePressable>

          <InteractivePressable
            accessibilityRole="button"
            onPress={runAndClose(onOpenAccount)}
            style={styles.menuItem}
            testID="horus-menu-account">
            <Text style={[styles.menuLabel, {color: theme.ink}]}>Modify account</Text>
          </InteractivePressable>

          {switchableUsers.map(other => (
            <InteractivePressable
              key={other.distro}
              accessibilityRole="button"
              onPress={runAndClose(() => onSwitchDistro?.(other))}
              style={styles.menuItem}
              testID={`horus-menu-switch-${other.distro}`}>
              <Text numberOfLines={1} style={[styles.menuLabel, {color: theme.accent}]}>
                {`Switch to ${DISTRO_NAMES[other.distro]} (${other.username})`}
              </Text>
            </InteractivePressable>
          ))}
        </View>

        <View style={[styles.divider, {backgroundColor: theme.borderSoft}]} />

        <InteractivePressable
          accessibilityRole="button"
          onPress={runAndClose(onRequestLogout)}
          style={styles.menuItem}
          testID="horus-menu-logout">
          <Text style={[styles.logoutLabel, {color: theme.danger}]}>Log Out &amp; Lock</Text>
        </InteractivePressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {elevation: 16, zIndex: 40},
  backdrop: {
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    elevation: 0,
    zIndex: 1,
  },
  card: {
    borderRadius: 12,
    borderWidth: 1,
    elevation: 16,
    left: 10,
    maxWidth: '84%',
    paddingVertical: 6,
    position: 'absolute',
    width: 268,
    zIndex: 2,
  },
  userCard: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  userMeta: {flex: 1, minWidth: 0},
  username: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 13,
    fontWeight: '700',
  },
  userSubRow: {
    alignItems: 'center',
    flexDirection: 'row',
    marginTop: 2,
  },
  distroBadge: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  workspacePath: {
    flexShrink: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10,
  },
  divider: {height: 1, marginVertical: 4},
  menuList: {paddingVertical: 2},
  menuItem: {
    borderRadius: 8,
    marginHorizontal: 6,
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  menuLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '600',
  },
  logoutLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '700',
  },
});
