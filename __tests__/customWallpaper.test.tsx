import React from 'react';
import {Image, NativeModules} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import type {NativeDesktopDeviceModule} from '../src/desktop/desktopPreferences';
import {ThemeProvider} from '../src/desktop/ThemeContext';
import {WallpaperBackdrop} from '../src/desktop/WallpaperBackdrop';
import {WallpaperContextMenu} from '../src/desktop/WallpaperContextMenu';
import {getThemeWallpaper} from '../src/desktop/wallpapers';
import {DesktopAppearancePanel} from '../src/ui/DesktopAppearancePanel';

const nativeModules = NativeModules as unknown as {HorusDevice?: NativeDesktopDeviceModule};

const PHOTO = {
  customWallpaperUri: 'file:///data/files/wallpapers/custom-7.webp',
  customWallpaperBlurUri: 'file:///data/files/wallpapers/custom-7-blur.webp',
};

afterEach(() => {
  delete nativeModules.HorusDevice;
});

async function render(native: NativeDesktopDeviceModule) {
  nativeModules.HorusDevice = native;
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(
      <ThemeProvider>
        <WallpaperBackdrop><DesktopAppearancePanel /></WallpaperBackdrop>
        <WallpaperBackdrop blurred><></></WallpaperBackdrop>
      </ThemeProvider>,
    );
  });
  const find = (testID: string) => renderer.root.findAll(node => node.props.testID === testID && typeof node.type !== 'string')[0] ?? renderer.root.findByProps({testID});
  const press = async (testID: string) => {
    await ReactTestRenderer.act(async () => {
      find(testID).props.onPress();
      for (let index = 0; index < 4; index += 1) await Promise.resolve();
    });
  };
  const layout = async (testID: string, width: number, height: number) => {
    await ReactTestRenderer.act(async () => {
      find(`${testID}-container`).props.onLayout({nativeEvent: {layout: {width, height, x: 0, y: 0}}});
    });
  };
  const imageSource = (testID: string) => renderer.root.findAllByType(Image)
    .find(node => node.props.testID === testID)?.props.source;
  return {renderer, find, imageSource, layout, press};
}

describe('built-in wallpaper layout', () => {
  test('desktop and lock screen use their own measurements and switch crops on resize', async () => {
    const {renderer, imageSource, layout} = await render({
      getDesktopPreferences: jest.fn(async () => ({themeId: 'horus', wallpaperMode: 'theme'})),
    });
    const portrait = getThemeWallpaper('horus');
    const landscape = getThemeWallpaper('horus', true);

    expect(imageSource('wallpaper-image')).toBeUndefined();
    expect(imageSource('wallpaper-image-blur')).toBeUndefined();
    await layout('wallpaper-image', 1200, 800);
    await layout('wallpaper-image-blur', 500, 900);
    expect(imageSource('wallpaper-image')).toBe(landscape.wallpaper);
    expect(imageSource('wallpaper-image-blur')).toBe(portrait.loginBlur);

    // Native removes or collapses views transiently during layout changes.
    await layout('wallpaper-image', 0, 0);
    expect(imageSource('wallpaper-image')).toBe(landscape.wallpaper);

    await layout('wallpaper-image', 550, 800);
    await layout('wallpaper-image-blur', 900, 650);
    expect(imageSource('wallpaper-image')).toBe(portrait.wallpaper);
    expect(imageSource('wallpaper-image-blur')).toBe(landscape.loginBlur);
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });

  test('uses a square layout as portrait and measures theme previews separately', async () => {
    const {renderer, find, imageSource, layout} = await render({
      getDesktopPreferences: jest.fn(async () => ({themeId: 'kanagawa', wallpaperMode: 'theme'})),
    });
    await layout('wallpaper-image', 800, 800);
    await layout('settings-theme-kanagawa-wallpaper', 140, 66);
    expect(imageSource('wallpaper-image')).toBe(getThemeWallpaper('kanagawa').wallpaper);
    expect(imageSource('settings-theme-kanagawa-wallpaper')).toBe(getThemeWallpaper('kanagawa', true).loginBlur);
    expect(find('settings-theme-kanagawa').props.accessibilityLabel).toMatch(/^Carava theme/);
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });

  test('solid mode never mounts either wallpaper image', async () => {
    const {renderer} = await render({
      getDesktopPreferences: jest.fn(async () => ({themeId: 'horus', wallpaperMode: 'solid'})),
    });
    expect(renderer.root.findAllByProps({testID: 'wallpaper-image'})).toHaveLength(0);
    expect(renderer.root.findAllByProps({testID: 'wallpaper-image-container'})).toHaveLength(0);
    expect(renderer.root.findAllByProps({testID: 'wallpaper-image-blur'})).toHaveLength(0);
    expect(renderer.root.findAllByProps({testID: 'wallpaper-image-blur-container'})).toHaveLength(0);
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });
});

describe('photo wallpaper', () => {
  test('draws the imported photo on the desktop and its blurred copy on the lock screen', async () => {
    const {renderer, find, imageSource} = await render({
      getDesktopPreferences: jest.fn(async () => ({layout: 'mac', themeId: 'horus', wallpaperMode: 'custom', ...PHOTO})),
    });
    expect(imageSource('wallpaper-image')).toEqual({uri: PHOTO.customWallpaperUri});
    expect(imageSource('wallpaper-image-blur')).toEqual({uri: PHOTO.customWallpaperBlurUri});
    expect(find('settings-wallpaper-caption').props.children).toContain('Long-press the home screen to change it');
    expect(renderer.root.findAllByProps({testID: 'settings-wallpaper-change-photo'}).length).toBeGreaterThan(0);
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });

  test('Photo with nothing imported opens the gallery, then shows the picked photo', async () => {
    const pick = jest.fn(async () => ({layout: 'mac', themeId: 'horus', wallpaperMode: 'custom', ...PHOTO, status: 'picked'}));
    const setDesktopPreferences = jest.fn(async () => ({}));
    const {renderer, find, imageSource, press} = await render({
      getDesktopPreferences: jest.fn(async () => ({layout: 'mac', themeId: 'horus', wallpaperMode: 'theme'})),
      setDesktopPreferences,
      pickWallpaper: pick,
    });
    expect(find('settings-wallpaper-caption').props.children).toContain('Long-press the home screen to use a photo');
    await press('settings-wallpaper-custom');
    expect(pick).toHaveBeenCalledTimes(1);
    expect(setDesktopPreferences).not.toHaveBeenCalled();
    expect(imageSource('wallpaper-image')).toEqual({uri: PHOTO.customWallpaperUri});
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });

  test('a photo that cannot be read says so and keeps the current wallpaper', async () => {
    const {renderer, find, imageSource, layout, press} = await render({
      getDesktopPreferences: jest.fn(async () => ({layout: 'mac', themeId: 'horus', wallpaperMode: 'theme'})),
      pickWallpaper: jest.fn(async () => { throw Object.assign(new Error('bad'), {code: 'wallpaper_unreadable'}); }),
    });
    await layout('wallpaper-image', 1000, 650);
    await press('settings-wallpaper-custom');
    expect(find('settings-wallpaper-caption').props.children).toBe('Couldn’t use that photo. Try another one.');
    expect(imageSource('wallpaper-image')).toBe(getThemeWallpaper('horus', true).wallpaper);
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });

  test('the long-press menu picks a photo or switches between theme, photo and solid', async () => {
    const pick = jest.fn(async () => ({layout: 'mac', themeId: 'horus', wallpaperMode: 'custom', ...PHOTO, status: 'picked'}));
    const setDesktopPreferences = jest.fn(async () => ({}));
    nativeModules.HorusDevice = {
      getDesktopPreferences: jest.fn(async () => ({layout: 'mac', themeId: 'horus', wallpaperMode: 'theme'})),
      setDesktopPreferences,
      pickWallpaper: pick,
    };
    const onClose = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <ThemeProvider>
          <WallpaperContextMenu anchor={{x: 200, y: 400}} onClose={onClose} onPickFailed={() => undefined} visible />
        </ThemeProvider>,
      );
    });
    const has = (testID: string) => renderer.root.findAllByProps({testID}).length > 0;
    const press = async (testID: string) => {
      await ReactTestRenderer.act(async () => {
        renderer.root.findAll(node => node.props.testID === testID)[0].props.onPress();
        for (let index = 0; index < 4; index += 1) await Promise.resolve();
      });
    };
    // No photo yet: no "Your photo" row; the theme artwork is checked.
    expect(has('wallpaper-menu-theme-selected')).toBe(true);
    expect(has('wallpaper-menu-custom')).toBe(false);
    await press('wallpaper-menu-pick');
    expect(onClose).toHaveBeenCalled();
    expect(pick).toHaveBeenCalledTimes(1);
    // The picked photo is now listed and checked.
    expect(has('wallpaper-menu-custom-selected')).toBe(true);
    await press('wallpaper-menu-solid');
    expect(setDesktopPreferences).toHaveBeenLastCalledWith({wallpaperMode: 'solid'});
    expect(has('wallpaper-menu-solid-selected')).toBe(true);
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });
});
