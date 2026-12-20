import React from 'react';
import {AppState, Linking} from 'react-native';
import {activateRootfs, importRootfs, installRootfs, readProvisionProgress, readTerminalRuntimeStatus} from './src/terminal/runtimeStatus';
import {rootfsForDistro} from './src/terminal/distroContract';
import {TerminalScreen} from './src/terminal/TerminalScreen';
import {terminalWindowSubtitle} from './src/terminal/terminalTitle';
import {buildZshCommand, buildZshScriptCommand, shellQuote} from './src/terminal/commandFactory';
import {TerminalSessionClient} from './src/terminal/session/sessionClient';
import type {ActiveTerminalSession} from './src/terminal/session/sessionContract';
import nativeTerminalRuntime, {type TerminalToolchainTarget} from './src/native/NativeTerminalRuntime';
import {buildOpenInFolderCommand, copyTextToClipboard, listGuestDirectory} from './src/files/fileExplorer';
import {githubRepositoryError, githubRepositoryFromFullName, isGithubAuthBroken, listGithubRepositories, type GithubAccount, type GithubRepositoryListProgress} from './src/projects/githubRepositories';
import {clearStoredGithubAccount, readStoredGithubAccount, saveGithubAccount} from './src/projects/githubAccountStore';
import {readProjectOpenTimes, saveProjectOpenTimes, type ProjectOpenTimes} from './src/projects/projectOpenTimes';
import {isGithubRepositoryListStale, readGithubRepositoryCache, saveGithubRepositoryCache} from './src/projects/githubRepositoryCache';
import {GITHUB_AUTH_LOGIN_COMMAND, openGithubDeviceLoginUrl} from './src/projects/githubDeviceLogin';
import {
  INITIAL_PROJECT_PICKER_STATE,
  pickerStateAfterLocalRefresh,
  type ProjectCloneError,
  type ProjectGithubError,
  type ProjectPickerState,
  type ProjectSummary,
} from './src/projects/projectTypes';
import {projectSelectionKey} from './src/ui/projects/ProjectList';
import {WORKSPACE_PROJECTS_DIRECTORY, buildProjectCloneCommand, harnessSessionTarget, printHiddenMarker, projectDirectoryFromCommand, sessionDirectoryFromCommand, workspaceProjectDirectory} from './src/projects/projectCommands';
import {DISTRO_NAMES, LINUX_DISTROS, dismissAccountIntro, lockedOutMessage, readUserProfile, updateUserProfile, verifyUserPassword, type LinuxDistro, type ProfileUser, type UserProfile} from './src/profile/profileStore';
import {setupOnboardingProfile} from './src/profile/onboardingSetup';
import {readDownloadSources, writeDownloadSources} from './src/terminal/downloadSources';
import {LoadingScreen} from './src/ui/LoadingScreen';
import type {MetroLaunchTarget} from './src/ui/MetroHomeScreen';
import {OnboardingScreen, onboardingRootfsInstallDetail, type OnboardingActions, type RootfsSetupResult} from './src/ui/OnboardingScreen';
import {createDevOnboardingPreviewActions} from './src/ui/onboarding/devPreviewActions';
import {AddUserScreen} from './src/ui/AddUserScreen';
import {ProjectHubScreen} from './src/ui/ProjectHubScreen';
import {LoginScreen} from './src/ui/LoginScreen';
import {
  FileExplorerScreen,
  type FileExplorerLocation,
  type OpenFolderInTerminalRequest,
} from './src/ui/FileExplorerScreen';
import {GithubAccountScreen} from './src/ui/GithubAccountScreen';
import {SessionSettingsScreen, type SettingsPageId} from './src/ui/SessionSettingsScreen';
import {UserAccountScreen} from './src/ui/UserAccountScreen';
import {useHardwareBack} from './src/ui/useHardwareBack';
import {useBackgroundSessionLock} from './src/profile/sessionTimeout';
import {updateUnlockGrant, useUnlockGrantAppState} from './src/profile/unlockGrant';
import {setRemoteAccessEnabled} from './src/remote/remoteAccess';
import {consumeLaunchSessionId} from './src/terminal/session/launchSession';
import {sessionTitle} from './src/terminal/toolchainLabels';
import {createRequestIdFactory} from './src/terminal/requestIds';
import {readDeviceSnapshot} from './src/device/deviceSnapshot';
import {DesktopShell} from './src/desktop/DesktopShell';
import {ThemeProvider, useTheme} from './src/desktop/ThemeContext';
import {DEFAULT_MEMORY_POLICY, readLastOomDiagnostic, readMemoryPolicy, type MemoryPolicy} from './src/desktop/desktopPreferences';
import type {DesktopLaunchAction, DesktopWindowEntry, DesktopWindowIcon, DesktopWindowKind, DesktopWindowState} from './src/desktop/desktopTypes';
import {
  buildResumeCommand,
  formatOomDiagnosticSummary,
  hibernationNoticeText,
  isHeavyBunHarness,
  pickHibernation,
  type DesktopAppId,
  type DesktopWindowRecord,
} from './src/desktop/windowHibernation';

type AppRoute = 'boot' | 'onboarding' | 'login' | 'desktop';
type BootState = 'checking' | 'installing' | 'error';

const BOOT_REQUEST_ID = 'horus-bootstrap-1';
const IMPORT_REQUEST_ID = 'horus-import-1';
const ACTIVATE_REQUEST_ID = 'horus-activate-1';
const HIBERNATION_NOTICE_MS = 5_000;

/** The catalog rootfs id of a distribution; every distribution Horus offers has one. */
function rootfsIdFor(distro: LinuxDistro): string {
  const entry = rootfsForDistro(distro);
  if (entry === undefined) throw new Error(`no rootfs for ${distro}`);
  return entry.rootfsId;
}

const nextSessionRequestId = createRequestIdFactory('launcher');
const BARE_SHELL_COMMAND = buildZshCommand(`mkdir -p ${WORKSPACE_PROJECTS_DIRECTORY} && cd ${WORKSPACE_PROJECTS_DIRECTORY} && exec zsh -l`);

const HARNESS_TARGETS: Readonly<Record<'claude' | 'codex' | 'opencode', MetroLaunchTarget>> = {
  claude: {title: 'Claude Code', eyebrow: 'AI WORKBENCH', command: buildZshCommand('claude'), toolchain: 'claude'},
  codex: {title: 'Codex', eyebrow: 'AI WORKBENCH', command: buildZshCommand('codex'), toolchain: 'codex'},
  opencode: {title: 'OpenCode', eyebrow: 'AI WORKBENCH', command: buildZshScriptCommand('opencode'), toolchain: 'opencode'},
};

/** The one terminal whose hidden completion marker App is waiting for. */
type PendingCompletion =
  | Readonly<{
      kind: 'clone';
      marker: string;
      name: string;
      source: string;
      cloneKind: 'github' | 'url';
      directory: string;
      windowId: string;
      harness: MetroLaunchTarget;
    }>
  | Readonly<{kind: 'github-login'; marker: string; returnTo: 'home' | 'projects'}>
  | Readonly<{kind: 'github-logout'; marker: string}>;

type ManagedWindow = Readonly<{
  id: string;
  kind: DesktopWindowKind;
  title: string;
  subtitle?: string;
  /** OSC 0/2 title set by the program in a terminal window; shown instead of [subtitle] while non-empty. */
  terminalTitle?: string;
  eyebrow?: string;
  icon: DesktopWindowIcon;
  toolchain?: TerminalToolchainTarget;
  sessionId?: string;
  cwd?: string;
  filesLocation?: FileExplorerLocation;
  command?: string;
  completionMarker?: string;
  /** Preserves an exited failed-clone window so "Show output" can reopen it. */
  preserveAfterExit?: boolean;
  capturedOutput?: string;
  returnTo?: 'home' | 'projects' | 'files';
  state: DesktopWindowState;
  turnState?: 'idle' | 'working';
  startedAtMs: number;
  openedAtMs?: number;
  hibernatedAtMs?: number;
  /** Reopened from parked; a refused start parks it again instead of leaving a stub. */
  resumedFromPark?: boolean;
  /** Its start was refused at the app limit; it holds no session. */
  limitRefused?: boolean;
  instanceKey: number;
}>;

function iconForToolchain(toolchain?: TerminalToolchainTarget): DesktopWindowIcon {
  if (toolchain === 'claude' || toolchain === 'codex' || toolchain === 'opencode' || toolchain === 'github') {
    return toolchain;
  }
  return 'shell';
}

function appIdForWindow(win: ManagedWindow): DesktopAppId {
  if (win.icon === 'projects') return 'shell';
  return win.icon;
}

function toWindowRecord(
  win: ManagedWindow,
  activeWindowId?: string,
  liveTurnStates?: ReadonlyMap<string, 'idle' | 'working'>,
): DesktopWindowRecord {
  const effectiveState: DesktopWindowState =
    win.id === activeWindowId ? 'active' : win.state === 'hibernated' ? 'hibernated' : 'minimized';
  const liveTurnState = win.sessionId !== undefined ? liveTurnStates?.get(win.sessionId) : undefined;
  return {
    id: win.id,
    appId: appIdForWindow(win),
    title: win.title,
    ...(win.eyebrow !== undefined ? {eyebrow: win.eyebrow} : {}),
    ...(win.toolchain !== undefined ? {toolchain: win.toolchain} : {}),
    ...(win.sessionId !== undefined ? {sessionId: win.sessionId} : {}),
    ...(win.cwd !== undefined ? {cwd: win.cwd} : {}),
    ...(win.command !== undefined ? {command: win.command} : {}),
    state: effectiveState,
    turnState: liveTurnState ?? win.turnState ?? 'idle',
    startedAtMs: win.startedAtMs,
    ...(win.hibernatedAtMs !== undefined ? {hibernatedAtMs: win.hibernatedAtMs} : {}),
  };
}

function toWindowEntry(
  win: ManagedWindow,
  activeWindowId?: string,
  lastActiveAtMs?: number,
): DesktopWindowEntry {
  const effectiveState: DesktopWindowState =
    win.id === activeWindowId ? 'active' : win.state === 'hibernated' ? 'hibernated' : 'minimized';
  const subtitle = terminalWindowSubtitle(win.subtitle, win.terminalTitle, win.title);
  return {
    id: win.id,
    kind: win.kind,
    title: win.title,
    ...(subtitle !== undefined ? {subtitle} : {}),
    icon: win.icon,
    ...(win.toolchain !== undefined ? {toolchain: win.toolchain} : {}),
    ...(win.sessionId !== undefined ? {sessionId: win.sessionId} : {}),
    ...(win.cwd !== undefined ? {cwd: win.cwd} : {}),
    state: effectiveState,
    startedAtMs: win.startedAtMs,
    openedAtMs: win.openedAtMs,
    ...(lastActiveAtMs !== undefined ? {lastActiveAtMs} : {}),
  };
}

function AppContent(): React.JSX.Element {
  const theme = useTheme();
  const [route, setRoute] = React.useState<AppRoute>('boot');
  const routeRef = React.useRef(route);
  routeRef.current = route;
  const [bootState, setBootState] = React.useState<BootState>('checking');
  const [runtimeReady, setRuntimeReady] = React.useState(false);
  const [appVersion, setAppVersion] = React.useState<string | undefined>();
  const [bootError, setBootError] = React.useState<string | undefined>();
  const [profile, setProfile] = React.useState<UserProfile | null>(null);
  // The distribution new sessions run in, which says who is signed in.
  const [activeDistro, setActiveDistro] = React.useState<string | undefined>();
  const [profileError, setProfileError] = React.useState<string | undefined>();
  const [lockNotice, setLockNotice] = React.useState<string | undefined>();
  const [devOnboardingPreview, setDevOnboardingPreview] = React.useState(false);

  React.useEffect(() => {
    if (!__DEV__) return undefined;
    const handleUrl = (url: string | null | undefined) => {
      if (typeof url === 'string' && url.startsWith('horus://dev/onboarding')) {
        setDevOnboardingPreview(true);
      }
    };
    void Linking.getInitialURL().then(handleUrl).catch(() => undefined);
    const sub = Linking.addEventListener('url', event => handleUrl(event.url));
    return () => {
      sub.remove();
    };
  }, []);

  // Desktop Window Manager state
  const [windows, setWindows] = React.useState<readonly ManagedWindow[]>([]);
  const windowsRef = React.useRef(windows);
  windowsRef.current = windows;
  const [activeWindowId, setActiveWindowId] = React.useState<string | undefined>();
  const activeWindowIdRef = React.useRef(activeWindowId);
  activeWindowIdRef.current = activeWindowId;
  const windowSeqRef = React.useRef(1);

  // Finishing onboarding lands on the desktop home, not in whatever window was
  // open behind it. Windows are minimized rather than closed, so their
  // sessions keep running and stay in the WINDOWS strip.
  const landOnDesktopHome = React.useCallback(() => {
    setWindows(current =>
      current.some(win => win.state === 'active')
        ? current.map((win): ManagedWindow => (win.state === 'active' ? {...win, state: 'minimized'} : win))
        : current,
    );
    setActiveWindowId(undefined);
    setRoute('desktop');
  }, []);

  const devOnboardingActions = React.useMemo<OnboardingActions>(
    () =>
      createDevOnboardingPreviewActions(() => {
        setDevOnboardingPreview(false);
        landOnDesktopHome();
      }),
    [landOnDesktopHome],
  );
  const [memoryPolicy, setMemoryPolicy] = React.useState<MemoryPolicy>(DEFAULT_MEMORY_POLICY);
  const [hibernationNotice, setHibernationNotice] = React.useState<string | undefined>();
  const hibernationTimerRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const [selectedHarness, setSelectedHarness] = React.useState<MetroLaunchTarget | undefined>();
  const selectedHarnessRef = React.useRef(selectedHarness);
  selectedHarnessRef.current = selectedHarness;
  const [projectConnected, setProjectConnected] = React.useState(false);
  const projectConnectedRef = React.useRef(projectConnected);
  projectConnectedRef.current = projectConnected;
  const [projects, setProjects] = React.useState<readonly ProjectSummary[]>([]);
  const projectsRef = React.useRef(projects);
  projectsRef.current = projects;
  const [localProjectsLoading, setLocalProjectsLoading] = React.useState(false);
  const [localProjectsError, setLocalProjectsError] = React.useState<string | undefined>();
  const [githubAccount, setGithubAccount] = React.useState<GithubAccount | undefined>();
  const [githubAccountError, setGithubAccountError] = React.useState<string | undefined>();
  const [githubRepositoriesLoaded, setGithubRepositoriesLoaded] = React.useState(false);
  const [projectLoading, setProjectLoading] = React.useState(false);
  const [githubError, setGithubError] = React.useState<ProjectGithubError | undefined>();
  const [cloneError, setCloneError] = React.useState<ProjectCloneError | undefined>();
  const [pickerState, setPickerState] = React.useState<ProjectPickerState>(INITIAL_PROJECT_PICKER_STATE);
  const [lastOpenedByHarness, setLastOpenedByHarness] = React.useState<ProjectOpenTimes>({});
  const lastOpenedByHarnessRef = React.useRef(lastOpenedByHarness);
  lastOpenedByHarnessRef.current = lastOpenedByHarness;
  // Which surface refreshes on arrival, and whether it also queries GitHub.
  const [autoRefresh, setAutoRefresh] = React.useState<Readonly<{route: 'home' | 'projects'; github: boolean}> | undefined>();
  // Callbacks read the ref so they see a marker set earlier in the same
  // event; the state copy drives the held terminal's render.
  const [pendingCompletion, setPendingCompletionState] = React.useState<PendingCompletion | undefined>();
  const pendingCompletionRef = React.useRef(pendingCompletion);
  const setPendingCompletion = React.useCallback((next: PendingCompletion | undefined) => {
    pendingCompletionRef.current = next;
    setPendingCompletionState(next);
  }, []);
  const projectLoadingRef = React.useRef(false);
  const queuedGithubRefreshRef = React.useRef(false);
  const refreshGithubRepositoriesRef = React.useRef<() => Promise<void>>(async () => undefined);
  // Whose GitHub repository list is on screen, and when it was fetched.
  const githubListRef = React.useRef<Readonly<{username: string; fetchedAtMs: number}> | undefined>(undefined);
  const manualWorkspaceRefreshRef = React.useRef(0);
  const [retryCount, setRetryCount] = React.useState(0);
  const sessionClient = React.useMemo(() => new TerminalSessionClient(), []);
  const appMountedRef = React.useRef(false);

  const activeWindow = React.useMemo(
    () => (activeWindowId === undefined ? undefined : windows.find(win => win.id === activeWindowId)),
    [activeWindowId, windows],
  );
  const activeWindowRef = React.useRef(activeWindow);
  activeWindowRef.current = activeWindow;
  const otherWindowSessionIds = React.useMemo(
    () => windows.flatMap(win => (win.id !== activeWindowId && win.sessionId !== undefined ? [win.sessionId] : [])),
    [activeWindowId, windows],
  );

  const dismissHibernationNotice = React.useCallback(() => {
    if (hibernationTimerRef.current !== undefined) {
      clearTimeout(hibernationTimerRef.current);
      hibernationTimerRef.current = undefined;
    }
    setHibernationNotice(undefined);
  }, []);

  const showHibernationNotice = React.useCallback((message: string) => {
    if (hibernationTimerRef.current !== undefined) {
      clearTimeout(hibernationTimerRef.current);
    }
    setHibernationNotice(message);
    hibernationTimerRef.current = setTimeout(() => {
      hibernationTimerRef.current = undefined;
      if (appMountedRef.current) setHibernationNotice(undefined);
    }, HIBERNATION_NOTICE_MS);
  }, []);

  React.useEffect(() => {
    appMountedRef.current = true;
    return () => {
      appMountedRef.current = false;
      queuedGithubRefreshRef.current = false;
      if (hibernationTimerRef.current !== undefined) {
        clearTimeout(hibernationTimerRef.current);
        hibernationTimerRef.current = undefined;
      }
      sessionClient.dispose();
    };
  }, [sessionClient]);

  const openSingletonWindow = React.useCallback((spec: {
    id: string;
    kind: Exclude<DesktopWindowKind, 'terminal'>;
    title: string;
    subtitle?: string;
    icon: DesktopWindowIcon;
  }) => {
    setWindows(current => {
      const existing = current.find(win => win.id === spec.id);
      if (existing !== undefined) {
        return current.map(win =>
          win.id === spec.id
            ? {...win, title: spec.title, subtitle: spec.subtitle, state: 'active'}
            : win.state === 'active'
              ? {...win, state: 'minimized'}
              : win,
        );
      }
      const next: ManagedWindow = {
        id: spec.id,
        kind: spec.kind,
        title: spec.title,
        ...(spec.subtitle !== undefined ? {subtitle: spec.subtitle} : {}),
        icon: spec.icon,
        state: 'active',
        startedAtMs: Date.now(),
        instanceKey: ++windowSeqRef.current,
      };
      return [
        ...current.map((win): ManagedWindow => (win.state === 'active' ? {...win, state: 'minimized'} : win)),
        next,
      ];
    });
    setActiveWindowId(spec.id);
    setRoute('desktop');
  }, []);

  /**
   * App Nap (Smart Window Hibernation): before launching a heavy Bun harness
   * (`claude` or `opencode`), park an idle minimized Bun harness if RAM or
   * concurrent session limits are tight.
   */
  const maybeHibernateForLaunch = React.useCallback(async (
    launchingToolchain: TerminalToolchainTarget,
    excludeWindowId?: string,
  ): Promise<void> => {
    if (!isHeavyBunHarness(launchingToolchain)) return;
    try {
      const [snapshot, policy, sessionsResult] = await Promise.all([
        readDeviceSnapshot().catch(() => null),
        readMemoryPolicy().catch(() => DEFAULT_MEMORY_POLICY),
        sessionClient.listTerminalSessions(nextSessionRequestId('app-nap-check')).catch(() => undefined),
      ]);
      if (!appMountedRef.current) return;
      setMemoryPolicy(policy);
      const liveTurnStates = new Map<string, 'idle' | 'working'>();
      if (sessionsResult?.kind === 'success') {
        for (const session of sessionsResult.sessions) {
          if (session.turnState !== undefined) {
            liveTurnStates.set(session.sessionId, session.turnState);
          }
        }
      }
      const currentActiveId = activeWindowIdRef.current;
      const records = windowsRef.current
        // Sign-in helper windows don't count against "Apps at once" natively.
        .filter(win => win.id !== excludeWindowId && win.completionMarker === undefined)
        .map(win => toWindowRecord(win, currentActiveId, liveTurnStates));
      const availBytes = snapshot?.freeMemoryBytes ?? policy.availMemoryBytes;
      const choice = pickHibernation(records, launchingToolchain, availBytes, policy);
      if (choice === null) return;
      const candidate = choice.window;
      if (candidate.sessionId !== undefined) {
        await sessionClient.stopSession(nextSessionRequestId('app-nap'), candidate.sessionId, 'user_stop');
      }
      if (!appMountedRef.current) return;
      const hibernatedAtMs = Date.now();
      const resumeCmd = candidate.toolchain !== undefined
        ? buildResumeCommand(candidate.toolchain, candidate.cwd)
        : candidate.command;
      setWindows(current =>
        current.map(win =>
          win.id === candidate.id
            ? {
                ...win,
                state: 'hibernated',
                sessionId: undefined,
                command: resumeCmd,
                hibernatedAtMs,
              }
            : win,
        ),
      );
      showHibernationNotice(hibernationNoticeText(candidate.title, choice.reason, policy.maxConcurrentSessions));
    } catch {
      // Never block launching a session if memory telemetry fails.
    }
  }, [sessionClient, showHibernationNotice]);

  const openTerminalWindow = React.useCallback((
    target: MetroLaunchTarget,
    options?: {returnTo?: 'home' | 'projects' | 'files'; cwd?: string},
  ): string => {
    const toolchain = target.toolchain ?? 'shell';
    const returnTo = options?.returnTo ?? target.returnTo ?? 'home';
    const cwd = options?.cwd;

    // If reattaching to an existing session that already has a window, focus it.
    if (target.sessionId !== undefined) {
      const existing = windowsRef.current.find(win => win.sessionId === target.sessionId);
      if (existing !== undefined) {
        setWindows(current =>
          current.map(win =>
            win.id === existing.id
              ? {...win, state: 'active'}
              : win.state === 'active'
                ? {...win, state: 'minimized'}
                : win,
          ),
        );
        setActiveWindowId(existing.id);
        setRoute('desktop');
        return existing.id;
      }
    }

    const seq = ++windowSeqRef.current;
    const id = target.sessionId !== undefined ? `session-${target.sessionId}` : `win-term-${seq}`;

    const mountWindow = () => {
      if (!appMountedRef.current) return;
      const nextWindow: ManagedWindow = {
        id,
        kind: 'terminal',
        title: target.title,
        subtitle: cwd ?? target.eyebrow,
        eyebrow: target.eyebrow,
        icon: iconForToolchain(toolchain),
        toolchain,
        ...(target.sessionId !== undefined ? {sessionId: target.sessionId} : {}),
        ...(cwd !== undefined ? {cwd} : {}),
        ...(target.command !== undefined ? {command: target.command} : {}),
        ...(target.completionMarker !== undefined ? {completionMarker: target.completionMarker} : {}),
        returnTo,
        state: 'active',
        startedAtMs: Date.now(),
        instanceKey: seq,
      };
      setWindows(current => [
        ...current.map((win): ManagedWindow => (win.state === 'active' ? {...win, state: 'minimized'} : win)),
        nextWindow,
      ]);
      setActiveWindowId(id);
      setRoute('desktop');
    };

    if (target.sessionId === undefined && target.completionMarker === undefined && isHeavyBunHarness(toolchain)) {
      void maybeHibernateForLaunch(toolchain).then(mountWindow);
      return id;
    }
    mountWindow();
    return id;
  }, [maybeHibernateForLaunch]);

  const openFolderInTerminal = React.useCallback((request: OpenFolderInTerminalRequest) => {
    const folderName = request.path[request.path.length - 1] ?? (request.root === 'home' ? '~' : '/workspace');
    const cwd = request.root === 'home'
      ? (request.path.length > 0 ? `~/${request.path.join('/')}` : '~')
      : (request.path.length > 0 ? `/workspace/${request.path.join('/')}` : '/workspace');
    const titles: Record<OpenFolderInTerminalRequest['target'], string> = {
      shell: folderName,
      claude: `Claude · ${folderName}`,
      codex: `Codex · ${folderName}`,
      opencode: `OpenCode · ${folderName}`,
    };
    openTerminalWindow({
      title: titles[request.target],
      eyebrow: request.target === 'shell' ? 'SHELL' : 'AI WORKBENCH',
      command: buildOpenInFolderCommand(request.root, request.path, request.target),
      toolchain: request.target,
    }, {returnTo: 'files', cwd});
  }, [openTerminalWindow]);

  const openDebugTerminal = React.useCallback(() => {
    if (!__DEV__) return;
    // Bootstrap owns installation and PRoot readiness. Keep the loading route
    // mounted while it is in flight so the terminal cannot launch a second
    // status/install request against the same native runtime.
    if (bootState === 'checking' || bootState === 'installing') return;
    openTerminalWindow(
      {title: 'Bare terminal', eyebrow: 'DEBUG / SHELL', command: BARE_SHELL_COMMAND, toolchain: 'shell'},
      {cwd: WORKSPACE_PROJECTS_DIRECTORY},
    );
  }, [bootState, openTerminalWindow]);

  React.useEffect(() => {
    let mounted = true;
    const bootstrap = async () => {
      setBootState('checking');
      setBootError(undefined);
      setRuntimeReady(false);
      const [existingProfile, storedGithubAccount, initialRuntime] = await Promise.all([
        readUserProfile(),
        readStoredGithubAccount(),
        readTerminalRuntimeStatus(),
      ]);
      if (!mounted) return;
      setProfile(existingProfile);
      setGithubAccount(storedGithubAccount);
      setProjectConnected(storedGithubAccount !== undefined);
      if (storedGithubAccount !== undefined) {
        // The last list shows at once; opening the picker refreshes it behind.
        void readGithubRepositoryCache(storedGithubAccount.username).then(cached => {
          if (!mounted || cached === undefined || githubListRef.current !== undefined) return;
          githubListRef.current = {username: cached.username, fetchedAtMs: cached.fetchedAtMs};
          setProjects(current => [...current.filter(item => item.remote === undefined), ...cached.repositories]);
          setGithubRepositoriesLoaded(true);
        });
      }

      let runtime = initialRuntime;
      if (runtime.kind === 'error') {
        setBootState('error');
        setBootError(runtime.errorCode);
        return;
      }
      if (typeof runtime.appVersion === 'string' && runtime.appVersion.length > 0) {
        setAppVersion(runtime.appVersion);
      }
      if (runtime.runtimeState === 'not_installed' && existingProfile === null && !__DEV__) {
        // First run: onboarding downloads Alpine as one of its steps.
        setRoute('onboarding');
        return;
      }
      if (runtime.runtimeState === 'not_installed') {
        setBootState('installing');
        const installed = await installRootfs(BOOT_REQUEST_ID);
        if (!mounted) return;
        if (installed.kind !== 'success') {
          setBootState('error');
          setBootError(installed.errorCode);
          return;
        }
        runtime = await readTerminalRuntimeStatus();
        if (!mounted) return;
        if (runtime.kind === 'error') {
          setBootState('error');
          setBootError(runtime.errorCode);
          return;
        }
      }
      if (!runtime.prootAvailable) {
        setBootState('error');
        setBootError('proot_unavailable');
        return;
      }
      // Android may have reclaimed only this UI process while the terminal
      // service kept the user's sessions (and their unlock) alive.
      const stillUnlocked = !__DEV__ && existingProfile !== null && await updateUnlockGrant('resume');
      if (!mounted) return;
      setRuntimeReady(true);
      setActiveDistro(runtime.activeDistro);
      if (typeof runtime.appVersion === 'string' && runtime.appVersion.length > 0) {
        setAppVersion(runtime.appVersion);
      }
      if (__DEV__) {
        openTerminalWindow(
          {title: 'Bare terminal', eyebrow: 'SHELL', command: BARE_SHELL_COMMAND, toolchain: 'shell'},
          {cwd: WORKSPACE_PROJECTS_DIRECTORY},
        );
        return;
      }
      setRoute(existingProfile === null ? 'onboarding' : stillUnlocked ? 'desktop' : 'login');
    };
    void bootstrap();
    return () => {
      mounted = false;
    };
  }, [openTerminalWindow, retryCount]);

  // Onboarding's rootfs step; on success the runtime is ready like after boot.
  const finishOnboardingRootfs = React.useCallback(async (installed: Awaited<ReturnType<typeof installRootfs>>): Promise<RootfsSetupResult> => {
    if (installed.kind !== 'success') return {kind: 'error', errorCode: installed.errorCode};
    const runtime = await readTerminalRuntimeStatus();
    if (runtime.kind === 'error') return {kind: 'error', errorCode: runtime.errorCode};
    if (!runtime.prootAvailable) return {kind: 'error', errorCode: 'proot_unavailable'};
    if (typeof runtime.appVersion === 'string' && runtime.appVersion.length > 0) {
      setAppVersion(runtime.appVersion);
    }
    setRuntimeReady(true);
    return {kind: 'success'};
  }, []);

  const onboardingActions = React.useMemo<OnboardingActions>(() => ({
    installRootfs: async distro => finishOnboardingRootfs(await installRootfs(BOOT_REQUEST_ID, undefined, {rootfsId: rootfsIdFor(distro)})),
    importRootfs: async distro => finishOnboardingRootfs(await importRootfs(IMPORT_REQUEST_ID, undefined, {rootfsId: rootfsIdFor(distro)})),
    readRootfsProgress: async () =>
      onboardingRootfsInstallDetail(
        await nativeTerminalRuntime?.readRootfsInstallProgress(),
        [BOOT_REQUEST_ID, IMPORT_REQUEST_ID],
      ),
    readToolsProgress: () => readProvisionProgress(),
    saveProfile: async (newUser, {skipTools, onToolsReady}) => {
      const setup = await setupOnboardingProfile(newUser, nextSessionRequestId('onboarding-shell'), {onToolsReady, skipTools});
      if (setup.kind === 'success') {
        void updateUnlockGrant('grant');
        setLockNotice(undefined);
        const user: ProfileUser = {distro: newUser.distro, username: newUser.username, avatar: newUser.avatar};
        setProfile({users: [user]});
        setActiveDistro(newUser.distro);
      }
      return setup;
    },
    readDownloadSources: async () => {
      const result = await readDownloadSources();
      return result.kind === 'success' ? result.sources : {};
    },
    saveDownloadSources: async sources => (await writeDownloadSources(sources)).kind === 'success',
    done: () => {
      setProfileError(undefined);
      landOnDesktopHome();
    },
  }), [finishOnboardingRootfs, landOnDesktopHome]);

  // Signing in as a user also points new sessions at that user's distribution.
  const login = React.useCallback(async (user: ProfileUser, password: string) => {
    if (profile === null) {
      setProfileError('Incorrect password.');
      return;
    }
    const check = await verifyUserPassword(user.distro, password);
    if (check.kind !== 'success') {
      setProfileError(check.kind === 'locked' ? lockedOutMessage(check.retryAfterMs) : 'Incorrect password.');
      return;
    }
    // Sessions belong to whoever started them: switching user ends them, so
    // the new user never sees or reattaches to the previous user's shells.
    if (activeDistro !== undefined && activeDistro !== user.distro) {
      const stopped = await sessionClient.stopAllTerminalSessions(nextSessionRequestId('switch-user'), 'user_stop');
      if (stopped.kind !== 'applied') {
        setProfileError('Couldn’t stop the other user’s sessions. Try again.');
        return;
      }
      setPendingCompletion(undefined);
      setWindows([]);
      setActiveWindowId(undefined);
    }
    const activated = await activateRootfs(ACTIVATE_REQUEST_ID, rootfsIdFor(user.distro));
    if (activated.kind !== 'success') {
      setProfileError(activated.errorCode === 'not_installed'
        ? `${DISTRO_NAMES[user.distro]} isn’t installed anymore. Sign in as another user, or reinstall it from Settings.`
        : `Couldn’t switch to ${DISTRO_NAMES[user.distro]} (${activated.errorCode}).`);
      return;
    }
    void updateUnlockGrant('grant');
    setActiveDistro(user.distro);
    setProfileError(undefined);
    setLockNotice(undefined);
    setRoute('desktop');
  }, [profile, activeDistro, sessionClient, setPendingCompletion]);

  // Locking only hides the workspace. Running harnesses and shells keep
  // working behind the password screen and are restored after unlock.
  const lockSession = React.useCallback(() => {
    setProfileError(undefined);
    setLockNotice('Horus locked after 15 minutes in the background. Your sessions are still running.');
    void updateUnlockGrant('revoke');
    setRoute('login');
  }, []);

  // Logging out ends every session, unlike the background lock.
  const [loginUser, setLoginUser] = React.useState<LinuxDistro | undefined>();
  const logout = React.useCallback(async (next?: ProfileUser): Promise<boolean> => {
    // Disable persistent SSH opt-in before the service acknowledges shutdown,
    // so it cannot restart the server while the user is logged out.
    if (next === undefined) {
      const remote = await setRemoteAccessEnabled(false);
      if (remote.kind !== 'success') return false;
    }
    const stopped = await sessionClient.stopAllTerminalSessions(nextSessionRequestId('logout'), 'user_stop');
    if (stopped.kind !== 'applied') return false;
    setPendingCompletion(undefined);
    setWindows([]);
    setActiveWindowId(undefined);
    setProfileError(undefined);
    setLockNotice(undefined);
    // Switching to a user opens sign in on their password.
    setLoginUser(next?.distro);
    void updateUnlockGrant('revoke');
    setRoute(__DEV__ ? 'desktop' : 'login');
    return true;
  }, [sessionClient, setPendingCompletion]);

  const authenticated = route === 'desktop';
  useBackgroundSessionLock(!__DEV__ && profile !== null && authenticated, lockSession);
  useUnlockGrantAppState(!__DEV__ && profile !== null && authenticated);

  const loadRecentSessions = React.useCallback(async (): Promise<readonly ActiveTerminalSession[] | undefined> => {
    const result = await sessionClient.listTerminalSessions(nextSessionRequestId('recents'));
    return result.kind === 'success' ? result.sessions : undefined;
  }, [sessionClient]);

  // Sync live PTY sessions into the desktop window list whenever returning to
  // desktop or foregrounding the app.
  const syncLiveSessions = React.useCallback(async () => {
    const [sessions, policy] = await Promise.all([
      loadRecentSessions().catch(() => undefined),
      readMemoryPolicy().catch(() => DEFAULT_MEMORY_POLICY),
    ]);
    if (!appMountedRef.current) return;
    setMemoryPolicy(policy);
    if (sessions === undefined) return;
    const liveById = new Map(sessions.map(session => [session.sessionId, session]));
    const adoptedRestarted = sessions.some(session =>
      session.restarted === true &&
      !windowsRef.current.some(win => win.kind === 'terminal' && win.sessionId === session.sessionId),
    );
    if (adoptedRestarted) {
      showHibernationNotice('Horus was updated or closed by Android, so your apps started again. Earlier output is gone.');
    }
    setWindows(current => {
      const knownSessionIds = new Set<string>();
      const kept: ManagedWindow[] = [];
      for (const win of current) {
        if (win.kind !== 'terminal' || win.state === 'hibernated' || win.preserveAfterExit === true) {
          kept.push(win);
          continue;
        }
        if (win.sessionId === undefined) {
          // Still starting, possibly minimized before its session id arrived;
          // reopening it reattaches to (or starts) its session.
          kept.push(win);
          continue;
        }
        const liveSession = liveById.get(win.sessionId);
        if (liveSession !== undefined || win.id === activeWindowIdRef.current) {
          knownSessionIds.add(win.sessionId);
          const turnState = liveSession?.turnState ?? win.turnState;
          const openedAtMs = liveSession?.openedAtMs ?? win.openedAtMs;
          kept.push(turnState !== win.turnState || openedAtMs !== win.openedAtMs
            ? {...win, turnState, openedAtMs}
            : win);
        }
      }
      for (const session of sessions) {
        if (knownSessionIds.has(session.sessionId)) continue;
        const cwd = projectDirectoryFromCommand(session.command);
        kept.push({
          id: `session-${session.sessionId}`,
          kind: 'terminal',
          title: sessionTitle(session),
          subtitle: sessionDirectoryFromCommand(session.command) ?? session.toolchain.toUpperCase(),
          ...(cwd !== undefined ? {cwd} : {}),
          eyebrow: 'RECENT SESSION',
          icon: iconForToolchain(session.toolchain),
          toolchain: session.toolchain,
          sessionId: session.sessionId,
          ...(session.command !== undefined ? {command: session.command} : {}),
          ...(session.turnState !== undefined ? {turnState: session.turnState} : {}),
          state: 'minimized',
          startedAtMs: session.startedAtMs,
          openedAtMs: session.openedAtMs,
          instanceKey: ++windowSeqRef.current,
        });
      }
      return kept;
    });
  }, [loadRecentSessions, showHibernationNotice]);

  React.useEffect(() => {
    if (!authenticated) return undefined;
    void syncLiveSessions();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') void syncLiveSessions();
    });
    return () => sub.remove();
  }, [authenticated, syncLiveSessions]);

  React.useEffect(() => {
    if (authenticated && activeWindowId === undefined) {
      void syncLiveSessions();
    }
  }, [activeWindowId, authenticated, syncLiveSessions]);

  const resumeRecentSession = React.useCallback((session: ActiveTerminalSession) => {
    openTerminalWindow({
      title: sessionTitle(session),
      eyebrow: 'RECENT SESSION',
      sessionId: session.sessionId,
      toolchain: session.toolchain,
      // "Open again" after the app quits restarts this, not a plain shell.
      ...(session.command !== undefined ? {command: session.command} : {}),
    });
  }, [openTerminalWindow]);

  // A tapped session notification opens that session once Horus is unlocked.
  React.useEffect(() => {
    if (!authenticated) return undefined;
    let cancelled = false;
    const openLaunchSession = async () => {
      const sessionId = await consumeLaunchSessionId();
      if (cancelled || sessionId === undefined) return;
      if (activeWindowRef.current?.kind === 'terminal' && activeWindowRef.current.sessionId === sessionId) return;
      const sessions = await loadRecentSessions();
      if (cancelled) return;
      const session = sessions?.find(candidate => candidate.sessionId === sessionId);
      if (session !== undefined) resumeRecentSession(session);
    };
    void openLaunchSession();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void openLaunchSession();
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [authenticated, loadRecentSessions, resumeRecentSession]);

  const signedInUser = profile?.users.find(candidate => candidate.distro === activeDistro);

  const openFilesWindow = React.useCallback(() => {
    const existing = windowsRef.current.find(win => win.id === 'win-files');
    openSingletonWindow({
      id: 'win-files',
      kind: 'files',
      title: 'Files',
      subtitle: existing?.subtitle ?? 'Projects',
      icon: 'files',
    });
  }, [openSingletonWindow]);

  const handleFilesLocationChange = React.useCallback((location: FileExplorerLocation) => {
    setWindows(current =>
      current.map(win => {
        if (win.id !== 'win-files') return win;
        const prev = win.filesLocation;
        if (
          prev !== undefined &&
          prev.root === location.root &&
          prev.path.length === location.path.length &&
          prev.path.every((segment, index) => segment === location.path[index])
        ) {
          return win;
        }
        return {...win, filesLocation: location};
      }),
    );
  }, []);

  const handleTerminalTitleChange = React.useCallback((windowId: string, title: string) => {
    setWindows(current =>
      current.map(win =>
        win.id === windowId && (win.terminalTitle ?? '') !== title
          ? {...win, terminalTitle: title}
          : win,
      ),
    );
  }, []);

  const handleFilesSubtitleChange = React.useCallback((subtitle: string) => {
    setWindows(current =>
      current.map(win =>
        win.id === 'win-files' && win.subtitle !== subtitle
          ? {...win, subtitle}
          : win,
      ),
    );
  }, []);

  // Page the Settings window opens on: the MEM widget deep-links to memory,
  // and a minimized window comes back on the page it was left on.
  const [settingsInitialPage, setSettingsInitialPage] = React.useState<SettingsPageId | undefined>();

  const openSettingsWindow = React.useCallback(() => {
    setSettingsInitialPage(undefined);
    openSingletonWindow({
      id: 'win-settings',
      kind: 'settings',
      title: 'Settings',
      icon: 'settings',
    });
  }, [openSingletonWindow]);

  const openMemorySettings = React.useCallback(() => {
    setSettingsInitialPage('memory');
    openSingletonWindow({
      id: 'win-settings',
      kind: 'settings',
      title: 'Settings',
      icon: 'settings',
    });
  }, [openSingletonWindow]);

  // The picker preselects the folder last opened with each harness, also
  // after the app restarts.
  React.useEffect(() => {
    if (activeDistro === undefined) return undefined;
    let cancelled = false;
    void readProjectOpenTimes(activeDistro).then(stored => {
      if (cancelled) return;
      // Opens recorded while the read was in flight win.
      setLastOpenedByHarness(current => {
        const merged: Record<string, Readonly<Record<string, number>>> = {...stored};
        for (const [harness, projects] of Object.entries(current)) {
          merged[harness] = {...(merged[harness] ?? {}), ...projects};
        }
        return merged;
      });
    });
    return () => {
      cancelled = true;
      setLastOpenedByHarness({});
    };
  }, [activeDistro]);

  const recordProjectOpened = React.useCallback((toolchain: string | undefined, projectName: string) => {
    if (toolchain === undefined) return;
    const now = Date.now();
    const current = lastOpenedByHarnessRef.current;
    const next: ProjectOpenTimes = {
      ...current,
      [toolchain]: {
        ...(current[toolchain] ?? {}),
        [projectName]: now,
      },
    };
    lastOpenedByHarnessRef.current = next;
    setLastOpenedByHarness(next);
    if (activeDistro !== undefined) void saveProjectOpenTimes(activeDistro, next);
  }, [activeDistro]);

  const pickPreferredLocalKey = React.useCallback(
    (localProjects: readonly ProjectSummary[], toolchain: string | undefined): string | undefined => {
      if (localProjects.length === 0) return undefined;
      const openedMap = toolchain !== undefined ? lastOpenedByHarnessRef.current[toolchain] : undefined;
      let best = localProjects[0];
      let bestOpened = openedMap?.[best.name] ?? 0;
      let bestModified = best.modifiedMs ?? 0;
      for (const candidate of localProjects) {
        const opened = openedMap?.[candidate.name] ?? 0;
        const modified = candidate.modifiedMs ?? 0;
        if (opened > bestOpened || (opened === bestOpened && modified > bestModified)) {
          best = candidate;
          bestOpened = opened;
          bestModified = modified;
        }
      }
      return projectSelectionKey(best);
    },
    [],
  );

  /** `repository` (owner/name) preselects that repo: its local clone if there is one, else the GitHub entry. */
  const openProjectsWindow = React.useCallback((harness: MetroLaunchTarget, repository?: string) => {
    setSelectedHarness(harness);
    setLocalProjectsError(undefined);
    setGithubError(undefined);
    setCloneError(undefined);
    const localProjects = projectsRef.current.filter(item => item.remote === undefined);
    const githubProjects = projectsRef.current.filter(item => item.remote !== undefined);
    const requestedRemote = repository === undefined ? undefined : githubRepositoryFromFullName(repository);
    const requestedLocal = requestedRemote === undefined ? undefined : localProjects.find(item => item.name === requestedRemote.name);
    if (requestedRemote !== undefined && requestedLocal === undefined && !githubProjects.some(item => item.path === requestedRemote.path)) {
      // Not in the cached list yet (it was pushed since): add it so the picker can select it.
      setProjects(current => [...current, requestedRemote]);
    }
    const preferGithub = requestedRemote !== undefined
      ? requestedLocal === undefined
      : localProjects.length === 0 && projectConnectedRef.current && githubProjects.length > 0;
    const initialSource = preferGithub ? 'github' : 'local';
    const preferredKey = requestedLocal !== undefined
      ? projectSelectionKey(requestedLocal)
      : requestedRemote !== undefined
        ? projectSelectionKey(requestedRemote)
        : preferGithub
          ? projectSelectionKey(githubProjects[0])
          : pickPreferredLocalKey(localProjects, harness.toolchain);
    setPickerState(prev => ({
      ...prev,
      source: initialSource,
      // Local folders are only listed once the picker is open; until then an
      // empty local list must not pin the picker to GitHub.
      sourceAutoGithub: preferGithub && requestedRemote === undefined,
      selectedKey: preferredKey,
      newSheetOpen: false,
    }));
    setAutoRefresh({
      route: 'projects',
      // A list fetched moments ago is not worth another guest gh session.
      github: projectConnectedRef.current && isGithubRepositoryListStale(githubListRef.current?.fetchedAtMs, Date.now()),
    });
    openSingletonWindow({
      id: 'win-projects',
      kind: 'projects',
      title: harness.title,
      subtitle: 'Choose project',
      icon: 'projects',
    });
  }, [openSingletonWindow, pickPreferredLocalKey]);

  const openUserWindow = React.useCallback(() => {
    if (profile?.accountIntro === true) {
      void dismissAccountIntro();
      setProfile({users: profile.users});
    }
    if (profile === null || signedInUser === undefined) return;
    openSingletonWindow({
      id: 'win-user',
      kind: 'user',
      title: 'Account',
      subtitle: signedInUser.username,
      icon: 'account',
    });
  }, [openSingletonWindow, profile, signedInUser]);

  const openAddUserWindow = React.useCallback(() => {
    if (profile === null) return;
    openSingletonWindow({
      id: 'win-add-user',
      kind: 'add-user',
      title: 'Add Linux Account',
      icon: 'account',
    });
  }, [openSingletonWindow, profile]);

  const openGithubAccountWindow = React.useCallback((preserveError = false) => {
    if (!preserveError) setGithubAccountError(undefined);
    openSingletonWindow({
      id: 'win-github-account',
      kind: 'github-account',
      title: 'GitHub',
      subtitle: githubAccount !== undefined ? `@${githubAccount.username}` : undefined,
      icon: 'github',
    });
  }, [githubAccount, openSingletonWindow]);

  const openGithubLogin = React.useCallback((returnTo: 'home' | 'projects') => {
    const marker = `HORUS_GITHUB_LOGIN_COMPLETE_${nextSessionRequestId('github-login')}`;
    setPendingCompletion({kind: 'github-login', marker, returnTo});
    const command = `mkdir -p ${shellQuote(WORKSPACE_PROJECTS_DIRECTORY)} && cd ${shellQuote(WORKSPACE_PROJECTS_DIRECTORY)} && ${GITHUB_AUTH_LOGIN_COMMAND} && ${printHiddenMarker(marker)}`;
    openTerminalWindow({
      title: 'GitHub Login',
      eyebrow: 'GITHUB / LOGIN',
      command: buildZshCommand(command),
      toolchain: 'github',
      returnTo,
      completionMarker: marker,
    }, {returnTo, cwd: WORKSPACE_PROJECTS_DIRECTORY});
  }, [openTerminalWindow, setPendingCompletion]);

  const openProjectLogin = React.useCallback(() => openGithubLogin('projects'), [openGithubLogin]);

  const handleOpenGithubFromDesktop = React.useCallback(() => {
    if (githubAccount !== undefined) {
      openGithubAccountWindow();
      return;
    }
    openGithubLogin('home');
  }, [githubAccount, openGithubAccountWindow, openGithubLogin]);

  const logoutGithubAccount = React.useCallback(() => {
    if (githubAccount === undefined) {
      setWindows(current => current.filter(win => win.id !== 'win-github-account'));
      setActiveWindowId(undefined);
      return;
    }
    const marker = `HORUS_GITHUB_LOGOUT_COMPLETE_${nextSessionRequestId('github-logout')}`;
    setPendingCompletion({kind: 'github-logout', marker});
    setGithubAccountError(undefined);
    const command = `gh auth logout --hostname github.com --user ${shellQuote(githubAccount.username)} && ${printHiddenMarker(marker)}`;
    openTerminalWindow({
      title: 'GitHub Logout',
      eyebrow: 'GITHUB / LOGOUT',
      command: buildZshCommand(command),
      toolchain: 'github',
      completionMarker: marker,
    }, {returnTo: 'home', cwd: WORKSPACE_PROJECTS_DIRECTORY});
  }, [githubAccount, openTerminalWindow, setPendingCompletion]);

  const openGithubLoginBrowser = React.useCallback(async (url: string, code?: string) => {
    if (code !== undefined) {
      await copyTextToClipboard(code).catch(() => false);
    }
    await openGithubDeviceLoginUrl(url);
  }, []);

  const handleLaunchAction = React.useCallback((action: DesktopLaunchAction) => {
    if (action === 'files') {
      openFilesWindow();
      return;
    }
    if (action === 'settings') {
      openSettingsWindow();
      return;
    }
    if (action === 'shell') {
      openTerminalWindow(
        {title: 'Bare terminal', eyebrow: 'SHELL', command: BARE_SHELL_COMMAND, toolchain: 'shell'},
        {cwd: WORKSPACE_PROJECTS_DIRECTORY},
      );
      return;
    }
    openProjectsWindow(HARNESS_TARGETS[action]);
  }, [openFilesWindow, openProjectsWindow, openSettingsWindow, openTerminalWindow]);

  const handleFocusWindow = React.useCallback((windowId: string) => {
    const target = windowsRef.current.find(win => win.id === windowId);
    if (target === undefined) return;
    if (target.state === 'hibernated') {
      const toolchain = target.toolchain ?? 'shell';
      const resumeCmd = buildResumeCommand(toolchain, target.cwd);
      const relaunch = () => {
        if (!appMountedRef.current) return;
        const seq = ++windowSeqRef.current;
        setWindows(current =>
          current.map(win =>
            win.id === windowId
              ? {
                  ...win,
                  state: 'active',
                  sessionId: undefined,
                  command: resumeCmd,
                  hibernatedAtMs: undefined,
                  resumedFromPark: true,
                  limitRefused: undefined,
                  startedAtMs: Date.now(),
                  instanceKey: seq,
                }
              : win.state === 'active'
                ? {...win, state: 'minimized'}
                : win,
          ),
        );
        setActiveWindowId(windowId);
      };
      if (isHeavyBunHarness(toolchain)) {
        void maybeHibernateForLaunch(toolchain, windowId).then(relaunch);
        return;
      }
      relaunch();
      return;
    }
    setWindows(current =>
      current.map(win =>
        win.id === windowId
          ? {...win, state: 'active'}
          : win.state === 'active'
            ? {...win, state: 'minimized'}
            : win,
      ),
    );
    setActiveWindowId(windowId);
  }, [maybeHibernateForLaunch]);

  const handleMinimizeWindow = React.useCallback((windowId: string) => {
    const win = windowsRef.current.find(candidate => candidate.id === windowId);
    if (win === undefined) {
      setActiveWindowId(undefined);
      return;
    }
    const pending = pendingCompletionRef.current;
    if (win.kind === 'terminal' && pending !== undefined && pending.marker === win.completionMarker) {
      if (pending.kind !== 'github-login') return;
      setPendingCompletion(undefined);
      setWindows(current => current.filter(candidate => candidate.id !== windowId));
      setActiveWindowId(win.returnTo === 'projects' && windowsRef.current.some(c => c.id === 'win-projects') ? 'win-projects' : undefined);
      return;
    }
    setWindows(current =>
      current.map(candidate =>
        candidate.id === windowId && candidate.state !== 'hibernated'
          ? {...candidate, state: 'minimized'}
          : candidate,
      ),
    );
    setActiveWindowId(current => (current === windowId ? undefined : current));
  }, [setPendingCompletion]);

  const handleCloseWindow = React.useCallback((windowId: string) => {
    const win = windowsRef.current.find(candidate => candidate.id === windowId);
    if (win === undefined) {
      setActiveWindowId(undefined);
      return;
    }
    const pending = pendingCompletionRef.current;
    if (win.kind === 'terminal' && pending !== undefined && pending.marker === win.completionMarker) {
      if (pending.kind !== 'github-login') return;
      setPendingCompletion(undefined);
    }
    if (win.kind === 'terminal' && win.sessionId !== undefined) {
      void sessionClient.stopSession(nextSessionRequestId('close-window'), win.sessionId, 'user_stop');
    }
    setWindows(current => current.filter(candidate => candidate.id !== windowId));
    setCloneError(current => (current?.windowId === windowId ? {...current, windowId: undefined} : current));
    if (win.kind === 'add-user') {
      if (windowsRef.current.some(candidate => candidate.id === 'win-user')) {
        setActiveWindowId('win-user');
      } else {
        setActiveWindowId(undefined);
      }
      return;
    }
    setActiveWindowId(current => (current === windowId ? undefined : current));
  }, [sessionClient, setPendingCompletion]);

  const leaveActiveTerminal = React.useCallback(() => {
    const win = activeWindowRef.current;
    if (win === undefined || win.kind !== 'terminal') {
      setActiveWindowId(undefined);
      return;
    }
    const pending = pendingCompletionRef.current;
    if (pending !== undefined && pending.marker === win.completionMarker) {
      // Clone and logout hold the terminal until their marker or a failure.
      if (pending.kind !== 'github-login') return;
      setPendingCompletion(undefined);
    }
    if (win.returnTo === 'projects' && windowsRef.current.some(candidate => candidate.id === 'win-projects')) {
      setWindows(current =>
        current.map(candidate =>
          candidate.id === win.id
            ? {...candidate, state: 'minimized'}
            : candidate.id === 'win-projects'
              ? {...candidate, state: 'active'}
              : candidate,
        ),
      );
      setActiveWindowId('win-projects');
      return;
    }
    if (win.returnTo === 'files' && windowsRef.current.some(candidate => candidate.id === 'win-files')) {
      setWindows(current =>
        current.map(candidate =>
          candidate.id === win.id
            ? {...candidate, state: 'minimized'}
            : candidate.id === 'win-files'
              ? {...candidate, state: 'active'}
              : candidate,
        ),
      );
      setActiveWindowId('win-files');
      return;
    }
    handleMinimizeWindow(win.id);
  }, [handleMinimizeWindow, setPendingCompletion]);

  const handleHardwareBack = React.useCallback(() => {
    const win = activeWindowRef.current;
    if (win === undefined) return;
    if (win.kind === 'terminal') {
      leaveActiveTerminal();
      return;
    }
    handleCloseWindow(win.id);
  }, [handleCloseWindow, leaveActiveTerminal]);

  useHardwareBack(route === 'desktop' && activeWindowId !== undefined, handleHardwareBack);

  /** The picker has done its job once a session opens or is switched to; it must not hold a window slot. */
  const closeProjectsPicker = React.useCallback(() => {
    setWindows(current => current.filter(win => win.id !== 'win-projects'));
  }, []);

  const switchFromProjectsPicker = React.useCallback((windowId: string) => {
    closeProjectsPicker();
    handleFocusWindow(windowId);
  }, [closeProjectsPicker, handleFocusWindow]);

  const addProject = React.useCallback((name: string) => {
    const directory = workspaceProjectDirectory(name);
    if (directory === undefined || selectedHarness === undefined) return;
    manualWorkspaceRefreshRef.current += 1;
    const project = {name, path: directory, modifiedMs: Date.now()};
    setCloneError(undefined);
    setProjects(current => [...current.filter(item => item.path !== directory), project]);
    recordProjectOpened(selectedHarness.toolchain, name);
    setPickerState(prev => ({...prev, folderDraft: '', newSheetOpen: false, selectedKey: projectSelectionKey(project)}));
    closeProjectsPicker();
    openTerminalWindow(harnessSessionTarget(selectedHarness, name, directory), {cwd: directory});
  }, [closeProjectsPicker, openTerminalWindow, recordProjectOpened, selectedHarness]);

  const beginProjectClone = React.useCallback((source: string, name: string, kind: 'github' | 'url') => {
    const directory = workspaceProjectDirectory(name);
    if (directory === undefined || selectedHarness === undefined) return;
    manualWorkspaceRefreshRef.current += 1;
    setWindows(wins => wins.filter(win => win.preserveAfterExit !== true));
    setCloneError(undefined);
    const marker = `HORUS_PROJECT_CLONE_COMPLETE_${nextSessionRequestId('clone')}`;
    const command = buildProjectCloneCommand(source, directory, marker, kind);
    const windowId = openTerminalWindow({
      title: `Clone or reuse ${name}`,
      eyebrow: 'BARE TERMINAL / CLONE',
      command: buildZshCommand(command),
      toolchain: kind === 'github' ? 'github' : 'shell',
      returnTo: 'projects',
      completionMarker: marker,
    }, {returnTo: 'projects', cwd: directory});
    setPendingCompletion({
      kind: 'clone',
      marker,
      name,
      source,
      cloneKind: kind,
      directory,
      windowId,
      harness: selectedHarness,
    });
  }, [openTerminalWindow, selectedHarness, setPendingCompletion]);

  const cloneProject = React.useCallback((url: string, name: string) => {
    beginProjectClone(url, name, 'url');
  }, [beginProjectClone]);

  const handleRetryClone = React.useCallback((error: ProjectCloneError) => {
    beginProjectClone(error.source, error.name, error.kind);
  }, [beginProjectClone]);

  const refreshGithubRepositories = React.useCallback(async () => {
    if (projectLoadingRef.current) {
      queuedGithubRefreshRef.current = true;
      return;
    }
    projectLoadingRef.current = true;
    setProjectLoading(true);
    setGithubError(undefined);
    // With no list on screen, show pages as they arrive; otherwise the current
    // (often cached) list stays until the new one is complete.
    let showProgress = !projectsRef.current.some(item => item.remote !== undefined);
    let accountPublished = false;
    const publishAccount = (account: GithubAccount) => {
      if (accountPublished) return;
      accountPublished = true;
      setGithubAccount(account);
      setProjectConnected(true);
      void saveGithubAccount(account);
      const shown = githubListRef.current;
      if (shown !== undefined && shown.username !== account.username) {
        // Another login's repositories must not stay up while this one loads.
        githubListRef.current = undefined;
        showProgress = true;
        setGithubRepositoriesLoaded(false);
        setProjects(current => current.filter(item => item.remote === undefined));
      }
    };
    const publishProgress = (progress: GithubRepositoryListProgress) => {
      if (!showProgress) return;
      setProjects(current => [...current.filter(item => item.remote === undefined), ...progress.repositories]);
    };
    try {
      const result = await listGithubRepositories(undefined, publishAccount, publishProgress);
      if (result.kind === 'success') {
        const fetchedAtMs = Date.now();
        githubListRef.current = {username: result.account.username, fetchedAtMs};
        setGithubRepositoriesLoaded(true);
        publishAccount(result.account);
        setProjects(current => {
          const localProjects = current.filter(item => item.remote === undefined);
          return [...localProjects, ...result.repositories];
        });
        void saveGithubRepositoryCache(result.account.username, result.repositories, fetchedAtMs);
      } else {
        if (result.account !== undefined) publishAccount(result.account);
        setGithubError({
          message: githubRepositoryError(result.errorCode, result.outputIssue),
          authBroken: isGithubAuthBroken(result.errorCode, result.outputIssue),
        });
      }
    } catch {
      setGithubError({
        message: 'Could not load GitHub repositories. Refresh and try again.',
        authBroken: false,
      });
    } finally {
      projectLoadingRef.current = false;
      setProjectLoading(false);
      if (queuedGithubRefreshRef.current) {
        queuedGithubRefreshRef.current = false;
        if (appMountedRef.current) void refreshGithubRepositoriesRef.current().catch(() => undefined);
      }
    }
  }, []);
  refreshGithubRepositoriesRef.current = refreshGithubRepositories;

  const refreshManualWorkspaces = React.useCallback(async () => {
    const refreshId = ++manualWorkspaceRefreshRef.current;
    setLocalProjectsLoading(true);
    setLocalProjectsError(undefined);
    try {
      const result = await listGuestDirectory('workspace', ['projects']);
      if (refreshId !== manualWorkspaceRefreshRef.current || !appMountedRef.current) return;
      if (result.kind === 'error') {
        if (result.errorCode === 'not_found') {
          setProjects(current => current.filter(project => project.remote !== undefined));
        } else {
          setLocalProjectsError('Horus could not read /workspace/projects. Try again.');
        }
        return;
      }
      const manualProjects: ProjectSummary[] = result.entries
        .filter(entry => entry.kind === 'directory' && workspaceProjectDirectory(entry.name) !== undefined)
        .map(entry => ({
          name: entry.name,
          path: `${WORKSPACE_PROJECTS_DIRECTORY}/${entry.name}`,
          ...(entry.lastModifiedMs !== undefined ? {modifiedMs: entry.lastModifiedMs} : {}),
        }));
      setProjects(current => [
        ...manualProjects,
        ...current.filter(project => project.remote !== undefined),
      ]);
      if (manualProjects.length > 0) {
        const localKeys = new Set(manualProjects.map(projectSelectionKey));
        const preferred = pickPreferredLocalKey(manualProjects, selectedHarnessRef.current?.toolchain);
        setPickerState(prev => pickerStateAfterLocalRefresh(prev, localKeys, preferred));
      }
    } catch {
      if (refreshId === manualWorkspaceRefreshRef.current && appMountedRef.current) {
        setLocalProjectsError('Horus could not read /workspace/projects. Try again.');
      }
    } finally {
      if (refreshId === manualWorkspaceRefreshRef.current && appMountedRef.current) {
        setLocalProjectsLoading(false);
      }
    }
  }, [pickPreferredLocalKey]);

  React.useEffect(() => {
    if (autoRefresh === undefined) return;
    const isProjectsActive = route === 'desktop' && activeWindow?.kind === 'projects';
    const isHomeActive = route === 'desktop' && activeWindow === undefined;
    if (autoRefresh.route === 'projects' && !isProjectsActive) return;
    if (autoRefresh.route === 'home' && !isHomeActive) return;
    setAutoRefresh(undefined);
    if (autoRefresh.route === 'projects') {
      void refreshManualWorkspaces().catch(() => undefined).finally(() => {
        if (autoRefresh.github && activeWindowRef.current?.kind === 'projects') {
          refreshGithubRepositories().catch(() => undefined);
        }
      });
      return;
    }
    void refreshGithubRepositories().catch(() => undefined);
  }, [activeWindow, autoRefresh, refreshGithubRepositories, refreshManualWorkspaces, route]);

  const openExistingProject = React.useCallback((project: ProjectSummary) => {
    if (project.remote !== undefined) {
      beginProjectClone(project.path, project.name, 'github');
      return;
    }
    const directory = workspaceProjectDirectory(project.name);
    if (directory === undefined || selectedHarness === undefined) return;
    setCloneError(undefined);
    recordProjectOpened(selectedHarness.toolchain, project.name);
    closeProjectsPicker();
    openTerminalWindow(harnessSessionTarget(selectedHarness, project.name, directory), {cwd: directory});
  }, [beginProjectClone, closeProjectsPicker, openTerminalWindow, recordProjectOpened, selectedHarness]);

  const failPendingCompletion = React.useCallback((marker: string, capturedOutput?: string) => {
    const pending = pendingCompletionRef.current;
    if (pending === undefined || pending.marker !== marker) return;
    setPendingCompletion(undefined);
    if (pending.kind === 'github-logout') {
      setWindows(current => current.filter(win => win.completionMarker !== marker));
      setGithubAccountError('GitHub logout failed. The account is still connected.');
      openGithubAccountWindow(true);
      return;
    }
    if (pending.kind === 'github-login') return;
    setWindows(current =>
      current.map(win =>
        win.id === pending.windowId
          ? {
              ...win,
              completionMarker: undefined,
              preserveAfterExit: true,
              ...(capturedOutput !== undefined && capturedOutput.length > 0 ? {capturedOutput} : {}),
            }
          : win,
      ),
    );
    setCloneError({
      name: pending.name,
      source: pending.source,
      kind: pending.cloneKind,
      windowId: pending.windowId,
      message: 'Nothing was opened. The terminal shows git’s error.',
    });
    setPickerState(prev => ({
      ...prev,
      source: pending.cloneKind === 'github' ? 'github' : 'local',
      newSheetOpen: false,
    }));
    // Part of the clone may have landed; show what is on disk now.
    void refreshManualWorkspaces().catch(() => undefined);
  }, [openGithubAccountWindow, refreshManualWorkspaces, setPendingCompletion]);

  const onTerminalCompletion = React.useCallback(() => {
    const win = activeWindowRef.current;
    const marker = win?.completionMarker;
    const pending = pendingCompletionRef.current;
    if (marker === undefined || pending === undefined || pending.marker !== marker) return;
    if (pending.kind === 'github-login') {
      setPendingCompletion(undefined);
      setWindows(current => current.filter(candidate => candidate.id !== win?.id));
      if (pending.returnTo === 'projects') {
        setGithubError(undefined);
        setPickerState(prev => ({...prev, source: 'github', newSheetOpen: false}));
        setAutoRefresh({route: 'projects', github: true});
        if (windowsRef.current.some(candidate => candidate.id === 'win-projects')) {
          setActiveWindowId('win-projects');
        } else if (selectedHarness !== undefined) {
          openProjectsWindow(selectedHarness);
          setPickerState(prev => ({...prev, source: 'github', newSheetOpen: false}));
        } else {
          setActiveWindowId(undefined);
        }
        return;
      }
      setActiveWindowId(undefined);
      void refreshGithubRepositories().catch(() => undefined);
      return;
    }
    if (pending.kind === 'github-logout') {
      // Keep the terminal held until the saved account is cleared; the
      // rendered state is released together with the window close below.
      pendingCompletionRef.current = undefined;
      const release = () => setPendingCompletionState(current => (current?.marker === marker ? undefined : current));
      clearStoredGithubAccount().then(cleared => {
        release();
        setWindows(current => current.filter(candidate => candidate.id !== win?.id));
        if (!cleared) {
          setGithubAccountError('GitHub logged out, but Horus could not clear its saved account details.');
          openGithubAccountWindow(true);
          return;
        }
        setGithubAccount(undefined);
        setProjectConnected(false);
        setGithubRepositoriesLoaded(false);
        // The native account clear also dropped the cached repository list.
        githubListRef.current = undefined;
        setProjects(current => current.filter(project => project.remote === undefined));
        setGithubAccountError(undefined);
        setWindows(current => current.filter(candidate => candidate.id !== 'win-github-account'));
        setActiveWindowId(undefined);
      });
      return;
    }
    manualWorkspaceRefreshRef.current += 1;
    const project: ProjectSummary = {name: pending.name, path: pending.directory, modifiedMs: Date.now()};
    setProjects(current => [...current.filter(item => item.path !== pending.directory), project]);
    setCloneError(undefined);
    recordProjectOpened(pending.harness.toolchain, pending.name);
    setPickerState(prev => ({
      ...prev,
      urlDraft: '',
      folderDraft: '',
      newSheetOpen: false,
      selectedKey: projectSelectionKey(project),
    }));
    setPendingCompletion(undefined);
    setWindows(current => current.filter(candidate => candidate.id !== win?.id && candidate.id !== 'win-projects'));
    openTerminalWindow(harnessSessionTarget(pending.harness, pending.name, pending.directory), {cwd: pending.directory});
  }, [openGithubAccountWindow, openProjectsWindow, openTerminalWindow, recordProjectOpened, refreshGithubRepositories, selectedHarness, setPendingCompletion]);

  const onTerminalCommandFailure = React.useCallback((capturedOutput?: string) => {
    const marker = activeWindowRef.current?.completionMarker;
    if (marker !== undefined) failPendingCompletion(marker, capturedOutput);
  }, [failPendingCompletion]);

  const onTerminalCommandFailureOutput = React.useCallback((capturedOutput: string) => {
    const targetId = activeWindowRef.current?.id;
    if (targetId === undefined || capturedOutput.length === 0) return;
    setWindows(current =>
      current.map(win =>
        win.id === targetId ? {...win, capturedOutput} : win,
      ),
    );
  }, []);

  const handleSessionStarted = React.useCallback((windowId: string, sessionId: string) => {
    setWindows(current =>
      current
        // A session sync may have already added this session as its own window.
        .filter(win => win.id === windowId || win.id !== `session-${sessionId}`)
        .map(win =>
          win.id === windowId && win.kind === 'terminal'
            ? {
                ...win,
                sessionId,
                resumedFromPark: undefined,
                limitRefused: undefined,
                ...(win.id === activeWindowIdRef.current ? {state: 'active' as const} : {}),
              }
            : win,
        ),
    );
  }, []);

  const handleSessionLimitRefused = React.useCallback((windowId: string) => {
    setWindows(current =>
      current.map(win => (win.id === windowId && win.sessionId === undefined ? {...win, limitRefused: true} : win)),
    );
  }, []);

  // A start refused at the app limit holds no session. Once the user leaves
  // its window, a reopened parked app parks again and a new launch goes away,
  // so neither counts as running nor reopens on the refusal.
  React.useEffect(() => {
    if (!windows.some(win => win.limitRefused === true && win.id !== activeWindowId)) return;
    setWindows(current =>
      current.flatMap(win => {
        if (win.limitRefused !== true || win.id === activeWindowId || win.sessionId !== undefined) return [win];
        if (win.resumedFromPark !== true) return [];
        return [{
          ...win,
          state: 'hibernated' as const,
          limitRefused: undefined,
          resumedFromPark: undefined,
          hibernatedAtMs: Date.now(),
        }];
      }),
    );
  }, [activeWindowId, windows]);

  const readOomSummary = React.useCallback(async (sessionId: string): Promise<string | undefined> => {
    const diag = await readLastOomDiagnostic(sessionId);
    if (diag === null || !diag.likelyOom) return undefined;
    return formatOomDiagnosticSummary(diag);
  }, []);

  const importDownloadedRootfs = React.useCallback(() => {
    void (async () => {
      const previousError = bootError;
      setBootState('installing');
      const imported = await importRootfs(IMPORT_REQUEST_ID);
      if (!appMountedRef.current) return;
      if (imported.kind === 'success') {
        // Bootstrap re-checks the runtime and finds it ready.
        setRetryCount(value => value + 1);
        return;
      }
      setBootState('error');
      setBootError(imported.errorCode === 'import_cancelled' ? previousError : imported.errorCode);
    })();
  }, [bootError]);

  const handleConfirmDesktopLogout = React.useCallback(async () => {
    const ok = await logout();
    if (!ok) {
      throw new Error('Could not stop active sessions. Try again.');
    }
  }, [logout]);

  // When each window was last brought to the front, so a dock tap can reopen
  // the most recently used window of that harness.
  const windowLastActiveRef = React.useRef(new Map<string, number>());
  React.useEffect(() => {
    const stamps = windowLastActiveRef.current;
    if (activeWindowId !== undefined) stamps.set(activeWindowId, Date.now());
    for (const id of stamps.keys()) {
      if (!windows.some(win => win.id === id)) stamps.delete(id);
    }
  }, [activeWindowId, windows]);

  const windowEntries = React.useMemo(
    () =>
      windows.map(win =>
        toWindowEntry(win, activeWindowId, windowLastActiveRef.current.get(win.id)),
      ),
    [activeWindowId, windows],
  );

  const otherUsers = React.useMemo(
    () => (profile === null || signedInUser === undefined
      ? undefined
      : profile.users.filter(candidate => candidate.distro !== signedInUser.distro)),
    [profile, signedInUser],
  );

  const runningSessionsByPath = React.useMemo(() => {
    const map = new Map<string, string>();
    const toolchain = selectedHarness?.toolchain;
    if (toolchain === undefined) return map;
    for (const win of windows) {
      if (
        win.kind === 'terminal' &&
        win.state !== 'hibernated' &&
        win.toolchain === toolchain &&
        win.cwd !== undefined &&
        !map.has(win.cwd)
      ) {
        map.set(win.cwd, win.id);
      }
    }
    return map;
  }, [selectedHarness?.toolchain, windows]);

  const handleSessionLimitChange = React.useCallback((limit: number) => {
    setMemoryPolicy(current => ({...current, maxConcurrentSessions: limit}));
  }, []);

  if (__DEV__ && devOnboardingPreview) {
    return <OnboardingScreen actions={devOnboardingActions} rootfsInstalled={false} />;
  }
  if (route === 'boot') {
    return <LoadingScreen onDebugTerminal={__DEV__ ? openDebugTerminal : undefined} onImport={importDownloadedRootfs} onRetry={() => setRetryCount(value => value + 1)} status={bootState} detail={bootError} />;
  }
  if (!__DEV__ && route === 'login' && profile !== null) {
    return <LoginScreen error={profileError} initialUser={loginUser} notice={lockNotice} onLogin={login} users={profile.users} />;
  }
  if ((profile === null && !__DEV__) || (!__DEV__ && route === 'onboarding')) {
    return <OnboardingScreen actions={onboardingActions} rootfsInstalled={runtimeReady} />;
  }

  const heldCompletion = activeWindow?.kind === 'terminal' &&
    activeWindow.completionMarker !== undefined &&
    pendingCompletion?.marker === activeWindow.completionMarker
    ? pendingCompletion.kind
    : undefined;
  const clonePending = heldCompletion === 'clone';
  const logoutPending = heldCompletion === 'github-logout';
  const completionPending = clonePending || logoutPending;

  let windowContent: React.ReactNode = null;
  if (activeWindow !== undefined) {
    if (activeWindow.kind === 'settings') {
      windowContent = (
        <SessionSettingsScreen
          appVersion={appVersion}
          githubAccount={githubAccount}
          initialPage={settingsInitialPage}
          onPageChange={setSettingsInitialPage}
          onBack={() => handleCloseWindow(activeWindow.id)}
          onMemoryPolicyChange={setMemoryPolicy}
          onOpenAccount={openUserWindow}
          onOpenGithub={handleOpenGithubFromDesktop}
          onPreviewOnboarding={
            __DEV__
              ? () => {
                  handleCloseWindow(activeWindow.id);
                  setDevOnboardingPreview(true);
                }
              : undefined
          }
          onSessionLimitChange={handleSessionLimitChange}
          user={signedInUser}
        />
      );
    } else if (activeWindow.kind === 'user' && profile !== null && signedInUser !== undefined) {
      windowContent = (
        <UserAccountScreen
          onAddUser={openAddUserWindow}
          onBack={() => handleCloseWindow(activeWindow.id)}
          onLogout={() => logout()}
          onSwitchTo={next => logout(next)}
          onUpdateUser={async updated => {
            const result = await updateUserProfile(updated);
            if (result.kind === 'success') {
              setProfile({users: profile.users.map(candidate => candidate.distro === updated.distro ? updated : candidate)});
            }
            return result;
          }}
          user={signedInUser}
          users={profile.users}
        />
      );
    } else if (activeWindow.kind === 'add-user' && profile !== null) {
      windowContent = (
        <AddUserScreen
          existingUsers={profile.users}
          onBack={() => handleCloseWindow(activeWindow.id)}
          onCreated={user => {
            setProfile({users: [...profile.users, user].sort((a, b) => a.distro.localeCompare(b.distro))});
            handleCloseWindow(activeWindow.id);
          }}
        />
      );
    } else if (activeWindow.kind === 'github-account' && githubAccount !== undefined) {
      windowContent = (
        <GithubAccountScreen
          account={githubAccount}
          error={githubAccountError}
          localProjectNames={projects.filter(project => project.remote === undefined).map(project => project.name)}
          onBack={() => handleCloseWindow(activeWindow.id)}
          onLogout={logoutGithubAccount}
          onOpenRepo={(repository, harness) => openProjectsWindow(HARNESS_TARGETS[harness], repository.fullName)}
        />
      );
    } else if (activeWindow.kind === 'projects') {
      windowContent = (
        <ProjectHubScreen
          cloneError={cloneError}
          connected={projectConnected}
          githubError={githubError}
          githubRepositoriesLoaded={githubRepositoriesLoaded}
          githubUsername={githubAccount?.username}
          lastOpenedAtByName={
            selectedHarness?.toolchain !== undefined
              ? lastOpenedByHarness[selectedHarness.toolchain]
              : undefined
          }
          loadingRepos={projectLoading}
          localError={localProjectsError}
          localLoading={localProjectsLoading}
          onBack={() => handleCloseWindow(activeWindow.id)}
          onCloneRepo={cloneProject}
          onConfirmConnected={() => { void refreshGithubRepositories(); }}
          onCreateProject={addProject}
          onLogin={openProjectLogin}
          onOpenProject={openExistingProject}
          onPickerStateChange={setPickerState}
          onRefreshRepos={() => { void refreshGithubRepositories(); }}
          onRetryClone={handleRetryClone}
          onRetryLocal={() => { void refreshManualWorkspaces(); }}
          onShowCloneOutput={handleFocusWindow}
          onSwitchToWindow={switchFromProjectsPicker}
          pickerState={pickerState}
          projects={projects}
          runningSessionsByPath={runningSessionsByPath}
          toolName={selectedHarness?.title ?? 'Harness'}
        />
      );
    } else if (activeWindow.kind === 'files') {
      windowContent = (
        <FileExplorerScreen
          initialLocation={activeWindow.filesLocation}
          onBack={() => handleCloseWindow(activeWindow.id)}
          onLocationChange={handleFilesLocationChange}
          onOpenInTerminal={openFolderInTerminal}
          onSubtitleChange={handleFilesSubtitleChange}
        />
      );
    } else if (activeWindow.kind === 'terminal') {
      windowContent = (
        <TerminalScreen
          key={activeWindow.instanceKey}
          client={sessionClient}
          embedded
          theme={theme}
          onSessionStarted={sessionId => handleSessionStarted(activeWindow.id, sessionId)}
          onSessionLimitRefused={() => handleSessionLimitRefused(activeWindow.id)}
          onTitleChange={title => handleTerminalTitleChange(activeWindow.id, title)}
          readOomSummary={readOomSummary}
          onBack={completionPending ? undefined : leaveActiveTerminal}
          onGithubDeviceLogin={openGithubLoginBrowser}
          onHome={completionPending ? undefined : leaveActiveTerminal}
          onCompletion={onTerminalCompletion}
          onCommandFailure={onTerminalCommandFailure}
          onCommandFailureOutput={onTerminalCommandFailureOutput}
          frozenOutput={activeWindow.preserveAfterExit === true ? (activeWindow.capturedOutput ?? 'No terminal output was captured.') : undefined}
          screenEyebrow={clonePending ? 'CLONING / WAIT' : logoutPending ? 'GITHUB / LOGOUT / WAIT' : activeWindow.eyebrow}
          screenTitle={activeWindow.title}
          sessionCommand={activeWindow.command}
          existingSessionId={activeWindow.sessionId}
          otherWindowSessionIds={otherWindowSessionIds}
          desktopWindows={windowEntries}
          runtimeReady={runtimeReady}
          stopSessionOnUnmount={activeWindow.completionMarker !== undefined}
          toolchain={activeWindow.toolchain ?? 'shell'}
          completionMarker={activeWindow.completionMarker}
        />
      );
    }
  }

  return (
    <DesktopShell
      accountIntro={profile?.accountIntro === true ? {
        addableDistro: LINUX_DISTROS.find(distro => !profile.users.some(candidate => candidate.distro === distro)),
        onOpen: openUserWindow,
        onDismiss: () => {
          void dismissAccountIntro();
          setProfile({users: profile.users});
        },
      } : undefined}
      activeWindowId={activeWindowId}
      appVersion={appVersion}
      canCloseActiveWindow={!completionPending}
      canMinimizeActiveWindow={!completionPending}
      githubAccount={githubAccount}
      hibernationNotice={hibernationNotice}
      maxWindows={memoryPolicy.maxConcurrentSessions}
      onCloseWindow={handleCloseWindow}
      onConfirmLogout={handleConfirmDesktopLogout}
      onDismissHibernationNotice={dismissHibernationNotice}
      onFocusWindow={handleFocusWindow}
      onLaunch={handleLaunchAction}
      onMinimizeWindow={handleMinimizeWindow}
      onOpenAccount={openUserWindow}
      onOpenGithub={handleOpenGithubFromDesktop}
      onOpenMemorySettings={openMemorySettings}
      onSwitchDistro={otherUsers !== undefined && otherUsers.length > 0 ? next => { void logout(next); } : undefined}
      otherUsers={otherUsers}
      user={signedInUser}
      windows={windowEntries}>
      {windowContent}
    </DesktopShell>
  );
}

function App(): React.JSX.Element {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}

export default App;
