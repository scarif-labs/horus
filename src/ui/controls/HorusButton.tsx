import React from 'react';
import {ActivityIndicator, StyleSheet, Text, type StyleProp, type ViewStyle} from 'react-native';
import {useTheme} from '../../desktop/ThemeContext';
import {InteractivePressable} from '../InteractivePressable';
import {UI_FONT_FAMILY} from '../typography';

export type HorusButtonVariant = 'primary' | 'secondary' | 'quiet' | 'destructive';

export type HorusButtonProps = Readonly<{
  label: string;
  variant?: HorusButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  compact?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}>;

/**
 * Shared accessible button primitive. Only `primary` uses the solid accent fill,
 * reserving visual prominence for the single main verb per screen state.
 */
export function HorusButton({
  label,
  variant = 'secondary',
  disabled = false,
  loading = false,
  compact = false,
  accessibilityLabel,
  accessibilityHint,
  onPress,
  style,
  testID,
}: HorusButtonProps): React.JSX.Element {
  const theme = useTheme();
  const isDisabled = disabled || loading;

  const containerColors =
    variant === 'primary'
      ? {backgroundColor: theme.accent, borderColor: 'transparent', borderWidth: 0}
      : variant === 'secondary'
        ? {
            backgroundColor: theme.panelRaised,
            borderColor: theme.borderSoft,
            borderWidth: StyleSheet.hairlineWidth,
          }
        : variant === 'destructive'
          ? {
              backgroundColor: theme.dangerSurface,
              borderColor: theme.dangerBorder,
              borderWidth: StyleSheet.hairlineWidth,
            }
          : {backgroundColor: 'transparent', borderColor: 'transparent', borderWidth: 0};

  const textColor =
    variant === 'primary'
      ? theme.inset
      : variant === 'destructive'
        ? theme.danger
        : variant === 'quiet'
          ? theme.accent
          : theme.ink;

  const textColorStyle = {color: textColor};

  return (
    <InteractivePressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{busy: loading, disabled: isDisabled}}
      disabled={isDisabled}
      hitSlop={compact ? {top: 6, bottom: 6, left: 6, right: 6} : {top: 4, bottom: 4, left: 4, right: 4}}
      onPress={onPress}
      style={[
        styles.button,
        compact && styles.compact,
        variant === 'quiet' && styles.quiet,
        containerColors,
        isDisabled && styles.disabled,
        style,
      ]}
      testID={testID}>
      {loading ? (
        <ActivityIndicator color={textColor} size="small" style={styles.spinner} />
      ) : null}
      <Text
        numberOfLines={1}
        style={[
          styles.label,
          compact && styles.compactLabel,
          variant === 'primary' && styles.primaryLabel,
          textColorStyle,
        ]}>
        {label}
      </Text>
    </InteractivePressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row',
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: 15,
  },
  compact: {
    borderRadius: 8,
    minHeight: 32,
    paddingHorizontal: 11,
  },
  quiet: {
    paddingHorizontal: 8,
  },
  spinner: {
    marginRight: 6,
  },
  label: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12.5,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  compactLabel: {
    fontSize: 12,
  },
  primaryLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  disabled: {
    opacity: 0.45,
  },
});
