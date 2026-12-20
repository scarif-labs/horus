import React from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native';
import {useTheme} from '../desktop/ThemeContext';
import {uiColors} from '../ui/brand';
import {useWindowFrameTopOffset} from '../terminal/terminalHostContext';

export {useWindowFrameTopOffset, WindowFrameOffsetContext} from '../terminal/terminalHostContext';
export const WindowFrameContext = React.createContext<boolean>(false);

export function useIsInsideWindowFrame(): boolean {
  return React.useContext(WindowFrameContext);
}

export type ScreenShellProps = Readonly<{
  children: React.ReactNode;
  backgroundColor?: string;
  keyboardAware?: boolean;
  testID?: string;
}>;

export function ScreenShell({children, backgroundColor, keyboardAware = false, testID}: ScreenShellProps): React.JSX.Element {
  const insideWindowFrame = useIsInsideWindowFrame();
  const windowTopOffset = useWindowFrameTopOffset();
  const theme = useTheme();
  const resolvedBackground = backgroundColor ?? theme.background ?? uiColors.background;
  const topInset = insideWindowFrame ? 0 : Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0;
  const keyboardOffset = insideWindowFrame ? windowTopOffset : topInset;
  const content = keyboardAware ? (
    <KeyboardAvoidingView
      behavior="padding"
      keyboardVerticalOffset={keyboardOffset}
      style={styles.flex}
    >
      {children}
    </KeyboardAvoidingView>
  ) : children;

  return (
    <>
      <StatusBar barStyle="light-content" />
      <View style={[styles.safeArea, {backgroundColor: resolvedBackground, paddingTop: topInset}]} testID={testID}>
        {content}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  flex: {flex: 1},
  safeArea: {flex: 1},
});
