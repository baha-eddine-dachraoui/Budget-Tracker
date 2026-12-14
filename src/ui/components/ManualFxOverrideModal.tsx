import { parseDecimalToMinor } from '@domain/money';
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

interface ManualFxOverrideModalProps {
  visible: boolean;
  transactionId: string | null;
  onClose: () => void;
}

export function ManualFxOverrideModal({
  visible,
  transactionId,
  onClose,
}: ManualFxOverrideModalProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { overrideFx } = useLedger();

  const [tndStr, setTndStr] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setTndStr('');
    }
  }, [visible]);

  const handleSave = async () => {
    Keyboard.dismiss();
    if (!transactionId) return;
    setSaving(true);
    try {
      const actualMillimes = parseDecimalToMinor(tndStr, 'TND');
      await overrideFx(transactionId, actualMillimes);
      feedback.confirm();
      setTndStr('');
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
      title={t('fx.manualOverrideTitle')}
      onClose={onClose}
    >
      <Text style={{ color: theme.colors.text.muted, fontSize: 13 }}>
        {t('fx.actualTndLabel')}
      </Text>
      <TextInput
        testID="manual-fx-tnd-input"
        value={tndStr}
        onChangeText={setTndStr}
        keyboardType="decimal-pad"
        placeholder="161.400"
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

      <ScalePressable
        testID="manual-fx-save-btn"
        haptic="none"
        disabled={saving}
        onPress={() => void handleSave()}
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
          {t('fx.saveOverride')}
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
