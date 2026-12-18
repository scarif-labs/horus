import React from 'react';
import {StyleSheet, Text, View, type StyleProp, type ViewStyle} from 'react-native';
import {useTheme} from '../../desktop/ThemeContext';
import {EntryIcon} from '../EntryIcon';
import {UI_FONT_FAMILY} from '../typography';

export type NoticeTone = 'danger' | 'warning' | 'info';

export type NoticeProps = Readonly<{
  tone: NoticeTone;
  title: string;
  body?: string;
  actions?: React.ReactNode;
  /** Compact inline layout placing a single action button on the right. */
  inlineAction?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  bodyTestID?: string;
}>;

/**
 * Tinted inline notice card with a soft tone-matched atmospheric wash and
 * subtle alert icon badge for warnings and errors.
 */
export function Notice({
  tone,
  title,
  body,
  actions,
  inlineAction,
  style,
  testID,
  bodyTestID,
}: NoticeProps): React.JSX.Element {
  const theme = useTheme();
  const toneColor =
    tone === 'danger' ? theme.danger : tone === 'warning' ? theme.warning : theme.accent;
  const surfaceColor =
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
  const showAlertBadge = tone === 'warning' || tone === 'danger';

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: surfaceColor,
          borderColor,
        },
        style,
      ]}
      testID={testID}>
      <View style={styles.row}>
        {showAlertBadge ? (
          <View style={[styles.badge, {backgroundColor: surfaceColor, borderColor}]}>
            <EntryIcon kind="alert" size={14} style={styles.badgeIcon} tint={toneColor} />
          </View>
        ) : null}
        <View style={styles.copy}>
          <Text style={[styles.title, {color: toneColor}]}>{title}</Text>
          {body !== undefined ? (
            <Text style={[styles.body, {color: theme.muted}]} testID={bodyTestID}>
              {body}
            </Text>
          ) : null}
        </View>
        {inlineAction !== undefined ? (
          <View style={styles.inlineAction}>{inlineAction}</View>
        ) : null}
      </View>
      {actions !== undefined ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  badge: {
    alignItems: 'center',
    borderRadius: 7,
    borderWidth: StyleSheet.hairlineWidth,
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
  badgeIcon: {
    marginRight: 0,
  },
  copy: {
    flex: 1,
    minWidth: 0,
  },
  inlineAction: {
    flexShrink: 0,
  },
  title: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 17,
  },
  body: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 1.5,
  },
  actions: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 9,
  },
});
