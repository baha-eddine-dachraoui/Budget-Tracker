import { parseChatInput } from '@domain/capture/chatParser';
import { normalizeVoiceTranscript } from '@domain/capture/voiceNormalizer';
import { formatMinorUnits } from '@domain/money';
import type { Transaction, TransactionDraft } from '@domain/types';
import { feedback } from '@infra/feedback/feedbackEngine';
import { withLockSuppressed } from '@infra/security/lockSuppression';
import * as ImagePicker from 'expo-image-picker';
import {
  Camera,
  Check,
  CheckCircle2,
  Edit3,
  Mic,
  MicOff,
  Send,
  Undo2,
  X,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  FadeInDown,
  FadeOutDown,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { formatLocalDate, useLedger } from '../state/LedgerContext';
import { useTheme } from '../theme/ThemeProvider';
import { PALETTE, SHADOWS } from '../theme/tokens';
import { LtrToken } from './LtrToken';
import { ScalePressable } from './MotionPrimitives';
import { VaultAmountMask } from './PrivacyMask';

interface ChatCaptureBarProps {
  onReceiptImagePicked: (imageUri: string) => void;
  onEditTransaction: (tx: Transaction) => void;
}

const DUPLICATE_GUARD_MS = 3000;

export function ChatCaptureBar({
  onReceiptImagePicked,
  onEditTransaction,
}: ChatCaptureBarProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const {
    accounts,
    transactions,
    settings,
    defaultCurrency,
    privacyHidden,
    speech,
    commitDraft,
    deleteTx,
  } = useLedger();

  const [inputText, setInputText] = useState('');
  const [pendingDraft, setPendingDraft] = useState<TransactionDraft | null>(null);
  const [savedChipTx, setSavedChipTx] = useState<Transaction | null>(null);
  const [listening, setListening] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [focused, setFocused] = useState(false);
  const lastSubmitRef = useRef<{ text: string; ts: number }>({ text: '', ts: 0 });
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const voiceSessionIdRef = useRef(0);

  const isExpanded = focused || listening || inputText.trim().length > 0;
  const expand = useSharedValue(0);
  const laserDeg = useSharedValue(0);

  // Continuous 60fps UI-thread orbiting emerald laser around the floating pill
  useEffect(() => {
    laserDeg.value = withRepeat(
      withTiming(360, { duration: 3400, easing: Easing.linear }),
      -1,
      false
    );
  }, [laserDeg]);

  // Single monotonic curve (zero underdamped bounce or double-move on blur!)
  useEffect(() => {
    expand.value = withTiming(isExpanded ? 1 : 0, {
      duration: 240,
      easing: Easing.out(Easing.cubic),
    });
  }, [expand, isExpanded]);

  const dockOuterAnimStyle = useAnimatedStyle(() => ({
    marginHorizontal: interpolate(expand.value, [0, 1], [32, 0], Extrapolation.CLAMP),
    borderRadius: interpolate(expand.value, [0, 1], [25, 20], Extrapolation.CLAMP),
    shadowOpacity: interpolate(expand.value, [0, 1], [0.42, 0.66], Extrapolation.CLAMP),
    shadowRadius: interpolate(expand.value, [0, 1], [13, 22], Extrapolation.CLAMP),
  }));

  const laserShellAnimStyle = useAnimatedStyle(() => ({
    borderRadius: interpolate(expand.value, [0, 1], [25, 20], Extrapolation.CLAMP),
  }));

  const laserSpinAnimStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${laserDeg.value}deg` }],
  }));

  const innerPillAnimStyle = useAnimatedStyle(() => ({
    borderRadius: interpolate(expand.value, [0, 1], [23, 18], Extrapolation.CLAMP),
    minHeight: interpolate(expand.value, [0, 1], [44, 56], Extrapolation.CLAMP),
    paddingHorizontal: interpolate(expand.value, [0, 1], [6, 8], Extrapolation.CLAMP),
    paddingVertical: interpolate(expand.value, [0, 1], [4, 6], Extrapolation.CLAMP),
  }));

  const iconBtnAnimStyle = useAnimatedStyle(() => ({
    width: interpolate(expand.value, [0, 1], [34, 40], Extrapolation.CLAMP),
    height: interpolate(expand.value, [0, 1], [34, 40], Extrapolation.CLAMP),
    borderRadius: interpolate(expand.value, [0, 1], [17, 13], Extrapolation.CLAMP),
  }));

  const sendSlotAnimStyle = useAnimatedStyle(() => ({
    width: interpolate(expand.value, [0, 1], [0, 42], Extrapolation.CLAMP),
    marginStart: interpolate(expand.value, [0, 1], [0, 6], Extrapolation.CLAMP),
    opacity: interpolate(expand.value, [0, 0.4, 1], [0, 0, 1], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(expand.value, [0, 1], [0.65, 1], Extrapolation.CLAMP) }],
  }));

  const activeProjects = useMemo(
    () => accounts.filter((a) => a.kind === 'project' && a.archivedAt === null),
    [accounts]
  );

  // Detect active @mention autocomplete token at the end of input
  const mentionQuery = useMemo(() => {
    const match = /(?:^|\s)@([a-zA-Z0-9_-]*)$/.exec(inputText);
    return match ? (match[1] ?? '').toLowerCase() : null;
  }, [inputText]);

  const matchingProjects = useMemo(() => {
    if (mentionQuery === null) return [];
    return activeProjects.filter(
      (p) =>
        p.slug.toLowerCase().includes(mentionQuery) ||
        p.name.toLowerCase().includes(mentionQuery)
    );
  }, [activeProjects, mentionQuery]);

  const handleSelectMention = (slug: string) => {
    setInputText((prev) => prev.replace(/@[a-zA-Z0-9_-]*$/, `@${slug} `));
    feedback.select();
  };

  const commitVerifiedDraft = useCallback(
    async (draft: TransactionDraft) => {
      setSubmitting(true);
      try {
        const res = await commitDraft(draft);
        feedback.confirm();
        setPendingDraft(null);
        setInputText('');
        setSavedChipTx(res.transaction);
        Keyboard.dismiss();
        if (res.triggeredImmediateAlerts.length > 0) {
          const first = res.triggeredImmediateAlerts[0]!;
          feedback.warning();
          if (privacyHidden) {
            Alert.alert(
              t('privacy.alertTriggeredTitle'),
              t('privacy.alertTriggeredBody')
            );
          } else {
            Alert.alert(first.title, first.body);
          }
        }
      } catch (err) {
        feedback.error();
        Alert.alert(
          t('common.error'),
          err instanceof Error ? err.message : String(err)
        );
      } finally {
        setSubmitting(false);
      }
    },
    [commitDraft, privacyHidden, t]
  );

  const handleSend = useCallback(async () => {
    const trimmed = inputText.trim();
    if (!trimmed || submitting) return;

    // If user taps Send while mic is still listening, cancel the active voice session
    // immediately so its delayed onFinal callback never pops a duplicate Confirm card.
    const wasListening = listening;
    if (wasListening) {
      voiceSessionIdRef.current += 1;
      setListening(false);
      void speech.stopListening();
    }

    const now = Date.now();
    if (
      lastSubmitRef.current.text === trimmed &&
      now - lastSubmitRef.current.ts < DUPLICATE_GUARD_MS
    ) {
      return;
    }
    lastSubmitRef.current = { text: trimmed, ts: now };

    const textToParse = wasListening
      ? normalizeVoiceTranscript(trimmed, activeProjects).normalizedText
      : trimmed;

    const draft = parseChatInput(textToParse, {
      accounts,
      recentTransactions: transactions.slice(0, 50),
      nowUtcMs: now,
      localDate: formatLocalDate(),
      defaultCurrency,
    });
    if (wasListening) {
      draft.captureSource = 'voice';
      draft.rawInputText = trimmed;
    }

    if (draft.requiresConfirmation || draft.amountMinor === null) {
      setPendingDraft(draft);
      feedback.select();
      return;
    }

    await commitVerifiedDraft(draft);
  }, [accounts, activeProjects, commitVerifiedDraft, defaultCurrency, inputText, listening, speech, submitting, transactions]);

  const handleMicPress = async () => {
    if (listening) {
      await speech.stopListening();
      setListening(false);
      feedback.tap();
      return;
    }

    const readiness = await speech.checkReadiness();
    if (!readiness.supported) {
      feedback.warning();
      Alert.alert(t('app.name'), t('home.voiceUnavailable'));
      return;
    }
    if (!readiness.localeInstalled) {
      if (readiness.platform === 'android') {
        const opened = await speech.triggerAndroidOfflineDownload();
        if (!opened) {
          feedback.warning();
          Alert.alert(t('app.name'), t('home.voiceUnavailable'));
        }
        return;
      }
      feedback.warning();
      Alert.alert(t('app.name'), t('home.voiceUnavailable'));
      return;
    }

    const sessionId = ++voiceSessionIdRef.current;
    setListening(true);
    feedback.tap();

    await speech.startListening({
      contextualStrings: activeProjects.flatMap((p) => [p.name, p.slug]),
      onInterim: (transcript) => {
        if (voiceSessionIdRef.current !== sessionId) return;
        setInputText(transcript);
      },
      onFinal: (transcript) => {
        if (voiceSessionIdRef.current !== sessionId) return;
        setListening(false);
        const cleaned = transcript.trim();
        if (!cleaned) {
          feedback.tap();
          return;
        }
        const norm = normalizeVoiceTranscript(cleaned, activeProjects);
        const draft = parseChatInput(norm.normalizedText, {
          accounts,
          recentTransactions: transactions.slice(0, 50),
          nowUtcMs: Date.now(),
          localDate: formatLocalDate(),
          defaultCurrency,
        });
        draft.captureSource = 'voice';
        draft.rawInputText = cleaned;
        draft.requiresConfirmation = true;
        if (norm.confidence === 'low') {
          draft.confidence.account = 'low';
          draft.confidence.overall = 'low';
        }
        setInputText(norm.normalizedText);
        setPendingDraft(draft);
        feedback.select();
      },
      onError: (msg) => {
        if (voiceSessionIdRef.current !== sessionId) return;
        setListening(false);
        feedback.error();
        Alert.alert(t('common.error'), msg);
      },
    });
  };

  const handleCameraPress = async () => {
    feedback.tap();
    const useGallery = process.env.EXPO_PUBLIC_E2E_MODE === '1';
    if (useGallery) {
      const picked = await withLockSuppressed(() =>
        ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.9,
        })
      );
      if (!picked.canceled && picked.assets[0]?.uri) {
        onReceiptImagePicked(picked.assets[0].uri);
      }
      return;
    }

    Alert.alert(t('home.receiptAlertTitle'), t('home.receiptAlertBody'), [
      {
        text: t('home.camera'),
        onPress: async () => {
          const perm = await withLockSuppressed(() =>
            ImagePicker.requestCameraPermissionsAsync()
          );
          if (!perm.granted) {
            Alert.alert(t('common.error'), t('home.cameraPermissionRequired'));
            return;
          }
          const res = await withLockSuppressed(() =>
            ImagePicker.launchCameraAsync({ quality: 0.9 })
          );
          if (!res.canceled && res.assets[0]?.uri) {
            onReceiptImagePicked(res.assets[0].uri);
          }
        },
      },
      {
        text: t('home.gallery'),
        onPress: async () => {
          const res = await withLockSuppressed(() =>
            ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              quality: 0.9,
            })
          );
          if (!res.canceled && res.assets[0]?.uri) {
            onReceiptImagePicked(res.assets[0].uri);
          }
        },
      },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  };

  const handleUndoSaved = async () => {
    if (!savedChipTx) return;
    await deleteTx(savedChipTx.id);
    setSavedChipTx(null);
    feedback.undo();
  };

  return (
    <View style={styles.floatingRoot} pointerEvents="box-none">
      {/* @project autocomplete strip (large easy-to-tap pills) */}
      {matchingProjects.length > 0 ? (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="always"
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.autocompleteRow}
        >
          {matchingProjects.map((proj) => (
            <Pressable
              key={proj.id}
              testID={`mention-option-${proj.slug}`}
              onPress={() => handleSelectMention(proj.slug)}
              style={[
                styles.mentionChip,
                {
                  backgroundColor: theme.colors.glow.greenSoft,
                  borderColor: theme.colors.border.glowGreen,
                },
              ]}
            >
              <LtrToken
                style={{
                  color: theme.colors.accent.primary,
                  fontFamily: theme.fontBold,
                  fontSize: 14,
                }}
              >
                @{proj.slug}
              </LtrToken>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {/* BIG, Clear, Unmistakable Purchase Confirmation Card */}
      {pendingDraft ? (
        <Animated.View
          entering={FadeInDown.duration(180)}
          exiting={FadeOutDown.duration(140)}
          testID="draft-confirmation-chip"
          style={[
            styles.draftCard,
            SHADOWS.card,
            {
              backgroundColor: theme.colors.surface.elevated,
              borderColor: theme.colors.border.glowAmber,
            },
          ]}
        >
          <View style={styles.draftHeader}>
            <View style={styles.draftTitleCol}>
              <Text
                style={{
                  color: theme.colors.status.warning,
                  fontFamily: theme.fontSemiBold,
                  fontSize: 12,
                  textTransform: 'uppercase',
                  letterSpacing: 0.6,
                }}
              >
                {pendingDraft.direction === 'income'
                  ? t('home.confirmIncomeTitle')
                  : t('home.confirmPurchaseTitle')}
              </Text>
              <View style={styles.draftMetaRow}>
                <LtrToken
                  style={{
                    color: theme.colors.text.primary,
                    fontFamily: theme.fontBold,
                    fontSize: 26,
                  }}
                >
                  {pendingDraft.amountMinor !== null
                    ? formatMinorUnits(
                        pendingDraft.direction === 'expense'
                          ? -pendingDraft.amountMinor
                          : pendingDraft.amountMinor,
                        pendingDraft.currency,
                        settings.language,
                        { signed: true }
                      )
                    : t('home.amountQuestion')}
                </LtrToken>
                <View
                  style={[
                    styles.draftAccountPill,
                    {
                      backgroundColor: theme.colors.glow.greenSoft,
                      borderColor: theme.colors.border.glowGreen,
                    },
                  ]}
                >
                  <LtrToken
                    style={{
                      color: theme.colors.accent.primary,
                      fontFamily: theme.fontBold,
                      fontSize: 13,
                    }}
                  >
                    @{pendingDraft.accountSlug}
                  </LtrToken>
                </View>
              </View>
            </View>
            <Pressable
              onPress={() => {
                feedback.tap();
                setPendingDraft(null);
              }}
              hitSlop={12}
              style={[
                styles.closeCircle,
                { backgroundColor: theme.colors.surface.inset },
              ]}
            >
              <X size={18} color={theme.colors.text.muted} />
            </Pressable>
          </View>

          <Text
            numberOfLines={2}
            style={{
              color: theme.colors.text.muted,
              fontFamily: theme.fontMedium,
              fontSize: 14,
              lineHeight: 20,
            }}
          >
            {pendingDraft.note}
            {pendingDraft.placeName ? ` · ${pendingDraft.placeName}` : ''}
            {pendingDraft.supplierName ? ` · ${pendingDraft.supplierName}` : ''}
          </Text>

          {pendingDraft.disambiguationOptions.length > 0 ? (
            <View style={styles.disambigRow}>
              {pendingDraft.disambiguationOptions.map((opt) => {
                const selected = pendingDraft.amountMinor === opt.amountMinor;
                return (
                  <Pressable
                    key={opt.label}
                    onPress={() => {
                      feedback.select();
                      setPendingDraft({
                        ...pendingDraft,
                        amountMinor: opt.amountMinor,
                      });
                    }}
                    style={[
                      styles.disambigBtn,
                      {
                        backgroundColor: selected
                          ? theme.colors.accent.primary
                          : theme.colors.surface.inset,
                        borderColor: selected
                          ? theme.colors.accent.primary
                          : theme.colors.border.interactive,
                      },
                    ]}
                  >
                    <LtrToken
                      style={{
                        color: selected
                          ? theme.colors.text.onAccent
                          : theme.colors.text.primary,
                        fontFamily: theme.fontBold,
                        fontSize: 14,
                      }}
                    >
                      {opt.label}
                    </LtrToken>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {/* Big 52px Full-Width Confirmation Actions */}
          <View style={styles.draftActions}>
            <ScalePressable
              haptic="tap"
              onPress={() => setPendingDraft(null)}
              style={[
                styles.cancelDraftBtn,
                {
                  backgroundColor: theme.colors.surface.inset,
                  borderColor: theme.colors.border.hairline,
                },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.text.primary,
                  fontFamily: theme.fontSemiBold,
                  fontSize: 15,
                }}
              >
                {t('common.cancel')}
              </Text>
            </ScalePressable>

            <ScalePressable
              testID="draft-confirm-btn"
              haptic="none"
              disabled={submitting || pendingDraft.amountMinor === null}
              onPress={() => void commitVerifiedDraft(pendingDraft)}
              style={[
                styles.confirmBtn,
                pendingDraft.amountMinor !== null && SHADOWS.accentGlow,
                {
                  backgroundColor:
                    pendingDraft.amountMinor === null
                      ? theme.colors.surface.brandMuted
                      : theme.colors.accent.primary,
                  opacity: submitting ? 0.7 : 1,
                },
              ]}
            >
              <Check size={19} color={theme.colors.text.onAccent} strokeWidth={2.8} />
              <Text
                style={{
                  color: theme.colors.text.onAccent,
                  fontFamily: theme.fontBold,
                  fontSize: 16,
                }}
              >
                {t('home.confirmDraft')}
              </Text>
            </ScalePressable>
          </View>
        </Animated.View>
      ) : null}

      {/* Post-save Celebration Toast with Bigger Edit & Undo Buttons */}
      {savedChipTx && !pendingDraft ? (
        <Animated.View
          entering={FadeInDown.duration(180)}
          exiting={FadeOutDown.duration(140)}
          testID="post-save-chip"
          style={[
            styles.savedChip,
            {
              backgroundColor: theme.colors.surface.elevated,
              borderColor: theme.colors.border.glowGreen,
            },
          ]}
        >
          <View style={styles.savedChipLeft}>
            <CheckCircle2 size={18} color={theme.colors.accent.primary} />
            <View>
              <Text
                style={{
                  color: theme.colors.accent.primary,
                  fontFamily: theme.fontSemiBold,
                  fontSize: 11,
                }}
              >
                {privacyHidden ? t('privacy.savedPrivateNote') : t('home.savedChip')}
              </Text>
              {privacyHidden ? (
                <View style={{ marginTop: 2 }}>
                  <VaultAmountMask fontSize={14} compact />
                </View>
              ) : (
                <LtrToken
                  style={{
                    color: theme.colors.text.primary,
                    fontFamily: theme.fontBold,
                    fontSize: 15,
                  }}
                >
                  {formatMinorUnits(
                    savedChipTx.entryType === 'expense'
                      ? -savedChipTx.originalAmountMinor
                      : savedChipTx.originalAmountMinor,
                    savedChipTx.originalCurrency,
                    settings.language,
                    { signed: true }
                  )}
                </LtrToken>
              )}
            </View>
          </View>
          <View style={styles.savedChipActions}>
            <Pressable
              onPress={() => {
                feedback.tap();
                onEditTransaction(savedChipTx);
              }}
              style={[
                styles.savedActionPill,
                { backgroundColor: theme.colors.surface.inset },
              ]}
            >
              <Edit3 size={14} color={theme.colors.text.primary} />
              <Text
                style={{
                  color: theme.colors.text.primary,
                  fontFamily: theme.fontSemiBold,
                  fontSize: 13,
                }}
              >
                {t('home.edit')}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void handleUndoSaved()}
              style={[
                styles.savedActionPill,
                { backgroundColor: theme.colors.glow.dangerSoft },
              ]}
            >
              <Undo2 size={14} color={theme.colors.status.danger} />
              <Text
                style={{
                  color: theme.colors.status.danger,
                  fontFamily: theme.fontSemiBold,
                  fontSize: 13,
                }}
              >
                {t('home.undo')}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                feedback.tap();
                setSavedChipTx(null);
              }}
              hitSlop={10}
            >
              <X size={16} color={theme.colors.text.muted} />
            </Pressable>
          </View>
        </Animated.View>
      ) : null}

      {/* Floating Orbiting-Laser Morphing Entry Pill (Zero Solid Bar Underneath) */}
      <Animated.View style={[styles.laserHaloShadow, dockOuterAnimStyle]}>
        <Animated.View style={[styles.laserRimShell, laserShellAnimStyle]}>
          {/* Continuous GPU-animated orbiting emerald laser rim (solid inner fill blocks center bleed!) */}
          <Animated.View
            pointerEvents="none"
            style={[styles.laserSpinner, laserSpinAnimStyle]}
          >
            <Svg width={440} height={440} viewBox="0 0 440 440">
              <Defs>
                <LinearGradient id="laserBeamA" x1="0%" y1="0%" x2="100%" y2="100%">
                  <Stop offset="0%" stopColor="#DCFFC4" stopOpacity="1" />
                  <Stop offset="38%" stopColor={PALETTE.neonGreen} stopOpacity="0.95" />
                  <Stop offset="100%" stopColor={PALETTE.neonGreen} stopOpacity="0" />
                </LinearGradient>
                <LinearGradient id="laserBeamB" x1="100%" y1="100%" x2="0%" y2="0%">
                  <Stop offset="0%" stopColor="#B8FF88" stopOpacity="0.95" />
                  <Stop offset="42%" stopColor={PALETTE.emeraldSoft} stopOpacity="0.72" />
                  <Stop offset="100%" stopColor={PALETTE.neonGreen} stopOpacity="0" />
                </LinearGradient>
              </Defs>
              {/* Primary laser comet arc */}
              <Path
                d="M 220 220 L 220 0 A 220 220 0 0 1 430 155 Z"
                fill="url(#laserBeamA)"
              />
              {/* Secondary opposing laser comet arc */}
              <Path
                d="M 220 220 L 220 440 A 220 220 0 0 1 10 285 Z"
                fill="url(#laserBeamB)"
              />
            </Svg>
          </Animated.View>

          {/* 100% Opaque Obsidian Surface — ensures laser glow shines ONLY around the outer rim */}
          <Animated.View
            style={[
              styles.innerGlassPill,
              innerPillAnimStyle,
              {
                backgroundColor: isExpanded ? '#151A14' : '#111510',
              },
            ]}
          >
            <Animated.View
              style={[
                styles.iconBtn,
                iconBtnAnimStyle,
                {
                  backgroundColor: 'rgba(93, 214, 44, 0.11)',
                  borderColor: 'rgba(93, 214, 44, 0.24)',
                },
              ]}
            >
              <Pressable
                testID="chat-camera-btn"
                onPress={() => void handleCameraPress()}
                accessibilityLabel="Capture receipt photo"
                style={styles.iconFillHit}
              >
                <Camera
                  size={18}
                  color={theme.colors.accent.bright}
                  strokeWidth={2.2}
                />
              </Pressable>
            </Animated.View>

            <TextInput
              ref={inputRef}
              testID="chat-capture-input"
              value={inputText}
              onChangeText={setInputText}
              onFocus={() => {
                feedback.select();
                setFocused(true);
              }}
              onBlur={() => setFocused(false)}
              placeholder={
                listening
                  ? t('home.listening')
                  : t('home.chatPlaceholder', { currency: defaultCurrency })
              }
              placeholderTextColor={isExpanded ? '#B6BEB3' : '#9CA699'}
              returnKeyType="send"
              onSubmitEditing={() => void handleSend()}
              style={[
                styles.input,
                {
                  color: theme.colors.text.primary,
                  fontFamily: theme.fontMedium,
                  fontSize: 15,
                },
              ]}
            />

            {/* Zero-gap trailing cluster so Send arrow collapses smoothly with zero Mic jump */}
            <View style={styles.trailingActions}>
              <Animated.View
                style={[
                  styles.iconBtn,
                  iconBtnAnimStyle,
                  {
                    backgroundColor: listening
                      ? theme.colors.glow.dangerSoft
                      : 'rgba(93, 214, 44, 0.11)',
                    borderColor: listening
                      ? 'rgba(255, 107, 107, 0.48)'
                      : 'rgba(93, 214, 44, 0.24)',
                  },
                ]}
              >
                <Pressable
                  testID="chat-mic-btn"
                  onPress={() => void handleMicPress()}
                  accessibilityLabel="Offline English voice input"
                  style={styles.iconFillHit}
                >
                  {listening ? (
                    <MicOff size={18} color={theme.colors.status.danger} />
                  ) : (
                    <Mic
                      size={18}
                      color={theme.colors.accent.bright}
                      strokeWidth={2.2}
                    />
                  )}
                </Pressable>
              </Animated.View>

              <Animated.View
                style={[styles.sendSlot, sendSlotAnimStyle]}
                pointerEvents={isExpanded ? 'auto' : 'none'}
              >
                <ScalePressable
                  testID="chat-send-btn"
                  haptic="none"
                  onPress={() => void handleSend()}
                  disabled={submitting || !inputText.trim()}
                  accessibilityLabel="Send transaction"
                  style={[
                    styles.sendBtn,
                    inputText.trim() ? SHADOWS.accentGlow : null,
                    {
                      backgroundColor: inputText.trim()
                        ? theme.colors.accent.primary
                        : 'rgba(93, 214, 44, 0.26)',
                    },
                  ]}
                >
                  <Send
                    size={18}
                    color={
                      inputText.trim()
                        ? theme.colors.text.onAccent
                        : theme.colors.accent.bright
                    }
                    strokeWidth={2.5}
                  />
                </ScalePressable>
              </Animated.View>
            </View>
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  floatingRoot: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 12,
    paddingHorizontal: 14,
    gap: 10,
    backgroundColor: 'transparent',
  },
  autocompleteRow: {
    flexDirection: 'row',
    gap: 8,
    paddingBottom: 2,
  },
  mentionChip: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
  },
  draftCard: {
    borderRadius: 20,
    borderWidth: 1.2,
    padding: 16,
    gap: 12,
  },
  draftHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  draftTitleCol: {
    flex: 1,
    gap: 4,
  },
  draftMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },
  draftAccountPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  closeCircle: {
    width: 34,
    height: 34,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disambigRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  disambigBtn: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1.2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  draftActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  cancelDraftBtn: {
    minHeight: 52,
    paddingHorizontal: 18,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtn: {
    flex: 1,
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
    borderRadius: 14,
  },
  savedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
    gap: 8,
  },
  savedChipLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  savedChipActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  savedActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    minHeight: 36,
    borderRadius: 999,
  },
  laserHaloShadow: {
    shadowColor: PALETTE.neonGreen,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.44,
    shadowRadius: 14,
    elevation: 10,
    backgroundColor: '#111510',
  },
  laserRimShell: {
    overflow: 'hidden',
    padding: 2,
    backgroundColor: 'rgba(93, 214, 44, 0.20)',
    justifyContent: 'center',
  },
  laserSpinner: {
    position: 'absolute',
    width: 440,
    height: 440,
    left: '50%',
    top: '50%',
    marginLeft: -220,
    marginTop: -220,
  },
  innerGlassPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  trailingActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  input: {
    flex: 1,
    paddingHorizontal: 6,
    paddingVertical: 6,
  },
  iconBtn: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  iconFillHit: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendSlot: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
