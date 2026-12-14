import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react-native';
import React, { useEffect } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';
import { PALETTE, SHADOWS } from '../theme/tokens';
import { ScalePressable } from './MotionPrimitives';

function hashSeedPct(seed: string, minPct: number, maxPct: number): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const span = Math.max(1, maxPct - minPct);
  return minPct + (Math.abs(h) % (span + 1));
}

interface VaultAmountMaskProps {
  fontSize?: number;
  tone?: 'primary' | 'positive' | 'negative' | 'warning' | 'muted';
  hero?: boolean;
  compact?: boolean;
  testID?: string;
}

/**
 * Tactile, obsidian-glass vault cipher capsule that replaces monetary figures in Privacy Mode.
 * Scales cleanly to inline pills, history amounts, KPI figures, and the Hero Balance display.
 */
export function VaultAmountMask({
  fontSize = 16,
  tone = 'primary',
  hero = false,
  compact = false,
  testID,
}: VaultAmountMaskProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const pulse = useSharedValue(0.76);

  useEffect(() => {
    if (reducedMotion) {
      pulse.value = 0.88;
      return;
    }
    pulse.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.quad) }),
        withTiming(0.68, { duration: 1500, easing: Easing.inOut(Easing.quad) })
      ),
      -1,
      false
    );
  }, [pulse, reducedMotion]);

  const animDots = useAnimatedStyle(() => ({
    opacity: pulse.value,
  }));

  const isHero = hero || fontSize >= 32;
  const dotCount = isHero ? 5 : compact || fontSize <= 13 ? 3 : 4;
  const dotSize = isHero ? 11 : fontSize >= 22 ? 7.5 : fontSize >= 16 ? 5.5 : 4.5;
  const dotGap = isHero ? 9 : fontSize >= 22 ? 6 : 4.5;
  const padH = isHero ? 16 : fontSize >= 22 ? 11 : 8;
  const padV = isHero ? 11 : fontSize >= 22 ? 7 : 4.5;
  const radius = isHero ? 16 : 999;

  const accentDotColor =
    tone === 'positive'
      ? PALETTE.neonGreen
      : tone === 'warning'
        ? PALETTE.warningAmber
        : isHero
          ? PALETTE.offWhite
          : PALETTE.mutedGray;

  const pillBg =
    tone === 'positive'
      ? 'rgba(93, 214, 44, 0.11)'
      : isHero
        ? 'rgba(255, 255, 255, 0.06)'
        : 'rgba(255, 255, 255, 0.05)';

  const pillBorder =
    tone === 'positive'
      ? theme.colors.border.glowGreen
      : isHero
        ? 'rgba(93, 214, 44, 0.24)'
        : theme.colors.border.hairline;

  return (
    <View
      testID={testID}
      style={[
        styles.cipherPill,
        {
          backgroundColor: pillBg,
          borderColor: pillBorder,
          paddingHorizontal: padH,
          paddingVertical: padV,
          borderRadius: radius,
        },
      ]}
    >
      <Animated.View style={[styles.dotsRow, { gap: dotGap }, animDots]}>
        {Array.from({ length: dotCount }).map((_, idx) => (
          <View
            key={idx}
            style={{
              width: dotSize,
              height: dotSize,
              borderRadius: 999,
              backgroundColor: accentDotColor,
              opacity: isHero && idx === dotCount - 1 ? 0.45 : 0.92,
            }}
          />
        ))}
      </Animated.View>
    </View>
  );
}

interface RedactedTextBarProps {
  seed: string;
  height?: number;
  minPct?: number;
  maxPct?: number;
  width?: number;
  subtle?: boolean;
  style?: ViewStyle;
}

/**
 * Architectural redaction capsule for transaction notes, merchant names, project titles, and bills.
 * Deterministic width per item ID prevents jitter while concealing exact string lengths.
 */
export function RedactedTextBar({
  seed,
  height = 13,
  minPct = 44,
  maxPct = 76,
  width,
  subtle = false,
  style,
}: RedactedTextBarProps) {
  const pct = hashSeedPct(seed, minPct, maxPct);
  return (
    <View
      style={[
        styles.redactedBar,
        {
          height,
          borderRadius: Math.max(6, Math.round(height / 2)),
          width: width !== undefined ? width : `${pct}%`,
          backgroundColor: subtle
            ? 'rgba(255, 255, 255, 0.06)'
            : 'rgba(255, 255, 255, 0.11)',
          borderColor: subtle
            ? 'rgba(255, 255, 255, 0.04)'
            : 'rgba(255, 255, 255, 0.09)',
        },
        style,
      ]}
    />
  );
}

/**
 * Neutral shielded vault icon tile that replaces category icons in History while Privacy Mode is active.
 */
export function StealthTxBadge({ size = 46 }: { size?: number }) {
  return (
    <View
      style={[
        styles.stealthTile,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.32),
          backgroundColor: 'rgba(93, 214, 44, 0.08)',
          borderColor: 'rgba(93, 214, 44, 0.22)',
        },
      ]}
    >
      <Lock size={Math.round(size * 0.38)} color={PALETTE.mutedGray} strokeWidth={2.1} />
    </View>
  );
}

interface PrivacyEyeButtonProps {
  hidden: boolean;
  accessibilityLabel: string;
  onPress: () => void;
  testID?: string;
}

/**
 * Tactile eye toggle placed directly beside the balance in the Home Hero Card.
 */
export function PrivacyEyeButton({
  hidden,
  accessibilityLabel,
  onPress,
  testID = 'privacy-eye-toggle',
}: PrivacyEyeButtonProps) {
  const theme = useTheme();
  return (
    <ScalePressable
      testID={testID}
      haptic="none"
      scaleTo={0.92}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.eyeBtn,
        hidden && SHADOWS.cardGlowGreen,
        {
          backgroundColor: hidden
            ? theme.colors.glow.greenSoft
            : 'rgba(255, 255, 255, 0.05)',
          borderColor: hidden
            ? theme.colors.border.glowGreen
            : theme.colors.border.hairline,
        },
      ]}
    >
      {hidden ? (
        <EyeOff size={20} color={theme.colors.accent.primary} strokeWidth={2.2} />
      ) : (
        <Eye size={20} color={theme.colors.text.muted} strokeWidth={2.1} />
      )}
    </ScalePressable>
  );
}

interface StealthShieldCardProps {
  title: string;
  body: string;
  actionLabel: string;
  onRevealPress: () => void;
  compact?: boolean;
  testID?: string;
}

/**
 * Refined Obsidian-Emerald vault shield surface used for Analytics charts and receipt previews
 * while Privacy Mode is active.
 */
export function StealthShieldCard({
  title,
  body,
  actionLabel,
  onRevealPress,
  compact = false,
  testID,
}: StealthShieldCardProps) {
  const theme = useTheme();
  return (
    <View
      testID={testID}
      style={[
        styles.shieldCard,
        {
          backgroundColor: theme.colors.surface.elevated,
          borderColor: theme.colors.border.glowGreen,
          paddingVertical: compact ? 22 : 30,
        },
      ]}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 320 200"
          preserveAspectRatio="none"
        >
          <Defs>
            <RadialGradient id="stealthGlow" cx="50%" cy="22%" rx="58%" ry="68%">
              <Stop offset="0%" stopColor={PALETTE.neonGreen} stopOpacity="0.16" />
              <Stop offset="58%" stopColor={PALETTE.forestGreen} stopOpacity="0.05" />
              <Stop offset="100%" stopColor={PALETTE.charcoal} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width="320" height="200" fill="url(#stealthGlow)" />
        </Svg>
      </View>

      <View
        style={[
          styles.shieldEmblemOuter,
          {
            backgroundColor: theme.colors.glow.greenSoft,
            borderColor: theme.colors.border.glowGreen,
          },
        ]}
      >
        <ShieldCheck
          size={compact ? 24 : 28}
          color={theme.colors.accent.primary}
          strokeWidth={2.2}
        />
      </View>

      <Text
        style={{
          color: theme.colors.text.primary,
          fontFamily: theme.fontBold,
          fontSize: compact ? 16 : 18,
          textAlign: 'center',
        }}
      >
        {title}
      </Text>

      <Text
        style={{
          color: theme.colors.text.muted,
          fontFamily: theme.fontRegular,
          fontSize: 13,
          lineHeight: 19,
          textAlign: 'center',
          maxWidth: 280,
        }}
      >
        {body}
      </Text>

      <ScalePressable
        haptic="none"
        onPress={onRevealPress}
        style={[
          styles.revealPillBtn,
          {
            backgroundColor: theme.colors.glow.greenSoft,
            borderColor: theme.colors.border.glowGreen,
          },
        ]}
      >
        <Eye size={16} color={theme.colors.accent.primary} strokeWidth={2.2} />
        <Text
          style={{
            color: theme.colors.accent.primary,
            fontFamily: theme.fontBold,
            fontSize: 14,
          }}
        >
          {actionLabel}
        </Text>
      </ScalePressable>
    </View>
  );
}

const styles = StyleSheet.create({
  cipherPill: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    justifyContent: 'center',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  redactedBar: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  stealthTile: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyeBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shieldCard: {
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 22,
    alignItems: 'center',
    gap: 10,
    overflow: 'hidden',
  },
  shieldEmblemOuter: {
    width: 58,
    height: 58,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  revealPillBtn: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 16,
    minHeight: 40,
    borderRadius: 999,
    borderWidth: 1,
  },
});
