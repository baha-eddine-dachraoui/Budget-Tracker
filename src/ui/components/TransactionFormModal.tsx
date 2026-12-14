import { formatMinorToInputString, parseDecimalToMinor } from '@domain/money';
import type { CurrencyCode, Transaction } from '@domain/types';
import { feedback } from '@infra/feedback/feedbackEngine';
import { ArrowDownLeft } from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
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
import { formatLocalDate, useLedger } from '../state/LedgerContext';
import { useTheme } from '../theme/ThemeProvider';
import { SHADOWS } from '../theme/tokens';
import { NUMERIC_ACCESSORY_ID, PageSheetModal } from './KeyboardSheet';
import { LtrToken } from './LtrToken';
import { ScalePressable } from './MotionPrimitives';

interface TransactionFormModalProps {
  visible: boolean;
  mode: 'opening_balance' | 'manual' | 'edit';
  editingTransaction?: Transaction | null;
  defaultAccountId?: string;
  defaultDirection?: 'income' | 'expense';
  onClose: () => void;
}

export function TransactionFormModal({
  visible,
  mode,
  editingTransaction,
  defaultAccountId,
  defaultDirection = 'income',
  onClose,
}: TransactionFormModalProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { accounts, categories, defaultCurrency, commitDraft, editTx } = useLedger();

  const activeAccounts = accounts.filter((a) => a.archivedAt === null);
  const isEditingTransfer =
    mode === 'edit' && Boolean(editingTransaction?.transferGroupId);

  const [direction, setDirection] = useState<'expense' | 'income'>(defaultDirection);
  const [currency, setCurrency] = useState<CurrencyCode>(defaultCurrency);
  const [amountStr, setAmountStr] = useState('');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [placeName, setPlaceName] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [note, setNote] = useState('');
  const [manualTndStr, setManualTndStr] = useState('');
  const [saving, setSaving] = useState(false);

  const isIncomeMode = mode !== 'opening_balance' && direction === 'income';

  const visibleCategories = useMemo(() => {
    const filtered = categories.filter(
      (cat) => cat.kind === direction || cat.kind === 'both'
    );
    return filtered.length > 0 ? filtered : categories;
  }, [categories, direction]);

  useEffect(() => {
    if (!visible) return;
    if (mode === 'edit' && editingTransaction) {
      setDirection(
        editingTransaction.entryType === 'income' ||
          editingTransaction.entryType === 'opening_balance'
          ? 'income'
          : 'expense'
      );
      setCurrency(editingTransaction.originalCurrency);
      setAmountStr(
        formatMinorToInputString(
          editingTransaction.originalAmountMinor,
          editingTransaction.originalCurrency
        )
      );
      setAccountId(editingTransaction.accountId);
      setCategoryId(editingTransaction.categoryId);
      setPlaceName(editingTransaction.placeName ?? '');
      setSupplierName(editingTransaction.supplierName ?? '');
      setNote(editingTransaction.note);
      setManualTndStr('');
    } else {
      setDirection(mode === 'opening_balance' ? 'income' : defaultDirection);
      setCurrency(defaultCurrency);
      setAmountStr('');
      setAccountId(defaultAccountId ?? activeAccounts[0]?.id ?? 'acc-main');
      setCategoryId(null);
      setPlaceName('');
      setSupplierName('');
      setNote(mode === 'opening_balance' ? t('home.defaultOpeningNote') : '');
      setManualTndStr('');
    }
  }, [visible, mode, editingTransaction, defaultAccountId, defaultDirection, defaultCurrency]);

  const handleDirectionChange = (nextDir: 'expense' | 'income') => {
    if (nextDir === direction) return;
    feedback.select();
    setDirection(nextDir);
    if (categoryId) {
      const currentCat = categories.find((c) => c.id === categoryId);
      if (currentCat && currentCat.kind !== nextDir && currentCat.kind !== 'both') {
        setCategoryId(null);
      }
    }
    if (nextDir === 'income') {
      setPlaceName('');
    }
  };

  const handleSave = async () => {
    Keyboard.dismiss();
    setSaving(true);
    try {
      const minor = parseDecimalToMinor(amountStr, currency);
      const selectedAcc =
        activeAccounts.find((a) => a.id === accountId) ?? activeAccounts[0];
      if (!selectedAcc) throw new Error('No active account found.');

      if (mode === 'edit' && editingTransaction) {
        if (isEditingTransfer) {
          await editTx(editingTransaction.id, {
            tndAmountMillimes: minor,
            note: note.trim(),
          });
        } else {
          await editTx(editingTransaction.id, {
            accountId: selectedAcc.id,
            originalAmountMinor: minor,
            categoryId,
            placeName: isIncomeMode ? null : placeName.trim() || null,
            supplierName: supplierName.trim() || null,
            note: note.trim(),
          });
        }
      } else {
        const manualTndMillimes =
          currency !== 'TND' && manualTndStr.trim()
            ? parseDecimalToMinor(manualTndStr.trim(), 'TND')
            : undefined;
        const fallbackNote =
          mode === 'opening_balance'
            ? t('home.defaultOpeningNote')
            : direction === 'income'
              ? supplierName.trim() || t('home.defaultIncomeNote')
              : t('home.defaultManualNote');

        await commitDraft(
          {
            amountMinor: minor,
            currency,
            direction,
            accountId: selectedAcc.id,
            accountSlug: selectedAcc.slug,
            categoryId,
            categorySlugHint: categoryId
              ? null
              : direction === 'income'
                ? 'income'
                : 'other',
            placeName: isIncomeMode ? null : placeName.trim() || null,
            supplierName: supplierName.trim() || null,
            note: note.trim() || fallbackNote,
            occurredAtUtcMs: Date.now(),
            occurredLocalDate: formatLocalDate(),
            captureSource: 'manual',
            rawInputText: '',
            attachmentTempRef: null,
            confidence: {
              overall: 'high',
              amount: 'high',
              currency: 'high',
              account: 'high',
              date: 'high',
              supplier: 'high',
              place: 'high',
            },
            disambiguationOptions: [],
            requiresConfirmation: false,
          },
          {
            entryTypeOverride:
              mode === 'opening_balance' ? 'opening_balance' : undefined,
            manualTndOverrideMillimes: manualTndMillimes,
          }
        );
      }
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

  const modalTitle =
    mode === 'opening_balance'
      ? t('home.setOpeningBalance')
      : mode === 'edit'
        ? t('home.edit')
        : isIncomeMode
          ? t('home.addIncomeTitle')
          : t('home.manualEntry');

  return (
    <PageSheetModal visible={visible} title={modalTitle} onClose={onClose}>
      {mode === 'manual' ? (
        <View
          style={[
            styles.directionTrack,
            {
              backgroundColor: theme.colors.surface.inset,
              borderColor: theme.colors.border.hairline,
            },
          ]}
        >
          {(['income', 'expense'] as const).map((dir) => {
            const active = direction === dir;
            return (
              <Pressable
                key={dir}
                testID={`tx-dir-${dir}`}
                onPress={() => handleDirectionChange(dir)}
                style={[
                  styles.directionTab,
                  active &&
                    (dir === 'income' ? SHADOWS.accentGlow : undefined),
                  {
                    backgroundColor: active
                      ? dir === 'income'
                        ? theme.colors.accent.primary
                        : theme.colors.status.danger
                      : 'transparent',
                  },
                ]}
              >
                <Text
                  style={{
                    color: active
                      ? theme.colors.text.onAccent
                      : theme.colors.text.muted,
                    fontFamily: active ? theme.fontBold : theme.fontSemiBold,
                    fontSize: 15,
                  }}
                >
                  {dir === 'expense' ? t('analytics.spend') : t('analytics.inflow')}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {isIncomeMode && mode === 'manual' ? (
        <View
          style={[
            styles.incomeBanner,
            {
              backgroundColor: theme.colors.glow.greenSoft,
              borderColor: theme.colors.border.glowGreen,
            },
          ]}
        >
          <View
            style={[
              styles.incomeIconCircle,
              { backgroundColor: 'rgba(93, 214, 44, 0.22)' },
            ]}
          >
            <ArrowDownLeft
              size={18}
              color={theme.colors.accent.primary}
              strokeWidth={2.5}
            />
          </View>
          <Text
            style={{
              flex: 1,
              color: theme.colors.text.primary,
              fontFamily: theme.fontMedium,
              fontSize: 13,
              lineHeight: 18,
            }}
          >
            {t('home.addIncomeSubtitle')}
          </Text>
        </View>
      ) : null}

      <Text style={[styles.label, { color: theme.colors.text.muted }]}>
        {t('ocr.amount')} ({currency})
      </Text>
      <TextInput
        testID="tx-form-amount-input"
        value={amountStr}
        onChangeText={setAmountStr}
        keyboardType="decimal-pad"
        placeholder={currency === 'TND' ? '500.000' : '50.00'}
        placeholderTextColor={theme.colors.text.muted}
        {...accessoryProps}
        style={[
          styles.input,
          {
            backgroundColor: theme.colors.surface.elevated,
            color: isIncomeMode
              ? theme.colors.accent.primary
              : theme.colors.text.primary,
            borderColor: isIncomeMode
              ? theme.colors.border.glowGreen
              : theme.colors.border.interactive,
            fontFamily: theme.fontBold,
            fontSize: 20,
          },
        ]}
      />

      {mode !== 'edit' ? (
        <View style={styles.chipRow}>
          {(['TND', 'USD', 'EUR'] as const).map((c) => {
            const active = currency === c;
            return (
              <Pressable
                key={c}
                onPress={() => {
                  feedback.select();
                  setCurrency(c);
                }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active
                      ? theme.colors.accent.primary
                      : theme.colors.surface.elevated,
                  },
                ]}
              >
                <Text
                  style={{
                    color: active
                      ? theme.colors.text.onAccent
                      : theme.colors.text.primary,
                    fontFamily: theme.fontBold,
                  }}
                >
                  {c}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {currency !== 'TND' && mode !== 'edit' ? (
        <>
          <Text style={[styles.label, { color: theme.colors.text.muted }]}>
            {t('fx.actualTndLabel')} ({t('home.optionalSuffix')})
          </Text>
          <TextInput
            value={manualTndStr}
            onChangeText={setManualTndStr}
            keyboardType="decimal-pad"
            placeholder="161.400"
            placeholderTextColor={theme.colors.text.muted}
            {...accessoryProps}
            style={[
              styles.input,
              {
                backgroundColor: theme.colors.surface.elevated,
                color: theme.colors.text.primary,
                borderColor: theme.colors.border.interactive,
              },
            ]}
          />
        </>
      ) : null}

      {!isEditingTransfer ? (
        <>
          <Text style={[styles.label, { color: theme.colors.text.muted }]}>
            {isIncomeMode ? t('home.depositTo') : t('ocr.account')}
          </Text>
          <ScrollView
            horizontal
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            {activeAccounts.map((acc) => {
              const active = accountId === acc.id;
              return (
                <Pressable
                  key={acc.id}
                  onPress={() => {
                    feedback.select();
                    setAccountId(acc.id);
                  }}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active
                        ? theme.colors.surface.brandMuted
                        : theme.colors.surface.elevated,
                      borderColor: active
                        ? theme.colors.accent.primary
                        : theme.colors.border.hairline,
                      borderWidth: 1,
                    },
                  ]}
                >
                  {acc.kind === 'main' ? (
                    <Text
                      style={{
                        color: theme.colors.text.primary,
                        fontFamily: theme.fontSemiBold,
                      }}
                    >
                      {t('home.mainBalance')}
                    </Text>
                  ) : (
                    <LtrToken
                      style={{
                        color: theme.colors.text.primary,
                        fontFamily: theme.fontSemiBold,
                      }}
                    >
                      @{acc.slug}
                    </LtrToken>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
        </>
      ) : null}

      {mode !== 'opening_balance' && !isEditingTransfer ? (
        <>
          <Text style={[styles.label, { color: theme.colors.text.muted }]}>
            {isIncomeMode ? t('analytics.byIncomeStream') : t('analytics.byCategory')}
          </Text>
          <ScrollView
            horizontal
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            {visibleCategories.map((cat) => {
              const active = categoryId === cat.id;
              const label =
                cat.customLabel ??
                t(`categories.${cat.slug}`, { defaultValue: cat.slug });
              return (
                <Pressable
                  key={cat.id}
                  onPress={() => {
                    feedback.select();
                    setCategoryId(cat.id);
                  }}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active
                        ? theme.colors.surface.brandMuted
                        : theme.colors.surface.elevated,
                      borderColor: active
                        ? theme.colors.accent.primary
                        : theme.colors.border.hairline,
                      borderWidth: 1,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: theme.colors.text.primary,
                      fontFamily: active ? theme.fontBold : theme.fontMedium,
                      fontSize: 13,
                    }}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <Text style={[styles.label, { color: theme.colors.text.muted }]}>
            {isIncomeMode ? t('home.incomeSource') : t('ocr.supplier')}
          </Text>
          <TextInput
            testID="tx-form-supplier-input"
            value={supplierName}
            onChangeText={setSupplierName}
            placeholder={
              isIncomeMode
                ? t('home.incomeSourcePlaceholder')
                : t('home.supplierPlaceholder')
            }
            placeholderTextColor={theme.colors.text.muted}
            returnKeyType="next"
            style={[
              styles.input,
              {
                backgroundColor: theme.colors.surface.elevated,
                color: theme.colors.text.primary,
                borderColor: isIncomeMode
                  ? theme.colors.border.glowGreen
                  : theme.colors.border.interactive,
              },
            ]}
          />

          {!isIncomeMode ? (
            <>
              <Text style={[styles.label, { color: theme.colors.text.muted }]}>
                {t('ocr.place')}
              </Text>
              <TextInput
                value={placeName}
                onChangeText={setPlaceName}
                placeholder={t('home.placePlaceholder')}
                placeholderTextColor={theme.colors.text.muted}
                returnKeyType="next"
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.colors.surface.elevated,
                    color: theme.colors.text.primary,
                    borderColor: theme.colors.border.interactive,
                  },
                ]}
              />
            </>
          ) : null}
        </>
      ) : null}

      <Text style={[styles.label, { color: theme.colors.text.muted }]}>
        {t('ocr.note')}
      </Text>
      <TextInput
        testID="tx-form-note-input"
        value={note}
        onChangeText={setNote}
        placeholder={
          isIncomeMode
            ? t('home.incomeNotePlaceholder')
            : t('home.expenseNotePlaceholder')
        }
        placeholderTextColor={theme.colors.text.muted}
        returnKeyType="done"
        onSubmitEditing={() => void handleSave()}
        style={[
          styles.input,
          {
            backgroundColor: theme.colors.surface.elevated,
            color: theme.colors.text.primary,
            borderColor: theme.colors.border.interactive,
          },
        ]}
      />

      <ScalePressable
        testID="tx-form-save-btn"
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
          {isIncomeMode && mode === 'manual'
            ? t('home.addIncomeTitle')
            : t('common.save')}
        </Text>
      </ScalePressable>
    </PageSheetModal>
  );
}

const styles = StyleSheet.create({
  directionTrack: {
    flexDirection: 'row',
    borderRadius: 999,
    borderWidth: 1,
    padding: 4,
    gap: 6,
  },
  directionTab: {
    flex: 1,
    minHeight: 42,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  incomeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  incomeIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 13, marginTop: 4, fontWeight: '500' },
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 16,
    minHeight: 48,
  },
  chipRow: { flexDirection: 'row', gap: 8 },
  chip: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999 },
  saveBtn: {
    marginTop: 14,
    borderRadius: 16,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
