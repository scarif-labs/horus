import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {useTheme} from '../desktop/ThemeContext';
import type {ZshThemeId} from '../terminal/session/sessionSettings';
import {EntryIcon} from './EntryIcon';
import {InteractivePressable as Pressable} from './InteractivePressable';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from './typography';

/** A run of prompt text in one style, as the terminal would draw it. */
type Span = readonly [text: string, color?: string, background?: string, bold?: boolean];

// Standard ANSI terminal preview palette for miniature shell prompt swatches.
const ANSI_BLUE = '#5c5cff';
const ANSI_GREEN = '#00cd00';
const ANSI_CYAN = '#00cdcd';
const ANSI_RED = '#cd0000';
const ANSI_MAGENTA = '#cd00cd';
const ANSI_YELLOW = '#cdcd00';
const ANSI_WHITE = '#ffffff';
const ANSI_BLACK = '#000000';
const ANSI_GRAY = '#8a8a8a';

const PROMPT_THEMES: readonly Readonly<{
  id: ZshThemeId;
  label: string;
  detail: string;
  preview: readonly (readonly Span[])[];
}>[] = [
  {
    id: 'duellj',
    label: 'duellj',
    detail: 'Default. User, host, path and history number.',
    preview: [
      [
        ['┌─[', ANSI_BLUE, undefined, true],
        ['user', ANSI_GREEN, undefined, true],
        ['@', ANSI_BLUE, undefined, true],
        ['horus', ANSI_CYAN],
        [']', ANSI_BLUE, undefined, true],
        [' - '],
        ['[', ANSI_BLUE, undefined, true],
        ['~/project', ANSI_WHITE, undefined, true],
        [']', ANSI_BLUE, undefined, true],
        [' - '],
        ['[', ANSI_BLUE, undefined, true],
        ['42', ANSI_YELLOW],
        [']', ANSI_BLUE, undefined, true],
      ],
      [
        ['└─[', ANSI_BLUE, undefined, true],
        ['$', ANSI_MAGENTA, undefined, true],
        [']', ANSI_BLUE, undefined, true],
      ],
    ],
  },
  {
    id: 'robbyrussell',
    label: 'robbyrussell',
    detail: 'Oh My Zsh’s default. Folder and git branch.',
    preview: [
      [
        ['➜', ANSI_GREEN, undefined, true],
        [' '],
        ['project', ANSI_CYAN],
        [' '],
        ['git:(', ANSI_BLUE, undefined, true],
        ['main', ANSI_RED, undefined, true],
        [')', ANSI_BLUE, undefined, true],
      ],
    ],
  },
  {
    id: 'minimal',
    label: 'minimal',
    detail: 'Path, git branch and an arrow.',
    preview: [
      [
        ['~/project', ANSI_BLUE],
        [' '],
        ['main', ANSI_GRAY],
        [' '],
        ['❯', ANSI_MAGENTA],
      ],
    ],
  },
  {
    id: 'agnoster',
    label: 'agnoster',
    detail: 'Powerline segments, prompt on its own line.',
    preview: [
      [
        [' user@horus ', ANSI_WHITE, ANSI_BLACK],
        ['', ANSI_BLACK, ANSI_BLUE],
        [' ~/project ', ANSI_BLACK, ANSI_BLUE],
        ['', ANSI_BLUE, ANSI_GREEN],
        ['  main ', ANSI_BLACK, ANSI_GREEN],
        ['', ANSI_GREEN],
      ],
      [['❯', ANSI_BLUE]],
    ],
  },
];

type ZshThemePickerProps = Readonly<{
  value: ZshThemeId | undefined;
  disabled: boolean;
  onSelect: (theme: ZshThemeId) => void;
}>;

type PromptTheme = (typeof PROMPT_THEMES)[number];

function ThemePreview({promptTheme}: Readonly<{promptTheme: PromptTheme}>): React.JSX.Element {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.preview,
        {backgroundColor: theme.terminalBg, borderColor: theme.borderSoft},
      ]}>
      {promptTheme.preview.map((line, lineIndex) => (
        <Text key={lineIndex} numberOfLines={1} style={styles.previewLine}>
          {line.map(([text, color, background, bold], spanIndex) => (
            <Text
              key={spanIndex}
              style={[
                {backgroundColor: background, color: color ?? theme.ink},
                bold === true && styles.bold,
              ]}>
              {text}
            </Text>
          ))}
        </Text>
      ))}
    </View>
  );
}

/**
 * The current shell prompt theme and its preview; tapping it lists every theme,
 * and picking one folds the list away again.
 */
export function ZshThemePicker({
  value,
  disabled,
  onSelect,
}: ZshThemePickerProps): React.JSX.Element {
  const theme = useTheme();
  const [expanded, setExpanded] = React.useState(false);
  const current = PROMPT_THEMES.find(item => item.id === value) ?? PROMPT_THEMES[0];

  if (!expanded) {
    return (
      <Pressable
        accessibilityHint="Shows every theme"
        accessibilityLabel={`Shell theme, ${current.label}`}
        accessibilityRole="button"
        accessibilityState={{disabled, expanded: false}}
        disabled={disabled}
        onPress={() => setExpanded(true)}
        style={[styles.row, disabled && styles.disabled]}
        testID="settings-zsh-theme-current">
        <View style={styles.rowLine}>
          <View style={styles.copy}>
            <Text style={[styles.label, {color: theme.ink}]}>{current.label}</Text>
            <Text style={[styles.detail, {color: theme.muted}]}>{current.detail}</Text>
          </View>
          <View
            style={[
              styles.change,
              {backgroundColor: theme.accentDim, borderColor: theme.border},
            ]}>
            <Text style={[styles.changeText, {color: theme.accent}]}>Change</Text>
            {/* Drawn, not ▾: keeps crisp rendering across Android fonts. */}
            <View style={[styles.chevron, {borderColor: theme.accent}]} />
          </View>
        </View>
        <ThemePreview promptTheme={current} />
      </Pressable>
    );
  }

  return (
    <View accessibilityRole="radiogroup">
      {PROMPT_THEMES.map((promptTheme, index) => {
        const selected = value === promptTheme.id;
        return (
          <Pressable
            key={promptTheme.id}
            accessibilityLabel={`${promptTheme.label} theme. ${promptTheme.detail}`}
            accessibilityRole="radio"
            accessibilityState={{checked: selected, disabled}}
            disabled={disabled}
            onPress={() => {
              setExpanded(false);
              onSelect(promptTheme.id);
            }}
            style={[
              styles.row,
              index > 0 && {
                borderTopColor: theme.borderSoft,
                borderTopWidth: StyleSheet.hairlineWidth,
              },
              selected && {backgroundColor: theme.accentSurface},
              disabled && styles.disabled,
            ]}
            testID={`settings-zsh-theme-${promptTheme.id}`}>
            <View style={styles.rowLine}>
              <View style={styles.copy}>
                <Text style={[styles.label, {color: theme.ink}]}>{promptTheme.label}</Text>
                <Text style={[styles.detail, {color: theme.muted}]}>{promptTheme.detail}</Text>
              </View>
              {selected ? (
                <View
                  style={[styles.check, {backgroundColor: theme.accent}]}
                  testID={`settings-zsh-theme-${promptTheme.id}-selected`}>
                  <EntryIcon kind="check" size={12} style={styles.checkIcon} tint={theme.inset} />
                </View>
              ) : (
                <View style={[styles.unchecked, {borderColor: theme.subdued}]} />
              )}
            </View>
            <ThemePreview promptTheme={promptTheme} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {minHeight: 50, paddingHorizontal: 13, paddingVertical: 10},
  disabled: {opacity: 0.45},
  rowLine: {alignItems: 'center', flexDirection: 'row'},
  copy: {flex: 1, minWidth: 0},
  label: {fontFamily: MONO_FONT_FAMILY, fontSize: 13, fontWeight: '700'},
  detail: {fontFamily: UI_FONT_FAMILY, fontSize: 11.5, lineHeight: 16, marginTop: 2},
  check: {
    alignItems: 'center',
    borderRadius: 11,
    height: 22,
    justifyContent: 'center',
    marginLeft: 10,
    width: 22,
  },
  checkIcon: {marginRight: 0},
  change: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 7,
    marginLeft: 10,
    minHeight: 32,
    paddingHorizontal: 11,
  },
  changeText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '600',
  },
  chevron: {
    borderBottomWidth: 1.8,
    borderRightWidth: 1.8,
    height: 6,
    marginTop: -3,
    transform: [{rotate: '45deg'}],
    width: 6,
  },
  unchecked: {
    borderRadius: 11,
    borderWidth: 1.5,
    height: 22,
    marginLeft: 10,
    width: 22,
  },
  preview: {
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  previewLine: {fontFamily: MONO_FONT_FAMILY, fontSize: 11, lineHeight: 16},
  bold: {fontWeight: '700'},
});
