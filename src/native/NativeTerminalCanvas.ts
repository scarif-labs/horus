import {requireNativeComponent, type ViewProps} from 'react-native';
import type {TerminalFrame} from '../terminal/terminalBuffer';

export type NativeTerminalLinkRange = Readonly<{
  row: number;
  startColumn: number;
  endColumn: number;
}>;

export type NativeTerminalFrameMeta = Readonly<{
  alternate: boolean;
  contentRows: number;
  /** Rows of the active screen; the last [rows] of [contentRows]. */
  rows?: number;
  cursorRow: number;
  /** Last row with visible text, or -1 when every row is blank. */
  lastContentRow: number;
  mouseTracking: boolean;
  mouseSgr: boolean;
}>;

export type NativeTerminalFontScale = Readonly<{
  fontSize: number;
  cellWidth: number;
  cellHeight: number;
}>;

export type NativeTerminalSearchState = Readonly<{
  active: boolean;
  total: number;
  index: number;
}>;

export type NativeTerminalCanvasProps = ViewProps & Readonly<{
  frame?: TerminalFrame;
  /** Native harness sessions render directly from the Android engine. */
  sessionId?: string;
  nativeRows?: number;
  nativeColumns?: number;
  /** Native sessions show the bounded installer transcript, then the TUI frame. */
  loadingText?: string;
  cellWidth: number;
  cellHeight: number;
  fontSize: number;
  links: readonly NativeTerminalLinkRange[];
  running: boolean;
  /** Bump to drop a native session's text selection (for example on Back). */
  selectionClearRequest?: number;
  /** Sent when the kind of screen changes (alternate, blank, mouse modes), not per frame. */
  onNativeFrameMeta?: (event: {nativeEvent: NativeTerminalFrameMeta}) => void;
  /** A tap on a link in a native session. */
  onTerminalLink?: (event: {nativeEvent: {url: string}}) => void;
  /** A tap on a native session that was not a link and did not end a selection. */
  onTerminalTap?: () => void;
  /** A native session's text selection started or ended. */
  onTerminalSelection?: (event: {nativeEvent: {active: boolean}}) => void;
  /** Sent when a pinch-to-zoom gesture finishes with new cell metrics. */
  onTerminalFontScale?: (event: {nativeEvent: NativeTerminalFontScale}) => void;
  /** Sent when native scrollback search match count or selected index changes. */
  onTerminalSearchState?: (event: {nativeEvent: NativeTerminalSearchState}) => void;
  /** The program's OSC 0/2 window title changed ("" when it has none). */
  onTerminalTitle?: (event: {nativeEvent: {title: string}}) => void;
}>;

/** Android's one-view Canvas terminal surface. */
export const NativeTerminalCanvas = requireNativeComponent<NativeTerminalCanvasProps>('HorusTerminalCanvas');
