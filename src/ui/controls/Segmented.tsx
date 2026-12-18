import React from 'react';
import {StyleSheet, Text, View, type StyleProp, type ViewStyle} from 'react-native';
import {useTheme} from '../../desktop/ThemeContext';
import {InteractivePressable} from '../InteractivePressable';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from '../typography';

export type SegmentedOption<T extends string | number> = Readonly<{
  value: T;
  label: string;
  count?: number;
  accessibilityLabel?: string;
  testID?: string;
}>;

export type SegmentedProps<T extends string | number> = Readonly<{
  options: readonly SegmentedOption<T>[];
  value: T | undefined;
  onChange: (value: T) => void;
  role?: 'tablist' | 'radiogroup';
  disabled?: boolean;
  /** Compact inline pill bar sized to its options rather than spanning full width. */
  compact?: boolean;
  /** Renders segment labels in monospace (e.g. numeric 1 | 2 | 3 | 4 choices). */
  monoLabel?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}>;

/**
 * Recessed-track segmented control with a clean borderless elevated active pill
 * (subtle accent fill inside a deeper `inset` track — no double borders).
 */
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  role = 'radiogroup',
  disabled = false,
  compact = false,
  monoLabel = false,
  style,
  testID,
}: SegmentedProps<T>): React.JSX.Element {
  const theme = useTheme();
  const itemRole = role === 'tablist' ? 'tab' : 'radio';

  return (
    <View
      accessibilityRole={role}
      style={[
        styles.container,
        compact && styles.containerCompact,
        {backgroundColor: theme.inset, borderColor: theme.borderSoft},
        style,
      ]}
      testID={testID}>
      {options.map(option => {
        const selected = option.value === value;
        return (
          <InteractivePressable
            key={String(option.value)}
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityRole={itemRole}
            accessibilityState={
              itemRole === 'tab'
                ? {disabled, selected}
                : {checked: selected, disabled, selected}
            }
            disabled={disabled}
            hitSlop={{top: 5, bottom: 5, left: 0, right: 0}}
            onPress={() => onChange(option.value)}
            style={[
              styles.segment,
              compact && styles.segmentCompact,
              selected && {backgroundColor: theme.accentSurface},
              disabled && styles.disabled,
            ]}
            testID={option.testID}>
            <Text
              numberOfLines={1}
              style={[
                styles.label,
                compact && styles.labelCompact,
                monoLabel && styles.monoLabel,
                selected && styles.labelSelected,
                {color: selected ? theme.accent : theme.muted},
              ]}>
              {option.label}
              {option.count !== undefined ? (
                <Text
                  style={[
                    styles.count,
                    {color: selected ? theme.accent : theme.subdued},
                  ]}>
                  {` ${option.count}`}
                </Text>
              ) : null}
            </Text>
          </InteractivePressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 2,
    padding: 3,
  },
  containerCompact: {
    alignSelf: 'flex-start',
    borderRadius: 9,
    padding: 2.5,
  },
  segment: {
    alignItems: 'center',
    borderRadius: 7,
    flex: 1,
    justifyContent: 'center',
    minHeight: 34,
    paddingHorizontal: 8,
  },
  segmentCompact: {
    borderRadius: 6.5,
    flex: 0,
    minHeight: 30,
    minWidth: 31,
    paddingHorizontal: 8,
  },
  label: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
  },
  labelCompact: {
    fontSize: 12,
  },
  labelSelected: {
    fontWeight: '600',
  },
  monoLabel: {
    fontFamily: MONO_FONT_FAMILY,
  },
  count: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
  },
  disabled: {
    opacity: 0.45,
  },
});
