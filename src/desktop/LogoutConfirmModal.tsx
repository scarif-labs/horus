import React from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';
import {InteractivePressable} from '../ui/InteractivePressable';
import {UI_FONT_FAMILY} from '../ui/typography';
import {useTheme} from './ThemeContext';

export type LogoutConfirmModalProps = Readonly<{
  visible: boolean;
  activeWindowCount: number;
  busy?: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
}>;

/**
 * OS confirmation dialog shown before stopping active desktop sessions and
 * returning to the Horus lock / login screen.
 */
export function LogoutConfirmModal({
  visible,
  activeWindowCount,
  busy = false,
  error,
  onCancel,
  onConfirm,
}: LogoutConfirmModalProps): React.JSX.Element | null {
  const theme = useTheme();
  if (!visible) return null;

  const sessionCount = Math.max(0, Math.trunc(activeWindowCount));
  const summaryText =
    sessionCount > 0
      ? `Logging out stops ${sessionCount} active ${sessionCount === 1 ? 'session' : 'sessions'} and returns to the lock screen.`
      : 'Logging out locks Horus and returns to the login screen.';

  return (
    <View style={[StyleSheet.absoluteFill, styles.overlay]} testID="logout-confirm-modal">
      <View
        style={[
          styles.card,
          {backgroundColor: theme.surfaceStrong, borderColor: theme.border},
        ]}>
        <Text style={[styles.eyebrow, {color: theme.danger}]}>LOG OUT &amp; LOCK</Text>
        <Text style={[styles.title, {color: theme.ink}]}>End desktop session?</Text>
        <Text style={[styles.body, {color: theme.muted}]}>{summaryText}</Text>

        {error ? (
          <Text style={[styles.error, {color: theme.danger}]} testID="logout-error">
            {error}
          </Text>
        ) : null}

        <View style={styles.actions}>
          <InteractivePressable
            accessibilityRole="button"
            disabled={busy}
            onPress={onCancel}
            style={[
              styles.button,
              {backgroundColor: theme.panelRaised, borderColor: theme.borderSolid},
              busy && styles.disabled,
            ]}
            testID="logout-cancel">
            <Text style={[styles.cancelText, {color: theme.ink}]}>Cancel</Text>
          </InteractivePressable>

          <InteractivePressable
            accessibilityRole="button"
            disabled={busy}
            onPress={onConfirm}
            style={[
              styles.button,
              styles.confirmButton,
              {borderColor: theme.danger},
              busy && styles.disabled,
            ]}
            testID="logout-confirm">
            {busy ? (
              <ActivityIndicator color={theme.danger} size="small" />
            ) : (
              <Text style={[styles.confirmText, {color: theme.danger}]}>Log Out</Text>
            )}
          </InteractivePressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.64)',
    elevation: 20,
    justifyContent: 'center',
    padding: 20,
    zIndex: 50,
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    maxWidth: 360,
    padding: 18,
    width: '100%',
  },
  eyebrow: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  title: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 16,
    fontWeight: '800',
    marginTop: 6,
  },
  body: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 8,
  },
  error: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 10,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'flex-end',
    marginTop: 18,
  },
  button: {
    alignItems: 'center',
    borderRadius: 9,
    borderWidth: 1,
    height: 38,
    justifyContent: 'center',
    minWidth: 92,
    paddingHorizontal: 14,
  },
  confirmButton: {
    backgroundColor: 'rgba(255, 135, 149, 0.12)',
  },
  disabled: {
    opacity: 0.55,
  },
  cancelText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '700',
  },
  confirmText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '800',
  },
});
