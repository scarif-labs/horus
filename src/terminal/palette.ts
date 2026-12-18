/**
 * App-wide UI colors and desktop theme tokens. This lives under src/terminal so
 * terminal screens can use it without importing the UI or desktop namespaces;
 * src/ui/brand re-exports uiColors.
 */
export const uiColors = {
  background: '#050506',
  panel: '#0B0B0D',
  panelRaised: '#141418',
  border: '#2C2C32',
  borderSoft: '#1D1D22',
  ink: '#F4F4F5',
  muted: '#A1A1AA',
  subdued: '#6E6E78',
  accent: '#F4F4F5',
  /** Elevated monochrome fill behind accent-bordered selected or success states. */
  accentSurface: '#18181D',
  /** Pure near-black for inset text wells and for text on accent fills. */
  inset: '#040405',
  danger: '#F2606E',
  warning: '#F39A4A',
} as const;

export const THEME_IDS = [
  'horus',
  'matte-black',
  'tokyo-night',
  'kanagawa',
] as const;

export type ThemeId = (typeof THEME_IDS)[number];

export const DEFAULT_THEME_ID: ThemeId = 'horus';

export type ThemeTokens = Readonly<{
  id: ThemeId;
  bg: string;
  /** Alias for bg so existing surfaces migrating from uiColors.background work seamlessly. */
  background: string;
  panel: string;
  panelRaised: string;
  surface: string;
  surfaceStrong: string;
  windowBg: string;
  terminalBg: string;
  border: string;
  borderSolid: string;
  borderSoft: string;
  ink: string;
  muted: string;
  subdued: string;
  accent: string;
  accentSurface: string;
  accentDim: string;
  inset: string;
  danger: string;
  dangerSurface: string;
  dangerBorder: string;
  warning: string;
  warningSurface: string;
  warningBorder: string;
  scrim: string;
  modalScrim: string;
}>;

export type ThemeMeta = Readonly<{
  id: ThemeId;
  name: string;
  swatchPrimary: string;
  swatchAccent: string;
  tagline: string;
}>;

export const THEMES: Readonly<Record<ThemeId, ThemeTokens>> = {
  horus: {
    id: 'horus',
    bg: '#050506',
    background: '#050506',
    panel: '#0B0B0D',
    panelRaised: '#141418',
    surface: 'rgba(9, 9, 11, 0.80)',
    surfaceStrong: 'rgba(7, 7, 9, 0.94)',
    windowBg: 'rgba(8, 8, 10, 0.96)',
    terminalBg: '#050607',
    border: 'rgba(255, 255, 255, 0.18)',
    borderSolid: '#2C2C32',
    borderSoft: '#1D1D22',
    ink: '#F4F4F5',
    muted: '#A1A1AA',
    subdued: '#6E6E78',
    accent: '#F4F4F5',
    accentSurface: '#18181D',
    accentDim: 'rgba(255, 255, 255, 0.11)',
    inset: '#040405',
    danger: '#F2606E',
    dangerSurface: 'rgba(242, 96, 110, 0.11)',
    dangerBorder: 'rgba(242, 96, 110, 0.28)',
    warning: '#F39A4A',
    warningSurface: 'rgba(243, 154, 74, 0.11)',
    warningBorder: 'rgba(243, 154, 74, 0.28)',
    scrim: 'rgba(4, 4, 6, 0.14)',
    modalScrim: 'rgba(0, 0, 0, 0.68)',
  },
  'matte-black': {
    id: 'matte-black',
    bg: '#0B0B0D',
    background: '#0B0B0D',
    panel: '#121215',
    panelRaised: '#18181D',
    surface: 'rgba(16, 16, 19, 0.82)',
    surfaceStrong: 'rgba(14, 14, 17, 0.95)',
    windowBg: 'rgba(12, 12, 14, 0.96)',
    terminalBg: '#0A0A0C',
    border: 'rgba(230, 142, 13, 0.34)',
    borderSolid: '#34302C',
    borderSoft: '#262422',
    ink: '#F3F2EF',
    muted: '#B0ADA8',
    subdued: '#73706C',
    accent: '#E68E0D',
    accentSurface: '#241B0E',
    accentDim: 'rgba(230, 142, 13, 0.18)',
    inset: '#0B0B0D',
    danger: '#F76D79',
    dangerSurface: 'rgba(247, 109, 121, 0.11)',
    dangerBorder: 'rgba(247, 109, 121, 0.28)',
    warning: '#F5B841',
    warningSurface: 'rgba(245, 184, 65, 0.11)',
    warningBorder: 'rgba(245, 184, 65, 0.28)',
    scrim: 'rgba(8, 8, 10, 0.30)',
    modalScrim: 'rgba(0, 0, 0, 0.64)',
  },
  'tokyo-night': {
    id: 'tokyo-night',
    bg: '#16161E',
    background: '#16161E',
    panel: '#1A1B26',
    panelRaised: '#212436',
    surface: 'rgba(22, 23, 34, 0.80)',
    surfaceStrong: 'rgba(22, 23, 34, 0.95)',
    windowBg: 'rgba(20, 21, 31, 0.96)',
    terminalBg: '#15161F',
    border: 'rgba(122, 162, 247, 0.34)',
    borderSolid: '#343B58',
    borderSoft: '#262B42',
    ink: '#E2E8FF',
    muted: '#A9B1D6',
    subdued: '#6E769B',
    accent: '#7AA2F7',
    accentSurface: '#1C2541',
    accentDim: 'rgba(122, 162, 247, 0.18)',
    inset: '#11131C',
    danger: '#F7768E',
    dangerSurface: 'rgba(247, 118, 142, 0.11)',
    dangerBorder: 'rgba(247, 118, 142, 0.28)',
    warning: '#E0AF68',
    warningSurface: 'rgba(224, 175, 104, 0.11)',
    warningBorder: 'rgba(224, 175, 104, 0.28)',
    scrim: 'rgba(16, 17, 26, 0.32)',
    modalScrim: 'rgba(0, 0, 0, 0.64)',
  },
  kanagawa: {
    id: 'kanagawa',
    bg: '#1F1F28',
    background: '#1F1F28',
    panel: '#242430',
    panelRaised: '#2A2A37',
    surface: 'rgba(26, 26, 35, 0.80)',
    surfaceStrong: 'rgba(25, 25, 34, 0.95)',
    windowBg: 'rgba(24, 24, 33, 0.96)',
    terminalBg: '#191922',
    border: 'rgba(230, 195, 132, 0.34)',
    borderSolid: '#43404C',
    borderSoft: '#32303C',
    ink: '#EDE8D0',
    muted: '#C2BDA6',
    subdued: '#858277',
    accent: '#E6C384',
    accentSurface: '#2E2A22',
    accentDim: 'rgba(230, 195, 132, 0.18)',
    inset: '#1A1A22',
    danger: '#E46876',
    dangerSurface: 'rgba(228, 104, 118, 0.11)',
    dangerBorder: 'rgba(228, 104, 118, 0.28)',
    warning: '#FF9E3B',
    warningSurface: 'rgba(255, 158, 59, 0.11)',
    warningBorder: 'rgba(255, 158, 59, 0.28)',
    scrim: 'rgba(20, 22, 32, 0.46)',
    modalScrim: 'rgba(0, 0, 0, 0.64)',
  },
};

export const THEME_META: Readonly<Record<ThemeId, ThemeMeta>> = {
  horus: {
    id: 'horus',
    name: 'Horus',
    swatchPrimary: '#050506',
    swatchAccent: '#F4F4F5',
    tagline: 'Pure black & crisp white',
  },
  'matte-black': {
    id: 'matte-black',
    name: 'Matte Black',
    swatchPrimary: '#0B0B0D',
    swatchAccent: '#E68E0D',
    tagline: 'Carbon slate & warm amber',
  },
  'tokyo-night': {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    swatchPrimary: '#1A1B26',
    swatchAccent: '#7AA2F7',
    tagline: 'Indigo dusk & neon cobalt',
  },
  // Shown as "Caravan" to match its camel-caravan wallpaper; the id stays
  // 'kanagawa' (the palette it is built on) so saved preferences still load.
  kanagawa: {
    id: 'kanagawa',
    name: 'Caravan',
    swatchPrimary: '#1F1F28',
    swatchAccent: '#E6C384',
    tagline: 'Desert dusk & harvest gold',
  },
};

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEME_IDS as readonly string[]).includes(value);
}

export function getThemeTokens(themeId: ThemeId): ThemeTokens {
  return THEMES[themeId] ?? THEMES.horus;
}
