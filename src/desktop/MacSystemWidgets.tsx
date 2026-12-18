import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {UI_FONT_FAMILY} from '../ui/typography';
import {useTheme} from './ThemeContext';

const RADIAL_TICK_COUNT = 24;
const RADIAL_TICK_INDICES: readonly number[] = Array.from(
  {length: RADIAL_TICK_COUNT},
  (_, index) => index,
);

export type WidgetSurfaceProps = Readonly<{
  children: React.ReactNode;
  variant?: 'card' | 'bar';
  borderColor?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}>;

/**
 * Clean matte translucent macOS widget surface with hairline border and calm
 * grounded elevation. Adapts to all four themes and solid wallpaper mode with
 * zero bitmap RAM.
 */
export function WidgetSurface({
  children,
  variant = 'card',
  borderColor,
  style,
  testID,
}: WidgetSurfaceProps): React.JSX.Element {
  const theme = useTheme();
  const isBar = variant === 'bar';

  return (
    <View
      style={[
        styles.surfaceBase,
        isBar ? styles.surfaceBar : styles.surfaceCard,
        {
          backgroundColor: isBar ? theme.surfaceStrong : theme.surface,
          borderColor: borderColor ?? theme.border,
        },
        style,
      ]}
      testID={testID}>
      {children}
    </View>
  );
}

export type RadialTickGaugeProps = Readonly<{
  /** Value in [0, 1], or null when telemetry has not arrived yet. */
  ratio: number | null;
  color: string;
  valueText: string;
  unitText?: string;
  badgeText?: string;
  size?: number;
}>;

/**
 * Precision 24-tick matte circular gauge rendered with pure RN Views so it
 * stays crisp across every Android DPI with zero clip-seam artifacts.
 */
export function RadialTickGauge({
  ratio,
  color,
  valueText,
  unitText = '%',
  badgeText,
  size = 58,
}: RadialTickGaugeProps): React.JSX.Element {
  const theme = useTheme();
  const clamped = ratio === null ? 0 : Math.max(0, Math.min(1, ratio));
  const filledTicks =
    ratio === null
      ? 0
      : clamped <= 0
        ? 0
        : Math.max(1, Math.round(clamped * RADIAL_TICK_COUNT));
  const radius = size / 2 - 4;
  const innerRingSize = size - 16;

  return (
    <View style={[styles.gaugeRoot, {height: size, width: size}]}>
      <View
        pointerEvents="none"
        style={[
          styles.gaugeInnerRing,
          {
            borderColor: theme.borderSoft,
            borderRadius: innerRingSize / 2,
            height: innerRingSize,
            width: innerRingSize,
          },
        ]}
      />
      {RADIAL_TICK_INDICES.map(index => {
        const angle = `${(index * 360) / RADIAL_TICK_COUNT}deg`;
        const isFilled = index < filledTicks;
        const isLeadTip = isFilled && index === filledTicks - 1;
        return (
          <View
            key={index}
            pointerEvents="none"
            style={[
              styles.gaugeTick,
              isLeadTip
                ? [styles.gaugeTickLead, {backgroundColor: theme.ink}]
                : isFilled
                  ? [styles.gaugeTickFilled, {backgroundColor: color}]
                  : [styles.gaugeTickEmpty, {backgroundColor: theme.borderSolid}],
              {
                transform: [{rotate: angle}, {translateY: -radius}],
              },
            ]}
          />
        );
      })}
      <View style={styles.gaugeCenter}>
        <View style={styles.gaugeValueRow}>
          <Text
            numberOfLines={1}
            style={[styles.gaugeValue, {color: theme.ink}]}>
            {valueText}
          </Text>
          {ratio === null || !unitText ? null : (
            <Text style={[styles.gaugeUnit, {color: theme.muted}]}>
              {unitText}
            </Text>
          )}
        </View>
        {badgeText ? (
          <Text style={[styles.gaugeBadge, {color}]}>{badgeText}</Text>
        ) : null}
      </View>
    </View>
  );
}

export type StatusPillProps = Readonly<{
  label: string;
  color: string;
  highlighted?: boolean;
}>;

/** Compact matte status badge for telemetry states (OK, WARM, TIGHT, 34.6°C). */
export function StatusPill({
  label,
  color,
  highlighted = false,
}: StatusPillProps): React.JSX.Element {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.statusPill,
        {
          backgroundColor: highlighted ? theme.accentDim : theme.panelRaised,
          borderColor: highlighted ? color : theme.borderSoft,
        },
      ]}>
      <Text numberOfLines={1} style={[styles.statusPillText, {color}]}>
        {label}
      </Text>
    </View>
  );
}

export type TelemetrySpecRowProps = Readonly<{
  label: string;
  value: string;
  valueColor?: string;
}>;

/** Compact aligned monospace telemetry key-value row for the System widget. */
export function TelemetrySpecRow({
  label,
  value,
  valueColor,
}: TelemetrySpecRowProps): React.JSX.Element {
  const theme = useTheme();
  return (
    <View style={styles.specRow}>
      <Text style={[styles.specKey, {color: theme.subdued}]}>{label}</Text>
      <Text
        numberOfLines={1}
        style={[styles.specValue, {color: valueColor ?? theme.ink}]}>
        {value}
      </Text>
    </View>
  );
}

/** Restrained three-dot macOS window accent mark for card headers. */
export function WindowTrafficDots(): React.JSX.Element {
  const theme = useTheme();
  return (
    <View accessibilityElementsHidden style={styles.trafficDots}>
      <View style={[styles.trafficDot, {backgroundColor: theme.danger}]} />
      <View style={[styles.trafficDot, {backgroundColor: theme.warning}]} />
      <View style={[styles.trafficDot, {backgroundColor: theme.accent}]} />
    </View>
  );
}

const styles = StyleSheet.create({
  surfaceBase: {
    borderWidth: 1,
  },
  surfaceCard: {
    borderRadius: 14,
    boxShadow: '0 6px 18px rgba(0, 0, 0, 0.28)',
  },
  surfaceBar: {
    borderRadius: 12,
    boxShadow: '0 4px 14px rgba(0, 0, 0, 0.30)',
  },
  gaugeRoot: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  gaugeInnerRing: {
    borderWidth: 1,
    opacity: 0.7,
    position: 'absolute',
  },
  gaugeTick: {
    borderRadius: 1,
    position: 'absolute',
  },
  gaugeTickFilled: {
    height: 5.5,
    width: 2,
  },
  gaugeTickLead: {
    height: 6.5,
    width: 2.5,
  },
  gaugeTickEmpty: {
    height: 4.5,
    opacity: 0.45,
    width: 1.5,
  },
  gaugeCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  gaugeValueRow: {
    alignItems: 'baseline',
    flexDirection: 'row',
  },
  gaugeValue: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  gaugeUnit: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 8,
    fontWeight: '600',
    marginLeft: 0.5,
  },
  gaugeBadge: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 8,
    fontWeight: '700',
    lineHeight: 9,
    marginTop: 1,
  },
  statusPill: {
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
  },
  statusPillText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 8,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  specRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  specKey: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.6,
    width: 26,
  },
  specValue: {
    flex: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
  },
  trafficDots: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
    opacity: 0.72,
  },
  trafficDot: {
    borderRadius: 2.5,
    height: 5,
    width: 5,
  },
});
