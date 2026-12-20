import React from 'react';
import {Image, NativeModules, StyleSheet} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {
  DEFAULT_DESKTOP_PREFERENCES,
  DEFAULT_MEMORY_POLICY,
  parseOomExitDiagnostic,
  pickWallpaper,
  readDesktopPreferences,
  readLastOomDiagnostic,
  readMemoryPolicy,
  writeDesktopPreferences,
  writeMemoryPolicy,
  type DesktopPreferences,
  type NativeDesktopDeviceModule,
} from '../src/desktop/desktopPreferences';
import {
  ThemeProvider,
  useDesktopPreferences,
  useTheme,
  type DesktopPreferencesContextValue,
} from '../src/desktop/ThemeContext';
import {getThemeWallpaper, THEME_WALLPAPERS} from '../src/desktop/wallpapers';
import {HarnessMark} from '../src/terminal/harnessLogos';
import {
  getThemeTokens,
  isThemeId,
  THEME_IDS,
  THEME_META,
  THEMES,
  uiColors,
  type ThemeId,
  type ThemeTokens,
} from '../src/terminal/palette';

const nativeModules = NativeModules as unknown as {
  HorusDevice?: NativeDesktopDeviceModule;
};

const ONE_MIB = 1024 * 1024;
const ONE_GIB = 1024 * ONE_MIB;

afterEach(() => {
  delete nativeModules.HorusDevice;
});

describe('palette & wallpapers', () => {
  test('preserves uiColors default Horus tokens and exposes all 4 themes with metadata and wallpapers', () => {
    expect(uiColors.background).toBe('#050506');
    expect(uiColors.accent).toBe('#F4F4F5');
    expect(THEME_IDS).toEqual(['horus', 'matte-black', 'tokyo-night', 'kanagawa']);

    for (const id of THEME_IDS) {
      expect(isThemeId(id)).toBe(true);
      const tokens = THEMES[id];
      const meta = THEME_META[id];
      const wallpaper = THEME_WALLPAPERS[id];

      expect(tokens.id).toBe(id);
      expect(tokens.background).toBe(tokens.bg);
      expect(meta.id).toBe(id);
      expect(meta.swatchAccent).toBe(tokens.accent);
      expect(meta.name.length).toBeGreaterThan(0);
      expect(meta.tagline.length).toBeGreaterThan(0);
      expect(wallpaper.wallpaper).toBeDefined();
      expect(wallpaper.loginBlur).toBeDefined();
      expect(getThemeTokens(id)).toBe(tokens);
      expect(getThemeWallpaper(id)).toBe(wallpaper);
      expect(getThemeWallpaper(id, true).wallpaper).not.toEqual(wallpaper.wallpaper);
      expect(getThemeWallpaper(id, true).loginBlur).not.toEqual(wallpaper.loginBlur);
    }

    expect(isThemeId('solarized')).toBe(false);
    expect(isThemeId(null)).toBe(false);
    expect(getThemeTokens('unknown' as ThemeId)).toBe(THEMES.horus);
    expect(getThemeWallpaper('unknown' as ThemeId)).toBe(THEME_WALLPAPERS.horus);
  });
});

describe('desktopPreferences native bridge', () => {
  test('returns safe defaults when HorusDevice is absent', async () => {
    await expect(readDesktopPreferences()).resolves.toEqual(DEFAULT_DESKTOP_PREFERENCES);
    await expect(readMemoryPolicy()).resolves.toEqual(DEFAULT_MEMORY_POLICY);
    await expect(readLastOomDiagnostic()).resolves.toBeNull();
  });

  test('reads persisted desktop preferences and sanitizes partial or malformed native payloads', async () => {
    nativeModules.HorusDevice = {
      // A layout key left over from the removed Classic XP desktop is ignored.
      getDesktopPreferences: jest.fn(async () => ({
        layout: 'xp',
        themeId: 'tokyo-night',
        wallpaperMode: 'solid',
      })),
    };
    await expect(readDesktopPreferences()).resolves.toEqual({
      themeId: 'tokyo-night',
      wallpaperMode: 'solid',
    });

    nativeModules.HorusDevice = {
      getDesktopPreferences: jest.fn(async () => ({
        themeId: 'kanagawa',
        wallpaperMode: 42,
      })),
    };
    await expect(readDesktopPreferences()).resolves.toEqual({
      themeId: 'kanagawa',
      wallpaperMode: 'theme',
    });

    nativeModules.HorusDevice = {
      getDesktopPreferences: jest.fn(async () => {
        throw new Error('bridge unavailable');
      }),
    };
    await expect(readDesktopPreferences()).resolves.toEqual(DEFAULT_DESKTOP_PREFERENCES);
  });

  test('reads an imported photo wallpaper, and falls back to the theme art when the photo is missing', async () => {
    const photo = {uri: 'file:///data/user/0/com.scariflabs.horus/files/wallpapers/custom-1.webp', blurUri: 'file:///data/user/0/com.scariflabs.horus/files/wallpapers/custom-1-blur.webp'};
    nativeModules.HorusDevice = {
      getDesktopPreferences: jest.fn(async () => ({
        themeId: 'horus', wallpaperMode: 'custom',
        customWallpaperUri: photo.uri, customWallpaperBlurUri: photo.blurUri,
      })),
    };
    await expect(readDesktopPreferences()).resolves.toEqual({themeId: 'horus', wallpaperMode: 'custom', customWallpaper: photo});

    nativeModules.HorusDevice = {
      getDesktopPreferences: jest.fn(async () => ({
        themeId: 'horus', wallpaperMode: 'custom', customWallpaperUri: 'https://example.com/x.webp',
      })),
    };
    await expect(readDesktopPreferences()).resolves.toEqual({themeId: 'horus', wallpaperMode: 'theme'});
  });

  test('pickWallpaper reports picked, cancelled and native errors', async () => {
    const picked = {themeId: 'horus', wallpaperMode: 'custom', customWallpaperUri: 'file:///w/custom-2.webp', customWallpaperBlurUri: 'file:///w/custom-2-blur.webp', status: 'picked'};
    nativeModules.HorusDevice = {pickWallpaper: jest.fn(async () => picked)};
    await expect(pickWallpaper()).resolves.toEqual({
      kind: 'picked',
      preferences: {themeId: 'horus', wallpaperMode: 'custom', customWallpaper: {uri: 'file:///w/custom-2.webp', blurUri: 'file:///w/custom-2-blur.webp'}},
    });
    nativeModules.HorusDevice = {pickWallpaper: jest.fn(async () => ({themeId: 'horus', wallpaperMode: 'theme', status: 'cancelled'}))};
    await expect(pickWallpaper()).resolves.toMatchObject({kind: 'cancelled'});
    nativeModules.HorusDevice = {pickWallpaper: jest.fn(async () => { throw Object.assign(new Error('x'), {code: 'wallpaper_too_large'}); })};
    await expect(pickWallpaper()).resolves.toEqual({kind: 'error', code: 'wallpaper_too_large'});
    delete nativeModules.HorusDevice;
    await expect(pickWallpaper()).resolves.toEqual({kind: 'error', code: 'wallpaper_unavailable'});
  });

  test('validates desktop preference writes before calling native and falls back cleanly', async () => {
    const setDesktopPreferences = jest.fn(async () => ({status: 'success'}));
    nativeModules.HorusDevice = {setDesktopPreferences};

    await expect(
      writeDesktopPreferences({
        themeId: 'unknown' as ThemeId,
        wallpaperMode: 'solid',
      }),
    ).resolves.toEqual({
      themeId: 'horus',
      wallpaperMode: 'solid',
    });
    expect(setDesktopPreferences).toHaveBeenCalledWith({wallpaperMode: 'solid'});

    setDesktopPreferences.mockClear();
    nativeModules.HorusDevice = {
      getDesktopPreferences: jest.fn(async () => ({
        themeId: 'matte-black',
        wallpaperMode: 'theme',
      })),
      setDesktopPreferences,
    };
    await expect(
      writeDesktopPreferences({themeId: 'bogus' as ThemeId}),
    ).resolves.toEqual({
      themeId: 'matte-black',
      wallpaperMode: 'theme',
    });
    expect(setDesktopPreferences).not.toHaveBeenCalled();

    // Supports fallback without native module
    delete nativeModules.HorusDevice;
    await expect(writeDesktopPreferences({themeId: 'kanagawa'})).resolves.toEqual({
      themeId: 'kanagawa',
      wallpaperMode: 'theme',
    });
  });

  test('reads and normalizes memory policy across tiers, Kotlin payload keys, and fallback derivations', async () => {
    nativeModules.HorusDevice = {
      getMemoryPolicy: jest.fn(async () => ({
        lowMemoryMode: 'auto',
        effectiveTier: 'ULTRA_LOW',
        isLowMemoryActive: true,
        autoHibernateIdle: true,
        defaultMaxConcurrentSessions: 1,
        totalMemoryBytes: 2 * ONE_GIB,
        availableMemoryBytes: 480 * ONE_MIB,
        scrollbackMaxBytes: 4 * ONE_MIB,
      })),
    };

    await expect(readMemoryPolicy()).resolves.toEqual({
      lowMemoryMode: 'auto',
      effectiveTier: 'ultra_low',
      isLowMemoryActive: true,
      autoHibernateIdle: true,
      maxConcurrentSessions: 1,
      totalMemoryBytes: 2 * ONE_GIB,
      availMemoryBytes: 480 * ONE_MIB,
      scrollbackMaxBytes: 4 * ONE_MIB,
    });

    // Derives tier, low-memory flag, session limit, and scrollback cap when native returns minimal fields
    nativeModules.HorusDevice = {
      getMemoryPolicy: jest.fn(async () => ({
        lowMemoryMode: 'auto',
        totalMemoryBytes: 8 * ONE_GIB,
        availMemoryBytes: 3 * ONE_GIB,
      })),
    };
    await expect(readMemoryPolicy()).resolves.toEqual({
      lowMemoryMode: 'auto',
      effectiveTier: 'high',
      isLowMemoryActive: false,
      autoHibernateIdle: true,
      maxConcurrentSessions: 2,
      totalMemoryBytes: 8 * ONE_GIB,
      availMemoryBytes: 3 * ONE_GIB,
      scrollbackMaxBytes: 10 * ONE_MIB,
    });
  });

  test('validates memory policy writes and blocks invalid values before the bridge', async () => {
    const setMemoryPolicy = jest.fn(async (patch: Record<string, unknown>) => ({
      status: 'success',
      ...patch,
    }));
    nativeModules.HorusDevice = {setMemoryPolicy};

    await expect(
      writeMemoryPolicy({
        lowMemoryMode: 'off',
        autoHibernateIdle: false,
        maxConcurrentSessions: 4,
      }),
    ).resolves.toMatchObject({
      lowMemoryMode: 'off',
      effectiveTier: 'high',
      isLowMemoryActive: false,
      autoHibernateIdle: false,
      maxConcurrentSessions: 4,
      scrollbackMaxBytes: 10 * ONE_MIB,
    });
    expect(setMemoryPolicy).toHaveBeenCalledWith({
      lowMemoryMode: 'off',
      autoHibernateIdle: false,
      maxConcurrentSessions: 4,
    });

    setMemoryPolicy.mockClear();
    await expect(
      writeMemoryPolicy({
        lowMemoryMode: 'turbo' as 'auto',
        maxConcurrentSessions: 9,
      }),
    ).resolves.toEqual(DEFAULT_MEMORY_POLICY);
    expect(setMemoryPolicy).not.toHaveBeenCalled();

    // Without native module, still returns derived policy cleanly
    delete nativeModules.HorusDevice;
    await expect(writeMemoryPolicy({lowMemoryMode: 'on', maxConcurrentSessions: 1})).resolves.toMatchObject({
      lowMemoryMode: 'on',
      effectiveTier: 'mid_low',
      isLowMemoryActive: true,
      maxConcurrentSessions: 1,
    });
  });

  test('reads and parses OOM exit diagnostics with session scoping and Kotlin HorusDeviceModule payload shape', async () => {
    const getLastOomDiagnostic = jest.fn(async (sessionId: string | null) => ({
      sessionId: sessionId ?? 'sess-9',
      toolchain: 'opencode',
      comm: 'opencode',
      exitCode: 137,
      signal: 'SIGKILL',
      vmHwmBytes: 690 * ONE_MIB,
      rssAnonBytes: 610 * ONE_MIB,
      memAvailableBytes: 180 * ONE_MIB,
      reason: 'process_exit',
      recordedAtMs: 1733673600000,
    }));
    nativeModules.HorusDevice = {getLastOomDiagnostic};

    await expect(readLastOomDiagnostic('sess-42')).resolves.toEqual({
      sessionId: 'sess-42',
      toolchain: 'opencode',
      processName: 'opencode',
      exitCode: 137,
      signal: 'sigkill',
      peakRssBytes: 690 * ONE_MIB,
      rssAnonBytes: 610 * ONE_MIB,
      availMemoryBytes: 180 * ONE_MIB,
      likelyOom: true,
      exitReason: 'process_exit',
      recordedAtMs: 1733673600000,
    });
    expect(getLastOomDiagnostic).toHaveBeenCalledWith('sess-42');

    // Handles nullable Kotlin fields (putNull) cleanly
    nativeModules.HorusDevice = {
      getLastOomDiagnostic: jest.fn(async () => ({
        sessionId: 'sess-nulls',
        toolchain: 'claude',
        exitCode: null,
        signal: 'sigkill',
        reason: 'LOW_MEMORY',
        vmHwmBytes: null,
        rssAnonBytes: null,
        memAvailableBytes: 120 * ONE_MIB,
        comm: null,
        recordedAtMs: 1733673600001,
      })),
    };
    await expect(readLastOomDiagnostic()).resolves.toEqual({
      sessionId: 'sess-nulls',
      toolchain: 'claude',
      signal: 'sigkill',
      peakRssBytes: 0,
      availMemoryBytes: 120 * ONE_MIB,
      likelyOom: true,
      exitReason: 'LOW_MEMORY',
      recordedAtMs: 1733673600001,
    });

    nativeModules.HorusDevice = {getLastOomDiagnostic};
    await readLastOomDiagnostic();
    expect(getLastOomDiagnostic).toHaveBeenLastCalledWith(null);

    nativeModules.HorusDevice = {
      getLastOomDiagnostic: jest.fn(async () => ({status: 'none'})),
    };
    await expect(readLastOomDiagnostic('sess-42')).resolves.toBeNull();

    nativeModules.HorusDevice = {
      getLastOomDiagnostic: jest.fn(async () => {
        throw new Error('denied');
      }),
    };
    await expect(readLastOomDiagnostic('sess-42')).resolves.toBeNull();
  });
});

describe('parseOomExitDiagnostic low-memory evidence', () => {
  const base = {sessionId: 'sess-1', toolchain: 'shell', reason: 'process_exit', recordedAtMs: 100};

  test('a plain kill -9 with plenty of free memory is not a low-memory exit', () => {
    // Round-1 bug 7: idle shell, 4 MB peak, 1616 MB free after `kill -9 $$`.
    expect(parseOomExitDiagnostic({
      ...base,
      exitCode: 137,
      vmHwmBytes: 4 * ONE_MIB,
      memAvailableBytes: 1616 * ONE_MIB,
    })?.likelyOom).toBe(false);
    expect(parseOomExitDiagnostic({...base, signal: 'SIGKILL', vmHwmBytes: 4 * ONE_MIB, memAvailableBytes: 900 * ONE_MIB})?.likelyOom).toBe(false);
  });

  test('a SIGKILL without a memory reading is not called a low-memory exit', () => {
    expect(parseOomExitDiagnostic({...base, exitCode: 137, vmHwmBytes: 600 * ONE_MIB})?.likelyOom).toBe(false);
  });

  test('a SIGKILL while free memory was tight is a low-memory exit', () => {
    expect(parseOomExitDiagnostic({...base, exitCode: 137, vmHwmBytes: 4 * ONE_MIB, memAvailableBytes: 150 * ONE_MIB})?.likelyOom).toBe(true);
    // The killed process freed its memory: 900 MB free after a 700 MB process died leaves ~200 MB before.
    expect(parseOomExitDiagnostic({...base, exitCode: 137, vmHwmBytes: 700 * ONE_MIB, memAvailableBytes: 900 * ONE_MIB})?.likelyOom).toBe(true);
  });

  test('an LMK exit reason or a native verdict wins over the memory reading', () => {
    expect(parseOomExitDiagnostic({...base, reason: 'LOW_MEMORY', exitCode: 137, memAvailableBytes: 1616 * ONE_MIB})?.likelyOom).toBe(true);
    expect(parseOomExitDiagnostic({...base, exitCode: 137, memAvailableBytes: 1616 * ONE_MIB, likelyOom: true})?.likelyOom).toBe(true);
  });

  test('a non-kill abnormal exit is not a low-memory exit', () => {
    expect(parseOomExitDiagnostic({...base, exitCode: 1, memAvailableBytes: 50 * ONE_MIB})?.likelyOom).toBe(false);
  });
});

describe('ThemeContext & ThemeProvider', () => {
  test('useTheme and useDesktopPreferences return safe Horus/mac defaults without a provider', async () => {
    let observedTheme!: ThemeTokens;
    let observedCtx!: DesktopPreferencesContextValue;

    function Probe() {
      observedTheme = useTheme();
      observedCtx = useDesktopPreferences();
      return React.createElement(HarnessMark, {size: 24, toolchain: 'codex'});
    }

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(React.createElement(Probe));
    });

    expect(observedTheme).toBe(THEMES.horus);
    expect(StyleSheet.flatten(renderer.root.findByType(Image).props.style).tintColor).toBe(THEMES.horus.ink);
    expect(observedCtx.preferences).toEqual(DEFAULT_DESKTOP_PREFERENCES);
    expect(() => observedCtx.setThemeId('kanagawa')).not.toThrow();
    expect(() => observedCtx.setWallpaperMode('solid')).not.toThrow();

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('ThemeProvider hydrates persisted prefs, writes optimistically, and preserves newer local edits', async () => {
    let resolveLoad!: (value: DesktopPreferences) => void;
    const loadPromise = new Promise<DesktopPreferences>(resolve => {
      resolveLoad = resolve;
    });
    const setDesktopPreferences = jest.fn(async (patch: Partial<DesktopPreferences>) => ({
      ...DEFAULT_DESKTOP_PREFERENCES,
      ...patch,
    }));
    nativeModules.HorusDevice = {
      getDesktopPreferences: jest.fn(() => loadPromise),
      setDesktopPreferences,
    };

    let observedTheme!: ThemeTokens;
    let observedCtx!: DesktopPreferencesContextValue;

    function Probe() {
      observedTheme = useTheme();
      observedCtx = useDesktopPreferences();
      return React.createElement(HarnessMark, {size: 24, toolchain: 'codex'});
    }

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        React.createElement(ThemeProvider, null, React.createElement(Probe)),
      );
    });

    expect(observedCtx.preferences).toEqual(DEFAULT_DESKTOP_PREFERENCES);
    expect(observedTheme).toBe(THEMES.horus);

    // User switches theme BEFORE initial native hydration resolves
    await ReactTestRenderer.act(async () => {
      observedCtx.setThemeId('matte-black');
    });
    expect(observedTheme).toBe(THEMES['matte-black']);
    expect(StyleSheet.flatten(renderer.root.findByType(Image).props.style).tintColor).toBe(THEMES['matte-black'].ink);
    expect(observedCtx.preferences.themeId).toBe('matte-black');
    expect(setDesktopPreferences).toHaveBeenCalledWith({themeId: 'matte-black'});

    // Stale hydration arrives with themeId='tokyo-night', wallpaperMode='solid'
    // Local themeId edit MUST win while untouched keys hydrate!
    await ReactTestRenderer.act(async () => {
      resolveLoad({
        themeId: 'tokyo-night',
        wallpaperMode: 'solid',
      });
      await loadPromise;
    });

    expect(observedCtx.ready).toBe(true);
    expect(observedCtx.preferences).toEqual({
      themeId: 'matte-black',
      wallpaperMode: 'solid',
    });
    expect(observedTheme).toBe(THEMES['matte-black']);

    // Further setter updates work and persist
    await ReactTestRenderer.act(async () => {
      observedCtx.setWallpaperMode('theme');
    });
    expect(observedCtx.preferences).toEqual({
      themeId: 'matte-black',
      wallpaperMode: 'theme',
    });
    expect(setDesktopPreferences).toHaveBeenCalledWith({wallpaperMode: 'theme'});

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });
});
