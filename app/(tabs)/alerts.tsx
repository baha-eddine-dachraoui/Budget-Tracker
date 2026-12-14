import { isBillPaidInCurrentCycle } from '@domain/alerts/alertPlanner';
import {
  convertFromTndMillimes,
  convertToTndMillimes,
  formatMinorToInputString,
  getRateMicrosForCurrency,
  parseDecimalToMinor,
} from '@domain/money';
import type { RecurringBill } from '@domain/types';
import { feedback } from '@infra/feedback/feedbackEngine';
import {
  NUMERIC_ACCESSORY_ID,
  NumericKeyboardDoneBar,
} from '@ui/components/KeyboardSheet';
import { MarkBillPaidSheet } from '@ui/components/MarkBillPaidSheet';
import { MoneyText } from '@ui/components/MoneyText';
import {
  CategoryBadge,
  GlowCard,
  ScalePressable,
  ScreenEntrance,
} from '@ui/components/MotionPrimitives';
import { RedactedTextBar, StealthTxBadge } from '@ui/components/PrivacyMask';
import { RecurringBillFormModal } from '@ui/components/RecurringBillFormModal';
import { useLedger } from '@ui/state/LedgerContext';
import { useTheme } from '@ui/theme/ThemeProvider';
import { SHADOWS } from '@ui/theme/tokens';
import { useLocalSearchParams } from 'expo-router';
import { Bell, CheckCircle2, ChevronDown, ChevronUp, Moon, Plus, Trash2 } from 'lucide-react-native';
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

export default function AlertsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ payBillId?: string }>();
  const {
    accounts,
    recurringBills,
    fxRates,
    settings,
    defaultCurrency,
    privacyHidden,
    notifications,
    saveSettings,
    updateAccount,
    removeRecurringBill,
  } = useLedger();

  const mainAcc = accounts.find((a) => a.kind === 'main');
  const rateMicros = getRateMicrosForCurrency(defaultCurrency, fxRates);

  const [dailyEnabled, setDailyEnabled] = useState(settings.dailyReminderEnabled);
  const [dailyTime, setDailyTime] = useState(settings.dailyReminderTime);
  const [quietEnabled, setQuietEnabled] = useState(settings.quietHoursEnabled);
  const [quietStart, setQuietStart] = useState(settings.quietStart);
  const [quietEnd, setQuietEnd] = useState(settings.quietEnd);
  const [mainFloorStr, setMainFloorStr] = useState(
    mainAcc?.lowBalanceFloorMillimes !== null &&
      mainAcc?.lowBalanceFloorMillimes !== undefined
      ? formatMinorToInputString(
          convertFromTndMillimes(
            mainAcc.lowBalanceFloorMillimes,
            defaultCurrency,
            rateMicros
          ),
          defaultCurrency
        )
      : ''
  );

  const [notifExpanded, setNotifExpanded] = useState(false);
  const [billModalVisible, setBillModalVisible] = useState(false);
  const [payingBill, setPayingBill] = useState<RecurringBill | null>(null);

  const toggleNotificationsCard = (next?: boolean) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setNotifExpanded((prev) => (next !== undefined ? next : !prev));
  };

  useEffect(() => {
    setDailyEnabled(settings.dailyReminderEnabled);
    setDailyTime(settings.dailyReminderTime);
    setQuietEnabled(settings.quietHoursEnabled);
    setQuietStart(settings.quietStart);
    setQuietEnd(settings.quietEnd);
  }, [settings]);

  useEffect(() => {
    setMainFloorStr(
      mainAcc?.lowBalanceFloorMillimes !== null &&
        mainAcc?.lowBalanceFloorMillimes !== undefined
        ? formatMinorToInputString(
            convertFromTndMillimes(
              mainAcc.lowBalanceFloorMillimes,
              defaultCurrency,
              rateMicros
            ),
            defaultCurrency
          )
        : ''
    );
  }, [mainAcc?.lowBalanceFloorMillimes, defaultCurrency, rateMicros]);

  useEffect(() => {
    if (params.payBillId) {
      const target = recurringBills.find((b) => b.id === params.payBillId);
      if (target) setPayingBill(target);
    }
  }, [params.payBillId, recurringBills]);

  const handleSaveAlertSettings = async () => {
    Keyboard.dismiss();
    const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
    const cleanDaily = dailyTime.trim() || '21:00';
    const cleanStart = quietStart.trim() || '23:00';
    const cleanEnd = quietEnd.trim() || '07:00';
    if (!hhmm.test(cleanDaily) || !hhmm.test(cleanStart) || !hhmm.test(cleanEnd)) {
      feedback.error();
      Alert.alert(t('common.error'), t('alerts.billTimeError'));
      return;
    }

    try {
      if (dailyEnabled) {
        await notifications.requestPermissions?.();
      }
      await saveSettings({
        dailyReminderEnabled: dailyEnabled,
        dailyReminderTime: cleanDaily,
        quietHoursEnabled: quietEnabled,
        quietStart: cleanStart,
        quietEnd: cleanEnd,
      });
      if (mainAcc) {
        const floor = mainFloorStr.trim()
          ? convertToTndMillimes(
              parseDecimalToMinor(mainFloorStr.trim(), defaultCurrency),
              defaultCurrency,
              rateMicros
            )
          : null;
        await updateAccount(mainAcc.id, { lowBalanceFloorMillimes: floor });
      }
      feedback.confirm();
      toggleNotificationsCard(false);
      Alert.alert(t('app.name'), t('common.save'));
    } catch (err) {
      feedback.error();
      Alert.alert(
        t('common.error'),
        err instanceof Error ? err.message : String(err)
      );
    }
  };

  const accessoryProps =
    Platform.OS === 'ios' ? { inputAccessoryViewID: NUMERIC_ACCESSORY_ID } : {};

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
        {/* Collapsible Notification & Reminder Settings */}
        <GlowCard tone={dailyEnabled || quietEnabled ? 'green' : 'neutral'} style={styles.card}>
          <Pressable
            testID="notifications-accordion-header"
            onPress={() => {
              feedback.tap();
              toggleNotificationsCard();
            }}
            style={styles.accordionHeaderRow}
          >
            <View style={[styles.labelWithIcon, { flex: 1 }]}>
              <View
                style={[
                  styles.iconPill,
                  { backgroundColor: theme.colors.glow.greenSoft },
                ]}
              >
                <Bell size={18} color={theme.colors.accent.primary} strokeWidth={2.2} />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    color: theme.colors.text.primary,
                    fontFamily: theme.fontBold,
                    fontSize: 17,
                  }}
                >
                  {t('alerts.notificationsSectionTitle')}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{ color: theme.colors.text.muted, fontSize: 12 }}
                >
                  {dailyEnabled
                    ? `${dailyTime} · ${t('alerts.notificationsSectionSub')}`
                    : t('alerts.notificationsSectionSub')}
                </Text>
              </View>
            </View>
            <View style={styles.headerTrailing}>
              <View
                style={[
                  styles.statusBadge,
                  {
                    backgroundColor:
                      dailyEnabled || quietEnabled
                        ? theme.colors.glow.greenSoft
                        : theme.colors.surface.inset,
                    borderColor:
                      dailyEnabled || quietEnabled
                        ? theme.colors.border.glowGreen
                        : theme.colors.border.hairline,
                  },
                ]}
              >
                <Text
                  style={{
                    color:
                      dailyEnabled || quietEnabled
                        ? theme.colors.accent.primary
                        : theme.colors.text.muted,
                    fontFamily: theme.fontBold,
                    fontSize: 12,
                  }}
                >
                  {dailyEnabled || quietEnabled
                    ? t('settings.pinEnabledBadge')
                    : t('settings.pinOffBadge')}
                </Text>
              </View>
              {notifExpanded ? (
                <ChevronUp size={18} color={theme.colors.text.muted} />
              ) : (
                <ChevronDown size={18} color={theme.colors.text.muted} />
              )}
            </View>
          </Pressable>

          {notifExpanded ? (
            <View style={styles.collapsibleBody}>
              <View style={styles.switchRow}>
                <View style={styles.labelWithIcon}>
                  <View
                    style={[
                      styles.iconPill,
                      { backgroundColor: theme.colors.glow.greenSoft },
                    ]}
                  >
                    <Bell size={18} color={theme.colors.accent.primary} strokeWidth={2.2} />
                  </View>
                  <Text
                    style={{
                      color: theme.colors.text.primary,
                      fontFamily: theme.fontBold,
                      fontSize: 16,
                    }}
                  >
                    {t('alerts.dailyReminder')}
                  </Text>
                </View>
                <Switch
                  value={dailyEnabled}
                  onValueChange={(v) => {
                    feedback.select();
                    setDailyEnabled(v);
                  }}
                  trackColor={{
                    false: theme.colors.surface.inset,
                    true: theme.colors.surface.brandMuted,
                  }}
                  thumbColor={
                    dailyEnabled ? theme.colors.accent.primary : theme.colors.text.muted
                  }
                />
              </View>

              <Text style={[styles.fieldLabel, { color: theme.colors.text.muted }]}>
                {t('alerts.reminderTime')}
              </Text>
              <TextInput
                value={dailyTime}
                onChangeText={setDailyTime}
                placeholder="21:00"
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
                      { backgroundColor: theme.colors.glow.violetSoft },
                    ]}
                  >
                    <Moon size={18} color="#A78BFA" strokeWidth={2.2} />
                  </View>
                  <Text
                    style={{
                      color: theme.colors.text.primary,
                      fontFamily: theme.fontBold,
                      fontSize: 16,
                    }}
                  >
                    {t('alerts.quietHours')}
                  </Text>
                </View>
                <Switch
                  value={quietEnabled}
                  onValueChange={(v) => {
                    feedback.select();
                    setQuietEnabled(v);
                  }}
                  trackColor={{
                    false: theme.colors.surface.inset,
                    true: theme.colors.surface.brandMuted,
                  }}
                  thumbColor={
                    quietEnabled ? theme.colors.accent.primary : theme.colors.text.muted
                  }
                />
              </View>

              <View style={styles.timePair}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fieldLabel, { color: theme.colors.text.muted }]}>
                    {t('alerts.quietStart')}
                  </Text>
                  <TextInput
                    value={quietStart}
                    onChangeText={setQuietStart}
                    placeholder="23:00"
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
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fieldLabel, { color: theme.colors.text.muted }]}>
                    {t('alerts.quietEnd')}
                  </Text>
                  <TextInput
                    value={quietEnd}
                    onChangeText={setQuietEnd}
                    placeholder="07:00"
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
                </View>
              </View>

              <Text style={[styles.fieldLabel, { color: theme.colors.text.muted }]}>
                {t('alerts.mainFloor', { currency: defaultCurrency })}
              </Text>
              <TextInput
                value={mainFloorStr}
                onChangeText={setMainFloorStr}
                keyboardType="decimal-pad"
                placeholder={defaultCurrency === 'TND' ? '200.000' : '100.00'}
                placeholderTextColor={theme.colors.text.muted}
                {...accessoryProps}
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
                haptic="none"
                onPress={() => void handleSaveAlertSettings()}
                style={[
                  styles.saveBtn,
                  SHADOWS.accentGlow,
                  { backgroundColor: theme.colors.accent.primary },
                ]}
              >
                <Text
                  style={{
                    color: theme.colors.text.onAccent,
                    fontFamily: theme.fontBold,
                    fontSize: 16,
                  }}
                >
                  {t('alerts.saveSettings')}
                </Text>
              </ScalePressable>
            </View>
          ) : null}
        </GlowCard>

        {/* Recurring Bills */}
        <View style={styles.sectionHeader}>
          <Text
            style={{
              color: theme.colors.text.primary,
              fontFamily: theme.fontBold,
              fontSize: 19,
              letterSpacing: -0.2,
            }}
          >
            {t('alerts.recurringBills')} ({recurringBills.length}/40)
          </Text>
          <ScalePressable
            onPress={() => setBillModalVisible(true)}
            style={[
              styles.addPill,
              SHADOWS.accentGlow,
              { backgroundColor: theme.colors.accent.primary },
            ]}
          >
            <Plus size={16} color={theme.colors.text.onAccent} strokeWidth={2.6} />
            <Text
              style={{
                color: theme.colors.text.onAccent,
                fontFamily: theme.fontBold,
                fontSize: 13,
              }}
            >
              {t('alerts.addBill')}
            </Text>
          </ScalePressable>
        </View>

        {recurringBills.length === 0 ? (
          <GlowCard style={styles.emptyCard}>
            <Text
              style={{
                color: theme.colors.text.muted,
                fontSize: 14,
                textAlign: 'center',
              }}
            >
              {t('alerts.emptyBills')}
            </Text>
          </GlowCard>
        ) : null}

        {recurringBills.map((bill) => {
          const paidNow = isBillPaidInCurrentCycle(bill, new Date());
          return (
            <GlowCard
              key={bill.id}
              tone={paidNow ? 'green' : 'neutral'}
              style={styles.billCard}
            >
              {privacyHidden ? (
                <StealthTxBadge size={46} />
              ) : (
                <CategoryBadge categorySlug="bills" entryType="expense" size={46} />
              )}
              <View style={{ flex: 1, gap: 5 }}>
                {privacyHidden ? (
                  <RedactedTextBar
                    seed={`bill-${bill.id}`}
                    height={14}
                    minPct={48}
                    maxPct={78}
                  />
                ) : (
                  <Text
                    numberOfLines={1}
                    style={{
                      color: theme.colors.text.primary,
                      fontFamily: theme.fontBold,
                      fontSize: 16,
                    }}
                  >
                    {bill.title}
                  </Text>
                )}
                <MoneyText
                  minor={bill.amountMinor}
                  currency={bill.currency}
                  locale={settings.language}
                  style={{ fontSize: 16, fontFamily: theme.fontBold }}
                />
                <Text style={{ color: theme.colors.text.muted, fontSize: 13 }}>
                  {bill.cadence === 'weekly'
                    ? t('alerts.cadenceWeekly')
                    : bill.cadence === 'monthly'
                      ? t('alerts.cadenceMonthly')
                      : t('alerts.cadenceYearly')}{' '}
                  · {bill.reminderTimeLocal}
                </Text>
              </View>

              <View style={styles.billActions}>
                {paidNow ? (
                  <View
                    style={[
                      styles.paidBadge,
                      { backgroundColor: theme.colors.glow.greenSoft },
                    ]}
                  >
                    <CheckCircle2 size={15} color={theme.colors.accent.primary} />
                    <Text
                      style={{
                        color: theme.colors.accent.primary,
                        fontSize: 12,
                        fontFamily: theme.fontBold,
                      }}
                    >
                      {t('alerts.alreadyPaidCycle')}
                    </Text>
                  </View>
                ) : (
                  <ScalePressable
                    onPress={() => setPayingBill(bill)}
                    style={[
                      styles.markPaidBtn,
                      {
                        backgroundColor: theme.colors.glow.greenSoft,
                        borderColor: theme.colors.border.glowGreen,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: theme.colors.accent.primary,
                        fontFamily: theme.fontBold,
                        fontSize: 13,
                      }}
                    >
                      {t('alerts.markPaid')}
                    </Text>
                  </ScalePressable>
                )}
                <ScalePressable
                  haptic="none"
                  onPress={() => {
                    feedback.undo();
                    void removeRecurringBill(bill.id);
                  }}
                  style={[
                    styles.deleteIconBtn,
                    { backgroundColor: theme.colors.glow.dangerSoft },
                  ]}
                  hitSlop={6}
                >
                  <Trash2 size={16} color={theme.colors.status.danger} />
                </ScalePressable>
              </View>
            </GlowCard>
          );
        })}

        <RecurringBillFormModal
          visible={billModalVisible}
          onClose={() => setBillModalVisible(false)}
        />

        <MarkBillPaidSheet
          visible={payingBill !== null}
          bill={payingBill}
          onClose={() => setPayingBill(null)}
        />
      </ScrollView>
      </ScreenEntrance>
      <NumericKeyboardDoneBar />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 16, paddingBottom: 48 },
  card: { padding: 18, gap: 12 },
  accordionHeaderRow: {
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
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  collapsibleBody: {
    gap: 12,
    paddingTop: 6,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  labelWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconPill: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 4,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '500',
  },
  timePair: { flexDirection: 'row', gap: 12 },
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 16,
    minHeight: 48,
    marginTop: 4,
  },
  saveBtn: {
    borderRadius: 16,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
  },
  addPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 15,
    minHeight: 40,
    borderRadius: 999,
  },
  emptyCard: {
    padding: 20,
    alignItems: 'center',
  },
  billCard: {
    padding: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  billActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  markPaidBtn: {
    paddingHorizontal: 14,
    minHeight: 40,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paidBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  deleteIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
