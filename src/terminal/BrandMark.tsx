import React from 'react';
import {Image, StyleSheet, View} from 'react-native';

export type BrandMarkProps = Readonly<{
  accessible?: boolean;
  size?: number;
  tintColor?: string;
}>;

/**
 * The Horus eye mark, shared by the terminal and the UI brand header. It and
 * its image live under src/terminal because the terminal boundary scan only
 * lets src/terminal import files from its own tree.
 */
export function BrandMark({accessible = true, size = 42, tintColor}: BrandMarkProps): React.JSX.Element {
  return (
    <View accessible={accessible} accessibilityLabel={accessible ? 'Horus' : undefined} style={[styles.mark, {height: size, width: size}]}>
      <Image
        fadeDuration={0}
        source={require('./horus.png')}
        resizeMode="contain"
        style={[styles.markImage, {height: size, width: size}, tintColor === undefined ? null : {tintColor}]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  mark: {height: 42, justifyContent: 'center', marginRight: 9, width: 42},
  markImage: {height: 42, width: 42},
});
