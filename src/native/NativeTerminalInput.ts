import {requireNativeComponent, type ViewProps} from 'react-native';

export type NativeTerminalInputProps = ViewProps & Readonly<{
  sessionId?: string;
  terminalEnabled: boolean;
  terminalAutoFocus: boolean;
  ctrlActive: boolean;
  altActive: boolean;
  ctrlLocked: boolean;
  altLocked: boolean;
  /** The native view applied CTRL/ALT to a key and released them (one-shot). */
  onModifiersConsumed?: () => void;
  /** Hardware keyboard Ctrl+Shift+F requested in-terminal scrollback search. */
  onSearchRequested?: () => void;
  keyboardShowRequest: number;
  keyboardHideRequest: number;
  /** Changing it empties the editor's copy of the typed line. */
  lineResetRequest: number;
}>;

/** Android keyboard bridge that writes committed text directly to the PTY. */
export const NativeTerminalInput = requireNativeComponent<NativeTerminalInputProps>('HorusTerminalInput');
