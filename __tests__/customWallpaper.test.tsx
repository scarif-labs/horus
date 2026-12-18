import React from 'react';
import {NativeModules} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import type {NativeDesktopDeviceModule} from '../src/desktop/desktopPreferences';
import {ThemeProvider} from '../src/desktop/ThemeContext';
import {WallpaperBackdrop} from '../src/desktop/WallpaperBackdrop';
import {WallpaperContextMenu} from '../src/desktop/WallpaperContextMenu';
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
  return {renderer, find, press};
}

describe('photo wallpaper', () => {
  test('draws the imported photo on the desktop and its blurred copy on the lock screen', async () => {
    const {renderer, find} = await render({
      getDesktopPreferences: jest.fn(async () => ({layout: 'mac', themeId: 'horus', wallpaperMode: 'custom', ...PHOTO})),
    });
    expect(find('wallpaper-image').props.source).toEqual({uri: PHOTO.customWallpaperUri});
    expect(find('wallpaper-image-blur').props.source).toEqual({uri: PHOTO.customWallpaperBlurUri});
    expect(find('settings-wallpaper-caption').props.children).toContain('Long-press the home screen to change it');
    expect(renderer.root.findAllByProps({testID: 'settings-wallpaper-change-photo'}).length).toBeGreaterThan(0);
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });

  test('Photo with nothing imported opens the gallery, then shows the picked photo', async () => {
    const pick = jest.fn(async () => ({layout: 'mac', themeId: 'horus', wallpaperMode: 'custom', ...PHOTO, status: 'picked'}));
    const setDesktopPreferences = jest.fn(async () => ({}));
    const {renderer, find, press} = await render({
      getDesktopPreferences: jest.fn(async () => ({layout: 'mac', themeId: 'horus', wallpaperMode: 'theme'})),
      setDesktopPreferences,
      pickWallpaper: pick,
    });
    expect(find('settings-wallpaper-caption').props.children).toContain('Long-press the home screen to use a photo');
    await press('settings-wallpaper-custom');
    expect(pick).toHaveBeenCalledTimes(1);
    expect(setDesktopPreferences).not.toHaveBeenCalled();
    expect(find('wallpaper-image').props.source).toEqual({uri: PHOTO.customWallpaperUri});
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });

  test('a photo that cannot be read says so and keeps the current wallpaper', async () => {
    const {renderer, find, press} = await render({
      getDesktopPreferences: jest.fn(async () => ({layout: 'mac', themeId: 'horus', wallpaperMode: 'theme'})),
      pickWallpaper: jest.fn(async () => { throw Object.assign(new Error('bad'), {code: 'wallpaper_unreadable'}); }),
    });
    await press('settings-wallpaper-custom');
    expect(find('settings-wallpaper-caption').props.children).toBe('Couldn’t use that photo. Try another one.');
    expect(find('wallpaper-image').props.source).not.toHaveProperty('uri');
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
