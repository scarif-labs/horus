import React from 'react';
import {Image, StyleSheet, View, type ImageSourcePropType, type LayoutChangeEvent} from 'react-native';
import type {ThemeId} from '../terminal/palette';
import {getThemeWallpaper} from './wallpapers';

export function WallpaperImage({source, testID}: Readonly<{
  source: ImageSourcePropType;
  testID?: string;
}>): React.JSX.Element {
  return (
    <Image
      accessibilityElementsHidden
      importantForAccessibility="no"
      resizeMode="cover"
      source={source}
      style={styles.image}
      testID={testID}
    />
  );
}

/** Measure the image's own container so independent windows can use different crops. */
export function ThemeWallpaperImage({themeId, blurred = false, testID}: Readonly<{
  themeId: ThemeId;
  blurred?: boolean;
  testID?: string;
}>): React.JSX.Element {
  const [wide, setWide] = React.useState<boolean>();
  const onLayout = React.useCallback(({nativeEvent: {layout: {width, height}}}: LayoutChangeEvent) => {
    if (width > 0 && height > 0) setWide(width > height);
  }, []);
  // Wait for layout so wide windows never decode the portrait artwork first.
  const asset = wide === undefined ? undefined : getThemeWallpaper(themeId, wide);
  return (
    <View
      onLayout={onLayout}
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      testID={testID === undefined ? undefined : `${testID}-container`}>
      {asset === undefined ? null : (
        <WallpaperImage source={blurred ? asset.loginBlur : asset.wallpaper} testID={testID} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Explicit dimensions override the intrinsic size of a bundled image.
  image: {height: '100%', left: 0, position: 'absolute', top: 0, width: '100%'},
});
