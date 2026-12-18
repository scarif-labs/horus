import React from 'react';
import {
  ActivityIndicator,
  Animated,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {useTheme} from '../../desktop/ThemeContext';
import {WallpaperBackdrop} from '../../desktop/WallpaperBackdrop';
import {ScreenShell} from '../../screen/ScreenShell';
import {BrandMark} from '../../terminal/BrandMark';
import {InteractivePressable as Pressable} from '../InteractivePressable';
import {HORUS_WORDMARK_FONT_FAMILY, MONO_FONT_FAMILY, UI_FONT_FAMILY} from '../typography';

const HERO_VEIL_COLOR = 'rgba(4, 4, 6, 0.22)';

export type BackgroundDownloadPill = Readonly<{
  status: 'working' | 'ready' | 'failed';
  label: string;
}>;

export type FirstBootShellProps = Readonly<{
  /** 'hero' shows the crisp dithered wallpaper with an editorial veil; 'assistant' uses the blurred lock-screen backdrop. */
  mode: 'hero' | 'assistant';
  step: number;
  totalSteps: number;
  screenTestID: string;
  onBack?: () => void;
  backgroundStatus?: BackgroundDownloadPill;
  consequence?: string;
  footer?: React.ReactNode;
  /** Overrides the mode's backdrop: 'crisp' keeps the top bar but shows the unblurred wallpaper. */
  wallpaper?: 'blurred' | 'crisp';
  /** Children fill the area under the top bar edge to edge, with no scroll view or padding. */
  fill?: boolean;
  children: React.ReactNode;
}>;

/**
 * Shared First Boot OS shell. Replaces the flat solid AuthScreenLayout during
 * onboarding so first run matches Horus's dithered-wallpaper Lock Screen and
 * Glass OS Desktop from the very first frame.
 */
export function FirstBootShell({
  mode,
  step,
  totalSteps,
  screenTestID,
  onBack,
  backgroundStatus,
  consequence,
  footer,
  wallpaper,
  fill = false,
  children,
}: FirstBootShellProps): React.JSX.Element {
  const theme = useTheme();
  const entrance = React.useRef(new Animated.Value(0)).current;

  React.useEffect(() => {
    entrance.setValue(0);
    const anim = Animated.timing(entrance, {
      duration: 200,
      toValue: 1,
      useNativeDriver: true,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [entrance, screenTestID]);

  const animatedStyle = {
    opacity: entrance.interpolate({inputRange: [0, 1], outputRange: [0.85, 1]}),
    transform: [
      {
        translateY: entrance.interpolate({inputRange: [0, 1], outputRange: [8, 0]}),
      },
    ],
  };

  const segments = React.useMemo(
    () => Array.from({length: totalSteps}, (_, index) => index + 1),
    [totalSteps],
  );

  return (
    <WallpaperBackdrop blurred={(wallpaper ?? (mode === 'assistant' ? 'blurred' : 'crisp')) === 'blurred'}>
      {mode === 'hero' ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.heroVeil]} />
      ) : null}
      <ScreenShell backgroundColor="transparent" keyboardAware testID={screenTestID}>
        {mode === 'assistant' ? (
          <View style={styles.topBar}>
            <View style={styles.topBarLeft}>
              {onBack !== undefined ? (
                <Pressable
                  accessibilityLabel="Go back"
                  accessibilityRole="button"
                  hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                  onPress={onBack}
                  style={[
                    styles.backButton,
                    {backgroundColor: theme.surfaceStrong, borderColor: theme.borderSoft},
                  ]}
                  testID="onboarding-back">
                  <View style={[styles.backChevron, {borderColor: theme.ink}]} />
                </Pressable>
              ) : (
                <View style={styles.microBrand}>
                  <BrandMark accessible={false} size={22} />
                  <Text style={[styles.microWordmark, {color: theme.ink}]}>HORUS</Text>
                </View>
              )}
            </View>

            <View
              accessibilityLabel={`Step ${step} of ${totalSteps}`}
              style={styles.progressTrack}
              testID="onboarding-step">
              {segments.map(index => {
                const done = index < step;
                const current = index === step;
                return (
                  <View
                    key={index}
                    style={[
                      styles.progressSegment,
                      done
                        ? styles.progressDone
                        : current
                          ? styles.progressCurrent
                          : styles.progressPending,
                      {
                        backgroundColor:
                          done || current ? theme.accent : theme.borderSolid,
                      },
                    ]}
                  />
                );
              })}
            </View>

            <View style={styles.topBarRight}>
              {backgroundStatus !== undefined ? (
                <View
                  accessibilityLiveRegion="polite"
                  style={[
                    styles.bgPill,
                    {
                      backgroundColor:
                        backgroundStatus.status === 'failed'
                          ? theme.warningSurface
                          : theme.surfaceStrong,
                      borderColor:
                        backgroundStatus.status === 'failed'
                          ? theme.warningBorder
                          : backgroundStatus.status === 'ready'
                            ? theme.border
                            : theme.borderSoft,
                    },
                  ]}
                  testID={`onboarding-bg-status-${backgroundStatus.status}`}>
                  {backgroundStatus.status === 'working' ? (
                    <ActivityIndicator color={theme.accent} size="small" style={styles.bgSpinner} />
                  ) : (
                    <View
                      style={[
                        styles.bgDot,
                        {
                          backgroundColor:
                            backgroundStatus.status === 'ready'
                              ? theme.accent
                              : theme.warning,
                        },
                      ]}
                    />
                  )}
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.bgPillText,
                      {
                        color:
                          backgroundStatus.status === 'failed'
                            ? theme.warning
                            : backgroundStatus.status === 'ready'
                              ? theme.accent
                              : theme.muted,
                      },
                    ]}>
                    {backgroundStatus.label}
                  </Text>
                </View>
              ) : (
                <Text style={[styles.stepCounter, {color: theme.subdued}]}>
                  {`${step}/${totalSteps}`}
                </Text>
              )}
            </View>
          </View>
        ) : null}

        {fill ? (
          <Animated.View style={[styles.fill, animatedStyle]}>{children}</Animated.View>
        ) : (
          <ScrollView
            contentContainerStyle={[
              styles.scrollContent,
              mode === 'hero' && styles.scrollContentHero,
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            style={styles.scroll}>
            <Animated.View style={[styles.inner, animatedStyle]}>
              {children}
            </Animated.View>
          </ScrollView>
        )}

        {footer !== undefined ? (
          <View
            style={[
              styles.dock,
              {
                backgroundColor: theme.surfaceStrong,
                borderTopColor: theme.borderSoft,
              },
            ]}>
            <View style={styles.dockInner}>
              {consequence !== undefined ? (
                <Text style={[styles.consequence, {color: theme.muted}]}>
                  {consequence}
                </Text>
              ) : null}
              {footer}
            </View>
          </View>
        ) : null}
      </ScreenShell>
    </WallpaperBackdrop>
  );
}

export type FirstBootHeadingProps = Readonly<{
  eyebrow?: string;
  title: string;
  detail?: string;
}>;

/** Consistent left-aligned OS setup assistant step title block. */
export function FirstBootHeading({
  eyebrow,
  title,
  detail,
}: FirstBootHeadingProps): React.JSX.Element {
  const theme = useTheme();
  return (
    <View style={styles.heading}>
      {eyebrow !== undefined ? (
        <Text style={[styles.headingEyebrow, {color: theme.accent}]}>{eyebrow}</Text>
      ) : null}
      <Text style={[styles.headingTitle, {color: theme.ink}]}>{title}</Text>
      {detail !== undefined ? (
        <Text style={[styles.headingDetail, {color: theme.muted}]}>{detail}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  heroVeil: {
    backgroundColor: HERO_VEIL_COLOR,
  },
  topBar: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    minHeight: 52,
    paddingHorizontal: 18,
    paddingTop: 8,
  },
  topBarLeft: {
    alignItems: 'flex-start',
    flex: 1,
    minWidth: 0,
  },
  topBarRight: {
    alignItems: 'flex-end',
    flex: 1,
    minWidth: 0,
  },
  backButton: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    height: 34,
    justifyContent: 'center',
    width: 34,
  },
  backChevron: {
    borderBottomWidth: 1.8,
    borderLeftWidth: 1.8,
    height: 8,
    marginLeft: 3,
    transform: [{rotate: '45deg'}],
    width: 8,
  },
  microBrand: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  microWordmark: {
    fontFamily: HORUS_WORDMARK_FONT_FAMILY,
    fontSize: 10,
    includeFontPadding: false,
    letterSpacing: 1.8,
    marginLeft: -3,
  },
  progressTrack: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 5,
    width: 116,
  },
  progressSegment: {
    borderRadius: 2,
    flex: 1,
    height: 3.5,
  },
  progressDone: {
    opacity: 0.65,
  },
  progressCurrent: {
    opacity: 1,
  },
  progressPending: {
    opacity: 0.45,
  },
  stepCounter: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  bgPill: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 5,
    maxWidth: 132,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  bgSpinner: {
    transform: [{scale: 0.65}],
  },
  bgDot: {
    borderRadius: 3,
    height: 6,
    width: 6,
  },
  bgPillText: {
    flexShrink: 1,
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 9.5,
    fontWeight: '600',
  },
  scroll: {
    flex: 1,
  },
  fill: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  scrollContentHero: {
    justifyContent: 'center',
    paddingTop: 22,
  },
  inner: {
    alignSelf: 'center',
    maxWidth: 440,
    width: '100%',
  },
  dock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingBottom: 18,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  dockInner: {
    alignSelf: 'center',
    maxWidth: 440,
    width: '100%',
  },
  consequence: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: 16,
    marginBottom: 10,
    textAlign: 'center',
  },
  heading: {
    marginBottom: 18,
  },
  headingEyebrow: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
    marginBottom: 6,
  },
  headingTitle: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
    lineHeight: 28,
  },
  headingDetail: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 6,
  },
});
