import { parseDecimalToMinor } from '@domain/money';
import type { BillCadence, CurrencyCode, RecurringBill } from '@domain/types';
import { feedback } from '@infra/feedback/feedbackEngine';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLedger } from '../state/LedgerContext';
import { useTheme } from '../theme/ThemeProvider';
import { SHADOWS } from '../theme/tokens';
import { BottomSheetModal, NUMERIC_ACCESSORY_ID } from './KeyboardSheet';
import { LtrToken } from './LtrToken';
import { ScalePressable } from './MotionPrimitives';

interface RecurringBillFormModalProps {
  visible: boolean;
  onClose: () => void;
}

export function RecurringBillFormModal({
  visible,
  onClose,
}: RecurringBillFormModalProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { accounts, defaultCurrency, generateId, saveRecurringBill } = useLedger();

  const activeAccounts = accounts.filter((a) => a.archivedAt === null);

  const [title, setTitle] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>(defaultCurrency);
  const [cadence, setCadence] = useState<BillCadence>('monthly');
  const [dayStr, setDayStr] = useState('1');
  const [monthStr, setMonthStr] = useState('1');
  const [timeStr, setTimeStr] = useState('10:00');
  const [accountId, setAccountId] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setTitle('');
    setAmountStr('');
    setCurrency(defaultCurrency);
    setCadence('monthly');
    setDayStr('1');
    setMonthStr('1');
    setTimeStr('10:00');
    setAccountId(activeAccounts[0]?.id ?? 'acc-main');
  }, [visible, defaultCurrency]);

  const handleSave = async () => {
    Keyboard.dismiss();
    setSaving(true);
    try {
      if (!title.trim()) throw new Error(t('alerts.billTitleRequired'));
      const amountMinor = parseDecimalToMinor(amountStr, currency);
      const dayNum = Math.max(1, Math.min(31, Number(dayStr) || 1));
      const monthNum = Math.max(1, Math.min(12, Number(monthStr) || 1));
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(timeStr.trim())) {
        throw new Error(t('alerts.billTimeError'));
      }
      const nowIso = new Date().toISOString();

      const bill: RecurringBill = {
        id: generateId(),
        title: title.trim(),
        accountId: accountId || activeAccounts[0]?.id || 'acc-main',
        categoryId: 'cat-bills',
        amountMinor,
        currency,
        cadence,
        weekday: cadence === 'weekly' ? Math.max(1, Math.min(7, dayNum)) : null,
        dayOfMonth: cadence !== 'weekly' ? dayNum : null,
        monthOfYear: cadence === 'yearly' ? monthNum : null,
        reminderTimeLocal: timeStr.trim(),
        enabled: true,
        lastPaidAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await saveRecurringBill(bill);
      feedback.confirm();
      onClose();
    } catch (err) {
      feedback.error();
      Alert.alert(
        t('common.error'),
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSaving(false);
    }
  };

  const accessoryProps =
    Platform.OS === 'ios' ? { inputAccessoryViewID: NUMERIC_ACCESSORY_ID } : {};

  return (
    <BottomSheetModal
      visible={visible}
      title={t('alerts.addBill')}
      onClose={onClose}
    >
      <Text style={[styles.label, { color: theme.colors.text.muted }]}>
        {t('alerts.billTitleLabel')}
      </Text>
      <TextInput
        testID="bill-title-input"
        value={title}
        onChangeText={setTitle}
        placeholder="Internet / Topnet"
        placeholderTextColor={theme.colors.text.muted}
        returnKeyType="next"
        style={[
          styles.input,
          {
            backgroundColor: theme.colors.surface.canvas,
            color: theme.colors.text.primary,
            borderColor: theme.colors.border.interactive,
          },
        ]}
      />

      <Text style={[styles.label, { color: theme.colors.text.muted }]}>
        {t('ocr.amount')} ({currency})
      </Text>
      <TextInput
        testID="bill-amount-input"
        value={amountStr}
        onChangeText={setAmountStr}
        keyboardType="decimal-pad"
        placeholder={currency === 'TND' ? '75.000' : '25.00'}
        placeholderTextColor={theme.colors.text.muted}
        {...accessoryProps}
        style={[
          styles.input,
          {
            backgroundColor: theme.colors.surface.canvas,
            color: theme.colors.text.primary,
            borderColor: theme.colors.border.interactive,
          },
        ]}
      />

      <View style={styles.row}>
        {(['TND', 'USD', 'EUR'] as const).map((c) => (
          <Pressable
            key={c}
            onPress={() => setCurrency(c)}
            style={[
              styles.chip,
              {
                backgroundColor:
                  currency === c
                    ? theme.colors.accent.primary
                    : theme.colors.surface.canvas,
              },
            ]}
          >
            <Text
              style={{
                color:
                  currency === c
                    ? theme.colors.text.onAccent
                    : theme.colors.text.primary,
                fontFamily: theme.fontSemiBold,
              }}
            >
              {c}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.row}>
        {(['weekly', 'monthly', 'yearly'] as const).map((cad) => (
          <Pressable
            key={cad}
            onPress={() => setCadence(cad)}
            style={[
              styles.chip,
              {
                backgroundColor:
                  cadence === cad
                    ? theme.colors.surface.brandMuted
                    : theme.colors.surface.canvas,
              },
            ]}
          >
            <Text
              style={{
                color: theme.colors.text.primary,
                fontFamily: theme.fontMedium,
              }}
            >
              {cad === 'weekly'
                ? t('alerts.cadenceWeekly')
                : cad === 'monthly'
                  ? t('alerts.cadenceMonthly')
                  : t('alerts.cadenceYearly')}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.label, { color: theme.colors.text.muted }]}>
            {cadence === 'weekly'
              ? t('alerts.weekdayLabel')
              : t('alerts.dayOfMonthLabel')}
          </Text>
          <TextInput
            value={dayStr}
            onChangeText={setDayStr}
            keyboardType="number-pad"
            placeholder={cadence === 'weekly' ? '1' : '15'}
            placeholderTextColor={theme.colors.text.muted}
            {...accessoryProps}
            style={[
              styles.input,
              {
                backgroundColor: theme.colors.surface.canvas,
                color: theme.colors.text.primary,
                borderColor: theme.colors.border.interactive,
              },
            ]}
          />
        </View>
        {cadence === 'yearly' ? (
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { color: theme.colors.text.muted }]}>
              {t('alerts.monthLabel')}
            </Text>
            <TextInput
              value={monthStr}
              onChangeText={setMonthStr}
              keyboardType="number-pad"
              placeholder="1"
              placeholderTextColor={theme.colors.text.muted}
              {...accessoryProps}
              style={[
                styles.input,
                {
                  backgroundColor: theme.colors.surface.canvas,
                  color: theme.colors.text.primary,
                  borderColor: theme.colors.border.interactive,
                },
              ]}
            />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <Text style={[styles.label, { color: theme.colors.text.muted }]}>
            {t('alerts.timeLabel')}
          </Text>
          <TextInput
            value={timeStr}
            onChangeText={setTimeStr}
            placeholder="10:00"
            placeholderTextColor={theme.colors.text.muted}
            returnKeyType="done"
            style={[
              styles.input,
              {
                backgroundColor: theme.colors.surface.canvas,
                color: theme.colors.text.primary,
                borderColor: theme.colors.border.interactive,
              },
            ]}
          />
        </View>
      </View>

      <Text style={[styles.label, { color: theme.colors.text.muted }]}>
        {t('ocr.account')}
      </Text>
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {activeAccounts.map((acc) => (
          <Pressable
            key={acc.id}
            onPress={() => setAccountId(acc.id)}
            style={[
              styles.chip,
              {
                backgroundColor:
                  accountId === acc.id
                    ? theme.colors.surface.brandMuted
                    : theme.colors.surface.canvas,
              },
            ]}
          >
            {acc.kind === 'main' ? (
              <Text style={{ color: theme.colors.text.primary }}>
                {t('home.mainBalance')}
              </Text>
            ) : (
              <LtrToken style={{ color: theme.colors.text.primary }}>
                @{acc.slug}
              </LtrToken>
            )}
          </Pressable>
        ))}
      </ScrollView>

      <ScalePressable
        testID="bill-save-btn"
        haptic="none"
        disabled={saving}
        onPress={() => void handleSave()}
        style={[
          styles.saveBtn,
          SHADOWS.accentGlow,
          {
            backgroundColor: theme.colors.accent.primary,
            opacity: saving ? 0.6 : 1,
          },
        ]}
      >
        <Text
          style={{
            color: theme.colors.text.onAccent,
            fontFamily: theme.fontBold,
            fontSize: 16,
          }}
        >
          {t('common.save')}
        </Text>
      </ScalePressable>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 13, marginTop: 4, marginBottom: 2, fontWeight: '500' },
  row: { flexDirection: 'row', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999 },
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    minHeight: 48,
  },
  saveBtn: {
    marginTop: 10,
    borderRadius: 16,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
