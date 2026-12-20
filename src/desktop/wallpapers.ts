import type {ImageSourcePropType} from 'react-native';
import type {ThemeId} from '../terminal/palette';

export type ThemeWallpaperAsset = Readonly<{
  wallpaper: ImageSourcePropType;
  loginBlur: ImageSourcePropType;
}>;

/** Portrait artwork and low-resolution, pre-blurred versions for the built-in themes. */
export const THEME_WALLPAPERS: Readonly<Record<ThemeId, ThemeWallpaperAsset>> = {
  horus: {
    wallpaper: require('../../assets/wallpapers/horus.webp'),
    loginBlur: require('../../assets/wallpapers/horus-blur.webp'),
  },
  'matte-black': {
    wallpaper: require('../../assets/wallpapers/matte-black.webp'),
    loginBlur: require('../../assets/wallpapers/matte-black-blur.webp'),
  },
  'tokyo-night': {
    wallpaper: require('../../assets/wallpapers/tokyo-night.webp'),
    loginBlur: require('../../assets/wallpapers/tokyo-night-blur.webp'),
  },
  kanagawa: {
    wallpaper: require('../../assets/wallpapers/kanagawa.webp'),
    loginBlur: require('../../assets/wallpapers/kanagawa-blur.webp'),
  },
};

const LANDSCAPE_WALLPAPERS: Readonly<Record<ThemeId, ThemeWallpaperAsset>> = {
  horus: {
    wallpaper: require('../../assets/wallpapers/horus-landscape.webp'),
    loginBlur: require('../../assets/wallpapers/horus-landscape-blur.webp'),
  },
  'matte-black': {
    wallpaper: require('../../assets/wallpapers/matte-black-landscape.webp'),
    loginBlur: require('../../assets/wallpapers/matte-black-landscape-blur.webp'),
  },
  'tokyo-night': {
    wallpaper: require('../../assets/wallpapers/tokyo-night-landscape.webp'),
    loginBlur: require('../../assets/wallpapers/tokyo-night-landscape-blur.webp'),
  },
  kanagawa: {
    wallpaper: require('../../assets/wallpapers/kanagawa-landscape.webp'),
    loginBlur: require('../../assets/wallpapers/kanagawa-landscape-blur.webp'),
  },
};

export function getThemeWallpaper(themeId: ThemeId, wide = false): ThemeWallpaperAsset {
  const wallpapers = wide ? LANDSCAPE_WALLPAPERS : THEME_WALLPAPERS;
  return wallpapers[themeId] ?? wallpapers.horus;
}
