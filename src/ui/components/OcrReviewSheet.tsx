import { parseDecimalToMinor } from '@domain/money';
import type { CurrencyCode, TransactionDraft } from '@domain/types';
import { feedback } from '@infra/feedback/feedbackEngine';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Image,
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
import { NUMERIC_ACCESSORY_ID, PageSheetModal } from './KeyboardSheet';
import { LtrToken } from './LtrToken';
import { ScalePressable } from './MotionPrimitives';

interface OcrReviewSheetProps {
  visible: boolean;
  draft: TransactionDraft | null;
  imageUri: string | null;
  onClose: () => void;
}

export function OcrReviewSheet({
  visible,
  draft,
  imageUri,
  onClose,
}: OcrReviewSheetProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { accounts, commitDraft } = useLedger();

  const [amountStr, setAmountStr] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('TND');
  const [accountId, setAccountId] = useState('');
  const [dateStr, setDateStr] = useState('');
  const [supplier, setSupplier] = useState('');
  const [place, setPlace] = useState('');
  const [note, setNote] = useState('');
  const [showRawOcr, setShowRawOcr] = useState(false);
  const [saving, setSaving] = useState(false);

  const activeAccounts = accounts.filter((a) => a.archivedAt === null);

  useEffect(() => {
    if (!draft) return;
    if (draft.amountMinor !== null) {
      const divisor = draft.currency === 'TND' ? 1000 : 100;
      const decimals = draft.currency === 'TND' ? 3 : 2;
      setAmountStr((Number(draft.amountMinor) / divisor).toFixed(decimals));
    } else {
      setAmountStr('');
    }
    setCurrency(draft.currency);
    setAccountId(draft.accountId || activeAccounts[0]?.id || 'acc-main');
    setDateStr(draft.occurredLocalDate);
    setSupplier(draft.supplierName ?? '');
    setPlace(draft.placeName ?? '');
    setNote(draft.note);
    setShowRawOcr(false);
  }, [draft]);

  if (!draft) return null;

  const handleSave = async () => {
    Keyboard.dismiss();
    setSaving(true);
    try {
      const amountMinor = parseDecimalToMinor(amountStr, currency);
      const selectedAcc = activeAccounts.find((a) => a.id === accountId);
      await commitDraft({
        ...draft,
        amountMinor,
        currency,
        accountId: selectedAcc?.id ?? draft.accountId,
        accountSlug: selectedAcc?.slug ?? draft.accountSlug,
        occurredLocalDate: /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())
          ? dateStr.trim()
          : draft.occurredLocalDate,
        supplierName: supplier.trim() || null,
        placeName: place.trim() || null,
        note: note.trim() || 'Facture',
      });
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
    <PageSheetModal visible={visible} title={t('ocr.reviewTitle')} onClose={onClose}>
      {imageUri ? (
        <Image
          source={{ uri: imageUri }}
          style={styles.previewImage}
          resizeMode="cover"
        />
      ) : null}

      {draft.confidence.overall === 'low' ? (
        <View
          style={[
            styles.warningBox,
            {
              backgroundColor: theme.colors.surface.elevated,
              borderColor: theme.colors.status.warning,
            },
          ]}
        >
          <Text
            style={{
              color: theme.colors.status.warning,
              fontFamily: theme.fontMedium,
              fontSize: 13,
            }}
          >
            {t('ocr.lowConfidence')}
          </Text>
        </View>
      ) : null}

      <Text style={[styles.label, { color: theme.colors.text.muted }]}>
        {t('ocr.amount')}
      </Text>
      <TextInput
        testID="ocr-amount-input"
        value={amountStr}
        onChangeText={setAmountStr}
        keyboardType="decimal-pad"
        placeholder="47.500"
        placeholderTextColor={theme.colors.text.muted}
        {...accessoryProps}
        style={[
          styles.input,
          {
            backgroundColor: theme.colors.surface.elevated,
            color: theme.colors.text.primary,
            borderColor:
              draft.confidence.amount === 'low'
                ? theme.colors.status.warning
                : theme.colors.border.interactive,
          },
        ]}
      />

      <Text style={[styles.label, { color: theme.colors.text.muted }]}>
        {t('ocr.currency')}
      </Text>
      <View style={styles.chipRow}>
        {(['TND', 'USD', 'EUR'] as const).map((c) => {
          const active = currency === c;
          return (
            <Pressable
              key={c}
              onPress={() => setCurrency(c)}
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
                  fontFamily: theme.fontSemiBold,
                }}
              >
                {c}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.label, { color: theme.colors.text.muted }]}>
        {t('ocr.account')}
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
              onPress={() => setAccountId(acc.id)}
              style={[
                styles.chip,
                {
                  backgroundColor: active
                    ? theme.colors.surface.brandMuted
                    : theme.colors.surface.elevated,
                  borderColor: active
                    ? theme.colors.accent.primary
                    : 'transparent',
                  borderWidth: 1,
                },
              ]}
            >
              {acc.kind === 'main' ? (
                <Text
                  style={{
                    color: theme.colors.text.primary,
                    fontFamily: theme.fontMedium,
                  }}
                >
                  {t('home.mainBalance')}
                </Text>
              ) : (
                <LtrToken
                  style={{
                    color: theme.colors.text.primary,
                    fontFamily: theme.fontMedium,
                  }}
                >
                  @{acc.slug}
                </LtrToken>
              )}
            </Pressable>
          );
        })}
      </ScrollView>

      <Text style={[styles.label, { color: theme.colors.text.muted }]}>
        {t('ocr.date')}
      </Text>
      <TextInput
        value={dateStr}
        onChangeText={setDateStr}
        placeholder="2026-12-12"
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

      <Text style={[styles.label, { color: theme.colors.text.muted }]}>
        {t('ocr.supplier')}
      </Text>
      <TextInput
        value={supplier}
        onChangeText={setSupplier}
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

      <Text style={[styles.label, { color: theme.colors.text.muted }]}>
        {t('ocr.place')}
      </Text>
      <TextInput
        value={place}
        onChangeText={setPlace}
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

      <Text style={[styles.label, { color: theme.colors.text.muted }]}>
        {t('ocr.note')}
      </Text>
      <TextInput
        value={note}
        onChangeText={setNote}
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

      <Pressable
        onPress={() => setShowRawOcr((v) => !v)}
        style={[
          styles.rawToggle,
          { backgroundColor: theme.colors.surface.elevated },
        ]}
      >
        <Text
          style={{
            color: theme.colors.text.muted,
            fontFamily: theme.fontMedium,
            fontSize: 13,
          }}
        >
          {t('ocr.rawText')}
        </Text>
        {showRawOcr ? (
          <ChevronUp size={16} color={theme.colors.text.muted} />
        ) : (
          <ChevronDown size={16} color={theme.colors.text.muted} />
        )}
      </Pressable>

      {showRawOcr ? (
        <View
          style={[
            styles.rawBox,
            { backgroundColor: theme.colors.surface.elevated },
          ]}
        >
          <Text
            style={{
              color: theme.colors.text.primary,
              fontFamily: theme.fontRegular,
              fontSize: 12,
            }}
          >
            {draft.rawInputText || t('ocr.noTextDetected')}
          </Text>
        </View>
      ) : null}

      <ScalePressable
        testID="ocr-save-btn"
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
          {t('ocr.saveFacture')}
        </Text>
      </ScalePressable>
    </PageSheetModal>
  );
}

const styles = StyleSheet.create({
  previewImage: {
    width: '100%',
    height: 190,
    borderRadius: 16,
    marginBottom: 4,
  },
  warningBox: {
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  label: { fontSize: 13, marginTop: 4, fontWeight: '500' },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 16,
    minHeight: 48,
  },
  chipRow: { flexDirection: 'row', gap: 8 },
  chip: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999 },
  rawToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 14,
    marginTop: 6,
  },
  rawBox: { padding: 14, borderRadius: 14 },
  saveBtn: {
    marginTop: 14,
    minHeight: 54,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
