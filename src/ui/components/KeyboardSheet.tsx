import { X } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';

export const NUMERIC_ACCESSORY_ID = 'bd-numeric-done-bar';

/**
 * Renders a floating bottom-right Done button whenever the keyboard is visible
 * (replaces deprecated RN InputAccessoryView with zero warnings).
 */
export function NumericKeyboardDoneBar({ label }: { label?: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const visible = useKeyboardVisible();
  if (!visible) return null;
  const displayLabel = label ?? t('common.done');

  return (
    <View
      style={[
        styles.accessoryBar,
        {
          backgroundColor: theme.colors.surface.elevated,
          borderTopColor: theme.colors.border.decorativeDivider,
        },
      ]}
    >
      <Pressable
        onPress={() => Keyboard.dismiss()}
        hitSlop={10}
        style={[
          styles.donePill,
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
          {displayLabel}
        </Text>
      </Pressable>
    </View>
  );
}

function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s1 = Keyboard.addListener(showEvent, () => setVisible(true));
    const s2 = Keyboard.addListener(hideEvent, () => setVisible(false));
    return () => {
      s1.remove();
      s2.remove();
    };
  }, []);

  return visible;
}

interface BottomSheetModalProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

export function BottomSheetModal({
  visible,
  title,
  onClose,
  children,
}: BottomSheetModalProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();

  const handleBackdropPress = () => {
    if (keyboardVisible) {
      Keyboard.dismiss();
    } else {
      onClose();
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.backdrop}>
          <Pressable style={styles.backdropDismissArea} onPress={handleBackdropPress} />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: theme.colors.surface.elevated,
                borderTopColor: theme.colors.border.hairline,
                borderTopWidth: 1,
                paddingBottom: keyboardVisible ? 16 : Math.max(20, insets.bottom + 12),
              },
            ]}
          >
            <View style={styles.handleWrap}>
              <View
                style={[
                  styles.handleBar,
                  { backgroundColor: theme.colors.border.interactive },
                ]}
              />
            </View>
            <View style={styles.sheetHeader}>
              <Text
                numberOfLines={1}
                style={[
                  styles.title,
                  { color: theme.colors.text.primary, fontFamily: theme.fontBold },
                ]}
              >
                {title}
              </Text>
              <View style={styles.headerRight}>
                {keyboardVisible ? (
                  <Pressable
                    onPress={() => Keyboard.dismiss()}
                    hitSlop={8}
                    style={[
                      styles.keyboardDismissChip,
                      { backgroundColor: theme.colors.surface.canvas },
                    ]}
                  >
                    <Text
                      style={{
                        color: theme.colors.accent.primary,
                        fontFamily: theme.fontSemiBold,
                        fontSize: 12,
                      }}
                    >
                      {t('common.done')}
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable onPress={onClose} hitSlop={10}>
                  <X size={20} color={theme.colors.text.muted} />
                </Pressable>
              </View>
            </View>

            <ScrollView
              bounces={false}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="always"
              keyboardDismissMode="interactive"
              contentContainerStyle={styles.sheetScrollBody}
            >
              {children}
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

interface PageSheetModalProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

export function PageSheetModal({
  visible,
  title,
  onClose,
  children,
}: PageSheetModalProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={[
          styles.flex,
          {
            backgroundColor: theme.colors.surface.canvas,
            paddingTop: Platform.OS === 'android' ? insets.top : 6,
          },
        ]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.pageHeader}>
          <Text
            numberOfLines={1}
            style={[
              styles.title,
              { color: theme.colors.text.primary, fontFamily: theme.fontBold },
            ]}
          >
            {title}
          </Text>
          <View style={styles.headerRight}>
            {keyboardVisible ? (
              <Pressable
                onPress={() => Keyboard.dismiss()}
                hitSlop={8}
                style={[
                  styles.keyboardDismissChip,
                  { backgroundColor: theme.colors.surface.elevated },
                ]}
              >
                <Text
                  style={{
                    color: theme.colors.accent.primary,
                    fontFamily: theme.fontSemiBold,
                    fontSize: 12,
                  }}
                >
                  {t('common.done')}
                </Text>
              </Pressable>
            ) : null}
            <Pressable onPress={onClose} hitSlop={10}>
              <X size={22} color={theme.colors.text.muted} />
            </Pressable>
          </View>
        </View>

        <ScrollView
          style={styles.flex}
          keyboardShouldPersistTaps="always"
          keyboardDismissMode="interactive"
          contentContainerStyle={[
            styles.pageScrollBody,
            { paddingBottom: Math.max(36, insets.bottom + 24) },
          ]}
        >
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  backdropDismissArea: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 20,
    paddingTop: 10,
    maxHeight: '88%',
  },
  handleWrap: {
    alignItems: 'center',
    paddingBottom: 10,
  },
  handleBar: {
    width: 38,
    height: 4,
    borderRadius: 999,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    gap: 12,
  },
  pageHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  keyboardDismissChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  title: { fontSize: 20, flex: 1, letterSpacing: -0.2 },
  sheetScrollBody: {
    gap: 10,
    paddingBottom: 6,
  },
  pageScrollBody: {
    paddingHorizontal: 16,
    paddingTop: 6,
    gap: 10,
  },
  accessoryBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  donePill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
  },
});
