import React from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useTheme} from '../desktop/ThemeContext';
import {EntryIcon} from './EntryIcon';
import {InteractivePressable} from './InteractivePressable';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from './typography';

export type ActionSheetItem = Readonly<{
  id: string;
  label: string;
  detail?: string;
  destructive?: boolean;
  disabled?: boolean;
  selected?: boolean;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  onPress: () => void;
  testID?: string;
}>;

export type ActionSheetSection = Readonly<{
  id: string;
  caption?: string;
  items: readonly ActionSheetItem[];
}>;

export type ActionSheetProps = Readonly<{
  visible: boolean;
  title?: string;
  subtitle?: string;
  error?: string;
  headerContent?: React.ReactNode;
  sections?: readonly ActionSheetSection[];
  children?: React.ReactNode;
  onDismiss: () => void;
  testID?: string;
}>;

/**
 * Reusable bottom-anchored macOS-style action sheet. Uses theme tokens only,
 * 48dp touch targets, hairline dividers, and displays inline errors inside the
 * card rather than behind the backdrop.
 */
export function ActionSheet({
  visible,
  title,
  subtitle,
  error,
  headerContent,
  sections = [],
  children,
  onDismiss,
  testID,
}: ActionSheetProps): React.JSX.Element | null {
  const theme = useTheme();
  if (!visible) return null;

  const nonEmptySections = sections.filter(section => section.items.length > 0);
  const hasHeader = title !== undefined || subtitle !== undefined;

  return (
    <View
      collapsable={false}
      style={[styles.backdrop, {backgroundColor: theme.modalScrim}]}
      testID={testID ? `${testID}-backdrop` : undefined}>
      <Pressable
        accessibilityLabel="Dismiss menu"
        accessibilityRole="button"
        onPress={onDismiss}
        style={styles.dismissArea}
        testID={testID ? `${testID}-dismiss` : undefined}
      />
      <View
        collapsable={false}
        style={[
          styles.card,
          {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
        ]}
        testID={testID}>
        <View style={styles.handleWrap}>
          <View style={[styles.handle, {backgroundColor: theme.borderSolid}]} />
        </View>
        {hasHeader ? (
          <View style={[styles.header, {borderBottomColor: theme.borderSoft}]}>
            {title !== undefined ? (
              <Text numberOfLines={1} style={[styles.title, {color: theme.ink}]}>
                {title}
              </Text>
            ) : null}
            {subtitle !== undefined ? (
              <Text ellipsizeMode="middle" numberOfLines={1} style={[styles.subtitle, {color: theme.muted}]}>
                {subtitle}
              </Text>
            ) : null}
          </View>
        ) : null}

        {error !== undefined ? (
          <View
            style={[
              styles.errorBanner,
              {backgroundColor: theme.dangerSurface, borderBottomColor: theme.dangerBorder},
            ]}>
            <EntryIcon kind="alert" size={14} style={styles.iconReset} tint={theme.danger} />
            <Text style={[styles.errorText, {color: theme.danger}]} testID="action-sheet-error">
              {error}
            </Text>
          </View>
        ) : null}

        <ScrollView
          bounces={false}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          style={styles.scroll}>
          {headerContent !== undefined ? (
            <View
              style={[
                styles.customBlock,
                (nonEmptySections.length > 0 || children !== undefined) && {
                  borderBottomColor: theme.borderSoft,
                  borderBottomWidth: StyleSheet.hairlineWidth,
                },
              ]}>
              {headerContent}
            </View>
          ) : null}

          {nonEmptySections.map((section, sectionIndex) => (
            <View
              key={section.id}
              style={[
                sectionIndex > 0 && {
                  borderTopColor: theme.borderSoft,
                  borderTopWidth: StyleSheet.hairlineWidth,
                },
              ]}>
              {section.caption !== undefined ? (
                <Text style={[styles.sectionCaption, {color: theme.subdued}]}>
                  {section.caption}
                </Text>
              ) : null}
              {section.items.map((item, itemIndex) => (
                <React.Fragment key={item.id}>
                  {itemIndex > 0 ? (
                    <View
                      style={[
                        styles.insetDivider,
                        {
                          backgroundColor: theme.borderSoft,
                          marginLeft: item.leading !== undefined ? 53 : 14,
                        },
                      ]}
                    />
                  ) : null}
                  <InteractivePressable
                    accessibilityRole="button"
                    accessibilityState={{disabled: item.disabled === true, selected: item.selected}}
                    disabled={item.disabled}
                    onPress={item.onPress}
                    style={[
                      styles.row,
                      item.selected && {backgroundColor: theme.accentSurface},
                      item.disabled && styles.rowDisabled,
                    ]}
                    testID={item.testID}>
                    {item.leading !== undefined ? <View style={styles.leading}>{item.leading}</View> : null}
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.rowLabel,
                        item.selected && styles.rowLabelSelected,
                        {
                          color: item.destructive
                            ? theme.danger
                            : item.selected
                              ? theme.accent
                              : theme.ink,
                        },
                      ]}>
                      {item.label}
                    </Text>
                    {item.detail !== undefined ? (
                      <Text ellipsizeMode="middle" numberOfLines={1} style={[styles.rowDetail, {color: theme.muted}]}>
                        {item.detail}
                      </Text>
                    ) : null}
                    {item.trailing !== undefined ? (
                      <View style={styles.trailing}>{item.trailing}</View>
                    ) : item.selected ? (
                      <View
                        accessibilityElementsHidden
                        importantForAccessibility="no"
                        style={[styles.checkBadge, {backgroundColor: theme.accent}]}>
                        <EntryIcon
                          kind="check"
                          size={10}
                          style={styles.iconReset}
                          tint={theme.inset}
                        />
                      </View>
                    ) : null}
                  </InteractivePressable>
                </React.Fragment>
              ))}
            </View>
          ))}

          {children}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    bottom: 0,
    justifyContent: 'flex-end',
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: 30,
  },
  dismissArea: {
    flex: 1,
    minHeight: 28,
  },
  card: {
    borderBottomWidth: 0,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    maxHeight: '82%',
    overflow: 'hidden',
  },
  handleWrap: {
    alignItems: 'center',
    paddingBottom: 2,
    paddingTop: 9,
  },
  handle: {
    borderRadius: 2,
    height: 3.5,
    width: 34,
  },
  header: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingBottom: 11,
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  title: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
    lineHeight: 20,
  },
  subtitle: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 11,
    marginTop: 2,
  },
  errorBanner: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  errorText: {
    flex: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: 16,
  },
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    paddingBottom: 8,
  },
  customBlock: {
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  sectionCaption: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.75,
    paddingBottom: 5,
    paddingHorizontal: 14,
    paddingTop: 10,
    textTransform: 'uppercase',
  },
  insetDivider: {
    height: StyleSheet.hairlineWidth,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  rowDisabled: {
    opacity: 0.45,
  },
  leading: {
    marginRight: 11,
  },
  rowLabel: {
    flex: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 13.5,
    fontWeight: '500',
    letterSpacing: -0.1,
  },
  rowLabelSelected: {
    fontWeight: '600',
  },
  rowDetail: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 11,
    marginLeft: 10,
    maxWidth: '48%',
  },
  trailing: {
    marginLeft: 10,
  },
  checkBadge: {
    alignItems: 'center',
    borderRadius: 10,
    height: 19,
    justifyContent: 'center',
    marginLeft: 10,
    width: 19,
  },
  iconReset: {
    marginRight: 0,
  },
});
