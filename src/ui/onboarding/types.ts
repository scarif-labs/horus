import type {OnboardingSetupOutcome} from '../../profile/onboardingSetup';
import type {LinuxDistro, NewProfileUser} from '../../profile/profileStore';
import type {DownloadSources} from '../../terminal/downloadSources';
import type {BackgroundPermissionActions} from '../BackgroundPermissions';

export type OnboardingPermissions = BackgroundPermissionActions;

export type RootfsSetupResult =
  | Readonly<{kind: 'success'}>
  | Readonly<{kind: 'error'; errorCode: string}>;

export type ProfileSetupResult = OnboardingSetupOutcome;

export type OnboardingActions = Readonly<{
  /** Downloads and installs the pinned rootfs of [distro], and makes it active. */
  installRootfs: (distro: LinuxDistro) => Promise<RootfsSetupResult>;
  /** Installs a rootfs archive for [distro] the user picks from storage. */
  importRootfs: (distro: LinuxDistro) => Promise<RootfsSetupResult>;
  /** The latest native rootfs download/extract line, e.g. "Downloading Linux… 42%". */
  readRootfsProgress?: () => Promise<string | undefined>;
  /** The latest package progress while tools install, e.g. "Installing packages… 64%". */
  readToolsProgress?: () => Promise<string | undefined>;
  /** Installs the shell's tools (unless skipped) and creates the user. */
  saveProfile: (
    user: NewProfileUser,
    options: Readonly<{skipTools: boolean; onToolsReady: () => void}>,
  ) => Promise<ProfileSetupResult>;
  readDownloadSources: () => Promise<DownloadSources>;
  /** Resolves false when the sources could not be saved. */
  saveDownloadSources: (sources: DownloadSources) => Promise<boolean>;
  /** Leaves onboarding for the desktop. */
  done: () => void;
}>;

export type RootfsState =
  | Readonly<{kind: 'idle' | 'ready'}>
  | Readonly<{kind: 'working'; source: 'download' | 'import'}>
  | Readonly<{kind: 'failed'; errorCode: string}>;
