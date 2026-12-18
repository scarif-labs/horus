import React from 'react';
import {Image, StyleSheet, Text, View} from 'react-native';
import {useDesktopPreferences} from '../desktop/ThemeContext';
import type {WallpaperMode} from '../desktop/desktopPreferences';
import {THEME_WALLPAPERS} from '../desktop/wallpapers';
import {THEME_IDS, THEME_META, THEMES} from '../terminal/palette';
import {Segmented} from './controls/Segmented';
import {EntryIcon} from './EntryIcon';
import {InteractivePressable as Pressable} from './InteractivePressable';
import {SettingsSectionTitle} from './SettingsList';
import {UI_FONT_FAMILY} from './typography';

const WALLPAPER_OPTIONS: readonly Readonly<{
  value: WallpaperMode;
  label: string;
  accessibilityLabel: string;
  testID: string;
}>[] = [
  {
    value: 'theme',
    label: 'Theme artwork',
    accessibilityLabel: 'Theme artwork. Shows the dithered wallpaper.',
    testID: 'settings-wallpaper-theme',
  },
  {
    value: 'custom',
    label: 'Photo',
    accessibilityLabel: 'Photo. Choose a wallpaper from your gallery.',
    testID: 'settings-wallpaper-custom',
  },
  {
    value: 'solid',
    label: 'Solid colour',
    accessibilityLabel: 'Solid colour. Saves about 3.5 MB of memory.',
    testID: 'settings-wallpaper-solid',
  },
];

/**
 * Controls active colour theme via miniature landscape desktop previews and
 * wallpaper rendering mode via a recessed segmented switch.
 */
export function DesktopAppearancePanel(): React.JSX.Element {
  const {preferences, theme, setThemeId, setWallpaperMode, pickWallpaper} = useDesktopPreferences();
  const hasPhoto = preferences.customWallpaper !== undefined;
  const [pickFailed, setPickFailed] = React.useState(false);

  const choosePhoto = React.useCallback(() => {
    setPickFailed(false);
    void pickWallpaper().then(result => setPickFailed(result === 'error'));
  }, [pickWallpaper]);

  const onWallpaperMode = (mode: WallpaperMode) => {
    setPickFailed(false);
    // Photo with nothing imported yet goes straight to the gallery.
    if (mode === 'custom' && !hasPhoto) choosePhoto();
    else setWallpaperMode(mode);
  };

  const wallpaperCaption = pickFailed
    ? 'Couldn’t use that photo. Try another one.'
    : preferences.wallpaperMode === 'solid'
      ? 'Uses a flat theme colour behind windows. Saves about 3.5 MB of memory.'
      : preferences.wallpaperMode === 'custom'
        ? 'Shows your photo behind windows. Long-press the home screen to change it.'
        : 'Shows the dithered theme artwork. Long-press the home screen to use a photo instead.';

  return (
    <View testID="settings-desktop-appearance">
      <SettingsSectionTitle title="COLOUR THEME" />
      <View accessibilityRole="radiogroup" style={styles.themeGrid}>
        {THEME_IDS.map(id => {
          const meta = THEME_META[id];
          const tileTheme = THEMES[id];
          const wallpaper = THEME_WALLPAPERS[id];
          const selected = preferences.themeId === id;

          return (
            <Pressable
              key={id}
              accessibilityLabel={`${meta.name} theme. ${meta.tagline}`}
              accessibilityRole="radio"
              accessibilityState={{checked: selected}}
              onPress={() => setThemeId(id)}
              style={[
                styles.themeCard,
                {
                  backgroundColor: tileTheme.panelRaised,
                  borderColor: selected ? tileTheme.accent : tileTheme.borderSoft,
                  borderWidth: 1.5,
                },
              ]}
              testID={`settings-theme-${id}`}>
              <View style={[styles.previewStage, {backgroundColor: tileTheme.bg}]}>
                <Image
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                  resizeMode="cover"
                  source={wallpaper.loginBlur}
                  style={styles.previewBackdrop}
                />
                <View
                  style={[
                    styles.miniWindow,
                    {
                      backgroundColor: tileTheme.windowBg,
                      borderColor: tileTheme.border,
                    },
                  ]}>
                  <View
                    style={[
                      styles.miniTitlebar,
                      {
                        backgroundColor: tileTheme.surfaceStrong,
                        borderBottomColor: tileTheme.borderSoft,
                      },
                    ]}>
                    <View style={[styles.miniBrandDot, {backgroundColor: tileTheme.accent}]} />
                    <View style={styles.miniWindowControls}>
                      <View style={[styles.miniControlDot, {backgroundColor: tileTheme.subdued}]} />
                      <View style={[styles.miniControlDot, {backgroundColor: tileTheme.danger}]} />
                    </View>
                  </View>
                  <View style={styles.miniBody}>
                    <View style={styles.miniLineRow}>
                      <View style={[styles.miniPrompt, {backgroundColor: tileTheme.accent}]} />
                      <View style={[styles.miniTextLong, {backgroundColor: tileTheme.muted}]} />
                    </View>
                    <View style={[styles.miniTextShort, {backgroundColor: tileTheme.subdued}]} />
                  </View>
                </View>
              </View>

              <View style={styles.tileFooter}>
                <View style={styles.tileLabelRow}>
                  <View style={[styles.swatchDot, {backgroundColor: tileTheme.accent}]} />
                  <Text
                    numberOfLines={1}
                    style={[styles.themeName, {color: tileTheme.ink}]}>
                    {meta.name}
                  </Text>
                </View>
                {selected ? (
                  <View
                    style={[styles.themeCheckBadge, {backgroundColor: tileTheme.accent}]}
                    testID={`settings-theme-${id}-selected`}>
                    <EntryIcon
                      kind="check"
                      size={10}
                      style={styles.themeCheckIcon}
                      tint={tileTheme.inset}
                    />
                  </View>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.wallpaperSection}>
        <SettingsSectionTitle title="WALLPAPER" />
        <View
          style={[
            styles.card,
            {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
          ]}>
          <Segmented
            onChange={onWallpaperMode}
            options={WALLPAPER_OPTIONS}
            role="radiogroup"
            testID="settings-wallpaper-toggle"
            value={preferences.wallpaperMode}
          />
          <Text style={[styles.caption, {color: pickFailed ? theme.danger : theme.muted}]} testID="settings-wallpaper-caption">{wallpaperCaption}</Text>
          {preferences.wallpaperMode === 'custom' ? (
            <Pressable accessibilityRole="button" onPress={choosePhoto} style={[styles.changePhoto, {borderColor: theme.border}]} testID="settings-wallpaper-change-photo">
              <Text style={[styles.changePhotoText, {color: theme.accent}]}>Choose another photo</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  themeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  themeCard: {
    borderRadius: 13,
    flexBasis: '47%',
    flexGrow: 1,
    minWidth: 136,
    overflow: 'hidden',
  },
  previewStage: {
    height: 66,
    overflow: 'hidden',
    paddingHorizontal: 10,
    paddingTop: 10,
  },
  previewBackdrop: {
    bottom: 0,
    height: '100%',
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    width: '100%',
  },
  miniWindow: {
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    borderBottomWidth: 0,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    overflow: 'hidden',
  },
  miniTitlebar: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    height: 14,
    justifyContent: 'space-between',
    paddingHorizontal: 6,
  },
  miniBrandDot: {
    borderRadius: 2,
    height: 5,
    width: 5,
  },
  miniWindowControls: {
    flexDirection: 'row',
    gap: 3,
  },
  miniControlDot: {
    borderRadius: 2,
    height: 4,
    opacity: 0.75,
    width: 4,
  },
  miniBody: {
    gap: 6,
    paddingHorizontal: 7,
    paddingTop: 8,
  },
  miniLineRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
  },
  miniPrompt: {
    borderRadius: 1.5,
    height: 3.5,
    width: 12,
  },
  miniTextLong: {
    borderRadius: 1.5,
    height: 3.5,
    opacity: 0.55,
    width: 46,
  },
  miniTextShort: {
    borderRadius: 1.5,
    height: 3.5,
    opacity: 0.4,
    width: 34,
  },
  tileFooter: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    height: 36,
    justifyContent: 'space-between',
    paddingHorizontal: 10,
  },
  tileLabelRow: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: 7,
    minWidth: 0,
  },
  swatchDot: {
    borderRadius: 4,
    height: 8,
    width: 8,
  },
  themeName: {
    flex: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12.5,
    fontWeight: '600',
  },
  themeCheckBadge: {
    alignItems: 'center',
    borderRadius: 9,
    height: 18,
    justifyContent: 'center',
    width: 18,
  },
  themeCheckIcon: {
    marginRight: 0,
  },
  wallpaperSection: {
    marginTop: 18,
  },
  card: {
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  changePhoto: {alignItems: 'center', borderRadius: 10, borderWidth: 1, justifyContent: 'center', marginTop: 12, minHeight: 40},
  changePhotoText: {fontFamily: UI_FONT_FAMILY, fontSize: 13, fontWeight: '700'},
  caption: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 17,
    marginHorizontal: 2,
    marginTop: 9,
  },
});
