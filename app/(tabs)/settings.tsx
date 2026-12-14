import { importBackupUseCase } from '@app/useCases/exportImportBackup';
import type { IntegrityVerificationReport } from '@app/useCases/verifyIntegrity';
import type { AppLanguage, CurrencyCode } from '@domain/types';
import {
  applyLanguageAndReloadIfNeeded,
  requiresDirectionReload,
} from '@i18n/rtlManager';
import { feedback, setFeedbackPreferences } from '@infra/feedback/feedbackEngine';
import {
  isPlainLanWsUrl,
  isValidBridgeUrl,
  parsePairingJson,
} from '@infra/mcp/mcpConfigStore';
import type { McpPermissionKey } from '@infra/mcp/mcpTypes';
import { withLockSuppressed } from '@infra/security/lockSuppression';
import { isPinEnabled } from '@infra/security/pinService';
import { CategoryManagerModal } from '@ui/components/CategoryManagerModal';
import { GlowCard, ScalePressable, ScreenEntrance } from '@ui/components/MotionPrimitives';
import { PinPadModal, type PinModalMode } from '@ui/components/PinLockGate';
import { useLedger } from '@ui/state/LedgerContext';
import { useTheme } from '@ui/theme/ThemeProvider';
import { PALETTE, SHADOWS } from '@ui/theme/tokens';
import * as DocumentPicker from 'expo-document-picker';
import {
  Bot,
  ChevronDown,
  ChevronUp,
  Download,
  KeyRound,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Tags,
  Unplug,
  Upload,
  Vibrate,
  Volume2,
} from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  LayoutAnimation,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const SENSITIVE_MCP_SCOPES = new Set<McpPermissionKey>([
  'writeEntries',
  'writeTransfers',
  'manageEntities',
  'destructiveOps',
]);

const MCP_PERMISSION_ITEMS: Array<{ key: McpPermissionKey; labelKey: string }> = [
  { key: 'readOverview', labelKey: 'mcp.permReadOverview' },
  { key: 'readAnalytics', labelKey: 'mcp.permReadAnalytics' },
  { key: 'readHistory', labelKey: 'mcp.permReadHistory' },
  { key: 'writeEntries', labelKey: 'mcp.permWriteEntries' },
  { key: 'writeTransfers', labelKey: 'mcp.permWriteTransfers' },
  { key: 'manageEntities', labelKey: 'mcp.permManageEntities' },
  { key: 'destructiveOps', labelKey: 'mcp.permDestructiveOps' },
];

export default function SettingsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const {
    settings,
    defaultCurrency,
    fxRates,
    repo,
    backupService,
    notifications,
    saveSettings,
    refreshFxRates,
    runIntegrityCheck,
    mcpConfig,
    mcpStatus,
    mcpLastError,
    updateMcpConfig,
    disconnectMcp,
    syncMcpNow,
    resetAppToFresh,
  } = useLedger();

  const [encryptEnabled, setEncryptEnabled] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [importPassphrase, setImportPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [categoriesVisible, setCategoriesVisible] = useState(false);
  const [integrityReport, setIntegrityReport] =
    useState<IntegrityVerificationReport | null>(null);

  // PIN lock state
  const [pinActive, setPinActive] = useState(false);
  const [pinModalState, setPinModalState] = useState<{
    visible: boolean;
    mode: PinModalMode;
    onVerified?: () => void;
  }>({ visible: false, mode: 'setup' });

  // Collapsible feature cards (MCP & Sound & Haptics start closed to keep Settings compact)
  const [mcpExpanded, setMcpExpanded] = useState(false);
  const [mcpAdvancedOpen, setMcpAdvancedOpen] = useState(false);
  const [soundExpanded, setSoundExpanded] = useState(false);

  const animateSectionToggle = (
    setter: React.Dispatch<React.SetStateAction<boolean>>,
    next?: boolean
  ) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setter((prev) => (next !== undefined ? next : !prev));
  };

  // MCP Bridge form state
  const [bridgeUrlInput, setBridgeUrlInput] = useState(mcpConfig.bridgeUrl);
  const [deviceKeyInput, setDeviceKeyInput] = useState(mcpConfig.deviceKey);
  const [pairingJsonInput, setPairingJsonInput] = useState('');

  useEffect(() => {
    setBridgeUrlInput(mcpConfig.bridgeUrl);
    setDeviceKeyInput(mcpConfig.deviceKey);
  }, [mcpConfig.bridgeUrl, mcpConfig.deviceKey]);

  const refreshPinActive = async () => {
    try {
      setPinActive(await isPinEnabled());
    } catch {
      setPinActive(false);
    }
  };

  useEffect(() => {
    void refreshPinActive();
  }, []);

  const soundOn = settings.soundEnabled !== false;
  const hapticsOn = settings.hapticsEnabled !== false;

  const handleToggleSound = async (next: boolean) => {
    setFeedbackPreferences({ soundEnabled: next });
    if (next) feedback.confirm();
    await saveSettings({ soundEnabled: next });
    if (next) {
      setTimeout(() => animateSectionToggle(setSoundExpanded, false), 180);
    }
  };

  const handleToggleHaptics = async (next: boolean) => {
    setFeedbackPreferences({ hapticsEnabled: next });
    if (next) feedback.confirm();
    await saveSettings({ hapticsEnabled: next });
    if (next) {
      setTimeout(() => animateSectionToggle(setSoundExpanded, false), 180);
    }
  };

  const handleCurrencySelect = async (nextCurrency: CurrencyCode) => {
    if (nextCurrency === defaultCurrency) return;
    feedback.select();
    await saveSettings({ defaultCurrency: nextCurrency, currencyOnboarded: true });
  };

  const handleLanguageSelect = async (lang: AppLanguage) => {
    if (lang === settings.language) return;
    feedback.select();
    const needsReload = requiresDirectionReload(lang);
    const apply = async () => {
      await saveSettings({ language: lang });
      await applyLanguageAndReloadIfNeeded(lang);
    };

    if (needsReload) {
      Alert.alert(t('settings.rtlReloadTitle'), t('settings.rtlReloadBody'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('settings.reloadNow'), onPress: () => void apply() },
      ]);
    } else {
      await apply();
    }
  };

  const runWithOptionalPinGuard = (action: () => void) => {
    if (!pinActive) {
      action();
      return;
    }
    setPinModalState({
      visible: true,
      mode: 'verify',
      onVerified: action,
    });
  };

  const handleToggleMcpEnabled = async (nextEnabled: boolean) => {
    feedback.select();
    const url = bridgeUrlInput.trim();
    const key = deviceKeyInput.trim();
    if (nextEnabled && (!isValidBridgeUrl(url) || !key)) {
      feedback.warning();
      Alert.alert(t('common.error'), t('mcp.invalidUrlError'));
      return;
    }
    await updateMcpConfig({
      ...mcpConfig,
      enabled: nextEnabled,
      bridgeUrl: url,
      deviceKey: key,
    });
    if (nextEnabled) {
      animateSectionToggle(setMcpExpanded, false);
    }
  };

  const handleApplyPairingJson = () => {
    Keyboard.dismiss();
    const parsed = parsePairingJson(pairingJsonInput);
    if (!parsed) {
      feedback.error();
      Alert.alert(t('common.error'), t('mcp.invalidPairingError'));
      return;
    }
    runWithOptionalPinGuard(() => {
      setBridgeUrlInput(parsed.url);
      setDeviceKeyInput(parsed.deviceKey);
      setPairingJsonInput('');
      void updateMcpConfig({
        ...mcpConfig,
        enabled: true,
        bridgeUrl: parsed.url,
        deviceKey: parsed.deviceKey,
      }).then(() => {
        feedback.confirm();
        animateSectionToggle(setMcpExpanded, false);
      });
    });
  };

  const handleSaveMcpConnection = () => {
    Keyboard.dismiss();
    const url = bridgeUrlInput.trim();
    const key = deviceKeyInput.trim();
    if (!isValidBridgeUrl(url) || key.length < 8) {
      feedback.error();
      Alert.alert(t('common.error'), t('mcp.invalidUrlError'));
      return;
    }
    runWithOptionalPinGuard(() => {
      void updateMcpConfig({
        ...mcpConfig,
        enabled: true,
        bridgeUrl: url,
        deviceKey: key,
      }).then(() => {
        feedback.confirm();
        animateSectionToggle(setMcpExpanded, false);
      });
    });
  };

  const handleToggleMcpPermission = (key: McpPermissionKey, nextVal: boolean) => {
    const apply = () => {
      feedback.select();
      void updateMcpConfig({
        ...mcpConfig,
        permissions: {
          ...mcpConfig.permissions,
          [key]: nextVal,
        },
        permissionsEpoch: mcpConfig.permissionsEpoch + 1,
      });
    };

    if (nextVal && SENSITIVE_MCP_SCOPES.has(key) && pinActive) {
      runWithOptionalPinGuard(apply);
    } else {
      apply();
    }
  };

  const handleApplyMcpPreset = (mode: 'readonly' | 'full') => {
    const apply = () => {
      feedback.confirm();
      const nextPerms =
        mode === 'readonly'
          ? {
              readOverview: true,
              readAnalytics: true,
              readHistory: true,
              writeEntries: false,
              writeTransfers: false,
              manageEntities: false,
              destructiveOps: false,
            }
          : {
              readOverview: true,
              readAnalytics: true,
              readHistory: true,
              writeEntries: true,
              writeTransfers: true,
              manageEntities: true,
              destructiveOps: false,
            };
      void updateMcpConfig({
        ...mcpConfig,
        permissions: nextPerms,
        permissionsEpoch: mcpConfig.permissionsEpoch + 1,
      });
    };
    if (mode === 'full' && pinActive) {
      runWithOptionalPinGuard(apply);
    } else {
      apply();
    }
  };

  const confirmAndRunReset = () => {
    Alert.alert(
      t('settings.resetConfirmTitle'),
      t('settings.resetConfirmBody'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('settings.resetAppBtn'),
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusy(true);
              try {
                await resetAppToFresh();
                feedback.confirm();
                Alert.alert(t('app.name'), t('settings.resetSuccess'));
              } catch (err) {
                feedback.error();
                Alert.alert(
                  t('common.error'),
                  err instanceof Error ? err.message : String(err)
                );
              } finally {
                setBusy(false);
              }
            })();
          },
        },
      ]
    );
  };

  const handleResetAppPress = () => {
    feedback.warning();
    if (pinActive) {
      setPinModalState({
        visible: true,
        mode: 'verify',
        onVerified: () => {
          confirmAndRunReset();
        },
      });
      return;
    }
    Alert.alert(
      t('settings.resetPinRequiredTitle'),
      t('settings.resetPinRequiredBody'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('settings.resetSetPinFirstBtn'),
          onPress: () => {
            setPinModalState({
              visible: true,
              mode: 'setup',
              onVerified: () => {
                void refreshPinActive();
                confirmAndRunReset();
              },
            });
          },
        },
      ]
    );
  };

  const handleExportBackup = async () => {
    if (!backupService) return;
    if (encryptEnabled) {
      if (!passphrase || passphrase.length < 4) {
        feedback.error();
        Alert.alert(t('common.error'), t('settings.passphraseTooShort'));
        return;
      }
      if (passphrase !== confirmPassphrase) {
        feedback.error();
        Alert.alert(t('common.error'), t('settings.passphraseMismatch'));
        return;
      }
    }

    setBusy(true);
    try {
      await backupService.exportBackup(
        encryptEnabled ? { passphrase } : undefined
      );
      feedback.confirm();
      setPassphrase('');
      setConfirmPassphrase('');
    } catch (err) {
      feedback.error();
      Alert.alert(
        t('common.error'),
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setBusy(false);
    }
  };

  const handleImportBackup = async () => {
    if (!backupService || !repo) return;
    setBusy(true);
    try {
      const picked = await withLockSuppressed(() =>
        DocumentPicker.getDocumentAsync({
          type: '*/*',
          copyToCacheDirectory: true,
        })
      );
      if (picked.canceled || !picked.assets[0]?.uri) return;

      const staged = await backupService.inspectBackup(
        picked.assets[0].uri,
        importPassphrase ? { passphrase: importPassphrase } : undefined
      );

      const txCount = staged.manifest.tableCounts.transactions ?? 0;
      const accCount = staged.manifest.tableCounts.accounts ?? 0;

      Alert.alert(
        t('settings.importBackup'),
        t('settings.importConfirmBody', {
          date: staged.manifest.exportedAt,
          txCount,
          accCount,
        }),
        [
          {
            text: t('common.cancel'),
            style: 'cancel',
            onPress: () => void backupService.cleanupStaging(staged.stagingDirUri),
          },
          {
            text: t('common.confirm'),
            style: 'destructive',
            onPress: () => {
              void (async () => {
                try {
                  const res = await importBackupUseCase({
                    backupService,
                    repo,
                    notifications,
                    stagingDirUri: staged.stagingDirUri,
                    manifest: staged.manifest,
                    previousLanguage: settings.language,
                  });
                  feedback.confirm();
                  setImportPassphrase('');
                  if (res.directionChanged) {
                    Alert.alert(
                      t('settings.rtlReloadTitle'),
                      t('settings.rtlReloadBody'),
                      [
                        {
                          text: t('settings.reloadNow'),
                          onPress: () =>
                            void applyLanguageAndReloadIfNeeded(
                              res.importedLanguage
                            ),
                        },
                      ]
                    );
                  } else {
                    Alert.alert(t('app.name'), t('settings.backupRestored'));
                  }
                } catch (err) {
                  feedback.error();
                  Alert.alert(
                    t('common.error'),
                    err instanceof Error ? err.message : String(err)
                  );
                }
              })();
            },
          },
        ]
      );
    } catch (err) {
      feedback.error();
      Alert.alert(
        t('common.error'),
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshFx = async () => {
    Keyboard.dismiss();
    setBusy(true);
    try {
      const ok = await refreshFxRates(true);
      if (ok) feedback.confirm();
      else feedback.warning();
      Alert.alert(
        t('app.name'),
        ok ? t('settings.fxUpdated') : t('settings.fxCachedFallback')
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyIntegrity = async () => {
    setBusy(true);
    try {
      const report = await runIntegrityCheck();
      if (report.sqliteOk) feedback.confirm();
      else feedback.warning();
      setIntegrityReport(report);
    } finally {
      setBusy(false);
    }
  };

  const mcpStatusLabel =
    mcpStatus === 'connected'
      ? t('mcp.statusConnected')
      : mcpStatus === 'connecting'
        ? t('mcp.statusConnecting')
        : mcpStatus === 'disconnected'
          ? t('mcp.statusDisconnected')
          : t('mcp.statusDisabled');

  const mcpStatusColor =
    mcpStatus === 'connected'
      ? PALETTE.neonGreen
      : mcpStatus === 'connecting'
        ? PALETTE.warningAmber
        : theme.colors.text.muted;

  return (
    <KeyboardAvoidingView
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.surface.canvas,
          paddingTop: insets.top,
        },
      ]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={0}
    >
      <ScreenEntrance>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
      >
        {/* Dedicated App Passcode (PIN) */}
        <GlowCard tone={pinActive ? 'green' : 'neutral'} style={styles.card}>
          <View style={styles.cardTitleRow}>
            <View style={styles.labelWithIcon}>
              <View
                style={[
                  styles.iconPill,
                  { backgroundColor: theme.colors.glow.greenSoft },
                ]}
              >
                <Lock size={18} color={theme.colors.accent.primary} strokeWidth={2.2} />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    color: theme.colors.text.primary,
                    fontFamily: theme.fontBold,
                    fontSize: 17,
                  }}
                >
                  {t('settings.securityTitle')}
                </Text>
                <Text style={{ color: theme.colors.text.muted, fontSize: 12 }}>
                  {t('settings.pinLockSub')}
                </Text>
              </View>
            </View>
            <View
              style={[
                styles.statusBadge,
                {
                  backgroundColor: pinActive
                    ? theme.colors.glow.greenSoft
                    : theme.colors.surface.inset,
                  borderColor: pinActive
                    ? theme.colors.border.glowGreen
                    : theme.colors.border.hairline,
                },
              ]}
            >
              <Text
                style={{
                  color: pinActive
                    ? theme.colors.accent.primary
                    : theme.colors.text.muted,
                  fontFamily: theme.fontBold,
                  fontSize: 12,
                }}
              >
                {pinActive ? t('settings.pinEnabledBadge') : t('settings.pinOffBadge')}
              </Text>
            </View>
          </View>

          {!pinActive ? (
            <ScalePressable
              testID="pin-setup-btn"
              onPress={() =>
                setPinModalState({
                  visible: true,
                  mode: 'setup',
                  onVerified: () => {
                    void refreshPinActive();
                    Alert.alert(t('app.name'), t('pin.savedSuccess'));
                  },
                })
              }
              style={[
                styles.primaryBtn,
                SHADOWS.accentGlow,
                { backgroundColor: theme.colors.accent.primary },
              ]}
            >
              <KeyRound size={18} color={theme.colors.text.onAccent} strokeWidth={2.3} />
              <Text
                style={{
                  color: theme.colors.text.onAccent,
                  fontFamily: theme.fontBold,
                  fontSize: 15,
                }}
              >
                {t('settings.pinSetBtn')}
              </Text>
            </ScalePressable>
          ) : (
            <View style={styles.pinActionRow}>
              <ScalePressable
                testID="pin-change-btn"
                onPress={() =>
                  setPinModalState({
                    visible: true,
                    mode: 'change',
                    onVerified: () => {
                      void refreshPinActive();
                      Alert.alert(t('app.name'), t('pin.savedSuccess'));
                    },
                  })
                }
                style={[
                  styles.secondaryBtn,
                  {
                    flex: 1,
                    backgroundColor: theme.colors.surface.inset,
                    borderColor: theme.colors.border.hairline,
                  },
                ]}
              >
                <Text
                  style={{
                    color: theme.colors.text.primary,
                    fontFamily: theme.fontBold,
                    fontSize: 14,
                  }}
                >
                  {t('settings.pinChangeBtn')}
                </Text>
              </ScalePressable>
              <ScalePressable
                testID="pin-disable-btn"
                onPress={() =>
                  setPinModalState({
                    visible: true,
                    mode: 'disable',
                    onVerified: () => {
                      void refreshPinActive();
                      Alert.alert(t('app.name'), t('pin.disabledSuccess'));
                    },
                  })
                }
                style={[
                  styles.secondaryBtn,
                  {
                    flex: 1,
                    backgroundColor: theme.colors.glow.dangerSoft,
                    borderColor: 'rgba(255, 107, 107, 0.30)',
                  },
                ]}
              >
                <Text
                  style={{
                    color: theme.colors.status.danger,
                    fontFamily: theme.fontBold,
                    fontSize: 14,
                  }}
                >
                  {t('settings.pinDisableBtn')}
                </Text>
              </ScalePressable>
            </View>
          )}
        </GlowCard>

        {/* AI Agent Connection (MCP) — Collapsible Accordion */}
        <GlowCard
          tone={mcpStatus === 'connected' ? 'green' : 'neutral'}
          style={styles.card}
        >
          <Pressable
            testID="mcp-accordion-header"
            onPress={() => {
              feedback.tap();
              animateSectionToggle(setMcpExpanded);
            }}
            style={styles.cardTitleRow}
          >
            <View style={styles.labelWithIcon}>
              <View
                style={[
                  styles.iconPill,
                  { backgroundColor: theme.colors.glow.blueSoft },
                ]}
              >
                <Bot size={19} color={PALETTE.skyBlue} strokeWidth={2.2} />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    color: theme.colors.text.primary,
                    fontFamily: theme.fontBold,
                    fontSize: 17,
                  }}
                >
                  {t('mcp.sectionTitle')}
                </Text>
                <Text
                  numberOfLines={mcpExpanded ? 3 : 1}
                  style={{ color: theme.colors.text.muted, fontSize: 12 }}
                >
                  {t('mcp.sectionSubtitle')}
                </Text>
              </View>
            </View>
            <View style={styles.headerTrailing}>
              <View
                style={[
                  styles.statusBadge,
                  {
                    backgroundColor:
                      mcpStatus === 'connected'
                        ? theme.colors.glow.greenSoft
                        : theme.colors.surface.inset,
                    borderColor:
                      mcpStatus === 'connected'
                        ? theme.colors.border.glowGreen
                        : theme.colors.border.hairline,
                  },
                ]}
              >
                <Text
                  style={{
                    color: mcpStatusColor,
                    fontFamily: theme.fontBold,
                    fontSize: 12,
                  }}
                >
                  {mcpStatusLabel}
                </Text>
              </View>
              {mcpExpanded ? (
                <ChevronUp size={18} color={theme.colors.text.muted} />
              ) : (
                <ChevronDown size={18} color={theme.colors.text.muted} />
              )}
            </View>
          </Pressable>

          {mcpExpanded ? (
            <View style={styles.collapsibleBody}>
              {/* 3-Step Friendly Quick Setup Guide */}
              <View
                style={[
                  styles.guideBox,
                  {
                    backgroundColor: 'rgba(96, 165, 250, 0.08)',
                    borderColor: 'rgba(96, 165, 250, 0.24)',
                  },
                ]}
              >
                <View style={styles.guideHeader}>
                  <Sparkles size={14} color={PALETTE.skyBlue} strokeWidth={2.3} />
                  <Text
                    style={{
                      color: PALETTE.skyBlue,
                      fontFamily: theme.fontBold,
                      fontSize: 13,
                    }}
                  >
                    {t('mcp.simpleGuideTitle')}
                  </Text>
                </View>
                <Text style={{ color: theme.colors.text.primary, fontSize: 12, lineHeight: 18 }}>
                  {t('mcp.step1')}
                </Text>
                <Text style={{ color: theme.colors.text.primary, fontSize: 12, lineHeight: 18 }}>
                  {t('mcp.step2')}
                </Text>
                <Text style={{ color: theme.colors.text.primary, fontSize: 12, lineHeight: 18 }}>
                  {t('mcp.step3')}
                </Text>
              </View>

              <View style={styles.switchRow}>
                <Text
                  style={{
                    color: theme.colors.text.primary,
                    fontFamily: theme.fontSemiBold,
                    fontSize: 15,
                  }}
                >
                  {t('mcp.enableToggle')}
                </Text>
                <Switch
                  testID="mcp-enable-switch"
                  value={mcpConfig.enabled}
                  onValueChange={(v) => void handleToggleMcpEnabled(v)}
                  trackColor={{
                    false: theme.colors.surface.inset,
                    true: theme.colors.surface.brandMuted,
                  }}
                  thumbColor={
                    mcpConfig.enabled
                      ? theme.colors.accent.primary
                      : theme.colors.text.muted
                  }
                />
              </View>

              <Text style={[styles.fieldLabel, { color: theme.colors.text.muted }]}>
                {t('mcp.pastePairingLabel')}
              </Text>
              <View style={styles.pairingRow}>
                <TextInput
                  testID="mcp-pairing-input"
                  value={pairingJsonInput}
                  onChangeText={setPairingJsonInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder={t('mcp.pastePairingPlaceholder')}
                  placeholderTextColor={theme.colors.text.muted}
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      backgroundColor: theme.colors.surface.inset,
                      color: theme.colors.text.primary,
                      borderColor: theme.colors.border.glowGreen,
                    },
                  ]}
                />
                <ScalePressable
                  testID="mcp-apply-pairing-btn"
                  onPress={handleApplyPairingJson}
                  style={[
                    styles.applyPillBtn,
                    SHADOWS.accentGlow,
                    { backgroundColor: theme.colors.accent.primary },
                  ]}
                >
                  <Text
                    style={{
                      color: theme.colors.text.onAccent,
                      fontFamily: theme.fontBold,
                      fontSize: 13,
                    }}
                  >
                    {t('mcp.connectAiBtn')}
                  </Text>
                </ScalePressable>
              </View>

              {mcpLastError ? (
                <Text style={{ color: theme.colors.status.danger, fontSize: 12 }}>
                  {mcpLastError}
                </Text>
              ) : null}

              {mcpConfig.lastSyncAt ? (
                <View style={styles.switchRow}>
                  <Text style={{ color: theme.colors.text.muted, fontSize: 12 }}>
                    {t('mcp.lastSyncLabel', {
                      time: mcpConfig.lastSyncAt.slice(11, 19),
                    })}
                  </Text>
                  <ScalePressable
                    onPress={() => {
                      void syncMcpNow().then((ok) => {
                        if (ok) {
                          feedback.confirm();
                          Alert.alert(t('app.name'), t('mcp.syncedSuccess'));
                        }
                      });
                    }}
                    style={[
                      styles.miniSyncBtn,
                      {
                        backgroundColor: theme.colors.surface.inset,
                        borderColor: theme.colors.border.hairline,
                      },
                    ]}
                  >
                    <RefreshCw size={13} color={theme.colors.accent.primary} />
                    <Text
                      style={{
                        color: theme.colors.accent.primary,
                        fontFamily: theme.fontSemiBold,
                        fontSize: 12,
                      }}
                    >
                      {t('mcp.syncNowBtn')}
                    </Text>
                  </ScalePressable>
                </View>
              ) : null}

              {/* Collapsible Manual / Advanced URL & Device Key */}
              <Pressable
                testID="mcp-advanced-toggle"
                onPress={() => {
                  feedback.tap();
                  animateSectionToggle(setMcpAdvancedOpen);
                }}
                style={styles.advancedToggleRow}
              >
                <Text
                  style={{
                    color: theme.colors.text.muted,
                    fontFamily: theme.fontSemiBold,
                    fontSize: 13,
                  }}
                >
                  {t('mcp.advancedManualToggle')}
                </Text>
                {mcpAdvancedOpen ? (
                  <ChevronUp size={16} color={theme.colors.text.muted} />
                ) : (
                  <ChevronDown size={16} color={theme.colors.text.muted} />
                )}
              </Pressable>

              {mcpAdvancedOpen ? (
                <View style={{ gap: 10 }}>
                  <Text style={[styles.fieldLabel, { color: theme.colors.text.muted }]}>
                    {t('mcp.bridgeUrlLabel')}
                  </Text>
                  <TextInput
                    testID="mcp-url-input"
                    value={bridgeUrlInput}
                    onChangeText={setBridgeUrlInput}
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder={t('mcp.bridgeUrlPlaceholder')}
                    placeholderTextColor={theme.colors.text.muted}
                    style={[
                      styles.input,
                      {
                        backgroundColor: theme.colors.surface.inset,
                        color: theme.colors.text.primary,
                        borderColor: theme.colors.border.hairline,
                      },
                    ]}
                  />

                  {isPlainLanWsUrl(bridgeUrlInput) ? (
                    <Text style={{ color: theme.colors.status.warning, fontSize: 12 }}>
                      {t('mcp.lanWarning')}
                    </Text>
                  ) : null}

                  <Text style={[styles.fieldLabel, { color: theme.colors.text.muted }]}>
                    {t('mcp.deviceKeyLabel')}
                  </Text>
                  <TextInput
                    testID="mcp-key-input"
                    value={deviceKeyInput}
                    onChangeText={setDeviceKeyInput}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder={t('mcp.deviceKeyPlaceholder')}
                    placeholderTextColor={theme.colors.text.muted}
                    style={[
                      styles.input,
                      {
                        backgroundColor: theme.colors.surface.inset,
                        color: theme.colors.text.primary,
                        borderColor: theme.colors.border.hairline,
                      },
                    ]}
                  />

                  <ScalePressable
                    testID="mcp-save-btn"
                    onPress={handleSaveMcpConnection}
                    style={[
                      styles.primaryBtn,
                      SHADOWS.accentGlow,
                      { backgroundColor: theme.colors.accent.primary },
                    ]}
                  >
                    <Text
                      style={{
                        color: theme.colors.text.onAccent,
                        fontFamily: theme.fontBold,
                        fontSize: 14,
                      }}
                    >
                      {t('mcp.saveConnectionBtn')}
                    </Text>
                  </ScalePressable>
                </View>
              ) : null}

              <View
                style={[
                  styles.divider,
                  { backgroundColor: theme.colors.border.hairline, marginVertical: 4 },
                ]}
              />

              <Text
                style={{
                  color: theme.colors.text.primary,
                  fontFamily: theme.fontBold,
                  fontSize: 15,
                }}
              >
                {t('mcp.permissionsTitle')}
              </Text>
              <Text style={{ color: theme.colors.text.muted, fontSize: 12 }}>
                {t('mcp.permissionsSubtitle')}
              </Text>

              {/* 1-Tap Permission Presets */}
              <View style={styles.pinActionRow}>
                <ScalePressable
                  onPress={() => handleApplyMcpPreset('readonly')}
                  style={[
                    styles.presetBtn,
                    {
                      backgroundColor: !mcpConfig.permissions.writeEntries
                        ? theme.colors.glow.greenSoft
                        : theme.colors.surface.inset,
                      borderColor: !mcpConfig.permissions.writeEntries
                        ? theme.colors.border.glowGreen
                        : theme.colors.border.hairline,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: !mcpConfig.permissions.writeEntries
                        ? theme.colors.accent.primary
                        : theme.colors.text.primary,
                      fontFamily: theme.fontBold,
                      fontSize: 13,
                    }}
                  >
                    {t('mcp.presetReadOnly')}
                  </Text>
                </ScalePressable>
                <ScalePressable
                  onPress={() => handleApplyMcpPreset('full')}
                  style={[
                    styles.presetBtn,
                    {
                      backgroundColor: mcpConfig.permissions.writeEntries
                        ? theme.colors.glow.greenSoft
                        : theme.colors.surface.inset,
                      borderColor: mcpConfig.permissions.writeEntries
                        ? theme.colors.border.glowGreen
                        : theme.colors.border.hairline,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: mcpConfig.permissions.writeEntries
                        ? theme.colors.accent.primary
                        : theme.colors.text.primary,
                      fontFamily: theme.fontBold,
                      fontSize: 13,
                    }}
                  >
                    {t('mcp.presetFullAssistant')}
                  </Text>
                </ScalePressable>
              </View>

              {MCP_PERMISSION_ITEMS.map((item) => {
                const val = mcpConfig.permissions[item.key];
                const isSensitive = SENSITIVE_MCP_SCOPES.has(item.key);
                return (
                  <View key={item.key} style={styles.permRow}>
                    <Text
                      style={{
                        flex: 1,
                        color:
                          item.key === 'destructiveOps' && val
                            ? theme.colors.status.warning
                            : theme.colors.text.primary,
                        fontFamily: isSensitive ? theme.fontSemiBold : theme.fontMedium,
                        fontSize: 14,
                      }}
                    >
                      {t(item.labelKey)}
                    </Text>
                    <Switch
                      testID={`mcp-perm-${item.key}`}
                      value={val}
                      onValueChange={(next) => handleToggleMcpPermission(item.key, next)}
                      trackColor={{
                        false: theme.colors.surface.inset,
                        true:
                          item.key === 'destructiveOps'
                            ? theme.colors.glow.amberSoft
                            : theme.colors.surface.brandMuted,
                      }}
                      thumbColor={
                        val
                          ? item.key === 'destructiveOps'
                            ? theme.colors.status.warning
                            : theme.colors.accent.primary
                          : theme.colors.text.muted
                      }
                    />
                  </View>
                );
              })}

              {mcpConfig.deviceKey ? (
                <ScalePressable
                  onPress={() => {
                    feedback.undo();
                    void disconnectMcp();
                  }}
                  style={[
                    styles.secondaryBtn,
                    {
                      backgroundColor: theme.colors.glow.dangerSoft,
                      borderColor: 'rgba(255, 107, 107, 0.30)',
                    },
                  ]}
                >
                  <Unplug size={16} color={theme.colors.status.danger} />
                  <Text
                    style={{
                      color: theme.colors.status.danger,
                      fontFamily: theme.fontBold,
                      fontSize: 14,
                    }}
                  >
                    {t('mcp.clearCredentialsBtn')}
                  </Text>
                </ScalePressable>
              ) : null}
            </View>
          ) : null}
        </GlowCard>

        {/* Sound & Tactile Feedback — Collapsible Accordion */}
        <GlowCard tone={soundOn || hapticsOn ? 'green' : 'neutral'} style={styles.card}>
          <Pressable
            testID="sound-accordion-header"
            onPress={() => {
              feedback.tap();
              animateSectionToggle(setSoundExpanded);
            }}
            style={styles.cardTitleRow}
          >
            <View style={styles.labelWithIcon}>
              <View
                style={[
                  styles.iconPill,
                  { backgroundColor: theme.colors.glow.greenSoft },
                ]}
              >
                <Volume2
                  size={18}
                  color={theme.colors.accent.primary}
                  strokeWidth={2.2}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    color: theme.colors.text.primary,
                    fontFamily: theme.fontBold,
                    fontSize: 17,
                  }}
                >
                  {t('settings.soundHapticsTitle')}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{ color: theme.colors.text.muted, fontSize: 12 }}
                >
                  {t('settings.soundHapticsSub')}
                </Text>
              </View>
            </View>
            <View style={styles.headerTrailing}>
              <View
                style={[
                  styles.statusBadge,
                  {
                    backgroundColor:
                      soundOn || hapticsOn
                        ? theme.colors.glow.greenSoft
                        : theme.colors.surface.inset,
                    borderColor:
                      soundOn || hapticsOn
                        ? theme.colors.border.glowGreen
                        : theme.colors.border.hairline,
                  },
                ]}
              >
                <Text
                  style={{
                    color:
                      soundOn || hapticsOn
                        ? theme.colors.accent.primary
                        : theme.colors.text.muted,
                    fontFamily: theme.fontBold,
                    fontSize: 12,
                  }}
                >
                  {soundOn || hapticsOn
                    ? t('settings.pinEnabledBadge')
                    : t('settings.pinOffBadge')}
                </Text>
              </View>
              {soundExpanded ? (
                <ChevronUp size={18} color={theme.colors.text.muted} />
              ) : (
                <ChevronDown size={18} color={theme.colors.text.muted} />
              )}
            </View>
          </Pressable>

          {soundExpanded ? (
            <View style={styles.collapsibleBody}>
              <View style={styles.switchRow}>
                <View style={styles.labelWithIcon}>
                  <View
                    style={[
                      styles.iconPill,
                      { backgroundColor: theme.colors.glow.greenSoft },
                    ]}
                  >
                    <Volume2
                      size={18}
                      color={theme.colors.accent.primary}
                      strokeWidth={2.2}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        color: theme.colors.text.primary,
                        fontFamily: theme.fontSemiBold,
                        fontSize: 15,
                      }}
                    >
                      {t('settings.soundEffects')}
                    </Text>
                    <Text style={{ color: theme.colors.text.muted, fontSize: 12 }}>
                      {t('settings.soundEffectsSub')}
                    </Text>
                  </View>
                </View>
                <Switch
                  testID="sound-effects-switch"
                  value={soundOn}
                  onValueChange={(v) => void handleToggleSound(v)}
                  trackColor={{
                    false: theme.colors.surface.inset,
                    true: theme.colors.surface.brandMuted,
                  }}
                  thumbColor={
                    soundOn ? theme.colors.accent.primary : theme.colors.text.muted
                  }
                />
              </View>

              <View
                style={[
                  styles.divider,
                  { backgroundColor: theme.colors.border.hairline },
                ]}
              />

              <View style={styles.switchRow}>
                <View style={styles.labelWithIcon}>
                  <View
                    style={[
                      styles.iconPill,
                      { backgroundColor: theme.colors.glow.amberSoft },
                    ]}
                  >
                    <Vibrate
                      size={18}
                      color={theme.colors.status.warning}
                      strokeWidth={2.2}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        color: theme.colors.text.primary,
                        fontFamily: theme.fontSemiBold,
                        fontSize: 15,
                      }}
                    >
                      {t('settings.hapticVibration')}
                    </Text>
                    <Text style={{ color: theme.colors.text.muted, fontSize: 12 }}>
                      {t('settings.hapticVibrationSub')}
                    </Text>
                  </View>
                </View>
                <Switch
                  testID="haptics-switch"
                  value={hapticsOn}
                  onValueChange={(v) => void handleToggleHaptics(v)}
                  trackColor={{
                    false: theme.colors.surface.inset,
                    true: theme.colors.surface.brandMuted,
                  }}
                  thumbColor={
                    hapticsOn ? theme.colors.accent.primary : theme.colors.text.muted
                  }
                />
              </View>
            </View>
          ) : null}
        </GlowCard>

        {/* Default Currency selector */}
        <GlowCard style={styles.card}>
          <View style={{ gap: 2 }}>
            <Text
              style={{
                color: theme.colors.text.primary,
                fontFamily: theme.fontBold,
                fontSize: 17,
              }}
            >
              {t('settings.defaultCurrency')}
            </Text>
            <Text style={{ color: theme.colors.text.muted, fontSize: 12 }}>
              {t('settings.defaultCurrencySub')}
            </Text>
          </View>
          <View
            style={[
              styles.langTrack,
              {
                backgroundColor: theme.colors.surface.inset,
                borderColor: theme.colors.border.hairline,
              },
            ]}
          >
            {(
              [
                { code: 'TND', label: 'TND · DT' },
                { code: 'USD', label: 'USD · $' },
                { code: 'EUR', label: 'EUR · €' },
              ] as const
            ).map((item) => {
              const active = defaultCurrency === item.code;
              return (
                <ScalePressable
                  key={item.code}
                  haptic="none"
                  testID={`currency-btn-${item.code}`}
                  onPress={() => void handleCurrencySelect(item.code)}
                  style={[
                    styles.langBtn,
                    active && {
                      backgroundColor: theme.colors.accent.primary,
                      ...SHADOWS.accentGlow,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active
                        ? theme.colors.text.onAccent
                        : theme.colors.text.muted,
                      fontFamily: active ? theme.fontBold : theme.fontMedium,
                      fontSize: 14,
                    }}
                  >
                    {item.label}
                  </Text>
                </ScalePressable>
              );
            })}
          </View>
        </GlowCard>

        {/* Language selector */}
        <GlowCard style={styles.card}>
          <Text
            style={{
              color: theme.colors.text.primary,
              fontFamily: theme.fontBold,
              fontSize: 17,
            }}
          >
            {t('settings.language')}
          </Text>
          <View
            style={[
              styles.langTrack,
              {
                backgroundColor: theme.colors.surface.inset,
                borderColor: theme.colors.border.hairline,
              },
            ]}
          >
            {(
              [
                { code: 'en', label: 'English' },
                { code: 'fr', label: 'Français' },
                { code: 'ar', label: 'العربية' },
              ] as const
            ).map((item) => {
              const active = settings.language === item.code;
              return (
                <ScalePressable
                  key={item.code}
                  haptic="none"
                  testID={`lang-btn-${item.code}`}
                  onPress={() => void handleLanguageSelect(item.code)}
                  style={[
                    styles.langBtn,
                    active && {
                      backgroundColor: theme.colors.accent.primary,
                      ...SHADOWS.accentGlow,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active
                        ? theme.colors.text.onAccent
                        : theme.colors.text.muted,
                      fontFamily: active ? theme.fontBold : theme.fontMedium,
                      fontSize: 14,
                    }}
                  >
                    {item.label}
                  </Text>
                </ScalePressable>
              );
            })}
          </View>
        </GlowCard>

        {/* Categories & FX */}
        <GlowCard style={styles.card}>
          <ScalePressable
            onPress={() => setCategoriesVisible(true)}
            style={[
              styles.secondaryBtn,
              {
                backgroundColor: theme.colors.surface.inset,
                borderColor: theme.colors.border.hairline,
              },
            ]}
          >
            <Tags size={18} color={theme.colors.accent.primary} />
            <Text
              style={{
                color: theme.colors.text.primary,
                fontFamily: theme.fontBold,
                fontSize: 15,
              }}
            >
              {t('settings.manageCategories')}
            </Text>
          </ScalePressable>

          {fxRates.length > 0 ? (
            <View style={styles.fxGrid}>
              {fxRates.map((r) => (
                <View
                  key={r.pair}
                  style={[
                    styles.fxChip,
                    {
                      backgroundColor: theme.colors.surface.inset,
                      borderColor: theme.colors.border.hairline,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: theme.colors.text.muted,
                      fontSize: 12,
                      fontFamily: theme.fontMedium,
                    }}
                  >
                    {r.pair.replace('_', ' → ')}
                  </Text>
                  <Text
                    style={{
                      color: theme.colors.accent.primary,
                      fontSize: 17,
                      fontFamily: theme.fontBold,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {(Number(r.rateMicros) / 1_000_000).toFixed(4)}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{ color: theme.colors.text.muted, fontSize: 11 }}
                  >
                    {r.provider}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          <ScalePressable
            disabled={busy}
            onPress={() => void handleRefreshFx()}
            style={[
              styles.secondaryBtn,
              {
                backgroundColor: theme.colors.surface.inset,
                borderColor: theme.colors.border.hairline,
                opacity: busy ? 0.6 : 1,
              },
            ]}
          >
            <RefreshCw size={18} color={theme.colors.accent.primary} />
            <Text
              style={{
                color: theme.colors.text.primary,
                fontFamily: theme.fontBold,
                fontSize: 15,
              }}
            >
              {t('settings.refreshFx')}
            </Text>
          </ScalePressable>
        </GlowCard>

        {/* Portable Cross-OS Backup */}
        <GlowCard style={styles.card}>
          <Text
            style={{
              color: theme.colors.text.primary,
              fontFamily: theme.fontBold,
              fontSize: 17,
            }}
          >
            {t('settings.backupSection')}
          </Text>

          <View style={styles.switchRow}>
            <Text
              style={{
                color: theme.colors.text.primary,
                fontSize: 15,
                fontFamily: theme.fontMedium,
                flex: 1,
              }}
            >
              {t('settings.encryptToggle')}
            </Text>
            <Switch
              value={encryptEnabled}
              onValueChange={(v) => {
                feedback.select();
                setEncryptEnabled(v);
              }}
              trackColor={{
                false: theme.colors.surface.inset,
                true: theme.colors.surface.brandMuted,
              }}
              thumbColor={
                encryptEnabled
                  ? theme.colors.accent.primary
                  : theme.colors.text.muted
              }
            />
          </View>

          {encryptEnabled ? (
            <>
              <TextInput
                value={passphrase}
                onChangeText={setPassphrase}
                secureTextEntry
                placeholder={t('settings.passphrasePlaceholder')}
                placeholderTextColor={theme.colors.text.muted}
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.colors.surface.inset,
                    color: theme.colors.text.primary,
                    borderColor: theme.colors.border.hairline,
                  },
                ]}
              />
              <TextInput
                value={confirmPassphrase}
                onChangeText={setConfirmPassphrase}
                secureTextEntry
                placeholder={t('settings.confirmPassphrasePlaceholder')}
                placeholderTextColor={theme.colors.text.muted}
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.colors.surface.inset,
                    color: theme.colors.text.primary,
                    borderColor: theme.colors.border.hairline,
                  },
                ]}
              />
              <Text style={{ color: theme.colors.status.warning, fontSize: 12 }}>
                {t('settings.passphraseWarning')}
              </Text>
            </>
          ) : null}

          <ScalePressable
            testID="export-backup-btn"
            disabled={busy}
            onPress={() => void handleExportBackup()}
            style={[
              styles.primaryBtn,
              SHADOWS.accentGlow,
              { backgroundColor: theme.colors.accent.primary },
            ]}
          >
            <Upload size={18} color={theme.colors.text.onAccent} strokeWidth={2.4} />
            <Text
              style={{
                color: theme.colors.text.onAccent,
                fontFamily: theme.fontBold,
                fontSize: 15,
              }}
            >
              {t('settings.exportBackup')}
            </Text>
          </ScalePressable>

          <TextInput
            value={importPassphrase}
            onChangeText={setImportPassphrase}
            secureTextEntry
            placeholder={t('settings.importPassphrasePlaceholder')}
            placeholderTextColor={theme.colors.text.muted}
            style={[
              styles.input,
              {
                backgroundColor: theme.colors.surface.inset,
                color: theme.colors.text.primary,
                borderColor: theme.colors.border.hairline,
              },
            ]}
          />

          <ScalePressable
            testID="import-backup-btn"
            disabled={busy}
            onPress={() => void handleImportBackup()}
            style={[
              styles.secondaryBtn,
              {
                backgroundColor: theme.colors.surface.inset,
                borderColor: theme.colors.border.hairline,
              },
            ]}
          >
            <Download size={18} color={theme.colors.text.primary} />
            <Text
              style={{
                color: theme.colors.text.primary,
                fontFamily: theme.fontBold,
                fontSize: 15,
              }}
            >
              {t('settings.importBackup')}
            </Text>
          </ScalePressable>
        </GlowCard>

        {/* Inline Ledger Integrity & Readiness */}
        <GlowCard style={styles.card}>
          <Text
            style={{
              color: theme.colors.text.primary,
              fontFamily: theme.fontBold,
              fontSize: 17,
            }}
          >
            {t('settings.integritySection')}
          </Text>
          <ScalePressable
            disabled={busy}
            onPress={() => void handleVerifyIntegrity()}
            style={[
              styles.secondaryBtn,
              {
                backgroundColor: theme.colors.surface.inset,
                borderColor: theme.colors.border.hairline,
              },
            ]}
          >
            <ShieldCheck size={18} color={theme.colors.accent.primary} />
            <Text
              style={{
                color: theme.colors.text.primary,
                fontFamily: theme.fontBold,
                fontSize: 15,
              }}
            >
              {t('settings.verifyIntegrity')}
            </Text>
          </ScalePressable>

          {integrityReport ? (
            <View
              style={[
                styles.reportBox,
                {
                  backgroundColor: theme.colors.surface.inset,
                  borderColor: theme.colors.border.hairline,
                },
              ]}
            >
              <Text style={{ color: theme.colors.text.primary, fontSize: 13 }}>
                {t('settings.sqliteIntegrity')}:{' '}
                <Text
                  style={{
                    color: integrityReport.sqliteOk
                      ? theme.colors.accent.primary
                      : theme.colors.status.danger,
                    fontFamily: theme.fontBold,
                  }}
                >
                  {integrityReport.sqliteOk ? t('common.ok') : t('common.failed')}
                </Text>
              </Text>
              <Text style={{ color: theme.colors.text.primary, fontSize: 13 }}>
                {t('settings.transferSumCheck')}:{' '}
                {integrityReport.transferImbalanceMillimes === 0n
                  ? t('settings.zeroDrift')
                  : t('settings.imbalanced')}
              </Text>
              <Text style={{ color: theme.colors.text.primary, fontSize: 13 }}>
                {t('settings.receiptsStatus', {
                  missing: integrityReport.missingReceipts.length,
                  orphaned: integrityReport.orphanedReceipts.length,
                })}
              </Text>
              <Text style={{ color: theme.colors.text.muted, fontSize: 12 }}>
                {t('settings.pendingAlertsStatus', {
                  pending: integrityReport.pendingNotifications,
                  exact: integrityReport.exactAlarmsEnabled
                    ? t('common.yes')
                    : t('common.inexact'),
                })}
              </Text>
              <Text style={{ color: theme.colors.text.muted, fontSize: 12 }}>
                {t('settings.ocrVoiceStatus', {
                  ocr: integrityReport.ocrReady ? t('common.yes') : t('common.no'),
                  ar: integrityReport.ocrArabicSupported
                    ? t('common.yes')
                    : t('common.no'),
                  voice:
                    integrityReport.voiceSupported &&
                    integrityReport.voiceLocaleInstalled
                      ? t('common.ready')
                      : t('common.unavailable'),
                })}
              </Text>
            </View>
          ) : null}
        </GlowCard>

        {/* PIN-Protected Reset App (Start Fresh) */}
        <GlowCard
          style={[
            styles.card,
            { borderColor: 'rgba(255, 107, 107, 0.32)' },
          ]}
        >
          <View style={styles.labelWithIcon}>
            <View
              style={[
                styles.iconPill,
                { backgroundColor: theme.colors.glow.dangerSoft },
              ]}
            >
              <RotateCcw size={18} color={theme.colors.status.danger} strokeWidth={2.2} />
            </View>
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  color: theme.colors.text.primary,
                  fontFamily: theme.fontBold,
                  fontSize: 17,
                }}
              >
                {t('settings.resetSectionTitle')}
              </Text>
              <Text style={{ color: theme.colors.text.muted, fontSize: 12 }}>
                {t('settings.resetSectionSub')}
              </Text>
            </View>
          </View>
          <ScalePressable
            testID="reset-app-btn"
            disabled={busy}
            onPress={handleResetAppPress}
            style={[
              styles.secondaryBtn,
              {
                backgroundColor: theme.colors.glow.dangerSoft,
                borderColor: 'rgba(255, 107, 107, 0.36)',
                opacity: busy ? 0.6 : 1,
              },
            ]}
          >
            <RotateCcw size={17} color={theme.colors.status.danger} strokeWidth={2.3} />
            <Text
              style={{
                color: theme.colors.status.danger,
                fontFamily: theme.fontBold,
                fontSize: 15,
              }}
            >
              {t('settings.resetAppBtn')}
            </Text>
          </ScalePressable>
        </GlowCard>

        <CategoryManagerModal
          visible={categoriesVisible}
          onClose={() => setCategoriesVisible(false)}
        />

        <PinPadModal
          visible={pinModalState.visible}
          mode={pinModalState.mode}
          onClose={() =>
            setPinModalState((prev) => ({ ...prev, visible: false }))
          }
          onSuccess={() => {
            pinModalState.onVerified?.();
          }}
        />
      </ScrollView>
      </ScreenEntrance>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 16, paddingBottom: 48 },
  card: { padding: 18, gap: 12 },
  cardTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  headerTrailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  collapsibleBody: {
    gap: 12,
    paddingTop: 6,
  },
  guideBox: {
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
    gap: 5,
  },
  guideHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  miniSyncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  advancedToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  presetBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  permRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 2,
  },
  labelWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  iconPill: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '500',
  },
  pairingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  applyPillBtn: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinActionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  langTrack: {
    flexDirection: 'row',
    borderRadius: 999,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  langBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fxGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  fxChip: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 3,
  },
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 15,
    minHeight: 48,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 16,
    minHeight: 52,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 16,
    borderWidth: 1,
    minHeight: 50,
  },
  reportBox: {
    gap: 5,
    marginTop: 4,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
});
