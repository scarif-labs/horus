import React from 'react';
import {ActivityIndicator, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useTheme} from '../desktop/ThemeContext';
import {ScreenShell} from '../screen/ScreenShell';
import {DISTRO_NAMES, LINUX_DISTROS, saveUserProfile, type LinuxDistro, type ProfileUser} from '../profile/profileStore';
import {rootfsForDistro} from '../terminal/distroContract';
import {installRootfs} from '../terminal/runtimeStatus';
import nativeTerminalRuntime, {type RootfsInstallProgressResponse} from '../native/NativeTerminalRuntime';
import {AccountBeats, type AccountBeat} from './AccountBeats';
import {useAccountDraft, type AccountDraft} from './AccountForm';
import {authStyles} from './AuthScreenLayout';
import {BrandBackButton, uiColors} from './brand';
import {EntryIcon} from './EntryIcon';
import {InteractivePressable as Pressable} from './InteractivePressable';
import {ProfileAvatar} from './ProfileAvatar';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from './typography';
import {useHardwareBack} from './useHardwareBack';

const ADD_USER_REQUEST_ID = 'horus-add-user-1';
// The profile icon at the size the password step showed it.
const IDENTITY_SIZE = 118;
// Where the bar rests once Linux is installed and the user is being saved.
const CREATE_FRACTION = 0.98;

/** What the install is doing, and how far along the whole install is (0–1) when known. */
export type AddUserInstallProgress = Readonly<{label: string; fraction: number; percent?: number}>;

// Where each stage sits on the one bar; the download fills most of it.
const STAGE_SPAN: Readonly<Record<string, readonly [number, number]>> = {
  checking: [0, 0.03],
  download: [0.03, 0.7],
  verify: [0.7, 0.76],
  extract: [0.76, 0.88],
  probe: [0.88, 0.94],
  promote: [0.94, 0.97],
};

export function addUserInstallDetail(progress: RootfsInstallProgressResponse | undefined): string | undefined {
  const current = addUserInstallProgress(progress);
  return current === undefined ? undefined : current.percent === undefined ? current.label : `${current.label} ${current.percent}%`;
}

export function addUserInstallProgress(progress: RootfsInstallProgressResponse | undefined): AddUserInstallProgress | undefined {
  if (progress?.status !== 'working' || progress.requestId !== ADD_USER_REQUEST_ID) return undefined;
  const span = STAGE_SPAN[progress.stage ?? ''];
  if (span === undefined) return undefined;
  switch (progress.stage) {
    case 'download': {
      const downloaded = progress.downloadedBytes;
      const total = progress.totalBytes;
      if (typeof downloaded === 'number' && typeof total === 'number' && Number.isFinite(downloaded) && Number.isFinite(total) && total > 0) {
        const percent = Math.min(100, Math.max(0, Math.floor(downloaded * 100 / total)));
        return {label: 'Downloading Linux…', fraction: span[0] + (span[1] - span[0]) * percent / 100, percent};
      }
      return {label: 'Downloading Linux…', fraction: span[0]};
    }
    case 'checking': return {label: 'Checking Linux files…', fraction: span[0]};
    case 'verify': return {label: 'Checking the download…', fraction: span[0]};
    case 'extract': return {label: 'Unpacking Linux…', fraction: span[0]};
    case 'probe': return {label: 'Checking Linux can start…', fraction: span[0]};
    case 'promote': return {label: 'Finishing installation…', fraction: span[0]};
    default: return undefined;
  }
}

export type AddUserActions = Readonly<{
  /** Installs [distro]'s rootfs beside the active one, without switching new sessions to it. */
  installBeside: (distro: LinuxDistro) => Promise<Readonly<{kind: 'success'}> | Readonly<{kind: 'error'; errorCode: string}>>;
  readInstallProgress?: () => Promise<AddUserInstallProgress | undefined>;
  createUser: (user: ProfileUser & Readonly<{password: string}>) => Promise<Readonly<{kind: 'success'}> | Readonly<{kind: 'error'; code: string}>>;
}>;

const DEFAULT_ACTIONS: AddUserActions = {
  installBeside: async distro => {
    const entry = rootfsForDistro(distro);
    if (entry === undefined) return {kind: 'error', errorCode: 'invalid_request'};
    const installed = await installRootfs(ADD_USER_REQUEST_ID, undefined, {rootfsId: entry.rootfsId, makeActive: false});
    return installed.kind === 'success' ? {kind: 'success'} : {kind: 'error', errorCode: installed.errorCode};
  },
  readInstallProgress: async () => addUserInstallProgress(await nativeTerminalRuntime?.readRootfsInstallProgress()),
  createUser: saveUserProfile,
};

type AddUserScreenProps = Readonly<{
  existingUsers: readonly ProfileUser[];
  onBack: () => void;
  onCreated: (user: ProfileUser) => void;
  actions?: AddUserActions;
}>;

type Progress =
  | Readonly<{kind: 'form'}>
  | Readonly<{kind: 'installing' | 'creating'; draft: AccountDraft}>
  | Readonly<{kind: 'failed'; draft: AccountDraft; stage: 'install' | 'create'; errorCode: string; message: string}>;

type TaskStatus = 'waiting' | 'working' | 'done' | 'failed';

function installFailureMessage(name: string, errorCode: string): string {
  switch (errorCode) {
    case 'download_failed':
      return `Couldn’t download ${name}. Check your connection, then try again.`;
    case 'digest_mismatch':
      return `The downloaded ${name} image failed its integrity check. Try the download again.`;
    case 'extraction_failed':
      return `Horus couldn’t unpack ${name}. Free up storage if needed, then try again.`;
    case 'probe_failed':
      return `${name} failed its startup checks. Try the installation again.`;
    case 'runtime_busy':
      return `${name} is in use. Close its terminals and turn off SSH access, then try again.`;
    case 'install_in_progress':
      return `Another Linux installation is still running. Wait for it to finish, then try again.`;
    case 'promote_failed':
      return `Horus couldn’t finish setting up ${name}. Check available storage, then try again.`;
    case 'runtime_unavailable':
    case 'unavailable':
      return `The Linux installer isn’t available. Reopen Horus and try again.`;
    default:
      return `${name} couldn’t be installed.`;
  }
}

function createFailureMessage(name: string, errorCode: string): string {
  switch (errorCode) {
    case 'duplicate_username':
      return 'That username is already in use. Go back to the form and choose another.';
    case 'invalid_username':
      return 'That username can’t be used for a Linux account. Go back to the form and choose another.';
    case 'invalid_password':
      return 'That password can’t be used. Go back to the form and choose a password between 4 and 128 characters.';
    case 'invalid_avatar':
      return 'That avatar couldn’t be saved. Go back to the form and choose another.';
    case 'exists':
      return `A ${name} user already exists. Return to Account and refresh the user list.`;
    case 'unavailable':
      return 'The Linux user store isn’t available. Reopen Horus and try again.';
    default:
      return `Horus couldn’t create the ${name} user.`;
  }
}

/**
 * Adds the user for the distribution that has none: the same seal,
 * username, and password as onboarding. The distribution installs beside the
 * current one; the new user switches to it by signing in.
 */
export function AddUserScreen({existingUsers, onBack, onCreated, actions = DEFAULT_ACTIONS}: AddUserScreenProps): React.JSX.Element {
  const distro = LINUX_DISTROS.find(candidate => !existingUsers.some(user => user.distro === candidate));
  const theme = useTheme();
  const account = useAccountDraft(existingUsers.map(user => user.username));
  const [beat, setBeat] = React.useState<AccountBeat>('name');
  const installBeside = actions.installBeside;
  const [progress, setProgress] = React.useState<Progress>({kind: 'form'});
  const [installProgress, setInstallProgress] = React.useState<AddUserInstallProgress | undefined>();
  const mountedRef = React.useRef(true);
  const installedDistroRef = React.useRef<LinuxDistro | undefined>(undefined);
  // A failure keeps the bar where it stopped.
  const lastFractionRef = React.useRef(0);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const busy = progress.kind === 'installing' || progress.kind === 'creating';
  React.useEffect(() => {
    const read = actions.readInstallProgress;
    if (progress.kind !== 'installing' || read === undefined) {
      setInstallProgress(undefined);
      return undefined;
    }
    let active = true;
    const poll = () => { read().then(value => { if (active) setInstallProgress(value); }).catch(() => undefined); };
    poll();
    const timer = setInterval(poll, 500);
    return () => { active = false; clearInterval(timer); };
  }, [actions.readInstallProgress, progress.kind]);
  const clearAccountError = account.clearError;
  useHardwareBack(true, () => {
    if (busy) return true;
    if (progress.kind === 'form' && beat === 'password') {
      clearAccountError();
      setBeat('name');
    } else {
      onBack();
    }
    return true;
  });

  const createUser = React.useCallback(async (draft: AccountDraft) => {
    if (distro === undefined) return;
    const name = DISTRO_NAMES[distro];
    setProgress({kind: 'creating', draft});
    const user: ProfileUser = {distro, username: draft.username, avatar: draft.avatar};
    const created = await actions.createUser({...user, password: draft.password}).catch(() => ({kind: 'error', code: 'internal_error'} as const));
    if (!mountedRef.current) return;
    if (created.kind !== 'success') {
      setProgress({kind: 'failed', draft, stage: 'create', errorCode: created.code, message: createFailureMessage(name, created.code)});
      return;
    }
    onCreated(user);
  }, [actions, distro, onCreated]);

  const run = React.useCallback(async (draft: AccountDraft) => {
    if (distro === undefined) return;
    if (installedDistroRef.current !== distro) {
      const name = DISTRO_NAMES[distro];
      setProgress({kind: 'installing', draft});
      const installed = await installBeside(distro).catch(() => ({kind: 'error', errorCode: 'internal_error'} as const));
      if (!mountedRef.current) return;
      if (installed.kind !== 'success') {
        setProgress({kind: 'failed', draft, stage: 'install', errorCode: installed.errorCode, message: installFailureMessage(name, installed.errorCode)});
        return;
      }
      installedDistroRef.current = distro;
    }
    await createUser(draft);
  }, [createUser, distro, installBeside]);

  const submit = React.useCallback(() => {
    const draft = account.validate();
    if (draft !== undefined) void run(draft);
  }, [account, run]);

  // A name the store refused sends the user back to the name; anything else, to the password.
  const backToForm = (errorCode: string) => {
    setBeat(['duplicate_username', 'invalid_username', 'invalid_avatar'].includes(errorCode) ? 'name' : 'password');
    setProgress({kind: 'form'});
  };

  const header = (
    <View style={[styles.header, {borderBottomColor: theme.borderSolid}]}>
      <Text accessibilityRole="header" numberOfLines={1} style={[styles.title, {color: theme.ink}]}>
        {distro === undefined ? 'Users' : `New ${DISTRO_NAMES[distro]} user`}
      </Text>
      {busy ? null : <BrandBackButton onPress={onBack} testID="add-user-back" />}
    </View>
  );

  // The form is the same two beats as First Boot, filling the window with no scrolling.
  if (distro !== undefined && progress.kind === 'form') {
    return (
      <ScreenShell keyboardAware testID="add-user-screen">
        <View style={styles.formHeader}>{header}</View>
        <AccountBeats
          beat={beat}
          distroName={DISTRO_NAMES[distro]}
          draft={account}
          onBeatChange={setBeat}
          onSubmit={submit}
          submitLabel={`Add ${DISTRO_NAMES[distro]} user`}
          submitTestID="add-user-create"
        />
      </ScreenShell>
    );
  }

  if (distro === undefined || progress.kind === 'form') {
    return (
      <ScreenShell testID="add-user-screen">
        <ScrollView contentContainerStyle={styles.content}>
          {header}
          <Text style={styles.detail} testID="add-user-none">Every distribution already has its user.</Text>
        </ScrollView>
      </ScreenShell>
    );
  }

  const name = DISTRO_NAMES[distro];
  const {draft} = progress;
  const failed = progress.kind === 'failed';
  const installStatus: TaskStatus = progress.kind === 'installing' ? 'working'
    : progress.kind === 'creating' || (failed && progress.stage === 'create') ? 'done'
    : 'failed';
  const createStatus: TaskStatus = progress.kind === 'creating' ? 'working'
    : failed && progress.stage === 'create' ? 'failed'
    : 'waiting';
  const fraction = progress.kind === 'creating' || installStatus === 'done' ? CREATE_FRACTION
    : progress.kind === 'installing' ? installProgress?.fraction ?? 0
    : lastFractionRef.current;
  lastFractionRef.current = fraction;
  const label = progress.kind === 'installing' ? installProgress?.label ?? 'Preparing the Linux files…'
    : progress.kind === 'creating' ? `Saving ${draft.username}…`
    : progress.kind === 'failed' && progress.stage === 'install' ? `${name} couldn’t be installed` : `The ${name} user couldn’t be created`;
  const percent = progress.kind === 'installing' ? installProgress?.percent : undefined;

  return (
    <ScreenShell testID="add-user-screen">
      <View style={styles.headerPad}>{header}</View>
      <ScrollView contentContainerStyle={styles.progressContent} keyboardShouldPersistTaps="handled">
        <View accessibilityLiveRegion="polite" style={styles.body} testID={`add-user-${progress.kind}`}>
          <View style={styles.identity}>
            <ProfileAvatar avatar={draft.avatar} size={IDENTITY_SIZE} />
            <Text numberOfLines={1} style={[styles.identityName, {color: theme.ink}]} testID="add-user-username">{draft.username}</Text>
          </View>
          <View
            accessibilityLabel={failed ? label : `${label}${percent === undefined ? '' : ` ${percent}%`}`}
            accessibilityRole="progressbar"
            accessibilityValue={{max: 100, min: 0, now: Math.round(fraction * 100)}}
            style={[styles.track, {backgroundColor: theme.borderSolid}]}
            testID="add-user-progress">
            <View style={[styles.fill, {backgroundColor: failed ? uiColors.warning : theme.accent, width: `${Math.round(fraction * 100)}%`}]} />
          </View>
          <View style={styles.progressRow}>
            <Text numberOfLines={1} style={[styles.progressLabel, {color: failed ? uiColors.warning : theme.muted}]} testID="add-user-progress-label">{label}</Text>
            {percent === undefined ? null : <Text style={[styles.progressPercent, {color: theme.ink}]} testID="add-user-progress-percent">{`${percent}%`}</Text>}
          </View>
          <View style={styles.tasks}>
            <SetupTask label={`Install ${name}`} status={installStatus} testID="add-user-task-install" />
            <SetupTask label={`Create ${draft.username}`} status={createStatus} testID="add-user-task-create" />
          </View>
          {failed ? (
            <>
              <Text style={styles.failureMessage} testID="add-user-failure-message">{progress.message}</Text>
              <Text selectable style={styles.errorCode} testID="add-user-error-code">Error code: {progress.errorCode}</Text>
              <Pressable accessibilityRole="button" onPress={() => { void (progress.stage === 'install' ? run(draft) : createUser(draft)); }} style={[authStyles.button, styles.button]} testID="add-user-retry">
                <Text style={authStyles.buttonText}>TRY AGAIN</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => backToForm(progress.errorCode)} style={styles.secondary} testID="add-user-edit">
                <Text style={styles.secondaryText}>BACK TO THE FORM</Text>
              </Pressable>
            </>
          ) : (
            <Text style={[styles.note, {color: theme.subdued}]}>This can take a few minutes.</Text>
          )}
        </View>
      </ScrollView>
    </ScreenShell>
  );
}

/** One quiet line under the bar: what is done, what is running, what is next. */
function SetupTask({label, status, testID}: Readonly<{label: string; status: TaskStatus; testID: string}>): React.JSX.Element {
  return (
    <View accessibilityLabel={`${label}, ${status}`} style={styles.task} testID={`${testID}-${status}`}>
      <View style={styles.taskIcon}>
        {status === 'working' ? <ActivityIndicator color={uiColors.accent} size="small" />
          : status === 'done' ? <EntryIcon kind="check" size={14} tint={uiColors.accent} />
          : <View style={[styles.taskDot, status === 'failed' && styles.taskDotFailed]} />}
      </View>
      <Text style={[styles.taskLabel, status === 'waiting' && styles.taskLabelWaiting, status === 'failed' && styles.taskLabelFailed]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {paddingBottom: 28, paddingHorizontal: 18},
  headerPad: {paddingHorizontal: 18},
  formHeader: {paddingHorizontal: 18},
  header: {alignItems: 'center', borderBottomWidth: 1, flexDirection: 'row', minHeight: 60, paddingBottom: 8, paddingTop: 8},
  title: {flex: 1, fontFamily: UI_FONT_FAMILY, fontSize: 22, fontWeight: '800', letterSpacing: 0.2},
  progressContent: {flexGrow: 1, justifyContent: 'center', paddingBottom: 28, paddingHorizontal: 22},
  body: {alignSelf: 'center', maxWidth: 420, width: '100%'},
  identity: {alignItems: 'center', marginBottom: 34},
  identityName: {fontFamily: MONO_FONT_FAMILY, fontSize: 18, fontWeight: '700', marginTop: 12},
  track: {borderRadius: 2, height: 4, overflow: 'hidden'},
  fill: {borderRadius: 2, height: 4},
  progressRow: {alignItems: 'baseline', flexDirection: 'row', gap: 10, marginTop: 10},
  progressLabel: {flex: 1, fontFamily: UI_FONT_FAMILY, fontSize: 13},
  progressPercent: {fontFamily: MONO_FONT_FAMILY, fontSize: 13, fontWeight: '700'},
  detail: {color: uiColors.muted, fontFamily: UI_FONT_FAMILY, fontSize: 11, lineHeight: 17, marginBottom: 16, marginTop: 16},
  button: {marginTop: 18},
  tasks: {gap: 10, marginTop: 26},
  task: {alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 22},
  taskIcon: {alignItems: 'center', justifyContent: 'center', width: 18},
  taskDot: {borderColor: uiColors.border, borderRadius: 7, borderWidth: 1.5, height: 14, width: 14},
  taskDotFailed: {backgroundColor: uiColors.warning, borderColor: uiColors.warning},
  taskLabel: {color: uiColors.ink, fontFamily: UI_FONT_FAMILY, fontSize: 13},
  taskLabelWaiting: {color: uiColors.subdued},
  taskLabelFailed: {color: uiColors.warning},
  note: {fontFamily: UI_FONT_FAMILY, fontSize: 12, marginTop: 30, textAlign: 'center'},
  failureMessage: {color: uiColors.muted, fontFamily: UI_FONT_FAMILY, fontSize: 12, lineHeight: 18, marginTop: 22},
  errorCode: {color: uiColors.subdued, fontFamily: UI_FONT_FAMILY, fontSize: 10, marginTop: 8},
  secondary: {alignItems: 'center', borderColor: uiColors.border, borderRadius: 8, borderWidth: 1, justifyContent: 'center', marginTop: 10, minHeight: 46},
  secondaryText: {color: uiColors.ink, fontFamily: UI_FONT_FAMILY, fontSize: 10, fontWeight: '800', letterSpacing: 0.5},
});
