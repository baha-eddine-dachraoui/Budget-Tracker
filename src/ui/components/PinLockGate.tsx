import { feedback } from '@infra/feedback/feedbackEngine';
import { isLockSuppressed } from '@infra/security/lockSuppression';
import {
  getLockoutRemainingSeconds,
  loadPinConfig,
  PIN_LENGTH,
  setNewPin,
  verifyPin,
  disablePinWithVerification,
} from '@infra/security/pinService';
import { Delete, Lock, ShieldCheck, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppState,
  BackHandler,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  type AppStateStatus,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { PALETTE, SHADOWS } from '../theme/tokens';
import { ScalePressable } from './MotionPrimitives';

interface KeypadViewProps {
  title: string;
  subtitle: string;
  value: string;
  errorText: string | null;
  lockoutSec: number;
  disabled: boolean;
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  onClose?: () => void;
  footerHint?: string;
}

const KEYPAD_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['', '0', 'del'],
] as const;

function NumericPinKeypad({
  title,
  subtitle,
  value,
  errorText,
  lockoutSec,
  disabled,
  onDigit,
  onBackspace,
  onClose,
  footerHint,
}: KeypadViewProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const shakeX = useSharedValue(0);

  useEffect(() => {
    if (!errorText) return;
    shakeX.value = withSequence(
      withTiming(-10, { duration: 45 }),
      withTiming(10, { duration: 45 }),
      withTiming(-7, { duration: 45 }),
      withTiming(7, { duration: 45 }),
      withTiming(0, { duration: 45 })
    );
  }, [errorText, shakeX]);

  const dotsAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeX.value }],
  }));

  return (
    <View
      style={[
        styles.fullScreen,
        {
          backgroundColor: theme.colors.surface.canvas,
          paddingTop: Math.max(insets.top + 16, 36),
          paddingBottom: Math.max(insets.bottom + 20, 32),
        },
      ]}
    >
      {onClose ? (
        <View style={styles.topBar}>
          <Pressable
            onPress={onClose}
            hitSlop={12}
            style={[
              styles.closeBtn,
              {
                backgroundColor: theme.colors.surface.elevated,
                borderColor: theme.colors.border.hairline,
              },
            ]}
          >
            <X size={20} color={theme.colors.text.primary} />
          </Pressable>
        </View>
      ) : (
        <View style={styles.topBarSpacer} />
      )}

      <View style={styles.headerBlock}>
        <View
          style={[
            styles.lockIconCircle,
            SHADOWS.accentGlow,
            {
              backgroundColor: theme.colors.glow.greenSoft,
              borderColor: theme.colors.border.glowGreen,
            },
          ]}
        >
          {onClose ? (
            <ShieldCheck size={28} color={theme.colors.accent.primary} strokeWidth={2.2} />
          ) : (
            <Lock size={28} color={theme.colors.accent.primary} strokeWidth={2.2} />
          )}
        </View>

        <Text
          style={{
            color: theme.colors.text.primary,
            fontFamily: theme.fontBold,
            fontSize: 24,
            textAlign: 'center',
          }}
        >
          {title}
        </Text>
        <Text
          style={{
            color: theme.colors.text.muted,
            fontFamily: theme.fontRegular,
            fontSize: 14,
            textAlign: 'center',
            paddingHorizontal: 24,
          }}
        >
          {subtitle}
        </Text>

        {/* PIN Dot Indicators — always LTR */}
        <Animated.View style={[styles.dotsRow, dotsAnimStyle]}>
          {Array.from({ length: PIN_LENGTH }).map((_, idx) => {
            const filled = idx < value.length;
            return (
              <View
                key={idx}
                style={[
                  styles.dot,
                  filled && SHADOWS.accentGlow,
                  {
                    backgroundColor: filled
                      ? theme.colors.accent.primary
                      : theme.colors.surface.elevated,
                    borderColor: filled
                      ? theme.colors.accent.primary
                      : theme.colors.border.interactive,
                  },
                ]}
              />
            );
          })}
        </Animated.View>

        <View style={styles.errorSlot}>
          {errorText ? (
            <Text
              style={{
                color: theme.colors.status.danger,
                fontFamily: theme.fontSemiBold,
                fontSize: 13,
                textAlign: 'center',
              }}
            >
              {errorText}
            </Text>
          ) : null}
        </View>
      </View>

      {/* 3x4 Numeric Keypad — forced LTR so 1-2-3 stays left-to-right in Arabic RTL */}
      <View style={styles.keypadGrid}>
        {KEYPAD_ROWS.map((row, rowIdx) => (
          <View key={rowIdx} style={styles.keypadRow}>
            {row.map((key, colIdx) => {
              if (key === '') {
                return <View key={`empty-${rowIdx}-${colIdx}`} style={styles.keyEmpty} />;
              }
              if (key === 'del') {
                return (
                  <ScalePressable
                    key="del"
                    testID="pin-key-del"
                    haptic="tap"
                    disabled={disabled || value.length === 0}
                    onPress={onBackspace}
                    style={[
                      styles.keyBtn,
                      {
                        backgroundColor: 'transparent',
                        borderColor: 'transparent',
                        opacity: value.length === 0 ? 0.35 : 1,
                      },
                    ]}
                  >
                    <Delete size={24} color={theme.colors.text.primary} />
                  </ScalePressable>
                );
              }
              return (
                <ScalePressable
                  key={key}
                  testID={`pin-key-${key}`}
                  haptic="tap"
                  scaleTo={0.92}
                  disabled={disabled || lockoutSec > 0}
                  onPress={() => onDigit(key)}
                  style={[
                    styles.keyBtn,
                    {
                      backgroundColor: theme.colors.surface.elevated,
                      borderColor: theme.colors.border.hairline,
                      opacity: lockoutSec > 0 ? 0.45 : 1,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: theme.colors.text.primary,
                      fontFamily: theme.fontBold,
                      fontSize: 28,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {key}
                  </Text>
                </ScalePressable>
              );
            })}
          </View>
        ))}
      </View>

      {footerHint ? (
        <Text
          style={{
            color: theme.colors.text.muted,
            fontSize: 12,
            textAlign: 'center',
            paddingHorizontal: 32,
          }}
        >
          {footerHint}
        </Text>
      ) : (
        <View style={{ height: 18 }} />
      )}
    </View>
  );
}

/**
 * Root gate mounted above <Stack> in app/_layout.tsx.
 * - Starts in 'checking' opaque obsidian curtain (zero 1-frame balance flash).
 * - Shows opaque obsidian curtain whenever AppState !== 'active' (privacy shield).
 * - Re-locks on background -> active unless inside withLockSuppressed().
 */
export function PinLockGate({
  children,
  onLockStateChange,
}: {
  children: React.ReactNode;
  onLockStateChange?: (locked: boolean) => void;
}) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<'checking' | 'locked' | 'unlocked'>('checking');
  const [privacyShield, setPrivacyShield] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [lockoutSec, setLockoutSec] = useState(0);
  const [verifying, setVerifying] = useState(false);

  const prevAppStateRef = useRef<AppStateStatus>(
    (AppState.currentState as AppStateStatus | null | undefined) ?? 'active'
  );
  const backgroundAtRef = useRef<number | null>(null);
  const pinEnabledRef = useRef(false);

  const syncColdState = useCallback(async () => {
    try {
      const cfg = await loadPinConfig();
      const enabled = Boolean(cfg?.enabled);
      pinEnabledRef.current = enabled;
      if (enabled) {
        setLockoutSec(getLockoutRemainingSeconds(cfg));
        setPhase('locked');
      } else {
        setPhase('unlocked');
      }
    } catch {
      // Fail closed only if we previously knew PIN was enabled; otherwise unlock if native storage not yet rebuilt
      setPhase(pinEnabledRef.current ? 'locked' : 'unlocked');
    }
  }, []);

  useEffect(() => {
    void syncColdState();
  }, [syncColdState]);

  useEffect(() => {
    onLockStateChange?.(phase !== 'unlocked');
  }, [phase, onLockStateChange]);

  // Countdown tick for lockout cooldown
  useEffect(() => {
    if (lockoutSec <= 0) return;
    const id = setInterval(() => {
      setLockoutSec((prev) => {
        if (prev <= 1) {
          setErrorText(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [lockoutSec]);

  // AppState listener: privacy curtain + background->active relock
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      const prevState = prevAppStateRef.current;
      prevAppStateRef.current = nextState;

      if (nextState !== 'active') {
        if (pinEnabledRef.current) {
          setPrivacyShield(true);
        }
        if (nextState === 'background' && backgroundAtRef.current === null) {
          backgroundAtRef.current = Date.now();
        }
        return;
      }

      // Returned to active
      setPrivacyShield(false);
      const bgDuration =
        backgroundAtRef.current !== null ? Date.now() - backgroundAtRef.current : 0;
      backgroundAtRef.current = null;

      void loadPinConfig()
        .then((cfg) => {
          const enabled = Boolean(cfg?.enabled);
          pinEnabledRef.current = enabled;
          if (!enabled) {
            setPhase('unlocked');
            return;
          }
          setLockoutSec(getLockoutRemainingSeconds(cfg));
          if (prevState === 'background' && !isLockSuppressed(bgDuration)) {
            setPinInput('');
            setErrorText(null);
            setPhase('locked');
          }
        })
        .catch(() => {
          if (pinEnabledRef.current && prevState === 'background') {
            setPhase('locked');
          }
        });
    });
    return () => sub.remove();
  }, []);

  // Block Android hardware Back button while locked
  useEffect(() => {
    if (phase === 'unlocked') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [phase]);

  const handleDigit = async (digit: string) => {
    if (verifying || lockoutSec > 0 || pinInput.length >= PIN_LENGTH) return;
    const next = pinInput + digit;
    setPinInput(next);
    setErrorText(null);

    if (next.length === PIN_LENGTH) {
      setVerifying(true);
      try {
        const res = await verifyPin(next);
        if (res.ok) {
          feedback.confirm();
          setPinInput('');
          setErrorText(null);
          setPhase('unlocked');
        } else {
          feedback.error();
          setPinInput('');
          if (res.lockoutRemainingSec > 0) {
            setLockoutSec(res.lockoutRemainingSec);
            setErrorText(
              t('pin.lockedOutError', { seconds: res.lockoutRemainingSec })
            );
          } else {
            setErrorText(
              t('pin.wrongPinError', { remaining: res.remainingAttempts })
            );
          }
        }
      } finally {
        setVerifying(false);
      }
    }
  };

  if (phase === 'checking') {
    return <View style={styles.curtain} />;
  }

  if (phase === 'locked') {
    return (
      <NumericPinKeypad
        title={t('pin.unlockTitle')}
        subtitle={t('pin.unlockSubtitle')}
        value={pinInput}
        errorText={
          lockoutSec > 0
            ? t('pin.lockedOutError', { seconds: lockoutSec })
            : errorText
        }
        lockoutSec={lockoutSec}
        disabled={verifying}
        onDigit={(d) => void handleDigit(d)}
        onBackspace={() => setPinInput((prev) => prev.slice(0, -1))}
        footerHint={t('pin.forgotHint')}
      />
    );
  }

  return (
    <View style={{ flex: 1 }}>
      {children}
      {privacyShield ? <View style={styles.privacyOverlay} /> : null}
    </View>
  );
}

export type PinModalMode = 'setup' | 'change' | 'disable' | 'verify';

interface PinPadModalProps {
  visible: boolean;
  mode: PinModalMode;
  titleOverride?: string;
  subtitleOverride?: string;
  onClose: () => void;
  onSuccess: () => void;
}

/**
 * Interactive modal used from Settings or Privacy Mode to Set, Change, Disable, or Verify the 4-digit PIN.
 */
export function PinPadModal({
  visible,
  mode,
  titleOverride,
  subtitleOverride,
  onClose,
  onSuccess,
}: PinPadModalProps) {
  const { t } = useTranslation();
  const [step, setStep] = useState<'verify_current' | 'enter_new' | 'confirm_new'>(
    'enter_new'
  );
  const [firstNewPin, setFirstNewPin] = useState('');
  const [verifiedCurrentPin, setVerifiedCurrentPin] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [lockoutSec, setLockoutSec] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setStep(mode === 'setup' ? 'enter_new' : 'verify_current');
    setFirstNewPin('');
    setVerifiedCurrentPin('');
    setPinInput('');
    setErrorText(null);
    setBusy(false);
    void loadPinConfig()
      .then((cfg) => setLockoutSec(getLockoutRemainingSeconds(cfg)))
      .catch(() => setLockoutSec(0));
  }, [visible, mode]);

  useEffect(() => {
    if (lockoutSec <= 0) return;
    const id = setInterval(() => {
      setLockoutSec((prev) => {
        if (prev <= 1) {
          setErrorText(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [lockoutSec]);

  const handleDigit = async (digit: string) => {
    if (busy || lockoutSec > 0 || pinInput.length >= PIN_LENGTH) return;
    const next = pinInput + digit;
    setPinInput(next);
    setErrorText(null);

    if (next.length < PIN_LENGTH) return;
    setBusy(true);

    try {
      if (step === 'verify_current') {
        if (mode === 'disable') {
          const res = await disablePinWithVerification(next);
          if (res.ok) {
            feedback.confirm();
            onSuccess();
            onClose();
            return;
          }
          feedback.error();
          setPinInput('');
          if (res.lockoutRemainingSec > 0) {
            setLockoutSec(res.lockoutRemainingSec);
            setErrorText(t('pin.lockedOutError', { seconds: res.lockoutRemainingSec }));
          } else {
            setErrorText(t('pin.wrongPinError', { remaining: res.remainingAttempts }));
          }
          return;
        }

        const res = await verifyPin(next);
        if (!res.ok) {
          feedback.error();
          setPinInput('');
          if (res.lockoutRemainingSec > 0) {
            setLockoutSec(res.lockoutRemainingSec);
            setErrorText(t('pin.lockedOutError', { seconds: res.lockoutRemainingSec }));
          } else {
            setErrorText(t('pin.wrongPinError', { remaining: res.remainingAttempts }));
          }
          return;
        }

        if (mode === 'verify') {
          feedback.confirm();
          onSuccess();
          onClose();
          return;
        }

        // mode === 'change'
        feedback.select();
        setVerifiedCurrentPin(next);
        setPinInput('');
        setStep('enter_new');
        return;
      }

      if (step === 'enter_new') {
        feedback.select();
        setFirstNewPin(next);
        setPinInput('');
        setStep('confirm_new');
        return;
      }

      // confirm_new
      if (next !== firstNewPin) {
        feedback.error();
        setPinInput('');
        setFirstNewPin('');
        setStep('enter_new');
        setErrorText(t('pin.mismatchError'));
        return;
      }

      // Verified current PIN already checked if mode === 'change'
      if (mode === 'change' && !verifiedCurrentPin) {
        setStep('verify_current');
        setPinInput('');
        return;
      }

      await setNewPin(next);
      feedback.confirm();
      onSuccess();
      onClose();
    } catch (err) {
      feedback.error();
      setPinInput('');
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const title =
    step === 'verify_current'
      ? titleOverride ?? t('pin.verifyTitle')
      : step === 'confirm_new'
        ? t('pin.confirmTitle')
        : t('pin.setupTitle');

  const subtitle =
    step === 'verify_current'
      ? subtitleOverride ?? t('pin.verifySubtitle')
      : step === 'confirm_new'
        ? t('pin.confirmSubtitle')
        : t('pin.setupSubtitle');

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <NumericPinKeypad
        title={title}
        subtitle={subtitle}
        value={pinInput}
        errorText={
          lockoutSec > 0
            ? t('pin.lockedOutError', { seconds: lockoutSec })
            : errorText
        }
        lockoutSec={lockoutSec}
        disabled={busy}
        onDigit={(d) => void handleDigit(d)}
        onBackspace={() => setPinInput((prev) => prev.slice(0, -1))}
        onClose={onClose}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  curtain: {
    flex: 1,
    backgroundColor: PALETTE.obsidian,
  },
  privacyOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: PALETTE.obsidian,
    zIndex: 9999,
  },
  fullScreen: {
    flex: 1,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  topBar: {
    width: '100%',
    paddingHorizontal: 20,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  topBarSpacer: {
    height: 40,
  },
  closeBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBlock: {
    alignItems: 'center',
    gap: 10,
  },
  lockIconCircle: {
    width: 66,
    height: 66,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  dotsRow: {
    flexDirection: 'row',
    direction: 'ltr',
    gap: 18,
    marginTop: 14,
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  errorSlot: {
    minHeight: 22,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  keypadGrid: {
    direction: 'ltr',
    gap: 16,
  },
  keypadRow: {
    flexDirection: 'row',
    direction: 'ltr',
    gap: 22,
  },
  keyBtn: {
    width: 78,
    height: 78,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyEmpty: {
    width: 78,
    height: 78,
  },
});
