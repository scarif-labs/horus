import React from 'react';
import {StyleSheet, Text, TextInput, View} from 'react-native';
import {useTheme} from '../desktop/ThemeContext';
import {normalizeMirrorUrl, type MirrorOption} from '../terminal/downloadSources';
import {EntryIcon} from './EntryIcon';
import {InteractivePressable as Pressable} from './InteractivePressable';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from './typography';

type MirrorPickerProps = Readonly<{
  options: readonly MirrorOption[];
  /** The chosen URL; undefined is the default server. */
  value: string | undefined;
  onSelect: (url: string | undefined) => void;
  disabled?: boolean;
  /** Example shown in the custom address field. */
  placeholder: string;
  testID: string;
}>;

/** Radio rows for preset mirrors, plus a custom https address. */
export function MirrorPicker({
  options,
  value,
  onSelect,
  disabled = false,
  placeholder,
  testID,
}: MirrorPickerProps): React.JSX.Element {
  const theme = useTheme();
  const isPreset = options.some(option => option.url === value);
  const [customOpen, setCustomOpen] = React.useState(!isPreset);
  const [custom, setCustom] = React.useState(isPreset ? '' : value ?? '');
  const [customFocused, setCustomFocused] = React.useState(false);
  const [error, setError] = React.useState(false);

  const useCustom = () => {
    const url = normalizeMirrorUrl(custom);
    setError(url === undefined);
    if (url !== undefined) onSelect(url);
  };

  return (
    <View testID={testID}>
      {options.map(option => (
        <Choice
          key={option.id}
          disabled={disabled}
          label={option.label}
          onPress={() => {
            setCustomOpen(false);
            onSelect(option.url);
          }}
          region={option.region}
          selected={!customOpen && value === option.url}
          testID={`${testID}-${option.id}`}
        />
      ))}
      <Choice
        disabled={disabled}
        label="Custom"
        onPress={() => setCustomOpen(true)}
        selected={customOpen}
        testID={`${testID}-custom`}
      />
      {customOpen ? (
        <View style={styles.custom}>
          <View style={styles.customRow}>
            <TextInput
              accessibilityLabel="Custom mirror address"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!disabled}
              keyboardType="url"
              onBlur={() => setCustomFocused(false)}
              onChangeText={text => {
                setCustom(text);
                setError(false);
              }}
              onFocus={() => setCustomFocused(true)}
              onSubmitEditing={useCustom}
              placeholder={placeholder}
              placeholderTextColor={theme.subdued}
              style={[
                styles.input,
                {
                  backgroundColor: theme.inset,
                  borderColor: error
                    ? theme.danger
                    : customFocused
                      ? theme.accent
                      : theme.borderSoft,
                  borderWidth: error || customFocused ? 1.5 : StyleSheet.hairlineWidth,
                  color: theme.ink,
                },
              ]}
              testID={`${testID}-custom-url`}
              value={custom}
            />
            <Pressable
              accessibilityRole="button"
              disabled={disabled}
              onPress={useCustom}
              style={[
                styles.use,
                {backgroundColor: theme.accentDim, borderColor: theme.border},
                disabled && styles.disabled,
              ]}
              testID={`${testID}-custom-use`}>
              <Text style={[styles.useText, {color: theme.accent}]}>Use</Text>
            </Pressable>
          </View>
          {error ? (
            <Text style={[styles.error, {color: theme.danger}]} testID={`${testID}-custom-error`}>
              Use an https:// address.
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

type ChoiceProps = Readonly<{
  label: string;
  region?: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
  testID: string;
}>;

function Choice({
  label,
  region,
  selected,
  disabled,
  onPress,
  testID,
}: ChoiceProps): React.JSX.Element {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityLabel={region === undefined ? label : `${label}, ${region}`}
      accessibilityRole="radio"
      accessibilityState={{checked: selected, disabled}}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.choice,
        selected && {backgroundColor: theme.accentSurface},
        disabled && styles.disabled,
      ]}
      testID={testID}>
      <Text
        style={[
          styles.label,
          selected && styles.labelSelected,
          {color: selected ? theme.accent : theme.ink},
        ]}>
        {label}
      </Text>
      {region === undefined ? null : (
        <Text style={[styles.region, {color: theme.muted}]}>{region}</Text>
      )}
      {selected ? (
        <EntryIcon kind="check" size={13} style={styles.checkIcon} tint={theme.accent} />
      ) : (
        <View style={styles.checkPlaceholder} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  choice: {
    alignItems: 'center',
    borderRadius: 8,
    flexDirection: 'row',
    gap: 8,
    minHeight: 38,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  disabled: {opacity: 0.45},
  label: {flex: 1, fontFamily: UI_FONT_FAMILY, fontSize: 12.5, fontWeight: '500'},
  labelSelected: {fontWeight: '600'},
  region: {fontFamily: UI_FONT_FAMILY, fontSize: 11.5},
  checkIcon: {marginRight: 0},
  checkPlaceholder: {width: 13},
  custom: {marginBottom: 4, marginTop: 8},
  customRow: {flexDirection: 'row', gap: 8},
  input: {
    borderRadius: 9,
    flex: 1,
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 12,
    minHeight: 38,
    paddingHorizontal: 11,
  },
  use: {
    alignItems: 'center',
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    minHeight: 38,
    minWidth: 54,
    paddingHorizontal: 12,
  },
  useText: {fontFamily: UI_FONT_FAMILY, fontSize: 12, fontWeight: '600'},
  error: {fontFamily: UI_FONT_FAMILY, fontSize: 11.5, lineHeight: 16, marginTop: 6},
});
