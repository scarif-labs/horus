import React from 'react';
import {StyleSheet, View, type StyleProp, type ViewStyle} from 'react-native';
import {useDesktopPreferences} from './ThemeContext';
import {ThemeWallpaperImage, WallpaperImage} from './WallpaperImage';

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
  const imageTestID = blurred ? 'wallpaper-image-blur' : 'wallpaper-image';

  return (
    <View style={[styles.root, {backgroundColor: theme.bg}, style]} testID={testID}>
      {preferences.wallpaperMode !== 'solid' ? (
        <>
          {custom === undefined ? (
            <ThemeWallpaperImage themeId={preferences.themeId} blurred={blurred} testID={imageTestID} />
          ) : (
            <WallpaperImage source={{uri: blurred ? custom.blurUri : custom.uri}} testID={imageTestID} />
          )}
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
});
