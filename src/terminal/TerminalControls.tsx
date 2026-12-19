import React from 'react';
import {Image, type ImageSourcePropType, Pressable as RNPressable, StyleSheet, Text, Vibration, View} from 'react-native';
import type {TerminalToolchainTarget} from '../native/NativeTerminalRuntime';
import {InteractivePressable as Pressable} from '../ui/InteractivePressable';
import {UI_FONT_FAMILY} from '../ui/typography';
import {uiColors} from './palette';
import {TERMINAL_BACKGROUND, TERMINAL_FOREGROUND} from './terminalBuffer';

const RETURN_ICON = require('./key-icons/return.png');
const KEYBOARD_ICON = require('./key-icons/keyboard.png');
const KEYBOARD_HIDE_ICON = require('./key-icons/keyboard-hide.png');

/** The final byte of an arrow key's escape sequence. */
export type TerminalArrow = 'A' | 'B' | 'C' | 'D';

type TerminalToolbarButtonProps = Readonly<{
  active?: boolean;
  locked?: boolean;
  accessibilityLabel: string;
  disabled: boolean;
  /** Drawn instead of the label, which then only names the key. */
  icon?: ImageSourcePropType;
  label: string;
  onPress: () => void;
  testID: string;
}>;

function TerminalToolbarButton({active = false, locked = false, accessibilityLabel, disabled, icon, label, onPress, testID}: TerminalToolbarButtonProps): React.JSX.Element {
  return (
    <Pressable
      accessibilityLabel={locked ? `${accessibilityLabel}, locked` : accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{selected: active}}
      disabled={disabled}
      onPress={onPress}
      style={[styles.keyButton, active && styles.modifierButtonActive]}
      testID={testID}>
      {icon === undefined
        ? <Text adjustsFontSizeToFit maxFontSizeMultiplier={1.3} numberOfLines={1} style={[styles.keyButtonText, active && styles.modifierButtonTextActive, disabled && styles.keyButtonTextDisabled]}>{locked ? `${label} ●` : label}</Text>
        : <Image source={icon} style={[styles.keyButtonIcon, disabled && styles.keyButtonTextDisabled]} />}
    </Pressable>
  );
}

type TerminalReturnHalfProps = Readonly<{
  disabled: boolean;
  onPress: () => void;
  pressed: boolean;
  setPressed: (pressed: boolean) => void;
  /** Drawn as a whole key with no upper half above it. */
  standalone?: boolean;
}>;

/**
 * The Return key is one L-shaped key drawn as two halves, one per row. Both
 * halves share a pressed state so a touch on either lights the whole key,
 * and both send the same single Return.
 */
function useReturnKeyPress(): [boolean, (pressed: boolean) => void] {
  const [pressed, setPressedState] = React.useState(false);
  const setPressed = React.useCallback((next: boolean) => {
    if (next) Vibration.vibrate(RETURN_HAPTIC_DURATION_MS);
    setPressedState(next);
  }, []);
  return [pressed, setPressed];
}

const RETURN_HAPTIC_DURATION_MS = 8;

function TerminalReturnUpperHalf({disabled, onPress, pressed, setPressed}: TerminalReturnHalfProps): React.JSX.Element {
  return (
    <RNPressable
      // Screen readers get the lower half alone, so Return is one key.
      accessibilityElementsHidden
      disabled={disabled}
      importantForAccessibility="no-hide-descendants"
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[styles.returnKeyUpper, pressed && styles.returnKeyPressed]}
      testID="terminal-key-return-upper" />
  );
}

function TerminalReturnLowerHalf({disabled, onPress, pressed, setPressed, standalone = false}: TerminalReturnHalfProps): React.JSX.Element {
  return (
    <RNPressable
      accessibilityLabel="Return"
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[styles.returnKeyLower, standalone && styles.returnKeyStandalone, pressed && styles.returnKeyPressed]}
      testID="terminal-key-return">
      {standalone ? null : <View pointerEvents="none" style={styles.returnKeyNotch} testID="terminal-key-return-notch" />}
      {/* An image, not ↵: the UI font draws that glyph below the baseline. */}
      <Image source={RETURN_ICON} style={styles.returnKeyIcon} />
      <Text adjustsFontSizeToFit maxFontSizeMultiplier={1.3} numberOfLines={1} style={styles.returnKeyText}>RETURN</Text>
    </RNPressable>
  );
}

export type TerminalControlsProps = Readonly<{
  altActive: boolean;
  ctrlActive: boolean;
  altLocked?: boolean;
  ctrlLocked?: boolean;
  keyboardVisible: boolean;
  onArrow: (direction: TerminalArrow) => void;
  onEscape: () => void;
  onKeyboardToggle: () => void;
  onPaste: () => void;
  onReturn: () => void;
  onTerminalKey: (value: string, applyModifiers?: boolean) => void;
  onToggleAlt: () => void;
  onToggleCtrl: () => void;
  onToggleTranscriptPager: () => void;
  onCopyText?: () => void;
  copyTextDisabled?: boolean;
  running: boolean;
  /** One row with a plain Return key, for landscape with the keyboard open. */
  singleRow?: boolean;
  toolchain: TerminalToolchainTarget;
  transcriptPagerOpen: boolean;
}>;

export const TerminalControls = React.memo(function TerminalControlsView({altActive, ctrlActive, altLocked, ctrlLocked, keyboardVisible, onArrow, onEscape, onKeyboardToggle, onPaste, onReturn, onTerminalKey, onToggleAlt, onToggleCtrl, onToggleTranscriptPager, onCopyText, copyTextDisabled = false, running, singleRow = false, toolchain, transcriptPagerOpen}: TerminalControlsProps): React.JSX.Element {
  const [returnPressed, setReturnPressed] = useReturnKeyPress();
  const firstRowKeys = (
    <>
      <TerminalToolbarButton accessibilityLabel="Escape" disabled={!running} label="ESC" onPress={onEscape} testID="terminal-key-esc" />
      <TerminalToolbarButton accessibilityLabel="Slash" disabled={!running} label="/" onPress={() => onTerminalKey('/')} testID="terminal-key-slash" />
      <TerminalToolbarButton accessibilityLabel="Dash" disabled={!running} label="―" onPress={() => onTerminalKey('-')} testID="terminal-key-dash" />
      <TerminalToolbarButton accessibilityLabel={keyboardVisible ? 'Hide keyboard' : 'Show keyboard'} disabled={!running} icon={keyboardVisible ? KEYBOARD_HIDE_ICON : KEYBOARD_ICON} label="KEYBOARD" onPress={onKeyboardToggle} testID="terminal-keyboard-toggle" />
      <TerminalToolbarButton accessibilityLabel="Arrow up" disabled={!running} label="↑" onPress={() => onArrow('A')} testID="terminal-key-arrow-up" />
      <TerminalToolbarButton accessibilityLabel="Paste" disabled={!running} label="PASTE" onPress={onPaste} testID="terminal-key-paste" />
      {toolchain === 'codex' && running ? (
        <TerminalToolbarButton
          accessibilityLabel={transcriptPagerOpen ? 'Close transcript history' : 'Open transcript history'}
          disabled={!running}
          label={transcriptPagerOpen ? 'CHAT' : 'HIST'}
          onPress={onToggleTranscriptPager}
          testID="terminal-key-transcript-history"
        />
      ) : null}
    </>
  );
  const secondRowKeys = (
    <>
      <TerminalToolbarButton accessibilityLabel="Tab" disabled={!running} label="TAB" onPress={() => onTerminalKey('\t', false)} testID="terminal-key-tab" />
      <TerminalToolbarButton accessibilityLabel="Control modifier" active={ctrlActive} locked={ctrlLocked} disabled={!running} label="CTRL" onPress={onToggleCtrl} testID="terminal-key-ctrl" />
      <TerminalToolbarButton accessibilityLabel="Alt modifier" active={altActive} locked={altLocked} disabled={!running} label="ALT" onPress={onToggleAlt} testID="terminal-key-alt" />
      <TerminalToolbarButton accessibilityLabel="Arrow left" disabled={!running} label="←" onPress={() => onArrow('D')} testID="terminal-key-arrow-left" />
      <TerminalToolbarButton accessibilityLabel="Arrow down" disabled={!running} label="↓" onPress={() => onArrow('B')} testID="terminal-key-arrow-down" />
      <TerminalToolbarButton accessibilityLabel="Arrow right" disabled={!running} label="→" onPress={() => onArrow('C')} testID="terminal-key-arrow-right" />
      {/* Disabled rather than unmounted while an app owns touches: remounting a key mid-row leaves stale native frames. */}
      {onCopyText === undefined ? null : <TerminalToolbarButton accessibilityLabel="Copy text from terminal" disabled={!running || copyTextDisabled} label="COPY" onPress={onCopyText} testID="terminal-key-copy-text" />}
    </>
  );
  if (singleRow) {
    return (
      <View style={styles.controls}>
        <View style={styles.controlRow}>
          <View style={styles.controlRowMain}>
            {firstRowKeys}
            {secondRowKeys}
          </View>
          <TerminalReturnLowerHalf disabled={!running} onPress={onReturn} pressed={returnPressed} setPressed={setReturnPressed} standalone />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.controls}>
      <View style={styles.controlRows}>
        <View style={styles.controlRow}>
          <View style={styles.controlRowMain}>
            {firstRowKeys}
          </View>
          <TerminalReturnUpperHalf disabled={!running} onPress={onReturn} pressed={returnPressed} setPressed={setReturnPressed} />
        </View>
        <View style={styles.controlRow}>
          <View style={styles.controlRowMain}>
            {secondRowKeys}
          </View>
          <TerminalReturnLowerHalf disabled={!running} onPress={onReturn} pressed={returnPressed} setPressed={setReturnPressed} />
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  controls: {backgroundColor: TERMINAL_BACKGROUND, paddingVertical: 4},
  controlRows: {width: '100%'},
  controlRow: {flexDirection: 'row', height: 42, width: '100%'},
  controlRowMain: {borderTopColor: uiColors.border, borderTopWidth: 1, flex: 1, flexDirection: 'row', minWidth: 0},
  keyButton: {alignItems: 'center', backgroundColor: TERMINAL_BACKGROUND, borderRightColor: uiColors.borderSoft, borderRightWidth: 1, flex: 1, justifyContent: 'center', minWidth: 0, paddingHorizontal: 0},
  keyButtonText: {color: TERMINAL_FOREGROUND, fontFamily: UI_FONT_FAMILY, fontSize: 10, fontWeight: '800'},
  keyButtonTextDisabled: {opacity: 0.35},
  keyButtonIcon: {height: 20, tintColor: TERMINAL_FOREGROUND, width: 20},
  modifierButtonActive: {backgroundColor: uiColors.accent},
  modifierButtonTextActive: {color: TERMINAL_BACKGROUND},
  returnKeyUpper: {backgroundColor: TERMINAL_BACKGROUND, borderColor: uiColors.border, borderLeftWidth: 1, borderRightWidth: 1, borderTopWidth: 1, height: 42, width: 72},
  returnKeyLower: {alignItems: 'center', backgroundColor: TERMINAL_BACKGROUND, borderBottomColor: uiColors.border, borderBottomWidth: 1, borderColor: uiColors.border, borderLeftWidth: 1, borderRightWidth: 1, borderTopColor: TERMINAL_BACKGROUND, borderTopWidth: 1, flexDirection: 'row', height: 42, justifyContent: 'center', position: 'relative', width: 96},
  returnKeyStandalone: {borderTopColor: uiColors.border},
  returnKeyPressed: {backgroundColor: uiColors.accentSurface},
  returnKeyNotch: {backgroundColor: uiColors.border, height: 1, left: 0, position: 'absolute', top: 0, width: 24},
  returnKeyIcon: {height: 18, tintColor: uiColors.accent, width: 18},
  returnKeyText: {color: TERMINAL_FOREGROUND, fontFamily: UI_FONT_FAMILY, fontSize: 10, fontWeight: '800', includeFontPadding: false, letterSpacing: 0.3, marginLeft: 6},
});
