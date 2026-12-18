import React from 'react';
import {Image, StyleSheet, View, type StyleProp, type ViewStyle} from 'react-native';
import {useDesktopPreferences} from './ThemeContext';
import {getThemeWallpaper} from './wallpapers';

const BLURRED_SCRIM_COLOR = 'rgba(6, 9, 10, 0.32)';

export type WallpaperBackdropProps = Readonly<{
  children: React.ReactNode;
  blurred?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}>;

/**
 * Full-bleed desktop / lock-screen backdrop. Renders the active theme's
 * wallpaper (or the user's imported photo in `custom` mode) plus a
 * readability scrim, or a flat solid fill
 * with zero `<Image>` mounted in `solid` mode (0 bitmap RAM).
 */
export function WallpaperBackdrop({
  children,
  blurred = false,
  style,
  testID,
}: WallpaperBackdropProps): React.JSX.Element {
  const {preferences, theme} = useDesktopPreferences();
  const custom = preferences.wallpaperMode === 'custom' ? preferences.customWallpaper : undefined;
  const asset = custom !== undefined
    ? {wallpaper: {uri: custom.uri}, loginBlur: {uri: custom.blurUri}}
    : preferences.wallpaperMode === 'solid' ? null : getThemeWallpaper(preferences.themeId);

  return (
    <View style={[styles.root, {backgroundColor: theme.bg}, style]} testID={testID}>
      {asset !== null ? (
        <>
          <Image
            accessibilityElementsHidden
            importantForAccessibility="no"
            resizeMode="cover"
            source={blurred ? asset.loginBlur : asset.wallpaper}
            style={styles.image}
            testID={blurred ? 'wallpaper-image-blur' : 'wallpaper-image'}
          />
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {backgroundColor: blurred ? BLURRED_SCRIM_COLOR : theme.scrim},
            ]}
          />
        </>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  // A require() source gives Image the asset's intrinsic width/height, which
  // beat absoluteFill's insets; without 100% the wallpaper draws at its dp size
  // from the top-left instead of covering the screen.
  image: {height: '100%', left: 0, position: 'absolute', top: 0, width: '100%'},
});
