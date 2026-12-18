import React from 'react';
import {Image, StyleSheet, View, type ImageSourcePropType} from 'react-native';
import {useTheme} from '../desktop/ThemeContext';
import type {AvatarId} from '../profile/profileStore';

/** White masks: the dithered ink and its one small detail, tinted with the theme's ink and accent. */
type SealLayers = Readonly<{ink: ImageSourcePropType; accent: ImageSourcePropType}>;

const AVATAR_IMAGES: Readonly<Record<AvatarId, SealLayers>> = {
  moth: {ink: require('../../assets/avatars/moth-ink.png'), accent: require('../../assets/avatars/moth-accent.png')},
  moon: {ink: require('../../assets/avatars/moon-ink.png'), accent: require('../../assets/avatars/moon-accent.png')},
  key: {ink: require('../../assets/avatars/key-ink.png'), accent: require('../../assets/avatars/key-accent.png')},
  quill: {ink: require('../../assets/avatars/quill-ink.png'), accent: require('../../assets/avatars/quill-accent.png')},
  seashell: {ink: require('../../assets/avatars/seashell-ink.png'), accent: require('../../assets/avatars/seashell-accent.png')},
  crystal: {ink: require('../../assets/avatars/crystal-ink.png'), accent: require('../../assets/avatars/crystal-accent.png')},
  hourglass: {ink: require('../../assets/avatars/hourglass-ink.png'), accent: require('../../assets/avatars/hourglass-accent.png')},
  skull: {ink: require('../../assets/avatars/skull-ink.png'), accent: require('../../assets/avatars/skull-accent.png')},
  candle: {ink: require('../../assets/avatars/candle-ink.png'), accent: require('../../assets/avatars/candle-accent.png')},
  potion: {ink: require('../../assets/avatars/potion-ink.png'), accent: require('../../assets/avatars/potion-accent.png')},
  lantern: {ink: require('../../assets/avatars/lantern-ink.png'), accent: require('../../assets/avatars/lantern-accent.png')},
  'bell-jar': {ink: require('../../assets/avatars/bell-jar-ink.png'), accent: require('../../assets/avatars/bell-jar-accent.png')},
  book: {ink: require('../../assets/avatars/book-ink.png'), accent: require('../../assets/avatars/book-accent.png')},
  'bird-skull': {ink: require('../../assets/avatars/bird-skull-ink.png'), accent: require('../../assets/avatars/bird-skull-accent.png')},
  scales: {ink: require('../../assets/avatars/scales-ink.png'), accent: require('../../assets/avatars/scales-accent.png')},
};

/** Spoken names for screen readers. */
export const AVATAR_LABELS: Readonly<Record<AvatarId, string>> = {
  moth: 'Moth',
  moon: 'Moon',
  key: 'Key',
  quill: 'Quill',
  seashell: 'Seashell',
  crystal: 'Crystal',
  hourglass: 'Hourglass',
  skull: 'Skull',
  candle: 'Candle',
  potion: 'Potion',
  lantern: 'Lantern',
  'bell-jar': 'Bell jar',
  book: 'Book',
  'bird-skull': 'Bird skull',
  scales: 'Scales',
};

type ProfileAvatarProps = Readonly<{
  avatar: AvatarId;
  size: number;
  testID?: string;
}>;

/** A user's dithered seal, drawn straight onto the background in the active theme's ink and accent. */
export function ProfileAvatar({avatar, size, testID}: ProfileAvatarProps): React.JSX.Element {
  const theme = useTheme();
  const layers = AVATAR_IMAGES[avatar];
  return (
    <View style={[styles.tile, {height: size, width: size}]} testID={testID}>
      <Image
        accessibilityIgnoresInvertColors
        fadeDuration={0}
        resizeMode="contain"
        source={layers.ink}
        style={[styles.image, {tintColor: theme.ink}]}
      />
      <Image
        accessibilityIgnoresInvertColors
        fadeDuration={0}
        resizeMode="contain"
        source={layers.accent}
        style={[styles.image, {tintColor: theme.accent}]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {alignItems: 'center', justifyContent: 'center', overflow: 'hidden'},
  image: {height: '100%', left: 0, position: 'absolute', top: 0, width: '100%'},
});
