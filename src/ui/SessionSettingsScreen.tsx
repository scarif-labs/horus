import React from 'react';
import {Image, Linking, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useTheme} from '../desktop/ThemeContext';
import type {
  MemoryPolicy,
  MemoryPolicyPatch,
  MemoryPolicyResult,
} from '../desktop/desktopPreferences';
import {DISTRO_NAMES, type ProfileUser} from '../profile/profileStore';
import type {GithubAccount} from '../projects/githubRepositories';
import type {RemoteAccessResult} from '../remote/remoteAccess';
import {ScreenShell} from '../screen/ScreenShell';
import type {DownloadSourcesResult} from '../terminal/downloadSources';
import {
  readSessionSettings,
  writeSessionLimit,
  writeZshTheme,
  type SessionSettings,
  type SessionSettingsResult,
  type ZshThemeId,
} from '../terminal/session/sessionSettings';
import {
  BackgroundPermissionsPanel,
  type BackgroundPermissionActions,
} from './BackgroundPermissions';
import {HorusButton} from './controls/HorusButton';
import {Notice} from './controls/Notice';
import {QuestionHeader} from './controls/QuestionHeader';
import {DesktopAppearancePanel} from './DesktopAppearancePanel';
import {DownloadSourcesPanel} from './DownloadSourcesPanel';
import {MemoryOptimizationPanel} from './MemoryOptimizationPanel';
import {ProfileAvatar} from './ProfileAvatar';
import {RemoteAccessPanel} from './RemoteAccessPanel';
import {useSettingsSummary} from './settings/useSettingsSummary';
import {
  SettingsAction,
  SettingsExternalMark,
  SettingsNavRow,
  SettingsRow,
  SettingsSection,
} from './SettingsList';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from './typography';
import {useHardwareBack} from './useHardwareBack';
import {ZshThemePicker} from './ZshThemePicker';

export const HORUS_DOCS_URL = 'https://www.scariflabs.com/horus/docs';
const WALLPAPER_ARTIST_URL = 'https://twitter.com/_OAK200';

export type SettingsPageId =
  | 'list'
  | 'appearance'
  | 'memory'
  | 'terminal'
  | 'background'
  | 'remote'
  | 'downloads'
  | 'accounts'
  | 'help';

export type SessionSettingsScreenProps = Readonly<{
  onBack: () => void;
  /** Optional starting page for deep-linking or tests; defaults to the System Settings list. */
  initialPage?: SettingsPageId;
  /** Reports page changes so a minimized Settings window reopens where it was. */
  onPageChange?: (page: SettingsPageId) => void;
  appVersion?: string;
  user?: ProfileUser;
  githubAccount?: GithubAccount;
  onOpenAccount?: () => void;
  onOpenGithub?: () => void;
  /** Dev-only sandboxed preview of the First Boot onboarding flow. */
  onPreviewOnboarding?: () => void;
  onMemoryPolicyChange?: (policy: MemoryPolicy) => void;
  onSessionLimitChange?: (limit: number) => void;
  openUrl?: (url: string) => Promise<unknown>;
  readSettings?: () => Promise<SessionSettingsResult>;
  saveLimit?: (limit: number) => Promise<SessionSettingsResult>;
  saveZshTheme?: (theme: ZshThemeId) => Promise<SessionSettingsResult>;
  readMemoryPolicy?: () => Promise<MemoryPolicyResult>;
  saveMemoryPolicy?: (patch: MemoryPolicyPatch) => Promise<MemoryPolicyResult>;
  readRemote?: () => Promise<RemoteAccessResult>;
  readDownloads?: () => Promise<DownloadSourcesResult>;
  backgroundActions?: BackgroundPermissionActions;
}>;

function errorLabel(errorCode: string): string {
  if (errorCode === 'unavailable') {
    return 'The native runtime is unavailable. Reopen Horus and try again.';
  }
  if (errorCode === 'invalid_response') {
    return 'Horus returned an unreadable settings response. Try again.';
  }
  return 'Could not save this setting. Try again.';
}

/**
 * Compact System Settings drill-down: titled grouped cards with unified icon
 * badges, inset dividers, and consistent Inter live values, opening into
 * focused detail panes with a single inline back header and hardware-back pop.
 */
export function SessionSettingsScreen({
  onBack,
  initialPage = 'list',
  onPageChange,
  appVersion,
  user,
  githubAccount,
  onOpenAccount,
  onOpenGithub,
  onPreviewOnboarding,
  onMemoryPolicyChange,
  onSessionLimitChange,
  openUrl = url => Linking.openURL(url),
  readSettings = readSessionSettings,
  saveLimit = writeSessionLimit,
  saveZshTheme = writeZshTheme,
  readMemoryPolicy,
  saveMemoryPolicy,
  readRemote,
  readDownloads,
  backgroundActions,
}: SessionSettingsScreenProps): React.JSX.Element {
  const theme = useTheme();
  const [page, setPage] = React.useState<SettingsPageId>(initialPage);
  React.useEffect(() => {
    onPageChange?.(page);
  }, [onPageChange, page]);
  const [settings, setSettings] = React.useState<SessionSettings | undefined>();
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | undefined>();
  const mountedRef = React.useRef(true);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setError(undefined);
    const result = await readSettings();
    if (!mountedRef.current) return;
    if (result.kind === 'success') {
      setSettings(result.settings);
    } else {
      setError(errorLabel(result.errorCode));
    }
    setLoading(false);
  }, [readSettings]);

  React.useEffect(() => {
    mountedRef.current = true;
    void refresh();
    return () => {
      mountedRef.current = false;
    };
  }, [refresh]);

  const summary = useSettingsSummary({
    sessionSettings: settings,
    appVersion,
    user,
    githubAccount,
    readMemoryPolicy,
    readRemote,
    readDownloads,
    backgroundActions,
  });

  const goBackToList = React.useCallback(() => {
    setPage('list');
    summary.refresh();
  }, [summary]);

  const handleBack = React.useCallback(() => {
    if (page !== 'list') {
      goBackToList();
      return true;
    }
    onBack();
    return true;
  }, [goBackToList, onBack, page]);

  useHardwareBack(true, handleBack);

  const save = React.useCallback(
    async (
      write: () => Promise<SessionSettingsResult>,
      onSaved?: (saved: SessionSettings) => void,
    ) => {
      setSaving(true);
      setError(undefined);
      const result = await write();
      if (!mountedRef.current) return;
      if (result.kind === 'success') {
        setSettings(result.settings);
        onSaved?.(result.settings);
      } else {
        setError(errorLabel(result.errorCode));
      }
      setSaving(false);
    },
    [],
  );

  const chooseLimit = React.useCallback(
    async (limit: number) => {
      if (settings === undefined || saving || limit === settings.maxConcurrentSessions) return;
      await save(
        () => saveLimit(limit),
        saved => onSessionLimitChange?.(saved.maxConcurrentSessions),
      );
    },
    [onSessionLimitChange, save, saveLimit, saving, settings],
  );

  const chooseZshTheme = React.useCallback(
    async (nextTheme: ZshThemeId) => {
      if (settings === undefined || saving || nextTheme === settings.zshTheme) return;
      await save(() => saveZshTheme(nextTheme));
    },
    [save, saveZshTheme, saving, settings],
  );

  return (
    <ScreenShell testID="session-settings-screen">
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {page === 'list' ? (
          <View testID="settings-list-page">
            {summary.backgroundNeedsAttention ? (
              <Notice
                body={summary.backgroundMissingReason}
                inlineAction={(
                  <SettingsAction
                    label="Allow"
                    onPress={() => setPage('background')}
                    testID="settings-needs-you-allow"
                    tone="warning"
                  />
                )}
                style={styles.needsYou}
                testID="settings-needs-you"
                title="Sessions may pause in the background"
                tone="warning"
              />
            ) : null}

            <SettingsSection insetDivider={52} title="GENERAL">
              <SettingsNavRow
                icon="palette"
                label="Appearance"
                onPress={() => setPage('appearance')}
                testID="settings-nav-appearance"
                value={summary.appearance}
                valueTestID="settings-nav-appearance-value"
              />
              <SettingsNavRow
                icon="memory"
                label="Memory & apps"
                onPress={() => setPage('memory')}
                testID="settings-nav-memory"
                value={summary.memory}
                valueTestID="settings-nav-memory-value"
              />
              <SettingsNavRow
                icon="terminal"
                label="Terminal"
                onPress={() => setPage('terminal')}
                testID="settings-nav-terminal"
                value={summary.terminal}
                valueTestID="settings-nav-terminal-value"
              />
            </SettingsSection>

            <SettingsSection insetDivider={52} title="SYSTEM">
              <SettingsNavRow
                icon="bell"
                iconTone={summary.backgroundNeedsAttention ? 'warning' : 'accent'}
                label="Background"
                onPress={() => setPage('background')}
                testID="settings-nav-background"
                value={summary.background}
                valueTestID="settings-nav-background-value"
                valueTone={summary.backgroundNeedsAttention ? 'warning' : 'muted'}
              />
              <SettingsNavRow
                icon="laptop"
                label="Remote access"
                onPress={() => setPage('remote')}
                testID="settings-nav-remote"
                value={summary.remote}
                valueTestID="settings-nav-remote-value"
              />
              <SettingsNavRow
                icon="download"
                label="Downloads"
                onPress={() => setPage('downloads')}
                testID="settings-nav-downloads"
                value={summary.downloads}
                valueTestID="settings-nav-downloads-value"
              />
            </SettingsSection>

            <SettingsSection insetDivider={52} title="ACCOUNT">
              <SettingsNavRow
                icon="user"
                label="Accounts"
                onPress={() => setPage('accounts')}
                testID="settings-nav-accounts"
                value={summary.accounts}
                valueTestID="settings-nav-accounts-value"
              />
              <SettingsNavRow
                icon="book"
                label="Help & about"
                onPress={() => setPage('help')}
                testID="settings-nav-help"
                value={summary.help}
                valueTestID="settings-nav-help-value"
              />
            </SettingsSection>

            {appVersion !== undefined ? (
              <Text style={[styles.listFooter, {color: theme.subdued}]}>
                {`Horus · v${appVersion}`}
              </Text>
            ) : null}
          </View>
        ) : null}

        {page === 'appearance' ? (
          <View testID="settings-page-appearance">
            <QuestionHeader
              backLabel="Settings"
              backTestID="settings-back"
              onBack={goBackToList}
              title="Appearance"
            />
            <DesktopAppearancePanel />
          </View>
        ) : null}

        {page === 'memory' ? (
          <View testID="settings-page-memory">
            <QuestionHeader
              backLabel="Settings"
              backTestID="settings-back"
              onBack={goBackToList}
              title="Memory & apps"
            />
            <MemoryOptimizationPanel
              onPolicyChange={onMemoryPolicyChange}
              onRetrySessionSettings={() => {
                void refresh();
              }}
              onSelectSessionLimit={limit => {
                void chooseLimit(limit);
              }}
              readPolicyResult={readMemoryPolicy}
              savePolicyResult={saveMemoryPolicy}
              sessionError={error}
              sessionLoading={loading}
              sessionSaving={saving}
              sessionSettings={settings}
            />
          </View>
        ) : null}

        {page === 'terminal' ? (
          <View testID="settings-page-terminal">
            <QuestionHeader
              backLabel="Settings"
              backTestID="settings-back"
              onBack={goBackToList}
              title="Terminal"
            />
            {error !== undefined ? (
              <Notice
                actions={
                  !loading ? (
                    <HorusButton
                      compact
                      label="Retry"
                      onPress={() => {
                        void refresh();
                      }}
                      testID="settings-retry"
                      variant="secondary"
                    />
                  ) : undefined
                }
                body={error}
                bodyTestID="settings-error"
                style={styles.notice}
                title="Could not load shell theme"
                tone="danger"
              />
            ) : null}
            <SettingsSection
              footer="Applies to shells you open after changing it."
              insetDivider={13}
              testID="settings-zsh-theme"
              title="SHELL PROMPT">
              <ZshThemePicker
                disabled={loading || saving || settings === undefined}
                onSelect={nextTheme => {
                  void chooseZshTheme(nextTheme);
                }}
                value={settings?.zshTheme}
              />
            </SettingsSection>
          </View>
        ) : null}

        {page === 'background' ? (
          <View testID="settings-page-background">
            <QuestionHeader
              backLabel="Settings"
              backTestID="settings-back"
              onBack={goBackToList}
              subtitle="Allow both so Android doesn’t stop running sessions when you switch apps."
              title="Background"
            />
            <BackgroundPermissionsPanel actions={backgroundActions} />
          </View>
        ) : null}

        {page === 'remote' ? (
          <View testID="settings-page-remote">
            <QuestionHeader
              backLabel="Settings"
              backTestID="settings-back"
              onBack={goBackToList}
              title="Remote access"
            />
            <RemoteAccessPanel read={readRemote} />
          </View>
        ) : null}

        {page === 'downloads' ? (
          <View testID="settings-page-downloads">
            <QuestionHeader
              backLabel="Settings"
              backTestID="settings-back"
              onBack={goBackToList}
              title="Downloads"
            />
            <DownloadSourcesPanel read={readDownloads} />
          </View>
        ) : null}

        {page === 'accounts' ? (
          <View testID="settings-page-accounts">
            <QuestionHeader
              backLabel="Settings"
              backTestID="settings-back"
              onBack={goBackToList}
              subtitle="Opens your Linux account or GitHub window."
              title="Accounts"
            />
            <SettingsSection insetDivider={56} title="CONNECTED ACCOUNTS">
              <SettingsNavRow
                detail={
                  user !== undefined
                    ? `${DISTRO_NAMES[user.distro]} · Switch users, edit profile, or log out`
                    : 'Manage Linux users and log out'
                }
                label={user !== undefined ? user.username : 'Linux account'}
                leading={
                  user !== undefined ? (
                    <ProfileAvatar avatar={user.avatar} size={32} />
                  ) : undefined
                }
                onPress={() => onOpenAccount?.()}
                testID="settings-account-linux"
              />
              <SettingsNavRow
                detail={
                  githubAccount !== undefined
                    ? `@${githubAccount.username} · View account or sign out`
                    : 'Not connected · Sign in to list your repositories'
                }
                label="GitHub"
                leading={(
                  <View
                    style={[
                      styles.githubAvatarTile,
                      {
                        backgroundColor: theme.accentDim,
                        borderColor: theme.borderSoft,
                      },
                    ]}>
                    {githubAccount?.avatarUrl !== undefined ? (
                      <Image
                        accessibilityElementsHidden
                        importantForAccessibility="no"
                        source={{uri: githubAccount.avatarUrl}}
                        style={styles.githubAvatarImage}
                      />
                    ) : (
                      <Image
                        accessibilityElementsHidden
                        importantForAccessibility="no"
                        resizeMode="contain"
                        source={require('../../assets/ui/github-mark.png')}
                        style={[styles.githubMarkImage, {tintColor: theme.accent}]}
                      />
                    )}
                  </View>
                )}
                onPress={() => onOpenGithub?.()}
                testID="settings-account-github"
              />
            </SettingsSection>
          </View>
        ) : null}

        {page === 'help' ? (
          <View testID="settings-page-help">
            <QuestionHeader
              backLabel="Settings"
              backTestID="settings-back"
              onBack={goBackToList}
              title="Help & about"
            />
            <SettingsSection insetDivider={52} title="HELP">
              <SettingsRow
                accessibilityLabel="Open the Horus documentation in your browser"
                detail="scariflabs.com/horus/docs"
                detailMono
                icon="book"
                label="Documentation"
                onPress={() => {
                  openUrl(HORUS_DOCS_URL).catch(() => undefined);
                }}
                right={<SettingsExternalMark />}
                testID="settings-docs"
              />
              {onPreviewOnboarding !== undefined ? (
                <SettingsRow
                  accessibilityLabel="Preview the First Boot onboarding flow"
                  detail="Simulated walkthrough — does not change your Linux or user"
                  icon="layers"
                  label="Preview First Boot"
                  onPress={onPreviewOnboarding}
                  right={<SettingsAction label="OPEN" onPress={onPreviewOnboarding} testID="settings-preview-onboarding-btn" />}
                  testID="settings-preview-onboarding"
                />
              ) : null}
            </SettingsSection>
            <SettingsSection title="ABOUT">
              <SettingsRow
                label="App version"
                right={(
                  <Text
                    style={[styles.versionValue, {color: theme.muted}]}
                    testID="settings-app-version-value">
                    {appVersion ?? 'Unknown'}
                  </Text>
                )}
                testID="settings-app-version"
              />
              <SettingsRow
                accessibilityLabel="Wallpapers by @_OAK200. Open the artist’s Twitter profile"
                label="Wallpapers by @_OAK200"
                onPress={() => {
                  openUrl(WALLPAPER_ARTIST_URL).catch(() => undefined);
                }}
                right={<SettingsExternalMark />}
                testID="settings-wallpaper-credit"
              />
            </SettingsSection>
          </View>
        ) : null}
      </ScrollView>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: 28,
    paddingHorizontal: 14,
    paddingTop: 6,
  },
  needsYou: {
    marginBottom: 2,
    marginTop: 6,
  },
  notice: {
    marginBottom: 4,
  },
  listFooter: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
    letterSpacing: 0.3,
    marginTop: 22,
    opacity: 0.7,
    textAlign: 'center',
  },
  versionValue: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '500',
    marginLeft: 10,
  },
  githubAvatarTile: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    height: 32,
    justifyContent: 'center',
    overflow: 'hidden',
    width: 32,
  },
  githubAvatarImage: {
    height: 32,
    width: 32,
  },
  githubMarkImage: {
    height: 17,
    width: 17,
  },
});
