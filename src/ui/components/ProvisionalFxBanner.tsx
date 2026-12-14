import { RefreshCw } from 'lucide-react-native';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

interface ProvisionalFxBannerProps {
  provisionalCount: number;
  hasStaleOver48h: boolean;
  settling: boolean;
  onSettlePress: () => void;
}

export function ProvisionalFxBanner({
  provisionalCount,
  hasStaleOver48h,
  settling,
  onSettlePress,
}: ProvisionalFxBannerProps) {
  const { t } = useTranslation();
  const theme = useTheme();

  if (provisionalCount <= 0) return null;

  return (
    <View
      testID="provisional-fx-banner"
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.surface.elevated,
          borderColor: theme.colors.status.warning,
        },
      ]}
    >
      <View style={styles.textWrap}>
        <Text
          style={[
            styles.title,
            { color: theme.colors.status.warning, fontFamily: theme.fontSemiBold },
          ]}
        >
          {t('fx.provisionalBanner', { count: provisionalCount })}
        </Text>
        {hasStaleOver48h ? (
          <Text
            style={[
              styles.subtitle,
              { color: theme.colors.text.muted, fontFamily: theme.fontRegular },
            ]}
          >
            {t('fx.staleNotice')}
          </Text>
        ) : null}
      </View>

      <Pressable
        testID="provisional-fx-settle-btn"
        onPress={onSettlePress}
        disabled={settling}
        accessibilityRole="button"
        style={[
          styles.button,
          { backgroundColor: theme.colors.status.warning },
        ]}
      >
        {settling ? (
          <ActivityIndicator size="small" color={theme.colors.text.onAccent} />
        ) : (
          <>
            <RefreshCw size={14} color={theme.colors.text.onAccent} />
            <Text
              style={[
                styles.buttonText,
                { color: theme.colors.text.onAccent, fontFamily: theme.fontSemiBold },
              ]}
            >
              {t('fx.settleAction')}
            </Text>
          </>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 13,
  },
  subtitle: {
    fontSize: 11,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  buttonText: {
    fontSize: 12,
  },
});
