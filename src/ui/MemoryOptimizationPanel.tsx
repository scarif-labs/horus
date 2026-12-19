import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {useTheme} from '../desktop/ThemeContext';
import {
  readMemoryPolicyResult,
  writeMemoryPolicyResult,
  type LowMemoryMode,
  type MemoryPolicy,
  type MemoryPolicyPatch,
  type MemoryPolicyResult,
} from '../desktop/desktopPreferences';
import {readDeviceSnapshot, type DeviceSnapshot} from '../device/deviceSnapshot';
import {
  TERMINAL_SESSION_LIMIT_MAX,
  TERMINAL_SESSION_LIMIT_MIN,
  type SessionSettings,
} from '../terminal/session/sessionSettings';
import {HorusButton} from './controls/HorusButton';
import {Notice} from './controls/Notice';
import {Segmented} from './controls/Segmented';
import {
  SettingsRow,
  SettingsSection,
  SettingsSectionTitle,
  SettingsSwitch,
} from './SettingsList';
import {UI_FONT_FAMILY} from './typography';

const ONE_MIB = 1024 * 1024;
const ONE_GIB = 1024 * ONE_MIB;
const SIX_GIB = 6 * ONE_GIB;

function formatRamBytes(bytes: number): string {
  if (bytes >= ONE_GIB) {
    return `${(bytes / ONE_GIB).toFixed(1)} GB`;
  }
  return `${Math.max(1, Math.round(bytes / ONE_MIB))} MB`;
}

function limitLabel(limit: number): string {
  return limit === 1 ? '1 app' : `${limit} apps`;
}

export function lowRamModeLabel(mode: LowMemoryMode): string {
  if (mode === 'on') return 'Always';
  if (mode === 'off') return 'Never';
  return 'Auto';
}

export type MemoryOptimizationPanelProps = Readonly<{
  /** Legacy fallback reader; prefer readPolicyResult to surface load failures. */
  readPolicy?: () => Promise<MemoryPolicy>;
  /** Legacy fallback writer; prefer savePolicyResult to surface save failures. */
  savePolicy?: (patch: MemoryPolicyPatch) => Promise<MemoryPolicy>;
  readPolicyResult?: () => Promise<MemoryPolicyResult>;
  savePolicyResult?: (patch: MemoryPolicyPatch) => Promise<MemoryPolicyResult>;
  readSnapshot?: () => Promise<DeviceSnapshot | null>;
  onPolicyChange?: (policy: MemoryPolicy) => void;
  /** Optional Apps-at-once controls rendered together on the Memory & apps page. */
  sessionSettings?: SessionSettings;
  sessionLoading?: boolean;
  sessionSaving?: boolean;
  sessionError?: string;
  onSelectSessionLimit?: (limit: number) => void;
  onRetrySessionSettings?: () => void;
}>;

/**
 * Elevated Layout A for Memory & apps:
 * 1. Full-width RAM usage meter card
 * 2. Memory saver card (recessed Auto / Always / Never pill + live caption)
 * 3. Multitasking grouped card (inline Apps at once [1][2][3][4] + Nap idle AI apps switch)
 */
export function MemoryOptimizationPanel({
  readPolicy,
  savePolicy,
  readPolicyResult,
  savePolicyResult,
  readSnapshot = readDeviceSnapshot,
  onPolicyChange,
  sessionSettings,
  sessionLoading = false,
  sessionSaving = false,
  sessionError,
  onSelectSessionLimit,
  onRetrySessionSettings,
}: MemoryOptimizationPanelProps): React.JSX.Element {
  const theme = useTheme();
  const [policy, setPolicy] = React.useState<MemoryPolicy | undefined>();
  const [snapshot, setSnapshot] = React.useState<DeviceSnapshot | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [policyError, setPolicyError] = React.useState<string | undefined>();
  const mountedRef = React.useRef(true);

  const loadPolicy = React.useCallback(async (): Promise<MemoryPolicyResult> => {
    if (readPolicyResult !== undefined) return readPolicyResult();
    if (readPolicy !== undefined) {
      try {
        return {kind: 'success', policy: await readPolicy()};
      } catch {
        return {kind: 'error'};
      }
    }
    return readMemoryPolicyResult();
  }, [readPolicy, readPolicyResult]);

  const persistPolicy = React.useCallback(
    async (patch: MemoryPolicyPatch): Promise<MemoryPolicyResult> => {
      if (savePolicyResult !== undefined) return savePolicyResult(patch);
      if (savePolicy !== undefined) {
        try {
          return {kind: 'success', policy: await savePolicy(patch)};
        } catch {
          return {kind: 'error'};
        }
      }
      return writeMemoryPolicyResult(patch);
    },
    [savePolicy, savePolicyResult],
  );

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setPolicyError(undefined);
    const [policyResult, loadedSnapshot] = await Promise.all([
      loadPolicy(),
      readSnapshot().catch(() => null),
    ]);
    if (!mountedRef.current) return;
    setSnapshot(loadedSnapshot);
    if (policyResult.kind === 'success') {
      setPolicy(policyResult.policy);
      onPolicyChange?.(policyResult.policy);
    } else {
      setPolicyError('Could not read memory settings on this device. Try again.');
    }
    setLoading(false);
  }, [loadPolicy, onPolicyChange, readSnapshot]);

  React.useEffect(() => {
    mountedRef.current = true;
    void refresh();
    return () => {
      mountedRef.current = false;
    };
  }, [refresh]);

  const applyPatch = React.useCallback(
    async (patch: MemoryPolicyPatch) => {
      if (saving || policy === undefined) return;
      setSaving(true);
      setPolicyError(undefined);
      const result = await persistPolicy(patch);
      if (!mountedRef.current) return;
      if (result.kind === 'success') {
        setPolicy(result.policy);
        onPolicyChange?.(result.policy);
      } else {
        setPolicyError('Could not save this memory setting. Try again.');
      }
      setSaving(false);
    },
    [onPolicyChange, persistPolicy, policy, saving],
  );

  const selectLowRamMode = React.useCallback(
    (mode: LowMemoryMode) => {
      if (saving || policy === undefined || mode === policy.lowMemoryMode) return;
      void applyPatch({lowMemoryMode: mode});
    },
    [applyPatch, policy, saving],
  );

  const toggleAutoHibernate = React.useCallback(() => {
    if (saving || policy === undefined) return;
    void applyPatch({autoHibernateIdle: !policy.autoHibernateIdle});
  }, [applyPatch, policy, saving]);

  const totalBytes =
    (policy?.totalMemoryBytes ?? 0) > 0
      ? policy!.totalMemoryBytes
      : (snapshot?.totalMemoryBytes ?? 0);
  const freeBytes =
    (policy?.availMemoryBytes ?? 0) > 0
      ? policy!.availMemoryBytes
      : (snapshot?.freeMemoryBytes ?? 0);

  const usedRatio =
    totalBytes > 0 && freeBytes >= 0
      ? Math.max(0.04, Math.min(1, (totalBytes - freeBytes) / totalBytes))
      : 0;

  const totalRamLabel =
    loading && totalBytes <= 0
      ? 'Checking memory…'
      : totalBytes > 0
        ? `${formatRamBytes(totalBytes)} RAM`
        : undefined;
  const freeRamLabel =
    totalBytes > 0 && freeBytes > 0 ? `${formatRamBytes(freeBytes)} free` : undefined;

  const isLowRamPhone = totalBytes > 0 && totalBytes <= SIX_GIB;
  const lowRamOptions = React.useMemo(
    () => [
      {
        value: 'auto' as const,
        label: 'Auto',
        accessibilityLabel: 'Auto, recommended',
        testID: 'settings-low-ram-auto',
      },
      {
        value: 'on' as const,
        label: 'Always',
        accessibilityLabel: 'Always save memory',
        testID: 'settings-low-ram-on',
      },
      {
        value: 'off' as const,
        label: 'Never',
        accessibilityLabel: 'Never cap memory',
        testID: 'settings-low-ram-off',
      },
    ],
    [],
  );

  const activeLowRamCaption =
    policy === undefined
      ? 'Checking current memory saver mode…'
      : policy.lowMemoryMode === 'on'
        ? 'Always uses smaller caches and scrollback on every phone. Applies to new apps.'
        : policy.lowMemoryMode === 'off'
          ? 'Never caps memory — faster, but Android may close apps if RAM runs out.'
          : isLowRamPhone
            ? 'Auto saves memory on phones with 6 GB or less, like this one. Applies to new apps.'
            : 'Auto saves memory on phones with 6 GB or less. Applies to new apps.';

  const sessionLimitOptions = React.useMemo(
    () =>
      Array.from(
        {length: TERMINAL_SESSION_LIMIT_MAX - TERMINAL_SESSION_LIMIT_MIN + 1},
        (_, index) => {
          const limit = index + TERMINAL_SESSION_LIMIT_MIN;
          return {
            value: limit,
            label: String(limit),
            accessibilityLabel: limitLabel(limit),
            testID: `settings-session-limit-${limit}`,
          };
        },
      ),
    [],
  );

  const controlsDisabled = loading || saving || policy === undefined;
  const sessionLimitDetail = sessionLoading
    ? 'Loading…'
    : sessionSettings === undefined
      ? 'Unavailable'
      : `Up to ${limitLabel(sessionSettings.maxConcurrentSessions)}`;

  return (
    <View testID="settings-memory-optimization">
      {totalRamLabel !== undefined ? (
        <View
          style={[
            styles.ramCard,
            {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
          ]}>
          <View style={styles.ramHeader}>
            <Text
              style={[styles.ramTotal, {color: theme.ink}]}
              testID="settings-memory-summary">
              {totalRamLabel}
            </Text>
            {freeRamLabel !== undefined ? (
              <Text
                style={[
                  styles.ramFree,
                  {color: usedRatio > 0.85 ? theme.warning : theme.muted},
                ]}>
                {freeRamLabel}
              </Text>
            ) : null}
          </View>
          {usedRatio > 0 ? (
            <View style={[styles.ramMeter, {backgroundColor: theme.inset}]}>
              <View
                style={[
                  styles.ramFill,
                  {
                    backgroundColor: usedRatio > 0.85 ? theme.warning : theme.accent,
                    width: `${Math.round(usedRatio * 100)}%`,
                  },
                ]}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {policyError !== undefined ? (
        <Notice
          actions={
            !loading ? (
              <HorusButton
                compact
                label="Retry"
                onPress={() => {
                  void refresh();
                }}
                testID="settings-memory-retry"
                variant="secondary"
              />
            ) : undefined
          }
          body={policyError}
          style={styles.notice}
          testID="settings-memory-error"
          title="Memory settings unavailable"
          tone="danger"
        />
      ) : null}

      <View style={styles.block}>
        <SettingsSectionTitle title="MEMORY SAVER" />
        <View
          style={[
            styles.card,
            {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
          ]}>
          <Segmented
            disabled={controlsDisabled}
            onChange={selectLowRamMode}
            options={lowRamOptions}
            role="radiogroup"
            value={policy?.lowMemoryMode}
          />
          <Text
            style={[styles.caption, {color: theme.muted}]}
            testID="settings-low-ram-caption">
            {activeLowRamCaption}
          </Text>
        </View>
      </View>

      <SettingsSection
        footer={
          sessionError !== undefined ? (
            <Notice
              actions={
                !sessionLoading && onRetrySessionSettings !== undefined ? (
                  <HorusButton
                    compact
                    label="Retry"
                    onPress={onRetrySessionSettings}
                    testID="settings-retry"
                    variant="secondary"
                  />
                ) : undefined
              }
              body={sessionError}
              bodyTestID="settings-error"
              style={styles.noticeTop}
              testID="settings-error-notice"
              title="Could not update app limit"
              tone="danger"
            />
          ) : onSelectSessionLimit !== undefined ? (
            'Opening more apps than the limit asks you to close one first. Lowering it closes nothing that is already running.'
          ) : undefined
        }
        insetDivider={13}
        title="MULTITASKING">
        {onSelectSessionLimit !== undefined ? (
          <SettingsRow
            detail={sessionLimitDetail}
            detailTestID="settings-session-limit-current"
            label="Apps at once"
            right={(
              <Segmented
                compact
                disabled={sessionLoading || sessionSaving || sessionSettings === undefined}
                onChange={onSelectSessionLimit}
                options={sessionLimitOptions}
                role="radiogroup"
                value={sessionSettings?.maxConcurrentSessions}
              />
            )}
          />
        ) : null}
        <SettingsRow
          detail="Parks idle Claude or OpenCode when RAM is tight or the app limit is full. Tap in Windows to resume."
          label="Nap idle AI apps"
          right={(
            <SettingsSwitch
              accessibilityLabel="Nap idle AI apps"
              disabled={controlsDisabled}
              onPress={toggleAutoHibernate}
              testID="settings-auto-hibernate"
              value={policy?.autoHibernateIdle === true}
            />
          )}
        />
      </SettingsSection>
    </View>
  );
}

const styles = StyleSheet.create({
  ramCard: {
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 14,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  ramHeader: {
    alignItems: 'baseline',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  ramTotal: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
  },
  ramFree: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
  },
  ramMeter: {
    borderRadius: 4,
    height: 5,
    overflow: 'hidden',
    width: '100%',
  },
  ramFill: {
    borderRadius: 4,
    height: '100%',
  },
  notice: {
    marginBottom: 12,
  },
  noticeTop: {
    marginTop: 10,
  },
  block: {
    marginBottom: 2,
  },
  card: {
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  caption: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 17,
    marginHorizontal: 2,
    marginTop: 9,
  },
});
