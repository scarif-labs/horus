import React from 'react';
import {Image, Platform, StatusBar, StyleSheet, Text, View} from 'react-native';
import {WindowFrameContext, WindowFrameOffsetContext} from '../screen/ScreenShell';
import {BrandMark} from '../terminal/BrandMark';
import {HARNESS_LOGO_SOURCES} from '../terminal/harnessLogos';
import type {ThemeTokens} from '../terminal/palette';
import {EntryIcon} from '../ui/EntryIcon';
import {InteractivePressable} from '../ui/InteractivePressable';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from '../ui/typography';
import {useTheme} from './ThemeContext';

/** One text button a window's content shows in the titlebar, left of minimize. */
export type WindowTitlebarAction = Readonly<{
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  testID?: string;
}>;

/**
 * Lets the content of a framed window put a [WindowTitlebarAction] in the
 * titlebar (the terminal's FIND), instead of floating it over its own output.
 * Null outside a frame.
 */
export const WindowTitlebarActionContext = React.createContext<((action: WindowTitlebarAction | undefined) => void) | null>(null);

export type DesktopWindowFrameIcon =
  | 'claude'
  | 'codex'
  | 'opencode'
  | 'shell'
  | 'files'
  | 'settings'
  | 'projects'
  | 'account'
  | 'github';

export type DesktopWindowFrameProps = Readonly<{
  title: string;
  subtitle?: string;
  icon?: DesktopWindowFrameIcon;
  canMinimize?: boolean;
  canClose?: boolean;
  onMinimize?: () => void;
  onClose?: () => void;
  bottomOffset?: number;
  /** Edge-to-edge: drops the wallpaper peek, rounded corners, and border. */
  fullscreen?: boolean;
  /**
   * Drops the titlebar and status-bar inset. For typing in landscape, where
   * the keyboard otherwise leaves the terminal no rows at all.
   */
  chromeless?: boolean;
  children: React.ReactNode;
  testID?: string;
}>;

function renderTitlebarIcon(icon: DesktopWindowFrameIcon | undefined, theme: ThemeTokens): React.JSX.Element {
  if (icon === 'claude' || icon === 'codex' || icon === 'opencode') {
    return (
      <Image
        accessibilityElementsHidden
        importantForAccessibility="no"
        resizeMode="contain"
        source={HARNESS_LOGO_SOURCES[icon]}
        style={[styles.appIcon, icon === 'codex' ? {tintColor: theme.ink} : null]}
      />
    );
  }
  if (icon === 'shell') {
    return (
      <View style={[styles.shellGlyphBox, {backgroundColor: theme.accentSurface, borderColor: theme.borderSolid}]}>
        <Text style={[styles.shellGlyph, {color: theme.accent}]}>&gt;_</Text>
      </View>
    );
  }
  if (icon === 'files' || icon === 'projects') {
    return <EntryIcon kind="folder" size={15} style={styles.entryIcon} tint={theme.accent} />;
  }
  if (icon === 'settings') {
    return <EntryIcon kind="gear" size={15} style={styles.entryIcon} tint={theme.accent} />;
  }
  return (
    <View style={styles.brandMarkWrap}>
      <BrandMark accessible={false} size={16} />
    </View>
  );
}

/**
 * Framed near-fullscreen OS window with a 6dp wallpaper peek, 12dp rounded
 * chrome, 38dp titlebar, and WindowFrameContext so inner ScreenShell views do
 * not double-pad for the Android StatusBar.
 */
export function DesktopWindowFrame({
  title,
  subtitle,
  icon,
  canMinimize = true,
  canClose = true,
  onMinimize,
  onClose,
  bottomOffset,
  fullscreen = false,
  chromeless = false,
  children,
  testID,
}: DesktopWindowFrameProps): React.JSX.Element {
  const theme = useTheme();
  const topInset = Platform.OS === 'android' && !chromeless ? StatusBar.currentHeight ?? 0 : 0;
  const resolvedBottomPadding = bottomOffset ?? (fullscreen ? 0 : 6);
  const peek = fullscreen ? 0 : 6;
  const titlebarHeight = chromeless ? 0 : TITLEBAR_HEIGHT;
  const bodyTopOffset = topInset + peek + titlebarHeight + (fullscreen ? 0 : 1);
  const [titlebarAction, setTitlebarAction] = React.useState<WindowTitlebarAction | undefined>();

  return (
    <View
      collapsable={false}
      style={[
        styles.outer,
        fullscreen && {backgroundColor: theme.surfaceStrong},
        {
          paddingBottom: resolvedBottomPadding,
          paddingHorizontal: peek,
          paddingTop: topInset + peek,
        },
      ]}
      testID={testID ?? 'desktop-window-frame'}>
      <View
        style={[
          styles.frame,
          fullscreen && styles.frameFullscreen,
          {backgroundColor: theme.windowBg, borderColor: theme.border},
        ]}>
        {chromeless ? null : <View
          style={[
            styles.titlebar,
            {backgroundColor: theme.surfaceStrong, borderBottomColor: theme.borderSoft},
          ]}
          testID="window-titlebar">
          <View style={styles.titleLeft}>
            {renderTitlebarIcon(icon, theme)}
            <Text numberOfLines={1} style={[styles.title, {color: theme.ink}]}>
              {title}
            </Text>
            {subtitle ? (
              <Text ellipsizeMode="middle" numberOfLines={1} style={[styles.subtitle, {color: theme.muted}]}>
                {` · ${subtitle}`}
              </Text>
            ) : null}
          </View>

          <View style={styles.controls}>
            {titlebarAction !== undefined ? (
              <InteractivePressable
                accessibilityLabel={titlebarAction.accessibilityLabel}
                accessibilityRole="button"
                hitSlop={{top: 11, bottom: 11, left: 6, right: 3}}
                onPress={event => {
                  event?.stopPropagation?.();
                  titlebarAction.onPress();
                }}
                style={[
                  styles.actionButton,
                  {backgroundColor: theme.panelRaised, borderColor: theme.borderSolid},
                ]}
                testID={titlebarAction.testID ?? 'window-titlebar-action'}>
                <Text style={[styles.actionLabel, {color: theme.muted}]}>{titlebarAction.label}</Text>
              </InteractivePressable>
            ) : null}
            {canMinimize && onMinimize ? (
              <InteractivePressable
                accessibilityLabel="Minimize window"
                accessibilityRole="button"
                hitSlop={{top: 11, bottom: 11, left: 10, right: 3}}
                onPress={event => {
                  event?.stopPropagation?.();
                  onMinimize();
                }}
                style={[
                  styles.controlButton,
                  {backgroundColor: theme.panelRaised, borderColor: theme.borderSolid},
                ]}
                testID="window-minimize">
                <Text style={[styles.controlGlyph, {color: theme.ink}]}>−</Text>
              </InteractivePressable>
            ) : null}

            {canClose && onClose ? (
              <InteractivePressable
                accessibilityLabel="Close window"
                accessibilityRole="button"
                hitSlop={{top: 11, bottom: 11, left: 3, right: 10}}
                onPress={event => {
                  event?.stopPropagation?.();
                  onClose();
                }}
                style={[
                  styles.controlButton,
                  {backgroundColor: theme.panelRaised, borderColor: theme.borderSolid},
                ]}
                testID="window-close">
                <Text style={[styles.controlGlyph, {color: theme.danger}]}>×</Text>
              </InteractivePressable>
            ) : null}
          </View>
        </View>}

        <WindowFrameContext.Provider value={true}>
          <WindowFrameOffsetContext.Provider value={bodyTopOffset}>
            <WindowTitlebarActionContext.Provider value={chromeless ? null : setTitlebarAction}>
              <View style={styles.body}>{children}</View>
            </WindowTitlebarActionContext.Provider>
          </WindowFrameOffsetContext.Provider>
        </WindowFrameContext.Provider>
      </View>
    </View>
  );
}

const TITLEBAR_HEIGHT = 38;

const styles = StyleSheet.create({
  outer: {
    flex: 1,
  },
  frame: {
    borderRadius: 12,
    borderWidth: 1,
    flex: 1,
    overflow: 'hidden',
  },
  frameFullscreen: {
    borderRadius: 0,
    borderWidth: 0,
  },
  titlebar: {
    alignItems: 'center',
    borderBottomWidth: 1,
    flexDirection: 'row',
    height: TITLEBAR_HEIGHT,
    justifyContent: 'space-between',
    paddingLeft: 10,
    paddingRight: 6,
  },
  titleLeft: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    minWidth: 0,
    paddingRight: 8,
  },
  appIcon: {
    height: 16,
    marginRight: 8,
    width: 16,
  },
  entryIcon: {
    marginRight: 8,
  },
  brandMarkWrap: {
    marginRight: -1,
  },
  shellGlyphBox: {
    alignItems: 'center',
    borderRadius: 4,
    borderWidth: 1,
    height: 18,
    justifyContent: 'center',
    marginRight: 8,
    width: 20,
  },
  shellGlyph: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 9,
    fontWeight: '800',
  },
  title: {
    flexShrink: 0,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12.5,
    fontWeight: '700',
  },
  subtitle: {
    flexShrink: 1,
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 10.5,
  },
  controls: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  controlButton: {
    alignItems: 'center',
    borderRadius: 7,
    borderWidth: 1,
    height: 26,
    justifyContent: 'center',
    width: 28,
  },
  actionButton: {
    alignItems: 'center',
    borderRadius: 7,
    borderWidth: 1,
    height: 26,
    justifyContent: 'center',
    paddingHorizontal: 9,
  },
  actionLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  controlGlyph: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 16,
  },
  body: {
    flex: 1,
  },
});
