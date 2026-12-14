import { feedback } from '@infra/feedback/feedbackEngine';
import { PALETTE } from '@ui/theme/tokens';
import {
  Coffee,
  FolderKanban,
  Receipt,
  Sparkles,
  TrendingUp,
} from 'lucide-react-native';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';

interface VaultIntroSplashProps {
  /** True once fonts + SQLite ledger + feedback preferences are initialized. */
  appReady: boolean;
  /** Called once the exit transition finishes. */
  onFinished: () => void;
}

interface ChaosCardSpec {
  id: string;
  labelKey: string;
  amount: string;
  positive?: boolean;
  tint: string;
  tintBg: string;
  tintBorder: string;
  chaosX: number;
  chaosY: number;
  chaosRotate: number;
  icon: 'coffee' | 'bill' | 'project' | 'income';
}

const STORY_CARDS: ChaosCardSpec[] = [
  {
    id: 'coffee',
    labelKey: 'app.introCardCoffee',
    amount: '-4.500 TND',
    tint: PALETTE.warningAmber,
    tintBg: 'rgba(245, 184, 46, 0.16)',
    tintBorder: 'rgba(245, 184, 46, 0.36)',
    chaosX: -30,
    chaosY: -22,
    chaosRotate: -7.5,
    icon: 'coffee',
  },
  {
    id: 'bill',
    labelKey: 'app.introCardBill',
    amount: '-85.000 TND',
    tint: PALETTE.violetSoft,
    tintBg: 'rgba(167, 139, 250, 0.16)',
    tintBorder: 'rgba(167, 139, 250, 0.36)',
    chaosX: 28,
    chaosY: -6,
    chaosRotate: 6.2,
    icon: 'bill',
  },
  {
    id: 'project',
    labelKey: 'app.introCardProject',
    amount: '-120.000 TND',
    tint: PALETTE.skyBlue,
    tintBg: 'rgba(96, 165, 250, 0.16)',
    tintBorder: 'rgba(96, 165, 250, 0.36)',
    chaosX: -24,
    chaosY: 12,
    chaosRotate: -5.4,
    icon: 'project',
  },
  {
    id: 'income',
    labelKey: 'app.introCardIncome',
    amount: '+1,500.000 TND',
    positive: true,
    tint: PALETTE.neonGreen,
    tintBg: 'rgba(93, 214, 44, 0.16)',
    tintBorder: 'rgba(93, 214, 44, 0.42)',
    chaosX: 24,
    chaosY: 26,
    chaosRotate: 5.5,
    icon: 'income',
  },
];

function CardIcon({ kind, color }: { kind: ChaosCardSpec['icon']; color: string }) {
  switch (kind) {
    case 'coffee':
      return <Coffee size={18} color={color} strokeWidth={2.2} />;
    case 'bill':
      return <Receipt size={18} color={color} strokeWidth={2.2} />;
    case 'project':
      return <FolderKanban size={18} color={color} strokeWidth={2.2} />;
    case 'income':
      return <TrendingUp size={18} color={color} strokeWidth={2.3} />;
  }
}

function AnimatedStoryCard({
  spec,
  index,
  organized,
}: {
  spec: ChaosCardSpec;
  index: number;
  organized: boolean;
}) {
  const { t } = useTranslation();
  const tx = useSharedValue(spec.chaosX * 1.6);
  const ty = useSharedValue(spec.chaosY + 26);
  const rot = useSharedValue(spec.chaosRotate * 1.4);
  const opacity = useSharedValue(0);
  const scale = useSharedValue(0.92);
  const glowBorder = useSharedValue(0);

  useEffect(() => {
    const enterDelay = 80 + index * 110;
    opacity.value = withDelay(
      enterDelay,
      withTiming(1, { duration: 420, easing: Easing.out(Easing.quad) })
    );
    tx.value = withDelay(
      enterDelay,
      withSpring(spec.chaosX, { damping: 16, stiffness: 130 })
    );
    ty.value = withDelay(
      enterDelay,
      withSpring(spec.chaosY, { damping: 16, stiffness: 130 })
    );
    rot.value = withDelay(
      enterDelay,
      withSpring(spec.chaosRotate, { damping: 16, stiffness: 130 })
    );
    scale.value = withDelay(
      enterDelay,
      withSpring(1, { damping: 16, stiffness: 150 })
    );
  }, [index, opacity, rot, scale, spec.chaosRotate, spec.chaosX, spec.chaosY, tx, ty]);

  // Act II: Magnetic snap into crisp, perfectly aligned vertical ledger
  useEffect(() => {
    if (!organized) return;
    const snapDelay = index * 75;
    tx.value = withDelay(
      snapDelay,
      withSpring(0, { damping: 16, stiffness: 185, mass: 0.85 })
    );
    ty.value = withDelay(
      snapDelay,
      withSpring(0, { damping: 16, stiffness: 185, mass: 0.85 })
    );
    rot.value = withDelay(
      snapDelay,
      withSpring(0, { damping: 17, stiffness: 195 })
    );
    glowBorder.value = withDelay(
      snapDelay + 120,
      withTiming(1, { duration: 420, easing: Easing.out(Easing.quad) })
    );
  }, [glowBorder, index, organized, rot, tx, ty]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [
      { translateX: tx.value },
      { translateY: ty.value },
      { rotate: `${rot.value}deg` },
      { scale: scale.value },
    ],
    borderColor:
      glowBorder.value > 0.5
        ? 'rgba(93, 214, 44, 0.34)'
        : 'rgba(255, 255, 255, 0.11)',
  }));

  return (
    <Animated.View style={[styles.storyCard, cardStyle]}>
      <View
        style={[
          styles.storyIconBox,
          { backgroundColor: spec.tintBg, borderColor: spec.tintBorder },
        ]}
      >
        <CardIcon kind={spec.icon} color={spec.tint} />
      </View>
      <Text numberOfLines={1} style={styles.storyLabel}>
        {t(spec.labelKey)}
      </Text>
      <Text
        style={[
          styles.storyAmount,
          { color: spec.positive ? PALETTE.neonGreen : PALETTE.offWhite },
        ]}
      >
        {spec.amount}
      </Text>
    </Animated.View>
  );
}

/**
 * "Chaos -> Clarity" Living Ledger Opening (~3.35s, 60fps UI-thread Reanimated).
 * Visually tells the exact pain point BD Tracker solves: scattered daily spends, bills,
 * projects & income snapping cleanly into ONE luminous, organized ledger.
 */
export function VaultIntroSplash({ appReady, onFinished }: VaultIntroSplashProps) {
  const { t } = useTranslation();
  const [organized, setOrganized] = useState(false);
  const [canSkip, setCanSkip] = useState(false);

  const audioFiredRef = useRef(false);
  const exitingRef = useRef(false);
  const minDoneRef = useRef(false);
  const cancelHapticsRef = useRef<(() => void) | null>(null);

  const rootOpacity = useSharedValue(1);
  const rootTranslateY = useSharedValue(0);
  const auraOpacity = useSharedValue(0.25);
  const painOpacity = useSharedValue(0);
  const painTranslateY = useSharedValue(12);
  const orderOpacity = useSharedValue(0);
  const orderTranslateY = useSharedValue(14);
  const scanBeamY = useSharedValue(-160);
  const scanBeamOpacity = useSharedValue(0);
  const cardsShiftY = useSharedValue(-48);
  const summaryOpacity = useSharedValue(0);
  const summaryScale = useSharedValue(0.92);
  const footerOpacity = useSharedValue(0);

  const triggerExit = useRef(() => {
    if (exitingRef.current) return;
    exitingRef.current = true;
    rootTranslateY.value = withTiming(-24, {
      duration: 360,
      easing: Easing.out(Easing.cubic),
    });
    rootOpacity.value = withTiming(0, {
      duration: 340,
      easing: Easing.out(Easing.quad),
    });
    setTimeout(() => {
      onFinished();
    }, 360);
  });

  useEffect(() => {
    // Act I (0ms - 1100ms): Pain point headline + scattered cards appear
    painOpacity.value = withDelay(
      120,
      withTiming(1, { duration: 480, easing: Easing.out(Easing.quad) })
    );
    painTranslateY.value = withDelay(
      120,
      withTiming(0, { duration: 500, easing: Easing.out(Easing.cubic) })
    );

    // Act II (1350ms): Emerald organizer scan beam sweeps down & snaps cards into order
    scanBeamOpacity.value = withDelay(
      1320,
      withSequence(
        withTiming(1, { duration: 120 }),
        withDelay(560, withTiming(0, { duration: 300 }))
      )
    );
    scanBeamY.value = withDelay(
      1320,
      withTiming(190, { duration: 820, easing: Easing.inOut(Easing.cubic) })
    );

    // Crossfade Pain headline -> Organized Clarity headline
    painOpacity.value = withDelay(
      1480,
      withTiming(0, { duration: 300, easing: Easing.in(Easing.quad) })
    );
    auraOpacity.value = withDelay(
      1440,
      withTiming(1, { duration: 750, easing: Easing.out(Easing.quad) })
    );

    orderOpacity.value = withDelay(
      1740,
      withTiming(1, { duration: 520, easing: Easing.out(Easing.quad) })
    );
    orderTranslateY.value = withDelay(
      1740,
      withTiming(0, { duration: 540, easing: Easing.out(Easing.cubic) })
    );

    // Act III (2050ms): Cards glide smoothly into stack as Clarity Hero Card unfurls above
    cardsShiftY.value = withDelay(
      2000,
      withSpring(0, { damping: 16, stiffness: 150 })
    );
    summaryOpacity.value = withDelay(
      2080,
      withTiming(1, { duration: 520, easing: Easing.out(Easing.quad) })
    );
    summaryScale.value = withDelay(
      2080,
      withSpring(1, { damping: 15, stiffness: 170 })
    );
    footerOpacity.value = withDelay(
      2300,
      withTiming(1, { duration: 480, easing: Easing.out(Easing.quad) })
    );

    const tOrganize = setTimeout(() => {
      setOrganized(true);
      setCanSkip(true);
    }, 1360);

    const tMinDone = setTimeout(() => {
      minDoneRef.current = true;
    }, 3850);

    return () => {
      clearTimeout(tOrganize);
      clearTimeout(tMinDone);
      cancelHapticsRef.current?.();
    };
  }, [
    auraOpacity,
    cardsShiftY,
    footerOpacity,
    orderOpacity,
    orderTranslateY,
    painOpacity,
    painTranslateY,
    scanBeamOpacity,
    scanBeamY,
    summaryOpacity,
    summaryScale,
  ]);

  // Fire synchronized 3-act audio + haptic pulse once preferences load
  useEffect(() => {
    if (!appReady || audioFiredRef.current) return;
    audioFiredRef.current = true;
    cancelHapticsRef.current = feedback.intro();
  }, [appReady]);

  // Auto-exit once BOTH storytelling beats (~3.3s) and appReady finish
  useEffect(() => {
    if (!appReady) return;
    if (minDoneRef.current) {
      triggerExit.current();
      return;
    }
    const timer = setTimeout(() => {
      triggerExit.current();
    }, 3900);
    return () => clearTimeout(timer);
  }, [appReady]);

  const rootStyle = useAnimatedStyle(() => ({
    opacity: rootOpacity.value,
    transform: [{ translateY: rootTranslateY.value }],
  }));

  const auraStyle = useAnimatedStyle(() => ({
    opacity: auraOpacity.value,
  }));

  const painStyle = useAnimatedStyle(() => ({
    opacity: painOpacity.value,
    transform: [{ translateY: painTranslateY.value }],
  }));

  const orderStyle = useAnimatedStyle(() => ({
    opacity: orderOpacity.value,
    transform: [{ translateY: orderTranslateY.value }],
  }));

  const scanBeamStyle = useAnimatedStyle(() => ({
    opacity: scanBeamOpacity.value,
    transform: [{ translateY: scanBeamY.value }],
  }));

  const cardsShiftStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: cardsShiftY.value }],
  }));

  const summaryStyle = useAnimatedStyle(() => ({
    opacity: summaryOpacity.value,
    transform: [{ scale: summaryScale.value }],
  }));

  const footerStyle = useAnimatedStyle(() => ({
    opacity: footerOpacity.value,
  }));

  return (
    <Animated.View
      testID="vault-intro-splash"
      style={[styles.overlay, rootStyle]}
      pointerEvents="auto"
    >
      <Pressable
        style={styles.pressFill}
        onPress={() => {
          if (appReady && canSkip) {
            triggerExit.current();
          }
        }}
      >
        {/* Deep Obsidian Canvas with Rising Emerald Ambient Glow */}
        <Animated.View style={[StyleSheet.absoluteFill, auraStyle]} pointerEvents="none">
          <Svg width="100%" height="100%" viewBox="0 0 400 840" preserveAspectRatio="xMidYMid slice">
            <Defs>
              <RadialGradient id="clarityAuraTop" cx="50%" cy="28%" rx="65%" ry="38%">
                <Stop offset="0%" stopColor={PALETTE.neonGreen} stopOpacity="0.22" />
                <Stop offset="52%" stopColor={PALETTE.forestGreen} stopOpacity="0.07" />
                <Stop offset="100%" stopColor={PALETTE.obsidian} stopOpacity="0" />
              </RadialGradient>
              <RadialGradient id="clarityAuraBottom" cx="50%" cy="86%" rx="70%" ry="32%">
                <Stop offset="0%" stopColor={PALETTE.emeraldSoft} stopOpacity="0.14" />
                <Stop offset="100%" stopColor={PALETTE.obsidian} stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="400" height="840" fill="url(#clarityAuraTop)" />
            <Rect x="0" y="0" width="400" height="840" fill="url(#clarityAuraBottom)" />
          </Svg>
        </Animated.View>

        {/* Top Narrative Headline Slot (Pain -> Organized Clarity) */}
        <View style={styles.headlineStage}>
          <Animated.View style={[styles.headlineBlock, painStyle]}>
            <Text style={styles.painTitle}>{t('app.introPainTitle')}</Text>
            <Text style={styles.painSub}>{t('app.introPainSub')}</Text>
          </Animated.View>

          <Animated.View style={[styles.headlineBlock, styles.headlineAbs, orderStyle]}>
            <View style={styles.brandChip}>
              <Sparkles size={13} color={PALETTE.limeBright} strokeWidth={2.4} />
              <Text style={styles.brandChipText}>BD TRACKER</Text>
            </View>
            <Text style={styles.orderTitle}>{t('app.introOrderTitle')}</Text>
          </Animated.View>
        </View>

        {/* Hero Visual Story Stage: Scattered Cards -> Organized Ledger + Clarity Card */}
        <View style={styles.storyStage}>
          {/* Organized Clarity Summary Header (appears as Act II snaps into Act III) */}
          <Animated.View style={[styles.clarityHeroCard, summaryStyle]}>
            <View style={styles.clarityTopRow}>
              <View style={styles.clarityLabelWrap}>
                <View style={styles.liveDot} />
                <Text style={styles.clarityLabel}>{t('app.introBalanceLabel')}</Text>
              </View>
              <Text style={styles.clarityValue}>+1,290.500 TND</Text>
            </View>
            {/* Glowing Emerald Sparkline */}
            <Svg width="100%" height={42} viewBox="0 0 280 42" preserveAspectRatio="none">
              <Defs>
                <LinearGradient id="sparkStroke" x1="0%" y1="0%" x2="100%" y2="0%">
                  <Stop offset="0%" stopColor={PALETTE.forestGreen} stopOpacity="0.6" />
                  <Stop offset="55%" stopColor={PALETTE.neonGreen} stopOpacity="1" />
                  <Stop offset="100%" stopColor={PALETTE.limeBright} stopOpacity="1" />
                </LinearGradient>
                <LinearGradient id="sparkFill" x1="0%" y1="0%" x2="0%" y2="100%">
                  <Stop offset="0%" stopColor={PALETTE.neonGreen} stopOpacity="0.28" />
                  <Stop offset="100%" stopColor={PALETTE.neonGreen} stopOpacity="0" />
                </LinearGradient>
              </Defs>
              <Path
                d="M 4 34 C 46 31, 76 26, 114 27 C 154 28, 190 14, 232 12 C 254 11, 266 8, 274 6 L 274 42 L 4 42 Z"
                fill="url(#sparkFill)"
              />
              <Path
                d="M 4 34 C 46 31, 76 26, 114 27 C 154 28, 190 14, 232 12 C 254 11, 266 8, 274 6"
                stroke="url(#sparkStroke)"
                strokeWidth="2.8"
                strokeLinecap="round"
                fill="none"
              />
              <Circle cx="274" cy="6" r="4.5" fill={PALETTE.limeBright} />
            </Svg>
          </Animated.View>

          {/* 4 Floating Chaos Cards that Magnetically Snap into a Crisp Ledger Stack */}
          <Animated.View style={[styles.cardsColumn, cardsShiftStyle]}>
            {STORY_CARDS.map((card, idx) => (
              <AnimatedStoryCard
                key={card.id}
                spec={card}
                index={idx}
                organized={organized}
              />
            ))}
          </Animated.View>

          {/* Emerald Organizer Scan Beam */}
          <Animated.View
            style={[styles.scanBeamWrap, scanBeamStyle]}
            pointerEvents="none"
          >
            <View style={styles.scanBeamLine} />
            <View style={styles.scanBeamGlow} />
          </Animated.View>
        </View>

        {/* Bottom Promise & Skip Hint */}
        <Animated.View style={[styles.footerBlock, footerStyle]}>
          <Text style={styles.footerSub}>{t('app.introOrderSub')}</Text>
          {canSkip ? (
            <Text style={styles.skipHint}>{t('app.introSkipHint')}</Text>
          ) : null}
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 9999,
    backgroundColor: PALETTE.obsidian,
  },
  pressFill: {
    flex: 1,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 22,
    paddingTop: 84,
    paddingBottom: 48,
  },
  headlineStage: {
    width: '100%',
    minHeight: 88,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headlineBlock: {
    alignItems: 'center',
    gap: 8,
    width: '100%',
  },
  headlineAbs: {
    position: 'absolute',
  },
  painTitle: {
    color: PALETTE.offWhite,
    fontSize: 27,
    fontWeight: '800',
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  painSub: {
    color: PALETTE.mutedGray,
    fontSize: 14,
    fontWeight: '500',
    textAlign: 'center',
  },
  brandChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(93, 214, 44, 0.42)',
    backgroundColor: 'rgba(93, 214, 44, 0.14)',
  },
  brandChipText: {
    color: PALETTE.limeBright,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 2.2,
  },
  orderTitle: {
    color: PALETTE.offWhite,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  storyStage: {
    width: '100%',
    maxWidth: 356,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  clarityHeroCard: {
    width: '100%',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(93, 214, 44, 0.42)',
    backgroundColor: 'rgba(22, 26, 21, 0.94)',
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    gap: 8,
    shadowColor: PALETTE.neonGreen,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 20,
    elevation: 8,
  },
  clarityTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  clarityLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
    backgroundColor: PALETTE.neonGreen,
    shadowColor: PALETTE.neonGreen,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.95,
    shadowRadius: 6,
  },
  clarityLabel: {
    color: PALETTE.mutedGray,
    fontSize: 13,
    fontWeight: '600',
  },
  clarityValue: {
    color: PALETTE.limeBright,
    fontSize: 18,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  cardsColumn: {
    width: '100%',
    gap: 9,
  },
  storyCard: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: 'rgba(26, 29, 25, 0.94)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.42,
    shadowRadius: 14,
    elevation: 6,
  },
  storyIconBox: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyLabel: {
    flex: 1,
    color: PALETTE.offWhite,
    fontSize: 15,
    fontWeight: '600',
  },
  storyAmount: {
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  scanBeamWrap: {
    position: 'absolute',
    left: -12,
    right: -12,
    alignItems: 'center',
  },
  scanBeamLine: {
    width: '100%',
    height: 2.5,
    borderRadius: 999,
    backgroundColor: PALETTE.limeBright,
    shadowColor: PALETTE.neonGreen,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 14,
  },
  scanBeamGlow: {
    width: '92%',
    height: 26,
    marginTop: -12,
    backgroundColor: 'rgba(93, 214, 44, 0.16)',
    borderRadius: 999,
  },
  footerBlock: {
    alignItems: 'center',
    gap: 10,
  },
  footerSub: {
    color: PALETTE.mutedGray,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
    letterSpacing: 0.4,
  },
  skipHint: {
    color: 'rgba(168, 173, 166, 0.55)',
    fontSize: 12,
    fontWeight: '500',
  },
});
