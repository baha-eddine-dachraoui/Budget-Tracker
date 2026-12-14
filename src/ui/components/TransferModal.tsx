import {
  convertToTndMillimes,
  getRateMicrosForCurrency,
  parseDecimalToMinor,
} from '@domain/money';
import { feedback } from '@infra/feedback/feedbackEngine';
import { ArrowLeftRight } from 'lucide-react-native';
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

interface TransferModalProps {
  visible: boolean;
  defaultProjectId?: string;
  onClose: () => void;
}

export function TransferModal({
  visible,
  defaultProjectId,
  onClose,
}: TransferModalProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { accounts, defaultCurrency, fxRates, transfer } = useLedger();

  const mainAcc = accounts.find((a) => a.kind === 'main');
  const activeProjects = accounts.filter(
    (a) => a.kind === 'project' && a.archivedAt === null
  );

  const [direction, setDirection] = useState<'main_to_project' | 'project_to_main'>(
    'main_to_project'
  );
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [amountStr, setAmountStr] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setSelectedProjectId(defaultProjectId ?? activeProjects[0]?.id ?? '');
    setAmountStr('');
    setNote('');
    setDirection('main_to_project');
  }, [visible, defaultProjectId]);

  const effectiveProjectId =
    activeProjects.some((p) => p.id === selectedProjectId)
      ? selectedProjectId
      : activeProjects[0]?.id ?? '';

  const selectedProject = activeProjects.find((p) => p.id === effectiveProjectId);

  const handleSubmit = async () => {
    Keyboard.dismiss();
    if (!mainAcc || !effectiveProjectId) {
      Alert.alert(t('common.error'), t('projects.empty'));
      return;
    }

    setSaving(true);
    try {
      const enteredMinor = parseDecimalToMinor(amountStr, defaultCurrency);
      const rateMicros = getRateMicrosForCurrency(defaultCurrency, fxRates);
      const amountMillimes = convertToTndMillimes(
        enteredMinor,
        defaultCurrency,
        rateMicros
      );
      await transfer({
        sourceAccountId:
          direction === 'main_to_project' ? mainAcc.id : effectiveProjectId,
        destAccountId:
          direction === 'main_to_project' ? effectiveProjectId : mainAcc.id,
        amountMillimes,
        note: note.trim() || undefined,
      });
      feedback.transfer();
      setAmountStr('');
      setNote('');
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
      title={`${t('home.transfer')} (${defaultCurrency})`}
      onClose={onClose}
    >
      {activeProjects.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={{ color: theme.colors.text.muted, fontSize: 14, textAlign: 'center' }}>
            {t('projects.empty')}
          </Text>
        </View>
      ) : (
        <>
          <ScalePressable
            haptic="select"
            onPress={() =>
              setDirection((d) =>
                d === 'main_to_project' ? 'project_to_main' : 'main_to_project'
              )
            }
            style={[
              styles.directionBtn,
              {
                backgroundColor: theme.colors.surface.inset,
                borderColor: theme.colors.border.glowGreen,
              },
            ]}
          >
            <ArrowLeftRight size={18} color={theme.colors.accent.primary} />
            <Text
              style={{
                color: theme.colors.text.primary,
                fontFamily: theme.fontBold,
                fontSize: 15,
              }}
            >
              {direction === 'main_to_project'
                ? `${t('home.mainBalance')} → @${selectedProject?.slug ?? 'project'}`
                : `@${selectedProject?.slug ?? 'project'} → ${t('home.mainBalance')}`}
            </Text>
          </ScalePressable>

          <ScrollView
            horizontal
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.projectRow}
          >
            {activeProjects.map((proj) => {
              const active = effectiveProjectId === proj.id;
              return (
                <Pressable
                  key={proj.id}
                  onPress={() => setSelectedProjectId(proj.id)}
                  style={[
                    styles.projectChip,
                    {
                      backgroundColor: active
                        ? theme.colors.surface.brandMuted
                        : theme.colors.surface.canvas,
                      borderColor: active
                        ? theme.colors.accent.primary
                        : theme.colors.border.interactive,
                    },
                  ]}
                >
                  <LtrToken
                    style={{
                      color: theme.colors.text.primary,
                      fontFamily: theme.fontMedium,
                    }}
                  >
                    @{proj.slug}
                  </LtrToken>
                </Pressable>
              );
            })}
          </ScrollView>

          <Text style={[styles.label, { color: theme.colors.text.muted }]}>
            {t('ocr.amount')} ({defaultCurrency})
          </Text>
          <TextInput
            testID="transfer-amount-input"
            value={amountStr}
            onChangeText={setAmountStr}
            keyboardType="decimal-pad"
            placeholder={defaultCurrency === 'TND' ? '1000.000' : '250.00'}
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

          <Text style={[styles.label, { color: theme.colors.text.muted }]}>
            {t('ocr.note')}
          </Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder={t('ocr.note')}
            placeholderTextColor={theme.colors.text.muted}
            returnKeyType="done"
            onSubmitEditing={() => void handleSubmit()}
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
            testID="transfer-submit-btn"
            haptic="none"
            disabled={saving}
            onPress={() => void handleSubmit()}
            style={[
              styles.submitBtn,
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
        </>
      )}
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  emptyBox: { paddingVertical: 20 },
  label: { fontSize: 13, marginTop: 4, fontWeight: '500' },
  directionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  projectRow: { flexDirection: 'row', gap: 8 },
  projectChip: {
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
  },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 16,
    minHeight: 48,
  },
  submitBtn: {
    minHeight: 54,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
});
