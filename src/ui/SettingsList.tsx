import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {useTheme} from '../desktop/ThemeContext';
import {EntryIcon, type EntryIconKind} from './EntryIcon';
import {InteractivePressable as Pressable} from './InteractivePressable';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from './typography';

/** Hairline horizontal divider separating distinct settings inside a sub-page. */
export function SettingsDivider(): React.JSX.Element {
  const theme = useTheme();
  return <View style={[styles.sectionDivider, {backgroundColor: theme.borderSoft}]} />;
}

/** Subtle 28×28 rounded-square icon well shared by Settings rows. */
function SettingsIconBadge({
  icon,
  tone = 'accent',
}: Readonly<{icon: EntryIconKind; tone?: 'accent' | 'warning'}>): React.JSX.Element {
  const theme = useTheme();
  const backgroundColor = tone === 'warning' ? theme.warningSurface : theme.accentDim;
  const tint = tone === 'warning' ? theme.warning : theme.accent;
  return (
    <View style={[styles.iconBadge, {backgroundColor}]}>
      <EntryIcon kind={icon} size={15} style={styles.iconBadgeGlyph} tint={tint} />
    </View>
  );
}

type SettingsSectionProps = Readonly<{
  title?: string;
  footer?: React.ReactNode;
  footerTone?: 'muted' | 'warning' | 'danger';
  /** Left inset for row dividers inside this card (e.g. 52 to align under icon rows). */
  insetDivider?: number;
  children: React.ReactNode;
  testID?: string;
}>;

/** A section title on its own, for content that is not a list of rows. */
export function SettingsSectionTitle({title}: Readonly<{title: string}>): React.JSX.Element {
  const theme = useTheme();
  return <Text style={[styles.sectionTitle, {color: theme.subdued}]}>{title}</Text>;
}

export function SettingsSection({
  title,
  footer,
  footerTone = 'muted',
  insetDivider = 13,
  children,
  testID,
}: SettingsSectionProps): React.JSX.Element {
  const theme = useTheme();
  const rows = React.Children.toArray(children).filter(Boolean);
  const footerColor =
    footerTone === 'warning'
      ? theme.warning
      : footerTone === 'danger'
        ? theme.danger
        : theme.muted;
  return (
    <View style={styles.section} testID={testID}>
      {title !== undefined ? (
        <Text style={[styles.sectionTitle, {color: theme.subdued}]}>{title}</Text>
      ) : null}
      <View
        style={[
          styles.group,
          {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
        ]}>
        {rows.map((row, index) => (
          <React.Fragment key={index}>
            {index > 0 ? (
              <View
                style={[
                  styles.insetDivider,
                  {backgroundColor: theme.borderSoft, marginLeft: insetDivider},
                ]}
              />
            ) : null}
            {row}
          </React.Fragment>
        ))}
      </View>
      {footer === undefined ? null : typeof footer === 'string' ? (
        <Text style={[styles.footer, {color: footerColor}]}>{footer}</Text>
      ) : footer}
    </View>
  );
}

type SettingsRowProps = Readonly<{
  icon?: EntryIconKind;
  /** Shown before the label instead of an icon, e.g. a user's avatar. */
  leading?: React.ReactNode;
  label: string;
  detail?: string;
  detailMono?: boolean;
  detailTestID?: string;
  right?: React.ReactNode;
  below?: React.ReactNode;
  /** Makes the whole row a button, e.g. a link. */
  onPress?: () => void;
  accessibilityLabel?: string;
  testID?: string;
}>;

export function SettingsRow({
  icon,
  leading,
  label,
  detail,
  detailMono = false,
  detailTestID,
  right,
  below,
  onPress,
  accessibilityLabel,
  testID,
}: SettingsRowProps): React.JSX.Element {
  const theme = useTheme();
  const content = (
    <>
      <View style={styles.rowLine}>
        {icon === undefined ? null : <SettingsIconBadge icon={icon} />}
        {leading === undefined ? null : <View style={styles.leading}>{leading}</View>}
        <View style={styles.rowCopy}>
          <Text style={[styles.rowLabel, {color: theme.ink}]}>{label}</Text>
          {detail === undefined ? null : (
            <Text
              style={[
                styles.rowDetail,
                detailMono && styles.monoDetail,
                {color: theme.muted},
              ]}
              testID={detailTestID}>
              {detail}
            </Text>
          )}
        </View>
        {right}
      </View>
      {below}
    </>
  );
  if (onPress === undefined) {
    return (
      <View style={styles.row} testID={testID}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="link"
      onPress={onPress}
      style={styles.row}
      testID={testID}>
      {content}
    </Pressable>
  );
}

export type SettingsNavRowProps = Readonly<{
  icon?: EntryIconKind;
  iconTone?: 'accent' | 'warning';
  leading?: React.ReactNode;
  label: string;
  detail?: string;
  value?: string;
  valueMono?: boolean;
  valueTone?: 'muted' | 'warning' | 'accent';
  onPress: () => void;
  accessibilityLabel?: string;
  testID?: string;
  valueTestID?: string;
}>;

/** Compact navigation row for System Settings drill-down lists. */
export function SettingsNavRow({
  icon,
  iconTone = 'accent',
  leading,
  label,
  detail,
  value,
  valueMono = false,
  valueTone = 'muted',
  onPress,
  accessibilityLabel,
  testID,
  valueTestID,
}: SettingsNavRowProps): React.JSX.Element {
  const theme = useTheme();
  const valueColor =
    valueTone === 'warning'
      ? theme.warning
      : valueTone === 'accent'
        ? theme.accent
        : theme.muted;

  return (
    <Pressable
      accessibilityLabel={
        accessibilityLabel ?? (value !== undefined ? `${label}, ${value}` : label)
      }
      accessibilityRole="button"
      onPress={onPress}
      style={styles.navRow}
      testID={testID}>
      {icon !== undefined ? <SettingsIconBadge icon={icon} tone={iconTone} /> : null}
      {leading !== undefined ? <View style={styles.leading}>{leading}</View> : null}
      <View style={styles.rowCopy}>
        <Text numberOfLines={1} style={[styles.rowLabel, {color: theme.ink}]}>
          {label}
        </Text>
        {detail !== undefined ? (
          <Text style={[styles.rowDetail, {color: theme.muted}]}>
            {detail}
          </Text>
        ) : null}
      </View>
      <View style={styles.navRight}>
        {value !== undefined ? (
          <Text
            ellipsizeMode="tail"
            numberOfLines={1}
            style={[
              styles.navValue,
              valueMono && styles.monoValue,
              valueTone === 'warning' && styles.navValueStrong,
              {color: valueColor},
            ]}
            testID={valueTestID}>
            {value}
          </Text>
        ) : null}
        <View
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={[styles.navChevron, {borderColor: theme.subdued}]}
        />
      </View>
    </Pressable>
  );
}

/** The trailing arrow for a row that leaves the app. */
export function SettingsExternalMark(): React.JSX.Element {
  const theme = useTheme();
  return <Text style={[styles.external, {color: theme.subdued}]}>↗</Text>;
}

type SettingsSwitchProps = Readonly<{
  value: boolean;
  disabled?: boolean;
  accessibilityLabel: string;
  onPress: () => void;
  testID?: string;
}>;

/** Sleek borderless-when-on pill switch with crisp light thumb. */
export function SettingsSwitch({
  value,
  disabled = false,
  accessibilityLabel,
  onPress,
  testID,
}: SettingsSwitchProps): React.JSX.Element {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="switch"
      accessibilityState={{checked: value, disabled}}
      disabled={disabled}
      hitSlop={{top: 6, bottom: 6, left: 6, right: 6}}
      onPress={onPress}
      style={[styles.switchHitArea, disabled && styles.disabled]}
      testID={testID}>
      <View
        style={[
          styles.switchTrack,
          value
            ? {backgroundColor: theme.accent, borderColor: 'transparent'}
            : {backgroundColor: theme.inset, borderColor: theme.borderSolid},
        ]}>
        <View
          style={[
            styles.switchThumb,
            value
              ? [styles.switchThumbOn, styles.switchThumbActive]
              : {backgroundColor: theme.muted},
          ]}
        />
      </View>
    </Pressable>
  );
}

type SettingsActionProps = Readonly<{
  label: string;
  tone?: 'accent' | 'warning' | 'danger';
  disabled?: boolean;
  accessibilityLabel?: string;
  onPress: () => void;
  testID?: string;
}>;

/** Compact tinted action pill for the right side of a row or notice. */
export function SettingsAction({
  label,
  tone = 'accent',
  disabled = false,
  accessibilityLabel,
  onPress,
  testID,
}: SettingsActionProps): React.JSX.Element {
  const theme = useTheme();
  const accentColor =
    tone === 'danger' ? theme.danger : tone === 'warning' ? theme.warning : theme.accent;
  const fillColor =
    tone === 'danger'
      ? theme.dangerSurface
      : tone === 'warning'
        ? theme.warningSurface
        : theme.accentDim;
  const borderColor =
    tone === 'danger'
      ? theme.dangerBorder
      : tone === 'warning'
        ? theme.warningBorder
        : theme.border;
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      disabled={disabled}
      hitSlop={{top: 6, bottom: 6, left: 6, right: 6}}
      onPress={onPress}
      style={[
        styles.action,
        {backgroundColor: fillColor, borderColor},
        disabled && styles.disabled,
      ]}
      testID={testID}>
      <Text style={[styles.actionText, {color: accentColor}]}>{label}</Text>
    </Pressable>
  );
}

/** A clean subtle check badge for a setting that is already on. */
export function SettingsCheck({testID}: Readonly<{testID?: string}>): React.JSX.Element {
  const theme = useTheme();
  return (
    <View
      accessibilityLabel="Allowed"
      style={[styles.check, {backgroundColor: theme.accentDim, borderColor: theme.border}]}
      testID={testID}>
      <EntryIcon kind="check" size={12} style={styles.checkIcon} tint={theme.accent} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {marginTop: 14},
  sectionDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 14,
  },
  sectionTitle: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.75,
    marginBottom: 7,
    marginLeft: 6,
  },
  group: {
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  insetDivider: {
    height: StyleSheet.hairlineWidth,
  },
  footer: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: 16,
    marginHorizontal: 6,
    marginTop: 7,
  },
  iconBadge: {
    alignItems: 'center',
    borderRadius: 7.5,
    height: 28,
    justifyContent: 'center',
    marginRight: 11,
    width: 28,
  },
  iconBadgeGlyph: {
    marginRight: 0,
  },
  row: {minHeight: 48, paddingHorizontal: 13, paddingVertical: 10},
  rowLine: {alignItems: 'center', flexDirection: 'row', minHeight: 28},
  navRow: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 48,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  leading: {marginRight: 11},
  rowCopy: {flex: 1, minWidth: 0},
  rowLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 13.5,
    fontWeight: '500',
    letterSpacing: -0.1,
  },
  rowDetail: {fontFamily: UI_FONT_FAMILY, fontSize: 11.5, lineHeight: 16, marginTop: 2},
  monoDetail: {fontFamily: MONO_FONT_FAMILY, fontSize: 11},
  navRight: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
    gap: 8,
    marginLeft: 10,
    maxWidth: '48%',
  },
  navValue: {
    flexShrink: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '400',
    textAlign: 'right',
  },
  navValueStrong: {
    fontWeight: '600',
  },
  monoValue: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 11.5,
  },
  navChevron: {
    borderRightWidth: 1.6,
    borderTopWidth: 1.6,
    height: 6.5,
    marginRight: 2,
    transform: [{rotate: '45deg'}],
    width: 6.5,
  },
  switchHitArea: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    marginLeft: 10,
    minHeight: 34,
    minWidth: 44,
  },
  switchTrack: {
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    height: 26,
    justifyContent: 'center',
    paddingHorizontal: 3,
    width: 44,
  },
  switchThumb: {
    borderRadius: 10,
    height: 20,
    width: 20,
  },
  switchThumbActive: {
    backgroundColor: '#FFFDF9',
    elevation: 2,
  },
  switchThumbOn: {alignSelf: 'flex-end'},
  action: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    marginLeft: 10,
    minHeight: 32,
    minWidth: 58,
    paddingHorizontal: 12,
  },
  actionText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '600',
  },
  check: {
    alignItems: 'center',
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    height: 22,
    justifyContent: 'center',
    marginLeft: 10,
    width: 22,
  },
  checkIcon: {marginRight: 0},
  external: {fontFamily: UI_FONT_FAMILY, fontSize: 14, fontWeight: '600', marginLeft: 10},
  disabled: {opacity: 0.45},
});
