import {
  convertFromTndMillimes,
  convertToTndMillimes,
  formatMinorToInputString,
  getRateMicrosForCurrency,
  parseDecimalToMinor,
} from '@domain/money';
import type { AccountWithBalance } from '@domain/types';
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

interface ProjectFormModalProps {
  visible: boolean;
  editingProject?: AccountWithBalance | null;
  onClose: () => void;
}

function toSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]+/g, '');
}

export function ProjectFormModal({
  visible,
  editingProject,
  onClose,
}: ProjectFormModalProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { defaultCurrency, fxRates, addProject, updateAccount } = useLedger();

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [floorStr, setFloorStr] = useState('');
  const [budgetPctStr, setBudgetPctStr] = useState('80');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    if (editingProject) {
      setName(editingProject.name);
      setSlug(editingProject.slug);
      setSlugManuallyEdited(true);
      const rateMicros = getRateMicrosForCurrency(defaultCurrency, fxRates);
      setFloorStr(
        editingProject.lowBalanceFloorMillimes !== null
          ? formatMinorToInputString(
              convertFromTndMillimes(
                editingProject.lowBalanceFloorMillimes,
                defaultCurrency,
                rateMicros
              ),
              defaultCurrency
            )
          : ''
      );
      setBudgetPctStr(
        editingProject.budgetAlertPct !== null
          ? String(editingProject.budgetAlertPct)
          : ''
      );
    } else {
      setName('');
      setSlug('');
      setSlugManuallyEdited(false);
      setFloorStr('');
      setBudgetPctStr('80');
    }
  }, [editingProject, visible, defaultCurrency, fxRates]);

  const handleSave = async () => {
    Keyboard.dismiss();
    if (!name.trim()) {
      Alert.alert(t('common.error'), t('projects.nameRequired'));
      return;
    }

    setSaving(true);
    try {
      const rateMicros = getRateMicrosForCurrency(defaultCurrency, fxRates);
      const floorMillimes = floorStr.trim()
        ? convertToTndMillimes(
            parseDecimalToMinor(floorStr.trim(), defaultCurrency),
            defaultCurrency,
            rateMicros
          )
        : null;
      const budgetPct = budgetPctStr.trim() ? Number(budgetPctStr.trim()) : null;
      if (budgetPct !== null && (!Number.isFinite(budgetPct) || budgetPct < 1 || budgetPct > 100)) {
        throw new Error(t('projects.budgetPctInvalid'));
      }

      if (editingProject) {
        await updateAccount(editingProject.id, {
          name: name.trim(),
          slug: slug.trim() || editingProject.slug,
          lowBalanceFloorMillimes: floorMillimes,
          budgetAlertPct: budgetPct,
        });
      } else {
        await addProject({
          name: name.trim(),
          slug: slug.trim() || toSlug(name) || name.trim(),
          lowBalanceFloorMillimes: floorMillimes,
          budgetAlertPct: budgetPct,
        });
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

  return (
    <BottomSheetModal
      visible={visible}
      title={editingProject ? t('projects.editProject') : t('projects.newProject')}
      onClose={onClose}
    >
      <Text style={[styles.label, { color: theme.colors.text.muted }]}>
        {t('projects.nameLabel')}
      </Text>
      <TextInput
        testID="project-name-input"
        value={name}
        onChangeText={(val) => {
          setName(val);
          if (!editingProject && !slugManuallyEdited) {
            setSlug(toSlug(val));
          }
        }}
        placeholder="4Youth"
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
        {t('projects.slugLabel')}
      </Text>
      <TextInput
        testID="project-slug-input"
        value={slug}
        onChangeText={(val) => {
          setSlugManuallyEdited(val.trim().length > 0);
          setSlug(val);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="4youth"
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
        {t('projects.floorLabel', { currency: defaultCurrency })}
      </Text>
      <TextInput
        testID="project-floor-input"
        value={floorStr}
        onChangeText={setFloorStr}
        keyboardType="decimal-pad"
        placeholder={defaultCurrency === 'TND' ? '100.000' : '50.00'}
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
        {t('projects.budgetPctLabel')}
      </Text>
      <TextInput
        testID="project-budget-pct-input"
        value={budgetPctStr}
        onChangeText={setBudgetPctStr}
        keyboardType="number-pad"
        placeholder="80"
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
        testID="project-save-btn"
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
  label: { fontSize: 13, marginTop: 4, fontWeight: '500' },
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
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
