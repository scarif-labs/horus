import React from 'react';
import {AppState, Modal, StyleSheet} from 'react-native';
import {
  readRemoteAccess,
  remoteAccessStatusLabel,
  revokeRemoteComputer,
  setRemoteAccessEnabled,
  type RemoteAccessResult,
  type RemoteAccessSnapshot,
} from '../remote/remoteAccess';
import {HorusButton} from './controls/HorusButton';
import {Notice} from './controls/Notice';
import {ConfirmDialog} from './Dialogs';
import {SettingsAction, SettingsRow, SettingsSection, SettingsSwitch} from './SettingsList';

type RemoteAccessPanelProps = Readonly<{
  read?: () => Promise<RemoteAccessResult>;
  setEnabled?: (enabled: boolean) => Promise<RemoteAccessResult>;
  revoke?: (fingerprint: string) => Promise<RemoteAccessResult>;
}>;

type PairedComputer = RemoteAccessSnapshot['computers'][number];

const TRANSITION_POLL_MS = 1500;
const STEADY_POLL_MS = 5000;

export function RemoteAccessPanel({
  read = readRemoteAccess,
  setEnabled = setRemoteAccessEnabled,
  revoke = revokeRemoteComputer,
}: RemoteAccessPanelProps): React.JSX.Element {
  const [snapshot, setSnapshot] = React.useState<RemoteAccessSnapshot | undefined>();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(false);
  const [confirmComputer, setConfirmComputer] = React.useState<PairedComputer | undefined>();
  const mountedRef = React.useRef(true);

  const apply = React.useCallback((result: RemoteAccessResult): boolean => {
    if (!mountedRef.current) return false;
    if (result.kind === 'success') {
      setSnapshot(result.snapshot);
      setError(false);
      return true;
    }
    setError(true);
    return false;
  }, []);

  const refresh = React.useCallback(() => {
    read()
      .then(apply)
      .catch(() => {
        if (mountedRef.current) setError(true);
      });
  }, [apply, read]);

  React.useEffect(() => {
    mountedRef.current = true;
    refresh();
    return () => {
      mountedRef.current = false;
    };
  }, [refresh]);

  // Follow the server closely while it installs or starts. Otherwise check
  // now and then: a paired computer can turn it off (`horus stop`) or on
  // (`horus pair`) while this screen is open.
  const transitioning =
    snapshot?.enabled === true &&
    (snapshot.state === 'starting' ||
      snapshot.state === 'installing' ||
      snapshot.state === 'stopped');
  React.useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      if (timer !== undefined) return;
      timer = setInterval(() => {
        read().then(apply).catch(() => undefined);
      }, transitioning ? TRANSITION_POLL_MS : STEADY_POLL_MS);
    };
    const stop = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };
    if (AppState.currentState !== 'background') start();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        read().then(apply).catch(() => undefined);
        start();
      } else {
        stop();
      }
    });
    return () => {
      sub.remove();
      stop();
    };
  }, [apply, read, transitioning]);

  const run = React.useCallback(
    async (action: () => Promise<RemoteAccessResult>): Promise<boolean> => {
      if (busy) return false;
      setBusy(true);
      try {
        return apply(await action());
      } catch {
        if (mountedRef.current) setError(true);
        return false;
      } finally {
        if (mountedRef.current) setBusy(false);
      }
    },
    [apply, busy],
  );

  const handleConfirmRevoke = React.useCallback(async () => {
    if (confirmComputer === undefined) return;
    const ok = await run(() => revoke(confirmComputer.fingerprint));
    if (ok && mountedRef.current) {
      setConfirmComputer(undefined);
    }
  }, [confirmComputer, revoke, run]);

  const enabled = snapshot?.enabled === true;
  const computers = snapshot?.computers ?? [];
  const confirmLabelName =
    confirmComputer === undefined
      ? ''
      : confirmComputer.label === ''
        ? 'Unnamed key'
        : confirmComputer.label;

  return (
    <>
      <SettingsSection
        footer={
          error ? (
            <Notice
              actions={(
                <HorusButton
                  disabled={busy}
                  label="Retry"
                  onPress={refresh}
                  testID="remote-access-retry"
                  variant="secondary"
                />
              )}
              body="Could not update remote access. Try again."
              style={styles.notice}
              testID="remote-access-error"
              title="Remote access unavailable"
              tone="danger"
            />
          ) : (
            'Optional. Run `horus pair` on a computer connected over USB to get a shell here over SSH. Only computers paired with your Horus password can log in, and nothing listens on Wi-Fi.'
          )
        }
        testID="remote-access-panel"
        title="SSH OVER USB">
        <SettingsRow
          detail={
            snapshot === undefined
              ? error
                ? 'Unavailable'
                : 'Loading…'
              : remoteAccessStatusLabel(snapshot)
          }
          detailTestID="remote-access-status"
          icon="laptop"
          label="Use from a computer"
          right={(
            <SettingsSwitch
              accessibilityLabel={enabled ? 'Turn off remote access' : 'Turn on remote access'}
              disabled={snapshot === undefined || busy}
              onPress={() => {
                void run(() => setEnabled(!enabled));
              }}
              testID="remote-access-toggle"
              value={enabled}
            />
          )}
        />
        {computers.map(computer => {
          const displayName = computer.label === '' ? 'Unnamed key' : computer.label;
          return (
            <SettingsRow
              detail={computer.fingerprint}
              detailMono
              key={computer.fingerprint}
              label={displayName}
              right={(
                <SettingsAction
                  accessibilityLabel={`Revoke ${displayName}`}
                  disabled={busy}
                  label="Revoke"
                  onPress={() => setConfirmComputer(computer)}
                  testID="remote-access-revoke"
                  tone="danger"
                />
              )}
              testID="remote-access-computer"
            />
          );
        })}
      </SettingsSection>

      {confirmComputer !== undefined ? (
        <Modal
          animationType="fade"
          onRequestClose={() => {
            if (!busy) setConfirmComputer(undefined);
          }}
          transparent
          visible>
          <ConfirmDialog
            body={`${confirmLabelName} (${confirmComputer.fingerprint}) won’t be able to connect over SSH until you pair it again.`}
            busy={busy}
            cancelTestID="remote-access-revoke-cancel"
            confirmLabel="Revoke"
            confirmTestID="remote-access-revoke-confirm-button"
            destructive
            error={error ? 'Could not revoke this computer. Try again.' : undefined}
            onCancel={() => setConfirmComputer(undefined)}
            onConfirm={() => {
              void handleConfirmRevoke();
            }}
            testID="remote-access-revoke-confirm"
            title={`Revoke ${confirmLabelName}?`}
            visible
          />
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  notice: {
    marginTop: 12,
  },
});
