import React from 'react';
import {Modal, Pressable, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {InteractivePressable} from '../ui/InteractivePressable';
import {contextMenuStyles as styles} from './DockContextMenu';
import {useTheme} from './ThemeContext';

/** Where the finger was, in window coordinates. */
export type MenuAnchor = Readonly<{x: number; y: number}>;

const MENU_WIDTH = 236;
const SCREEN_MARGIN = 8;
const TOUCH_GAP = 12;

/**
 * A small dock-style menu that opens at the finger: below it in the top half
 * of the screen, above it in the bottom half. Tap outside or Back closes it.
 */
export function AnchoredMenu({
  visible,
  anchor,
  title,
  onClose,
  testID,
  children,
}: Readonly<{
  visible: boolean;
  anchor: MenuAnchor;
  title: string;
  onClose: () => void;
  testID: string;
  children: React.ReactNode;
}>): React.JSX.Element | null {
  const theme = useTheme();
  const {width: screenWidth, height: screenHeight} = useWindowDimensions();
  if (!visible) return null;
  const left = Math.max(SCREEN_MARGIN, Math.min(anchor.x - MENU_WIDTH / 2, screenWidth - MENU_WIDTH - SCREEN_MARGIN));
  const placement = anchor.y < screenHeight / 2
    ? {left, top: anchor.y + TOUCH_GAP}
    : {bottom: screenHeight - anchor.y + TOUCH_GAP, left};
  return (
    <Modal animationType="fade" onRequestClose={onClose} statusBarTranslucent transparent visible>
      <View style={StyleSheet.absoluteFill} testID={testID}>
        <Pressable
          accessibilityLabel={`Close ${title.toLowerCase()} menu`}
          accessibilityRole="button"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
          testID={`${testID}-backdrop`}
        />
        <View pointerEvents="box-none" style={[styles.placement, local.placement, placement]}>
          <View
            accessibilityLabel={title}
            onStartShouldSetResponder={() => true}
            style={[styles.card, {backgroundColor: theme.panelRaised, borderColor: theme.border}]}>
            <Text numberOfLines={1} style={[styles.heading, {color: theme.subdued}]}>{title.toUpperCase()}</Text>
            {children}
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** One row: a leading mark (✓, +, ↗), a title, and an optional quieter line. */
export function AnchoredMenuItem({
  mark,
  title,
  detail,
  selected,
  accessibilityLabel,
  onPress,
  testID,
}: Readonly<{
  mark?: string;
  title: string;
  detail?: string;
  selected?: boolean;
  accessibilityLabel?: string;
  onPress: () => void;
  testID: string;
}>): React.JSX.Element {
  const theme = useTheme();
  return (
    <InteractivePressable
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityRole="menuitem"
      accessibilityState={selected === undefined ? undefined : {selected}}
      onPress={onPress}
      style={styles.row}
      testID={testID}>
      <Text accessibilityElementsHidden style={[styles.check, {color: theme.accent}]}>{mark ?? ''}</Text>
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, {color: theme.ink}]}>{title}</Text>
        {detail === undefined ? null : <Text numberOfLines={1} style={[styles.rowDetail, {color: theme.muted}]}>{detail}</Text>}
      </View>
    </InteractivePressable>
  );
}

export function AnchoredMenuDivider(): React.JSX.Element {
  const theme = useTheme();
  return <View style={[styles.divider, {backgroundColor: theme.borderSoft}]} />;
}

const local = StyleSheet.create({
  placement: {justifyContent: 'flex-start', width: MENU_WIDTH},
});
