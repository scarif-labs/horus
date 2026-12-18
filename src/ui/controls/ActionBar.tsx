import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {useTheme} from '../../desktop/ThemeContext';
import {UI_FONT_FAMILY} from '../typography';

export type ActionBarProps = Readonly<{
  /** Consequence line shown directly above the buttons, explaining what happens next. */
  consequence?: React.ReactNode;
  left?: React.ReactNode;
  right?: React.ReactNode;
  testID?: string;
}>;

/**
 * Sticky thumb-zone action bar at the bottom of a window or sheet.
 * Pairs a clear consequence line with the primary action bottom-right.
 */
export function ActionBar({consequence, left, right, testID}: ActionBarProps): React.JSX.Element {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.bar,
        {backgroundColor: theme.surfaceStrong, borderTopColor: theme.borderSoft},
      ]}
      testID={testID}>
      {consequence !== undefined ? (
        <View style={styles.consequenceWrap}>
          {typeof consequence === 'string' ? (
            <Text style={[styles.consequenceText, {color: theme.muted}]}>{consequence}</Text>
          ) : consequence}
        </View>
      ) : null}
      <View style={styles.buttons}>
        <View style={styles.left}>{left}</View>
        <View style={styles.right}>{right}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingBottom: 11,
    paddingHorizontal: 14,
    paddingTop: 10,
  },
  consequenceWrap: {
    marginBottom: 9,
  },
  consequenceText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: 16,
  },
  buttons: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'space-between',
  },
  left: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
    gap: 8,
  },
  right: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 0,
    gap: 8,
  },
});
