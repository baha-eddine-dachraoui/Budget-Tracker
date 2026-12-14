import { parseDecimalToMinor } from '@domain/money';
import type { RecurringBill } from '@domain/types';
import { feedback } from '@infra/feedback/feedbackEngine';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  TextInput,
} from 'react-native';
import { useLedger } from '../state/LedgerContext';
import { useTheme } from '../theme/ThemeProvider';
import { SHADOWS } from '../theme/tokens';
import { BottomSheetModal, NUMERIC_ACCESSORY_ID } from './KeyboardSheet';
import { ScalePressable } from './MotionPrimitives';

interface MarkBillPaidSheetProps {
  visible: boolean;
  bill: RecurringBill | null;
  onClose: () => void;
}

export function MarkBillPaidSheet({
  visible,
  bill,
  onClose,
}: MarkBillPaidSheetProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { payRecurringBill } = useLedger();

  const [amountStr, setAmountStr] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!bill) return;
    const div = bill.currency === 'TND' ? 1000 : 100;
    const dec = bill.currency === 'TND' ? 3 : 2;
    setAmountStr((Number(bill.amountMinor) / div).toFixed(dec));
  }, [bill, visible]);

  if (!bill) return null;

  const handleConfirm = async () => {
    Keyboard.dismiss();
    setSaving(true);
    try {
      const minor = parseDecimalToMinor(amountStr, bill.currency);
      await payRecurringBill(bill.id, minor);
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
      title={`${t('alerts.markPaid')}: ${bill.title}`}
      onClose={onClose}
    >
      <Text style={{ color: theme.colors.text.muted, fontSize: 13 }}>
        {t('ocr.amount')} ({bill.currency})
      </Text>
      <TextInput
        value={amountStr}
        onChangeText={setAmountStr}
        keyboardType="decimal-pad"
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

      <ScalePressable
        haptic="none"
        disabled={saving}
        onPress={() => void handleConfirm()}
        style={[
          styles.btn,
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
          {t('common.confirm')}
        </Text>
      </ScalePressable>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 18,
    minHeight: 50,
  },
  btn: {
    borderRadius: 16,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
});
