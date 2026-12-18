import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {useTheme} from '../../desktop/ThemeContext';
import {InteractivePressable} from '../InteractivePressable';
import {UI_FONT_FAMILY} from '../typography';

export type QuestionHeaderProps = Readonly<{
  title: string;
  subtitle?: string;
  backLabel?: string;
  onBack?: () => void;
  backTestID?: string;
  right?: React.ReactNode;
  testID?: string;
}>;

/**
 * Compact window-internal header. When `backLabel` is provided (Settings
 * sub-pages), collapses back navigation and the title onto a single inline row
 * with a drawn chevron button and hairline rule beneath.
 */
export function QuestionHeader({
  title,
  subtitle,
  backLabel,
  onBack,
  backTestID,
  right,
  testID,
}: QuestionHeaderProps): React.JSX.Element {
  const theme = useTheme();
  const hasBack = backLabel !== undefined && onBack !== undefined;

  return (
    <View
      style={[
        styles.container,
        hasBack && [styles.subpageContainer, {borderBottomColor: theme.borderSoft}],
      ]}
      testID={testID}>
      <View style={styles.titleRow}>
        {hasBack ? (
          <InteractivePressable
            accessibilityLabel={`Back to ${backLabel}`}
            accessibilityRole="button"
            hitSlop={{top: 8, bottom: 8, left: 8, right: 10}}
            onPress={onBack}
            style={[
              styles.backButton,
              {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
            ]}
            testID={backTestID}>
            <View style={[styles.backChevron, {borderColor: theme.ink}]} />
          </InteractivePressable>
        ) : null}
        <Text
          numberOfLines={1}
          style={[styles.title, hasBack && styles.subpageTitle, {color: theme.ink}]}>
          {title}
        </Text>
        {right !== undefined ? <View style={styles.right}>{right}</View> : null}
      </View>
      {subtitle !== undefined ? (
        <Text style={[styles.subtitle, {color: theme.muted}]}>{subtitle}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingBottom: 10,
    paddingTop: 6,
  },
  subpageContainer: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: 14,
    paddingBottom: 11,
    paddingTop: 6,
  },
  titleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'space-between',
    minHeight: 30,
  },
  backButton: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    height: 30,
    justifyContent: 'center',
    width: 30,
  },
  backChevron: {
    borderBottomWidth: 1.8,
    borderLeftWidth: 1.8,
    height: 7,
    marginLeft: 2.5,
    transform: [{rotate: '45deg'}],
    width: 7,
  },
  title: {
    flex: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.2,
    lineHeight: 21,
  },
  subpageTitle: {
    fontSize: 15.5,
  },
  right: {
    flexShrink: 0,
  },
  subtitle: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 7,
  },
});
