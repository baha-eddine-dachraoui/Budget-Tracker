import { getLiveDbPath } from '@infra/db/client';
import { withLockSuppressed } from '@infra/security/lockSuppression';
import { reloadApp } from '@modules/bd-platform/src';
import { useLedger } from '@ui/state/LedgerContext';
import { PALETTE } from '@ui/theme/tokens';
import * as Sharing from 'expo-sharing';
import { AlertTriangle, Download, RefreshCw } from 'lucide-react-native';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, DevSettings, Pressable, StyleSheet, Text, View } from 'react-native';

export default function RecoveryScreen() {
  const { t } = useTranslation();
  const { recoveryReason } = useLedger();

  const handleExportRawDb = async () => {
    try {
      const dbPath = getLiveDbPath();
      const uri = dbPath.startsWith('file://') ? dbPath : `file://${dbPath}`;
      if (await Sharing.isAvailableAsync()) {
        await withLockSuppressed(() =>
          Sharing.shareAsync(uri, {
            mimeType: 'application/octet-stream',
            dialogTitle: t('app.exportRawDb'),
          })
        );
      }
    } catch (err) {
      Alert.alert(
        t('common.error'),
        err instanceof Error ? err.message : String(err)
      );
    }
  };

  const handleRetry = async () => {
    if (__DEV__) {
      DevSettings.reload();
    } else {
      await reloadApp();
    }
  };

  return (
    <View style={styles.container}>
      <AlertTriangle size={48} color={PALETTE.warningAmber} />
      <Text style={styles.title}>{t('app.recoveryTitle')}</Text>
      <Text style={styles.subtitle}>{t('app.recoverySubtitle')}</Text>
      {recoveryReason ? (
        <Text style={styles.reason}>{recoveryReason}</Text>
      ) : null}

      <Pressable onPress={() => void handleExportRawDb()} style={styles.primaryBtn}>
        <Download size={16} color={PALETTE.obsidian} />
        <Text style={styles.primaryBtnText}>{t('app.exportRawDb')}</Text>
      </Pressable>

      <Pressable onPress={() => void handleRetry()} style={styles.secondaryBtn}>
        <RefreshCw size={16} color={PALETTE.offWhite} />
        <Text style={styles.secondaryBtnText}>{t('app.retryStartup')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: PALETTE.obsidian,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 14,
  },
  title: {
    color: PALETTE.offWhite,
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    color: PALETTE.mutedGray,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  reason: {
    color: PALETTE.warningAmber,
    fontSize: 12,
    textAlign: 'center',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: PALETTE.neonGreen,
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderRadius: 12,
    marginTop: 8,
  },
  primaryBtnText: {
    color: PALETTE.obsidian,
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderColor: PALETTE.mutedGray,
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
  },
  secondaryBtnText: {
    color: PALETTE.offWhite,
    fontSize: 14,
    fontWeight: '600',
  },
});
