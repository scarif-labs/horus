import React from 'react';
import {AnchoredMenu, AnchoredMenuDivider, AnchoredMenuItem, type MenuAnchor} from './AnchoredMenu';
import type {WallpaperMode} from './desktopPreferences';
import {useDesktopPreferences} from './ThemeContext';

export type WallpaperMenuAnchor = MenuAnchor;

export type WallpaperContextMenuProps = Readonly<{
  visible: boolean;
  anchor: WallpaperMenuAnchor;
  onClose: () => void;
  /** Runs after a photo pick that failed, so the desktop can say so. */
  onPickFailed: () => void;
}>;

type Choice = Readonly<{mode: WallpaperMode; title: string; testID: string}>;

/**
 * The home screen's long-press menu, styled like the dock's: choose a photo
 * from the gallery, or switch between the theme artwork, the photo already
 * picked, and a solid colour. The current one is checked.
 */
export function WallpaperContextMenu({visible, anchor, onClose, onPickFailed}: WallpaperContextMenuProps): React.JSX.Element | null {
  const {preferences, setWallpaperMode, pickWallpaper} = useDesktopPreferences();
  const choices: readonly Choice[] = [
    {mode: 'theme', title: 'Theme artwork', testID: 'wallpaper-menu-theme'},
    ...(preferences.customWallpaper === undefined ? [] : [{mode: 'custom', title: 'Your photo', testID: 'wallpaper-menu-custom'} as const]),
    {mode: 'solid', title: 'Solid colour', testID: 'wallpaper-menu-solid'},
  ];
  return (
    <AnchoredMenu anchor={anchor} onClose={onClose} testID="wallpaper-context-menu" title="Wallpaper" visible={visible}>
      <AnchoredMenuItem
        accessibilityLabel="Choose a wallpaper from your photos"
        detail="Opens your gallery"
        mark="+"
        onPress={() => {
          onClose();
          void pickWallpaper().then(result => { if (result === 'error') onPickFailed(); });
        }}
        testID="wallpaper-menu-pick"
        title="Choose from photos…"
      />
      <AnchoredMenuDivider />
      {choices.map(choice => {
        const current = preferences.wallpaperMode === choice.mode;
        return (
          <AnchoredMenuItem
            key={choice.mode}
            mark={current ? '✓' : undefined}
            onPress={() => { onClose(); setWallpaperMode(choice.mode); }}
            selected={current}
            testID={`${choice.testID}${current ? '-selected' : ''}`}
            title={choice.title}
          />
        );
      })}
    </AnchoredMenu>
  );
}
