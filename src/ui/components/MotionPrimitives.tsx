import { feedback } from '@infra/feedback/feedbackEngine';
import { useFocusEffect } from 'expo-router';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Briefcase,
  Car,
  Gift,
  HeartPulse,
  Laptop,
  Receipt,
  ShoppingBag,
  Sparkles,
  Tag,
  Users,
  Utensils,
} from 'lucide-react-native';
import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';
import { PALETTE, SHADOWS } from '../theme/tokens';

const SPRING_CONFIG = {
  damping: 18,
  stiffness: 380,
  mass: 0.65,
};

interface ScalePressableProps extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  haptic?: 'tap' | 'select' | 'none';
  scaleTo?: number;
  children: React.ReactNode;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * 60fps UI-thread spring pressable with subtle tactile sound + haptics.
 */
export function ScalePressable({
  style,
  haptic = 'tap',
  scaleTo = 0.97,
  onPress,
  onPressIn,
  onPressOut,
  disabled,
  children,
  ...rest
}: ScalePressableProps) {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <AnimatedPressable
      disabled={disabled}
      onPressIn={(e) => {
        scale.value = withSpring(scaleTo, SPRING_CONFIG);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.value = withSpring(1, SPRING_CONFIG);
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptic === 'tap') feedback.tap();
        else if (haptic === 'select') feedback.select();
        onPress?.(e);
      }}
      style={[style, animatedStyle]}
      {...rest}
    >
      {children}
    </AnimatedPressable>
  );
}

/**
 * Smooth 60fps page entrance animation whenever a tab screen gains focus.
 * Uses subtle opacity + vertical glide so navigation feels fluid and premium.
 */
export function ScreenEntrance({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const progress = useSharedValue(1);

  useFocusEffect(
    React.useCallback(() => {
      progress.value = 0;
      progress.value = withTiming(1, {
        duration: 240,
        easing: Easing.out(Easing.cubic),
      });
    }, [progress])
  );

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: 0.35 + progress.value * 0.65,
    transform: [
      { translateY: (1 - progress.value) * 12 },
      { scale: 0.988 + progress.value * 0.012 },
    ],
  }));

  return (
    <Animated.View style={[{ flex: 1 }, style, animatedStyle]}>
      {children}
    </Animated.View>
  );
}

interface GlowCardProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  tone?: 'neutral' | 'green' | 'amber';
}

export function GlowCard({ children, style, tone = 'neutral' }: GlowCardProps) {
  const theme = useTheme();
  const borderColor =
    tone === 'green'
      ? theme.colors.border.glowGreen
      : tone === 'amber'
        ? theme.colors.border.glowAmber
        : theme.colors.border.hairline;
  const topRimColor =
    tone === 'green'
      ? 'rgba(132, 240, 78, 0.55)'
      : tone === 'amber'
        ? 'rgba(255, 209, 102, 0.52)'
        : 'rgba(255, 255, 255, 0.14)';
  const cardShadow =
    tone === 'green'
      ? SHADOWS.cardGlowGreen
      : tone === 'amber'
        ? SHADOWS.amberGlow
        : SHADOWS.card;

  return (
    <View
      style={[
        styles.glowCard,
        cardShadow,
        {
          backgroundColor: theme.colors.surface.elevated,
          borderColor,
        },
        style,
      ]}
    >
      <View
        pointerEvents="none"
        style={[styles.cardTopRim, { backgroundColor: topRimColor }]}
      />
      {children}
    </View>
  );
}

export interface CategoryVisual {
  bg: string;
  border: string;
  fg: string;
}

export function getCategoryVisual(
  categorySlug: string | undefined,
  entryType: 'expense' | 'income' | 'opening_balance' | 'transfer_in' | 'transfer_out'
): CategoryVisual {
  if (entryType === 'transfer_in' || entryType === 'transfer_out') {
    return {
      bg: 'rgba(96, 165, 250, 0.14)',
      border: 'rgba(96, 165, 250, 0.28)',
      fg: PALETTE.skyBlue,
    };
  }
  if (entryType === 'income' || entryType === 'opening_balance') {
    return {
      bg: 'rgba(93, 214, 44, 0.16)',
      border: 'rgba(93, 214, 44, 0.34)',
      fg: PALETTE.neonGreen,
    };
  }
  switch (categorySlug) {
    case 'food':
      return {
        bg: 'rgba(245, 184, 46, 0.16)',
        border: 'rgba(245, 184, 46, 0.32)',
        fg: PALETTE.warningAmber,
      };
    case 'tech':
      return {
        bg: 'rgba(52, 211, 153, 0.15)',
        border: 'rgba(52, 211, 153, 0.30)',
        fg: PALETTE.emeraldSoft,
      };
    case 'transport':
      return {
        bg: 'rgba(96, 165, 250, 0.15)',
        border: 'rgba(96, 165, 250, 0.30)',
        fg: PALETTE.skyBlue,
      };
    case 'bills':
      return {
        bg: 'rgba(167, 139, 250, 0.16)',
        border: 'rgba(167, 139, 250, 0.32)',
        fg: PALETTE.violetSoft,
      };
    case 'shopping':
      return {
        bg: 'rgba(251, 113, 133, 0.15)',
        border: 'rgba(251, 113, 133, 0.30)',
        fg: PALETTE.coralSoft,
      };
    case 'health':
      return {
        bg: 'rgba(52, 211, 153, 0.16)',
        border: 'rgba(52, 211, 153, 0.32)',
        fg: PALETTE.emeraldSoft,
      };
    default:
      return {
        bg: 'rgba(255, 107, 107, 0.14)',
        border: 'rgba(255, 107, 107, 0.28)',
        fg: PALETTE.dangerRed,
      };
  }
}

export function CategoryBadge({
  categorySlug,
  entryType,
  size = 46,
}: {
  categorySlug?: string;
  entryType: 'expense' | 'income' | 'opening_balance' | 'transfer_in' | 'transfer_out';
  size?: number;
}) {
  const vis = getCategoryVisual(categorySlug, entryType);
  const iconSize = Math.round(size * 0.44);

  const renderIcon = () => {
    if (entryType === 'transfer_in' || entryType === 'transfer_out') {
      return <ArrowLeftRight size={iconSize} color={vis.fg} strokeWidth={2.2} />;
    }
    if (entryType === 'income' || entryType === 'opening_balance') {
      switch (categorySlug) {
        case 'salary':
          return <Briefcase size={iconSize} color={vis.fg} strokeWidth={2.2} />;
        case 'freelance':
          return <Laptop size={iconSize} color={vis.fg} strokeWidth={2.2} />;
        case 'client':
          return <Users size={iconSize} color={vis.fg} strokeWidth={2.2} />;
        case 'gift_refund':
          return <Gift size={iconSize} color={vis.fg} strokeWidth={2.2} />;
        default:
          return <ArrowDownLeft size={iconSize} color={vis.fg} strokeWidth={2.4} />;
      }
    }
    switch (categorySlug) {
      case 'food':
        return <Utensils size={iconSize} color={vis.fg} strokeWidth={2.1} />;
      case 'tech':
        return <Laptop size={iconSize} color={vis.fg} strokeWidth={2.1} />;
      case 'transport':
        return <Car size={iconSize} color={vis.fg} strokeWidth={2.1} />;
      case 'bills':
        return <Receipt size={iconSize} color={vis.fg} strokeWidth={2.1} />;
      case 'shopping':
        return <ShoppingBag size={iconSize} color={vis.fg} strokeWidth={2.1} />;
      case 'health':
        return <HeartPulse size={iconSize} color={vis.fg} strokeWidth={2.1} />;
      case 'other':
        return <Tag size={iconSize} color={vis.fg} strokeWidth={2.1} />;
      default:
        return <ArrowUpRight size={iconSize} color={vis.fg} strokeWidth={2.2} />;
    }
  };

  return (
    <View
      style={[
        styles.categoryBadge,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.32),
          backgroundColor: vis.bg,
          borderColor: vis.border,
        },
      ]}
    >
      {renderIcon()}
    </View>
  );
}

export interface SegmentedOption<T extends string> {
  key: T;
  label: string;
  testID?: string;
}

export function SegmentedPillBar<T extends string>({
  options,
  value,
  onChange,
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
}) {
  const theme = useTheme();

  return (
    <View
      style={[
        styles.segmentTrack,
        {
          backgroundColor: theme.colors.surface.inset,
          borderColor: theme.colors.border.hairline,
        },
      ]}
    >
      {options.map((opt) => {
        const active = opt.key === value;
        return (
          <Pressable
            key={opt.key}
            testID={opt.testID}
            onPress={() => {
              if (!active) {
                feedback.select();
                onChange(opt.key);
              }
            }}
            style={[
              styles.segmentItem,
              active && {
                backgroundColor: theme.colors.accent.primary,
                ...SHADOWS.accentGlow,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={{
                color: active
                  ? theme.colors.text.onAccent
                  : theme.colors.text.muted,
                fontFamily: active ? theme.fontBold : theme.fontMedium,
                fontSize: 13,
              }}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Luminous Kalo-inspired circular progress ring (pure SVG, zero overhead).
 */
export function ProgressRing({
  percent,
  size = 64,
  strokeWidth = 6,
  tone = 'green',
  centerLabel,
}: {
  percent: number;
  size?: number;
  strokeWidth?: number;
  tone?: 'green' | 'amber';
  centerLabel?: string;
}) {
  const theme = useTheme();
  const clamped = Math.max(0, Math.min(100, percent));
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference * (1 - clamped / 100);
  const gradId = tone === 'amber' ? 'ringAmber' : 'ringGreen';

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size}>
        <Defs>
          <LinearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <Stop
              offset="0%"
              stopColor={tone === 'amber' ? PALETTE.amberBright : PALETTE.limeBright}
            />
            <Stop
              offset="100%"
              stopColor={tone === 'amber' ? '#E67E22' : PALETTE.neonGreen}
            />
          </LinearGradient>
        </Defs>
        {/* Subtle halo ring */}
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={tone === 'amber' ? 'rgba(245,184,46,0.16)' : 'rgba(93,214,44,0.14)'}
          strokeWidth={strokeWidth + 4}
          fill="none"
        />
        {/* Base track */}
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={strokeWidth}
          fill="none"
        />
        {/* Active glowing arc */}
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={`url(#${gradId})`}
          strokeWidth={strokeWidth}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          fill="none"
          rotation="-90"
          origin={`${size / 2}, ${size / 2}`}
        />
      </Svg>
      {centerLabel ? (
        <Text
          style={{
            position: 'absolute',
            color: theme.colors.text.primary,
            fontFamily: theme.fontBold,
            fontSize: size >= 64 ? 13 : 11,
            fontVariant: ['tabular-nums'],
          }}
        >
          {centerLabel}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Luminous AI origin pill displayed on transactions created via MCP AI agent.
 */
export function AiOriginBadge({
  label = 'AI',
  compact = true,
}: {
  label?: string;
  compact?: boolean;
}) {
  const theme = useTheme();
  return (
    <View
      testID="ai-origin-badge"
      style={[
        styles.aiBadge,
        compact ? styles.aiBadgeCompact : styles.aiBadgeFull,
      ]}
    >
      <Sparkles
        size={compact ? 10 : 12}
        color="#D8B4FE"
        strokeWidth={2.4}
      />
      <Text
        numberOfLines={1}
        style={{
          color: '#EDE9FE',
          fontFamily: theme.fontBold,
          fontSize: compact ? 10 : 12,
          letterSpacing: compact ? 0.5 : 0.2,
        }}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  aiBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: 'rgba(139, 92, 246, 0.20)',
    borderColor: 'rgba(167, 139, 250, 0.55)',
    shadowColor: '#A78BFA',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.38,
    shadowRadius: 6,
    elevation: 2,
  },
  aiBadgeCompact: {
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  aiBadgeFull: {
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  glowCard: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  cardTopRim: {
    position: 'absolute',
    top: 0,
    left: 20,
    right: 20,
    height: 1,
    opacity: 0.85,
  },
  categoryBadge: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  segmentTrack: {
    flexDirection: 'row',
    borderRadius: 999,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  segmentItem: {
    flex: 1,
    minHeight: 38,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
});
