import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {getThemeTokens, THEMES, type ThemeId, type ThemeTokens} from '../terminal/palette';
import {HarnessMarkTintContext} from '../terminal/terminalHostContext';
import {
  DEFAULT_DESKTOP_PREFERENCES,
  pickWallpaper as pickNativeWallpaper,
  readDesktopPreferences,
  sanitizeDesktopPreferencesPatch,
  writeDesktopPreferences,
  type DesktopPreferences,
  type DesktopPreferencesPatch,
  type PickWallpaperResult,
  type WallpaperMode,
} from './desktopPreferences';

export type DesktopPreferencesContextValue = Readonly<{
  preferences: DesktopPreferences;
  theme: ThemeTokens;
  ready: boolean;
  setThemeId: (themeId: ThemeId) => void;
  setWallpaperMode: (wallpaperMode: WallpaperMode) => void;
  /** Opens the gallery; a picked photo becomes the wallpaper. */
  pickWallpaper: () => Promise<PickWallpaperResult['kind']>;
  updatePreferences: (patch: DesktopPreferencesPatch) => void;
}>;

const noop = () => {};

const DEFAULT_CONTEXT_VALUE: DesktopPreferencesContextValue = {
  preferences: DEFAULT_DESKTOP_PREFERENCES,
  theme: THEMES.horus,
  ready: true,
  setThemeId: noop,
  setWallpaperMode: noop,
  pickWallpaper: async () => 'error',
  updatePreferences: noop,
};

const ThemeContext = createContext<DesktopPreferencesContextValue>(DEFAULT_CONTEXT_VALUE);

export type ThemeProviderProps = Readonly<{
  children: React.ReactNode;
  initialPreferences?: DesktopPreferencesPatch;
}>;

/**
 * Provides the active theme tokens and desktop preferences across the
 * UI tree. Loads persisted preferences on mount, applies updates
 * optimistically, and persists changes natively without overwriting newer
 * local edits if hydration finishes late.
 */
export function ThemeProvider({
  children,
  initialPreferences,
}: ThemeProviderProps): React.JSX.Element {
  const [preferences, setPreferences] = useState<DesktopPreferences>(() => ({
    ...DEFAULT_DESKTOP_PREFERENCES,
    ...sanitizeDesktopPreferencesPatch(initialPreferences),
  }));
  const [ready, setReady] = useState(false);
  const dirtyKeysRef = useRef<Set<keyof DesktopPreferences>>(new Set());

  useEffect(() => {
    let cancelled = false;
    readDesktopPreferences()
      .then(loaded => {
        if (cancelled) return;
        setPreferences(current => {
          const dirty = dirtyKeysRef.current;
          return {
            themeId: dirty.has('themeId') ? current.themeId : loaded.themeId,
            wallpaperMode: dirty.has('wallpaperMode')
              ? current.wallpaperMode
              : loaded.wallpaperMode,
            ...(loaded.customWallpaper === undefined ? {} : {customWallpaper: loaded.customWallpaper}),
          };
        });
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const updatePreferences = useCallback((patch: DesktopPreferencesPatch) => {
    const sanitized = sanitizeDesktopPreferencesPatch(patch);
    const keys = Object.keys(sanitized) as Array<keyof DesktopPreferences>;
    if (keys.length === 0) return;
    for (const key of keys) {
      dirtyKeysRef.current.add(key);
    }
    setPreferences(current => ({...current, ...sanitized}));
    void writeDesktopPreferences(sanitized);
  }, []);

  const setThemeId = useCallback(
    (themeId: ThemeId) => {
      updatePreferences({themeId});
    },
    [updatePreferences],
  );

  const setWallpaperMode = useCallback(
    (wallpaperMode: WallpaperMode) => {
      updatePreferences({wallpaperMode});
    },
    [updatePreferences],
  );

  const pickWallpaper = useCallback(async () => {
    const result = await pickNativeWallpaper();
    if (result.kind === 'picked') {
      dirtyKeysRef.current.add('wallpaperMode');
      setPreferences(current => ({
        ...current,
        wallpaperMode: result.preferences.wallpaperMode,
        ...(result.preferences.customWallpaper === undefined ? {} : {customWallpaper: result.preferences.customWallpaper}),
      }));
    }
    return result.kind;
  }, []);

  const value = useMemo<DesktopPreferencesContextValue>(
    () => ({
      preferences,
      theme: getThemeTokens(preferences.themeId),
      ready,
      setThemeId,
      setWallpaperMode,
      pickWallpaper,
      updatePreferences,
    }),
    [pickWallpaper, preferences, ready, setThemeId, setWallpaperMode, updatePreferences],
  );

  return (
    <ThemeContext.Provider value={value}>
      <HarnessMarkTintContext.Provider value={value.theme.ink}>{children}</HarnessMarkTintContext.Provider>
    </ThemeContext.Provider>
  );
}

/** Returns the active theme tokens (safe Horus defaults even without a ThemeProvider). */
export function useTheme(): ThemeTokens {
  return useContext(ThemeContext).theme;
}

/** Returns desktop preferences and setters (safe Horus/mac defaults even without a ThemeProvider). */
export function useDesktopPreferences(): DesktopPreferencesContextValue {
  return useContext(ThemeContext);
}
