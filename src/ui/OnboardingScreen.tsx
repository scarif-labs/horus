import React from 'react';
import type {RootfsInstallProgressResponse} from '../native/NativeTerminalRuntime';
import {DISTRO_NAMES, type LinuxDistro, type NewProfileUser} from '../profile/profileStore';
import type {AccountBeat} from './AccountBeats';
import {useAccountDraft} from './AccountForm';
import {DEFAULT_BACKGROUND_PERMISSION_ACTIONS} from './BackgroundPermissions';
import type {BackgroundDownloadPill} from './onboarding/FirstBootShell';
import {
  AccountStep,
  EnvironmentStep,
  PermissionsStep,
  SetupAndKeysStep,
  WelcomeStep,
} from './onboarding/OnboardingSteps';
import type {
  OnboardingActions,
  OnboardingPermissions,
  ProfileSetupResult,
  RootfsSetupResult,
  RootfsState,
} from './onboarding/types';
import {useHardwareBack} from './useHardwareBack';

export type {
  OnboardingActions,
  OnboardingPermissions,
  ProfileSetupResult,
  RootfsSetupResult,
};

export type OnboardingScreenProps = Readonly<{
  /** True when Alpine is already installed and active, e.g. after a profile reset. */
  rootfsInstalled: boolean;
  actions: OnboardingActions;
  permissions?: OnboardingPermissions;
}>;

type OnboardingStep = 'welcome' | 'distro' | 'account' | 'permissions' | 'setup';
const STEPS: readonly OnboardingStep[] = ['welcome', 'distro', 'account', 'permissions', 'setup'];

/** Formats native rootfs download/extract telemetry into a concise status line. */
export function onboardingRootfsInstallDetail(
  progress: RootfsInstallProgressResponse | undefined,
  allowedRequestIds: readonly string[],
): string | undefined {
  if (
    progress?.status !== 'working' ||
    progress.requestId === undefined ||
    !allowedRequestIds.includes(progress.requestId)
  ) {
    return undefined;
  }
  switch (progress.stage) {
    case 'checking':
      return 'Checking Linux files…';
    case 'download': {
      const downloaded = progress.downloadedBytes;
      const total = progress.totalBytes;
      return typeof downloaded === 'number' &&
        typeof total === 'number' &&
        Number.isFinite(downloaded) &&
        Number.isFinite(total) &&
        total > 0
        ? `Downloading Linux… ${Math.min(100, Math.max(0, Math.floor((downloaded * 100) / total)))}%`
        : 'Downloading Linux…';
    }
    case 'verify':
      return 'Checking the download…';
    case 'extract':
      return 'Unpacking Linux…';
    case 'probe':
      return 'Checking Linux can start…';
    case 'promote':
      return 'Finishing installation…';
    default:
      return undefined;
  }
}

function backgroundDownloadPill(
  distro: LinuxDistro,
  rootfs: RootfsState,
  detail: string | undefined,
): BackgroundDownloadPill | undefined {
  const name = DISTRO_NAMES[distro];
  if (rootfs.kind === 'idle') return undefined;
  if (rootfs.kind === 'ready') return {status: 'ready', label: `${name} ready`};
  if (rootfs.kind === 'failed') return {status: 'failed', label: 'Retry in setup'};
  const pct = detail?.match(/(\d{1,3})%/);
  if (pct !== undefined && pct !== null) {
    return {status: 'working', label: `${name} · ${pct[1]}%`};
  }
  if (detail?.toLowerCase().includes('unpack')) {
    return {status: 'working', label: 'Unpacking…'};
  }
  if (detail?.toLowerCase().includes('check')) {
    return {status: 'working', label: 'Verifying…'};
  }
  return {status: 'working', label: `Fetching ${name}…`};
}

/**
 * First Boot — Pocket OS Setup Assistant in five beats:
 *   1. Wake hero + interactive agent showcase
 *   2. Linux distribution (Alpine / Debian) + live theme & desktop layout preview
 *   3. Local OS user in two halves: seal carousel + username, then password
 *   4. Background permissions (notifications & unrestricted battery)
 *   5. Unified provisioning + interactive terminal keybar playground → Boot into Horus
 *
 * The rootfs download begins as soon as the user confirms step 2, running in
 * the background with a live status capsule while they finish steps 3 and 4.
 */
export function OnboardingScreen({
  rootfsInstalled,
  actions,
  permissions = DEFAULT_BACKGROUND_PERMISSION_ACTIONS,
}: OnboardingScreenProps): React.JSX.Element {
  const [step, setStep] = React.useState<OnboardingStep>('welcome');
  const [distro, setDistro] = React.useState<LinuxDistro>('alpine');
  const [user, setUser] = React.useState<NewProfileUser | undefined>();
  const account = useAccountDraft();
  const [accountBeat, setAccountBeat] = React.useState<AccountBeat>('name');
  const clearAccountError = account.clearError;
  // An Alpine left over from a profile reset counts as installed; any other choice installs.
  const [rootfs, setRootfs] = React.useState<RootfsState>({kind: 'idle'});
  const [rootfsProgress, setRootfsProgress] = React.useState<string | undefined>();
  const rootfsRef = React.useRef(rootfs);
  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Poll native download/extract telemetry while the rootfs installs.
  React.useEffect(() => {
    const read = actions.readRootfsProgress;
    if (rootfs.kind !== 'working' || read === undefined) {
      setRootfsProgress(undefined);
      return undefined;
    }
    let active = true;
    const poll = () => {
      read()
        .then(line => {
          if (active && mountedRef.current) setRootfsProgress(line);
        })
        .catch(() => undefined);
    };
    poll();
    const timer = setInterval(poll, 500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [actions.readRootfsProgress, rootfs.kind]);

  const runRootfs = React.useCallback(
    (source: 'download' | 'import', target: LinuxDistro) => {
      const current = rootfsRef.current;
      if (current.kind === 'working' || current.kind === 'ready') return;
      const update = (next: RootfsState) => {
        rootfsRef.current = next;
        if (mountedRef.current) setRootfs(next);
      };
      if (source === 'download' && target === 'alpine' && rootfsInstalled) {
        update({kind: 'ready'});
        return;
      }
      update({kind: 'working', source});
      const run = source === 'download' ? actions.installRootfs : actions.importRootfs;
      run(target)
        .catch((): RootfsSetupResult => ({kind: 'error', errorCode: 'internal_error'}))
        .then(result => {
          if (result.kind === 'success') {
            update({kind: 'ready'});
          } else if (result.errorCode === 'import_cancelled' && current.kind === 'failed') {
            // Backing out of the file picker keeps the reason the download failed.
            update(current);
          } else {
            update({kind: 'failed', errorCode: result.errorCode});
          }
        });
    },
    [actions.importRootfs, actions.installRootfs, rootfsInstalled],
  );

  const chooseDistro = React.useCallback(() => {
    runRootfs('download', distro);
    setStep('account');
  }, [distro, runRootfs]);

  const submitAccount = React.useCallback(() => {
    const draft = account.validate();
    if (draft === undefined) return;
    setUser({...draft, distro});
    setStep('permissions');
  }, [account, distro]);

  const goBack = React.useCallback(() => {
    if (step === 'distro') setStep('welcome');
    else if (step === 'account' && accountBeat === 'password') {
      clearAccountError();
      setAccountBeat('name');
    }
    // The download for the chosen distribution has started; it cannot switch now.
    else if (step === 'account') return true;
    else if (step === 'permissions') setStep('account');
    else return false;
    return true;
  }, [accountBeat, clearAccountError, step]);
  useHardwareBack(true, goBack);

  const stepNumber = STEPS.indexOf(step) + 1;
  const bgStatus = backgroundDownloadPill(distro, rootfs, rootfsProgress);

  switch (step) {
    case 'welcome':
      return <WelcomeStep onContinue={() => setStep('distro')} />;
    case 'distro':
      return (
        <EnvironmentStep
          distro={distro}
          onBack={() => setStep('welcome')}
          onChoose={setDistro}
          onContinue={chooseDistro}
          step={stepNumber}
        />
      );
    case 'account':
      return (
        <AccountStep
          backgroundStatus={bgStatus}
          beat={accountBeat}
          distro={distro}
          draft={account}
          onBeatChange={setAccountBeat}
          onSubmit={submitAccount}
          step={stepNumber}
        />
      );
    case 'permissions':
      return (
        <PermissionsStep
          backgroundStatus={bgStatus}
          onBack={() => setStep('account')}
          onContinue={() => setStep('setup')}
          permissions={permissions}
          step={stepNumber}
        />
      );
    case 'setup':
      return user === undefined ? (
        <WelcomeStep onContinue={() => setStep('account')} />
      ) : (
        <SetupAndKeysStep
          actions={actions}
          distro={distro}
          onDone={actions.done}
          onRootfs={source => runRootfs(source, distro)}
          rootfs={rootfs}
          rootfsProgress={rootfsProgress}
          step={stepNumber}
          user={user}
        />
      );
  }
}
