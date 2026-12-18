import React from 'react';
import {KeyboardAvoidingView, Platform, Pressable, StatusBar, StyleSheet, Text, TextInput, View} from 'react-native';
import {useTheme} from '../desktop/ThemeContext';
import {useIsInsideWindowFrame, useWindowFrameTopOffset} from '../screen/ScreenShell';
import {ActionBar} from './controls/ActionBar';
import {HorusButton} from './controls/HorusButton';
import {EntryIcon} from './EntryIcon';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from './typography';

export type ConfirmDialogProps = Readonly<{
  visible: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
  testID?: string;
  confirmTestID?: string;
  cancelTestID?: string;
}>;

/**
 * Reusable bottom-anchored confirmation dialog. Renders errors inside the card
 * so they are never hidden behind the backdrop.
 */
export function ConfirmDialog({
  visible,
  title,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  busy = false,
  error,
  onCancel,
  onConfirm,
  testID,
  confirmTestID,
  cancelTestID,
}: ConfirmDialogProps): React.JSX.Element | null {
  const theme = useTheme();
  if (!visible) return null;

  return (
    <View collapsable={false} style={[styles.backdrop, {backgroundColor: theme.modalScrim}]}>
      <Pressable
        accessibilityLabel="Dismiss dialog"
        accessibilityRole="button"
        disabled={busy}
        onPress={onCancel}
        style={styles.dismissArea}
      />
      <View
        collapsable={false}
        style={[
          styles.card,
          {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
        ]}
        testID={testID}>
        <View style={styles.handleWrap}>
          <View style={[styles.handle, {backgroundColor: theme.borderSolid}]} />
        </View>
        <View style={styles.content}>
          <Text style={[styles.title, {color: theme.ink}]}>{title}</Text>
          <Text style={[styles.body, {color: theme.muted}]}>{body}</Text>
          {error !== undefined ? (
            <View
              style={[
                styles.errorBox,
                {backgroundColor: theme.dangerSurface, borderColor: theme.dangerBorder},
              ]}>
              <EntryIcon kind="alert" size={14} style={styles.errorIcon} tint={theme.danger} />
              <Text style={[styles.error, {color: theme.danger}]} testID="dialog-error">
                {error}
              </Text>
            </View>
          ) : null}
        </View>
        <ActionBar
          left={(
            <HorusButton
              disabled={busy}
              label={cancelLabel}
              onPress={onCancel}
              testID={cancelTestID}
              variant="secondary"
            />
          )}
          right={(
            <HorusButton
              disabled={busy}
              label={confirmLabel}
              onPress={onConfirm}
              testID={confirmTestID}
              variant={destructive ? 'destructive' : 'primary'}
            />
          )}
        />
      </View>
    </View>
  );
}

export type NameDialogProps = Readonly<{
  visible: boolean;
  title: string;
  value: string;
  placeholder?: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  error?: string;
  /** Optional end offset to preselect on open (e.g. filename stem without extension). */
  initialSelectionEnd?: number;
  onChangeText: (text: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
  testID?: string;
  inputTestID?: string;
  confirmTestID?: string;
  cancelTestID?: string;
}>;

/**
 * Reusable bottom-anchored single-field name dialog (New folder, Rename, New project).
 * Sits above the soft keyboard when inside a keyboard-aware container, and renders
 * validation or operation errors inside the dialog card.
 */
export function NameDialog({
  visible,
  title,
  value,
  placeholder,
  confirmLabel,
  cancelLabel = 'Cancel',
  busy = false,
  error,
  initialSelectionEnd,
  onChangeText,
  onCancel,
  onSubmit,
  testID,
  inputTestID,
  confirmTestID,
  cancelTestID,
}: NameDialogProps): React.JSX.Element | null {
  const theme = useTheme();
  const insideWindowFrame = useIsInsideWindowFrame();
  const windowTopOffset = useWindowFrameTopOffset();
  const topInset = insideWindowFrame ? 0 : Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0;
  const keyboardOffset = insideWindowFrame ? windowTopOffset : topInset;
  const [focused, setFocused] = React.useState(false);
  const [selection, setSelection] = React.useState<{start: number; end: number} | undefined>(undefined);

  React.useEffect(() => {
    if (visible && initialSelectionEnd !== undefined && initialSelectionEnd > 0) {
      setSelection({start: 0, end: initialSelectionEnd});
    } else {
      setSelection(undefined);
    }
    if (!visible) setFocused(false);
  }, [initialSelectionEnd, visible]);

  if (!visible) return null;

  const submitDisabled = busy || value.trim().length === 0;
  const hasError = error !== undefined;

  return (
    <KeyboardAvoidingView
      behavior="padding"
      keyboardVerticalOffset={keyboardOffset}
      style={[styles.backdrop, {backgroundColor: theme.modalScrim}]}>
      <Pressable
        accessibilityLabel="Dismiss dialog"
        accessibilityRole="button"
        disabled={busy}
        onPress={onCancel}
        style={styles.dismissArea}
      />
      <View
        collapsable={false}
        style={[
          styles.card,
          {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
        ]}
        testID={testID}>
        <View style={styles.handleWrap}>
          <View style={[styles.handle, {backgroundColor: theme.borderSolid}]} />
        </View>
        <View style={styles.content}>
          <Text style={[styles.title, {color: theme.ink}]}>{title}</Text>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            editable={!busy}
            onBlur={() => setFocused(false)}
            onChangeText={text => {
              if (selection !== undefined) setSelection(undefined);
              onChangeText(text);
            }}
            onFocus={() => setFocused(true)}
            onSelectionChange={() => {
              if (selection !== undefined) setSelection(undefined);
            }}
            onSubmitEditing={() => {
              if (!submitDisabled) onSubmit();
            }}
            placeholder={placeholder}
            placeholderTextColor={theme.subdued}
            returnKeyType="done"
            selection={selection}
            style={[
              styles.input,
              {
                backgroundColor: theme.inset,
                borderColor: hasError
                  ? theme.danger
                  : focused
                    ? theme.accent
                    : theme.borderSoft,
                borderWidth: hasError || focused ? 1.5 : StyleSheet.hairlineWidth,
                color: theme.ink,
              },
            ]}
            testID={inputTestID}
            value={value}
          />
          {hasError ? (
            <View
              style={[
                styles.errorBox,
                {backgroundColor: theme.dangerSurface, borderColor: theme.dangerBorder},
              ]}>
              <EntryIcon kind="alert" size={14} style={styles.errorIcon} tint={theme.danger} />
              <Text style={[styles.error, {color: theme.danger}]} testID="dialog-error">
                {error}
              </Text>
            </View>
          ) : null}
        </View>
        <ActionBar
          left={(
            <HorusButton
              disabled={busy}
              label={cancelLabel}
              onPress={onCancel}
              testID={cancelTestID}
              variant="secondary"
            />
          )}
          right={(
            <HorusButton
              disabled={submitDisabled}
              label={confirmLabel}
              onPress={onSubmit}
              testID={confirmTestID}
              variant="primary"
            />
          )}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    bottom: 0,
    justifyContent: 'flex-end',
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: 35,
  },
  dismissArea: {
    flex: 1,
    minHeight: 28,
  },
  card: {
    borderBottomWidth: 0,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  handleWrap: {
    alignItems: 'center',
    paddingBottom: 2,
    paddingTop: 9,
  },
  handle: {
    borderRadius: 2,
    height: 3.5,
    width: 34,
  },
  content: {
    paddingBottom: 14,
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  title: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
    lineHeight: 20,
  },
  body: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 6,
  },
  input: {
    borderRadius: 10,
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 12.5,
    marginTop: 12,
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  errorBox: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  errorIcon: {
    marginRight: 0,
  },
  error: {
    flex: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: 16,
  },
});
