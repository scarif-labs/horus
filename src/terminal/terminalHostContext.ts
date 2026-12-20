import {createContext, useContext} from 'react';
import {THEMES} from './palette';

export const WindowFrameOffsetContext = createContext<number>(0);

/** Vertical offset from the top of the screen to the inner body of the window. */
export function useWindowFrameTopOffset(): number {
  return useContext(WindowFrameOffsetContext);
}

/** One action a window's content can register in the title bar. */
export type WindowTitlebarAction = Readonly<{
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  testID?: string;
}>;

export const WindowTitlebarActionContext = createContext<((action: WindowTitlebarAction | undefined) => void) | null>(null);

export const HarnessMarkTintContext = createContext<string>(THEMES.horus.ink);
