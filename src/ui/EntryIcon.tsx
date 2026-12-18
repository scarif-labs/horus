import React from 'react';
import {Image, StyleSheet, type ImageStyle, type StyleProp} from 'react-native';
import {useTheme} from '../desktop/ThemeContext';
import type {ThemeTokens} from '../terminal/palette';

/**
 * Folder and file icons, shared by the project chooser and the file
 * explorer. The PNGs are white on transparent (sources in assets/ui/*.svg),
 * so tintColor sets the colour.
 *
 * - folder: a folder on this device
 * - folder-outline: a GitHub repository that has not been cloned yet
 * - file: a regular file
 * - refresh: the reload action on a list
 * - bell, battery: the background permissions
 * - check: a completed item
 * - layers, laptop, book: the Sessions, Remote access and Help settings
 * - palette, memory, terminal, download, user, alert: Settings navigation and notices
 * - gear: the Settings app in the dock
 */
export type EntryIconKind =
  | 'folder'
  | 'folder-outline'
  | 'file'
  | 'refresh'
  | 'bell'
  | 'battery'
  | 'check'
  | 'layers'
  | 'laptop'
  | 'book'
  | 'palette'
  | 'memory'
  | 'terminal'
  | 'download'
  | 'user'
  | 'alert'
  | 'plus'
  | 'search'
  | 'gear';

const SOURCES = {
  folder: require('../../assets/ui/folder.png'),
  'folder-outline': require('../../assets/ui/folder-outline.png'),
  file: require('../../assets/ui/file.png'),
  refresh: require('../../assets/ui/refresh.png'),
  bell: require('../../assets/ui/bell.png'),
  battery: require('../../assets/ui/battery.png'),
  check: require('../../assets/ui/check.png'),
  layers: require('../../assets/ui/layers.png'),
  laptop: require('../../assets/ui/laptop.png'),
  book: require('../../assets/ui/book.png'),
  palette: require('../../assets/ui/palette.png'),
  memory: require('../../assets/ui/memory.png'),
  terminal: require('../../assets/ui/terminal.png'),
  download: require('../../assets/ui/download.png'),
  user: require('../../assets/ui/user.png'),
  alert: require('../../assets/ui/alert.png'),
  plus: require('../../assets/ui/plus.png'),
  search: require('../../assets/ui/search.png'),
  gear: require('../../assets/ui/gear.png'),
} as const;

function defaultTintFor(kind: EntryIconKind, theme: ThemeTokens): string {
  switch (kind) {
    case 'folder':
    case 'refresh':
      return theme.accent;
    case 'folder-outline':
    case 'file':
      return theme.muted;
    case 'check':
      return theme.background;
    default:
      return theme.ink;
  }
}

type EntryIconProps = Readonly<{kind: EntryIconKind; size?: number; tint?: string; style?: StyleProp<ImageStyle>}>;

export function EntryIcon({kind, size = 24, tint, style}: EntryIconProps): React.JSX.Element {
  const theme = useTheme();
  return (
    <Image
      accessibilityElementsHidden
      importantForAccessibility="no"
      resizeMode="contain"
      source={SOURCES[kind]}
      style={[styles.icon, {height: size, tintColor: tint ?? defaultTintFor(kind, theme), width: size}, style]}
      testID={`entry-icon-${kind}`}
    />
  );
}

const styles = StyleSheet.create({
  icon: {marginRight: 12},
});
