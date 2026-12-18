import React from 'react';
import {useDesktopPreferences} from '../../desktop/ThemeContext';
import {
  readMemoryPolicyResult,
  type MemoryPolicy,
  type MemoryPolicyResult,
} from '../../desktop/desktopPreferences';
import type {ProfileUser} from '../../profile/profileStore';
import type {GithubAccount} from '../../projects/githubRepositories';
import {readRemoteAccess, type RemoteAccessResult} from '../../remote/remoteAccess';
import {
  ALPINE_MIRRORS,
  NPM_REGISTRIES,
  readDownloadSources,
  type DownloadSourcesResult,
} from '../../terminal/downloadSources';
import {THEME_META} from '../../terminal/palette';
import type {SessionSettings} from '../../terminal/session/sessionSettings';
import {
  DEFAULT_BACKGROUND_PERMISSION_ACTIONS,
  useBackgroundPermissions,
  type BackgroundPermissionActions,
} from '../BackgroundPermissions';
import {lowRamModeLabel} from '../MemoryOptimizationPanel';

export type SettingsSummary = Readonly<{
  appearance: string;
  memory: string;
  terminal: string;
  background: string;
  backgroundNeedsAttention: boolean;
  backgroundMissingReason?: string;
  remote: string;
  downloads: string;
  accounts: string;
  help: string;
  refresh: () => void;
}>;

export type UseSettingsSummaryOptions = Readonly<{
  sessionSettings?: SessionSettings;
  appVersion?: string;
  user?: ProfileUser;
  githubAccount?: GithubAccount;
  readMemoryPolicy?: () => Promise<MemoryPolicyResult>;
  readRemote?: () => Promise<RemoteAccessResult>;
  readDownloads?: () => Promise<DownloadSourcesResult>;
  backgroundActions?: BackgroundPermissionActions;
}>;

function formatDownloadsSummary(result: DownloadSourcesResult | undefined): string {
  if (result === undefined) return '…';
  if (result.kind !== 'success') return 'Unavailable';
  const {alpineMirror, npmRegistry} = result.sources;
  if (alpineMirror === undefined && npmRegistry === undefined) return 'Worldwide';
  if (alpineMirror !== undefined) {
    const match = ALPINE_MIRRORS.find(item => item.url === alpineMirror);
    return match !== undefined ? match.label : 'Custom';
  }
  const match = NPM_REGISTRIES.find(item => item.url === npmRegistry);
  return match !== undefined ? match.label : 'Custom';
}

function formatRemoteSummary(result: RemoteAccessResult | undefined): string {
  if (result === undefined) return '…';
  if (result.kind !== 'success') return 'Unavailable';
  const {enabled, state, computers} = result.snapshot;
  if (!enabled) return 'Off';
  if (state === 'running') {
    return computers.length > 0 ? `On · ${computers.length}` : 'On';
  }
  if (state === 'starting' || state === 'installing') return 'Starting…';
  if (state === 'failed') return 'Error';
  return 'Stopped';
}

/**
 * Reads the live summary values displayed on the System Settings top-level rows,
 * including the conditional "Needs you" background permission notice.
 */
export function useSettingsSummary({
  sessionSettings,
  appVersion,
  user,
  githubAccount,
  readMemoryPolicy = readMemoryPolicyResult,
  readRemote = readRemoteAccess,
  readDownloads = readDownloadSources,
  backgroundActions = DEFAULT_BACKGROUND_PERMISSION_ACTIONS,
}: UseSettingsSummaryOptions): SettingsSummary {
  const {preferences} = useDesktopPreferences();
  const backgroundState = useBackgroundPermissions(backgroundActions);
  const [memoryPolicy, setMemoryPolicy] = React.useState<MemoryPolicy | undefined>();
  const [remoteResult, setRemoteResult] = React.useState<RemoteAccessResult | undefined>();
  const [downloadsResult, setDownloadsResult] = React.useState<DownloadSourcesResult | undefined>();
  const mountedRef = React.useRef(true);

  const refresh = React.useCallback(() => {
    backgroundState.refresh();
    readMemoryPolicy()
      .then(result => {
        if (mountedRef.current && result.kind === 'success') setMemoryPolicy(result.policy);
      })
      .catch(() => undefined);
    readRemote()
      .then(result => {
        if (mountedRef.current) setRemoteResult(result);
      })
      .catch(() => undefined);
    readDownloads()
      .then(result => {
        if (mountedRef.current) setDownloadsResult(result);
      })
      .catch(() => undefined);
  }, [backgroundState, readDownloads, readMemoryPolicy, readRemote]);

  React.useEffect(() => {
    mountedRef.current = true;
    readMemoryPolicy()
      .then(result => {
        if (mountedRef.current && result.kind === 'success') setMemoryPolicy(result.policy);
      })
      .catch(() => undefined);
    readRemote()
      .then(result => {
        if (mountedRef.current) setRemoteResult(result);
      })
      .catch(() => undefined);
    readDownloads()
      .then(result => {
        if (mountedRef.current) setDownloadsResult(result);
      })
      .catch(() => undefined);
    return () => {
      mountedRef.current = false;
    };
  }, [readDownloads, readMemoryPolicy, readRemote]);

  const appearance = `${THEME_META[preferences.themeId].name}, ${preferences.wallpaperMode === 'theme' ? 'art' : preferences.wallpaperMode === 'custom' ? 'photo' : 'solid'}`;

  const memoryMode = memoryPolicy !== undefined ? lowRamModeLabel(memoryPolicy.lowMemoryMode) : undefined;
  const maxApps = sessionSettings?.maxConcurrentSessions;
  const memory =
    memoryMode !== undefined && maxApps !== undefined
      ? `${memoryMode}, ${maxApps}`
      : memoryMode ?? (maxApps !== undefined ? `${maxApps} ${maxApps === 1 ? 'app' : 'apps'}` : '…');

  const terminal = sessionSettings?.zshTheme ?? '…';

  let background: string;
  let backgroundNeedsAttention = false;
  let backgroundMissingReason: string | undefined;
  if (backgroundState.granted === undefined) {
    background = 'Checking…';
  } else if (backgroundState.granted === null) {
    background = 'Unavailable';
  } else if (backgroundState.allGranted) {
    background = 'All on';
  } else {
    const count =
      (backgroundState.granted.notifications ? 1 : 0) +
      (backgroundState.granted.batteryUnrestricted ? 1 : 0);
    background = `${count} of 2 on`;
    backgroundNeedsAttention = true;
    if (!backgroundState.granted.notifications && !backgroundState.granted.batteryUnrestricted) {
      backgroundMissingReason = 'Notifications are off and battery use is restricted.';
    } else if (!backgroundState.granted.batteryUnrestricted) {
      backgroundMissingReason = 'Battery use is restricted.';
    } else {
      backgroundMissingReason = 'Notifications are off.';
    }
  }

  const remote = formatRemoteSummary(remoteResult);
  const downloads = formatDownloadsSummary(downloadsResult);

  const accounts =
    user !== undefined && githubAccount !== undefined
      ? `${user.username}, @${githubAccount.username}`
      : user !== undefined
        ? user.username
        : githubAccount !== undefined
          ? `@${githubAccount.username}`
          : 'Manage';

  const help = appVersion !== undefined && appVersion.length > 0 ? appVersion : 'Docs';

  return {
    appearance,
    memory,
    terminal,
    background,
    backgroundNeedsAttention,
    backgroundMissingReason,
    remote,
    downloads,
    accounts,
    help,
    refresh,
  };
}
