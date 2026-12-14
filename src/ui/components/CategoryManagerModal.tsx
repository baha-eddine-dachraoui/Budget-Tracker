import { feedback } from '@infra/feedback/feedbackEngine';
import { Plus, Trash2 } from 'lucide-react-native';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Keyboard,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLedger } from '../state/LedgerContext';
import { useTheme } from '../theme/ThemeProvider';
import { SHADOWS } from '../theme/tokens';
import { PageSheetModal } from './KeyboardSheet';
import { CategoryBadge, ScalePressable } from './MotionPrimitives';

interface CategoryManagerModalProps {
  visible: boolean;
  onClose: () => void;
}

export function CategoryManagerModal({
  visible,
  onClose,
}: CategoryManagerModalProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { categories, addCustomCategory, removeCustomCategory } = useLedger();

  const [newLabel, setNewLabel] = useState('');
  const [saving, setSaving] = useState(false);

  const handleAdd = async () => {
    const trimmed = newLabel.trim();
    if (!trimmed || saving) return;
    Keyboard.dismiss();
    setSaving(true);
    try {
      await addCustomCategory(trimmed, 'expense', 'tag');
      feedback.confirm();
      setNewLabel('');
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

  return (
    <PageSheetModal
      visible={visible}
      title={t('settings.manageCategories')}
      onClose={onClose}
    >
      <View style={styles.addRow}>
        <TextInput
          testID="category-name-input"
          value={newLabel}
          onChangeText={setNewLabel}
          placeholder={t('settings.customCategoryPlaceholder')}
          placeholderTextColor={theme.colors.text.muted}
          returnKeyType="done"
          onSubmitEditing={() => void handleAdd()}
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
          testID="category-add-btn"
          haptic="none"
          accessibilityRole="button"
          accessibilityLabel={t('settings.addCategoryA11y')}
          disabled={saving}
          onPress={() => void handleAdd()}
          style={[
            styles.addBtn,
            SHADOWS.accentGlow,
            {
              backgroundColor: theme.colors.accent.primary,
              opacity: saving ? 0.6 : 1,
            },
          ]}
        >
          <View pointerEvents="none">
            <Plus size={20} color={theme.colors.text.onAccent} strokeWidth={2.5} />
          </View>
        </ScalePressable>
      </View>

      <View style={styles.list}>
        {categories.map((cat) => {
          const label =
            cat.customLabel ??
            t(`categories.${cat.slug}`, { defaultValue: cat.slug });
          return (
            <View
              key={cat.id}
              style={[
                styles.row,
                {
                  backgroundColor: theme.colors.surface.elevated,
                  borderColor: theme.colors.border.hairline,
                },
              ]}
            >
              <View style={styles.rowLeft}>
                <CategoryBadge
                  categorySlug={cat.slug}
                  entryType={cat.kind === 'income' ? 'income' : 'expense'}
                  size={38}
                />
                <Text
                  style={{
                    color: theme.colors.text.primary,
                    fontFamily: theme.fontSemiBold,
                    fontSize: 16,
                  }}
                >
                  {label}
                </Text>
              </View>
              {cat.isDefault ? (
                <Text
                  style={{
                    color: theme.colors.text.muted,
                    fontSize: 12,
                    fontFamily: theme.fontMedium,
                  }}
                >
                  {t('settings.defaultTag')}
                </Text>
              ) : (
                <ScalePressable
                  haptic="none"
                  onPress={() => {
                    feedback.undo();
                    void removeCustomCategory(cat.id);
                  }}
                  hitSlop={8}
                >
                  <Trash2 size={18} color={theme.colors.status.danger} />
                </ScalePressable>
              )}
            </View>
          );
        })}
      </View>
    </PageSheetModal>
  );
}

const styles = StyleSheet.create({
  addRow: { flexDirection: 'row', gap: 10, marginBottom: 8 },
  input: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 16,
    minHeight: 50,
  },
  addBtn: {
    width: 52,
    height: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: { gap: 10 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 13,
    borderRadius: 16,
    borderWidth: 1,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
});
