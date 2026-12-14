import type { Attachment } from '@domain/types';
import { feedback } from '@infra/feedback/feedbackEngine';
import { isAiAddedTransactionId } from '@infra/mcp/mcpTypes';
import { ManualFxOverrideModal } from '@ui/components/ManualFxOverrideModal';
import { MoneyText } from '@ui/components/MoneyText';
import {
  AiOriginBadge,
  CategoryBadge,
  GlowCard,
  ScalePressable,
} from '@ui/components/MotionPrimitives';
import {
  RedactedTextBar,
  StealthShieldCard,
  StealthTxBadge,
} from '@ui/components/PrivacyMask';
import { TransactionFormModal } from '@ui/components/TransactionFormModal';
import { useLedger } from '@ui/state/LedgerContext';
import { useTheme } from '@ui/theme/ThemeProvider';
import { SHADOWS } from '@ui/theme/tokens';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Edit3, RefreshCw, Trash2 } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

export default function TransactionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const {
    transactions,
    accounts,
    categories,
    settings,
    defaultCurrency,
    privacyHidden,
    requestPrivacyToggle,
    repo,
    mediaStore,
    deleteTx,
  } = useLedger();

  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [fxModalVisible, setFxModalVisible] = useState(false);
  const [editModalVisible, setEditModalVisible] = useState(false);

  const tx = transactions.find((item) => item.id === id);
  const account = accounts.find((a) => a.id === tx?.accountId);
  const category = categories.find((c) => c.id === tx?.categoryId);

  useEffect(() => {
    if (!repo || !id) return;
    void repo.getAttachmentByTransactionId(id).then(setAttachment);
  }, [repo, id]);

  if (!tx) {
    return (
      <View
        style={[
          styles.empty,
          { backgroundColor: theme.colors.surface.canvas },
        ]}
      >
        <Text style={{ color: theme.colors.text.muted, fontSize: 15 }}>
          {t('transaction.notFound')}
        </Text>
      </View>
    );
  }

  const isOut = tx.entryType === 'expense' || tx.entryType === 'transfer_out';
  const isAi = isAiAddedTransactionId(tx.id);
  const sameAsDefault = tx.originalCurrency === defaultCurrency;
  const heroSignedMinor = sameAsDefault
    ? isOut
      ? -tx.originalAmountMinor
      : tx.originalAmountMinor
    : isOut
      ? -tx.tndAmountMillimes
      : tx.tndAmountMillimes;

  const handleDelete = () => {
    feedback.warning();
    Alert.alert(t('common.delete'), t('transaction.deleteConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: () => {
          feedback.undo();
          void deleteTx(tx.id).then(() => router.back());
        },
      },
    ]);
  };

  return (
    <ScrollView
      style={[
        styles.container,
        { backgroundColor: theme.colors.surface.canvas },
      ]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Stack.Screen
        options={{
          title: privacyHidden
            ? t('privacy.shieldedHeader')
            : tx.note || tx.entryType,
        }}
      />

      <GlowCard
        tone={
          privacyHidden
            ? 'green'
            : tx.fxStatus === 'provisional'
              ? 'amber'
              : isOut
                ? 'neutral'
                : 'green'
        }
        style={styles.heroCard}
      >
        <View style={styles.heroTop}>
          {privacyHidden ? (
            <StealthTxBadge size={54} />
          ) : (
            <CategoryBadge
              categorySlug={category?.slug}
              entryType={tx.entryType}
              size={54}
            />
          )}
          <View style={{ flex: 1, gap: 5 }}>
            {privacyHidden ? (
              <>
                <RedactedTextBar
                  seed={`${tx.id}-detail-title`}
                  height={18}
                  minPct={50}
                  maxPct={78}
                />
                <Text style={{ color: theme.colors.text.muted, fontSize: 13 }}>
                  {tx.occurredLocalDate}
                </Text>
              </>
            ) : (
              <>
                <Text
                  numberOfLines={2}
                  style={{
                    color: theme.colors.text.primary,
                    fontFamily: theme.fontBold,
                    fontSize: 19,
                  }}
                >
                  {tx.note || tx.entryType}
                </Text>
                <Text style={{ color: theme.colors.text.muted, fontSize: 13 }}>
                  {account
                    ? account.kind === 'main'
                      ? t('home.mainBalance')
                      : `@${account.slug}`
                    : tx.accountId}{' '}
                  · {tx.occurredLocalDate}
                </Text>
                {isAi ? (
                  <View style={{ alignSelf: 'flex-start', marginTop: 2 }}>
                    <AiOriginBadge compact={false} label={t('transaction.addedByAi')} />
                  </View>
                ) : null}
              </>
            )}
          </View>
        </View>

        <MoneyText
          minor={heroSignedMinor}
          currency={sameAsDefault ? tx.originalCurrency : undefined}
          locale={settings.language}
          signed
          provisional={!sameAsDefault && tx.fxStatus === 'provisional'}
          hero
          tone={
            !sameAsDefault && tx.fxStatus === 'provisional'
              ? 'warning'
              : isOut
                ? 'primary'
                : 'positive'
          }
          style={{ fontSize: 36, letterSpacing: -0.6 }}
        />

        {!privacyHidden && (!sameAsDefault || tx.originalCurrency !== 'TND') ? (
          <View
            style={[
              styles.fxMeta,
              {
                backgroundColor: theme.colors.surface.inset,
                borderColor: theme.colors.border.hairline,
              },
            ]}
          >
            <MoneyText
              minor={
                sameAsDefault ? tx.tndAmountMillimes : tx.originalAmountMinor
              }
              currency={sameAsDefault ? 'TND' : tx.originalCurrency}
              locale={settings.language}
              tone="primary"
              style={{ fontSize: 16 }}
            />
            <Text style={{ color: theme.colors.text.muted, fontSize: 12 }}>
              {t('transaction.fxStatus')}: {tx.fxStatus}
              {tx.fxProvider ? ` · ${tx.fxProvider}` : ''}
            </Text>
          </View>
        ) : null}

        <View
          style={[
            styles.metaList,
            { borderTopColor: theme.colors.border.hairline },
          ]}
        >
          <DetailRow
            label={t('transaction.captureSource')}
            value={isAi ? t('transaction.captureSourceAi') : tx.captureSource}
          />
          {tx.supplierName ? (
            <DetailRow
              label={
                tx.entryType === 'income'
                  ? t('transaction.incomeSource')
                  : t('transaction.supplier')
              }
              value={tx.supplierName}
              redacted={privacyHidden}
              seed={`${tx.id}-sup`}
            />
          ) : null}
          {tx.placeName ? (
            <DetailRow
              label={t('transaction.place')}
              value={tx.placeName}
              redacted={privacyHidden}
              seed={`${tx.id}-place`}
            />
          ) : null}
          {tx.rawInputText ? (
            <DetailRow
              label={t('transaction.rawInput')}
              value={tx.rawInputText}
              muted
              redacted={privacyHidden}
              seed={`${tx.id}-raw`}
            />
          ) : null}
        </View>
      </GlowCard>

      {!privacyHidden && tx.originalCurrency !== 'TND' ? (
        <ScalePressable
          testID="open-manual-fx-btn"
          onPress={() => setFxModalVisible(true)}
          style={[
            styles.fxOverrideBtn,
            SHADOWS.amberGlow,
            { backgroundColor: theme.colors.status.warning },
          ]}
        >
          <RefreshCw size={18} color={theme.colors.text.onAccent} strokeWidth={2.4} />
          <Text
            style={{
              color: theme.colors.text.onAccent,
              fontFamily: theme.fontBold,
              fontSize: 15,
            }}
          >
            {t('fx.manualOverrideTitle')}
          </Text>
        </ScalePressable>
      ) : null}

      {attachment ? (
        privacyHidden ? (
          <StealthShieldCard
            compact
            title={t('privacy.receiptShieldTitle')}
            body={t('privacy.receiptShieldBody')}
            actionLabel={t('privacy.revealAction')}
            onRevealPress={() => void requestPrivacyToggle()}
          />
        ) : (
          <GlowCard style={styles.receiptCard}>
            <Image
              source={{ uri: mediaStore.resolveReceiptUri(attachment.relativePath) }}
              style={styles.receiptImg}
              resizeMode="contain"
            />
          </GlowCard>
        )
      ) : null}

      <View style={styles.actionRow}>
        <ScalePressable
          onPress={() => setEditModalVisible(true)}
          style={[
            styles.btn,
            {
              backgroundColor: theme.colors.surface.elevated,
              borderColor: theme.colors.border.hairline,
            },
          ]}
        >
          <Edit3 size={18} color={theme.colors.text.primary} />
          <Text
            style={{
              color: theme.colors.text.primary,
              fontFamily: theme.fontBold,
              fontSize: 15,
            }}
          >
            {t('home.edit')}
          </Text>
        </ScalePressable>

        <ScalePressable
          haptic="none"
          onPress={handleDelete}
          style={[
            styles.btn,
            {
              backgroundColor: theme.colors.glow.dangerSoft,
              borderColor: 'rgba(255, 107, 107, 0.30)',
            },
          ]}
        >
          <Trash2 size={18} color={theme.colors.status.danger} />
          <Text
            style={{
              color: theme.colors.status.danger,
              fontFamily: theme.fontBold,
              fontSize: 15,
            }}
          >
            {t('common.delete')}
          </Text>
        </ScalePressable>
      </View>

      <ManualFxOverrideModal
        visible={fxModalVisible}
        transactionId={tx.id}
        onClose={() => setFxModalVisible(false)}
      />

      <TransactionFormModal
        visible={editModalVisible}
        mode="edit"
        editingTransaction={tx}
        onClose={() => setEditModalVisible(false)}
      />
    </ScrollView>
  );
}

function DetailRow({
  label,
  value,
  muted,
  redacted,
  seed,
}: {
  label: string;
  value: string;
  muted?: boolean;
  redacted?: boolean;
  seed?: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.detailRow}>
      <Text style={{ color: theme.colors.text.muted, fontSize: 13 }}>
        {label}
      </Text>
      {redacted ? (
        <RedactedTextBar seed={seed ?? label} height={12} width={110} subtle={muted} />
      ) : (
        <Text
          style={{
            color: muted ? theme.colors.text.muted : theme.colors.text.primary,
            fontFamily: muted ? theme.fontRegular : theme.fontSemiBold,
            fontSize: 14,
            flexShrink: 1,
            textAlign: 'right',
          }}
        >
          {value}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, gap: 16, paddingBottom: 48 },
  heroCard: { padding: 20, gap: 14 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  fxMeta: {
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    gap: 3,
  },
  metaList: {
    gap: 10,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  fxOverrideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 16,
    minHeight: 54,
  },
  receiptCard: { padding: 14 },
  receiptImg: { width: '100%', height: 280, borderRadius: 12 },
  actionRow: { flexDirection: 'row', gap: 12 },
  btn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 54,
    borderRadius: 16,
    borderWidth: 1,
  },
});
