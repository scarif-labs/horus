import type {ImageSourcePropType} from 'react-native';
import type {ThemeId} from '../terminal/palette';

export type ThemeWallpaperAsset = Readonly<{
  wallpaper: ImageSourcePropType;
  loginBlur: ImageSourcePropType;
}>;

/**
 * Isolated tentative wallpaper registry for the 4 built-in themes.
 * Each theme pairs a 720x1280 WebP desktop backdrop with a 90x160 (1/8-scale)
 * pre-blurred WebP login backdrop so lock/login blur uses ~160 KB RAM instead
 * of live GPU blur surfaces.
 */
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

export function getThemeWallpaper(themeId: ThemeId): ThemeWallpaperAsset {
  return THEME_WALLPAPERS[themeId] ?? THEME_WALLPAPERS.horus;
}
