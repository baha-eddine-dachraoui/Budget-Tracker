import { computeProjectSpentThreshold } from '@domain/ledger';
import { isAiAddedTransactionId } from '@infra/mcp/mcpTypes';
import { LtrToken } from '@ui/components/LtrToken';
import { MoneyText } from '@ui/components/MoneyText';
import {
  AiOriginBadge,
  CategoryBadge,
  GlowCard,
  ProgressRing,
  ScalePressable,
} from '@ui/components/MotionPrimitives';
import { ProjectFormModal } from '@ui/components/ProjectFormModal';
import {
  RedactedTextBar,
  StealthTxBadge,
  VaultAmountMask,
} from '@ui/components/PrivacyMask';
import { TransactionFormModal } from '@ui/components/TransactionFormModal';
import { TransferModal } from '@ui/components/TransferModal';
import { useLedger } from '@ui/state/LedgerContext';
import { useTheme } from '@ui/theme/ThemeProvider';
import { SHADOWS } from '@ui/theme/tokens';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Archive, ArrowLeftRight, Edit3, Plus } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, StyleSheet, Text, View } from 'react-native';

export default function ProjectDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const {
    accounts,
    categories,
    transactions,
    settings,
    defaultCurrency,
    privacyHidden,
    setProjectArchived,
  } = useLedger();

  const [editVisible, setEditVisible] = useState(false);
  const [transferVisible, setTransferVisible] = useState(false);
  const [addTxVisible, setAddTxVisible] = useState(false);

  const project = accounts.find((a) => a.id === id);
  const projectTxs = useMemo(
    () => transactions.filter((tx) => tx.accountId === id),
    [transactions, id]
  );
  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  if (!project) {
    return (
      <View
        style={[
          styles.empty,
          { backgroundColor: theme.colors.surface.canvas },
        ]}
      >
        <Text style={{ color: theme.colors.text.muted, fontSize: 15 }}>
          {t('projects.notFound')}
        </Text>
      </View>
    );
  }

  const threshold = computeProjectSpentThreshold(
    project.totalFundedMillimes,
    project.totalSpentMillimes,
    project.budgetAlertPct
  );

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.surface.canvas },
      ]}
    >
      <Stack.Screen
        options={{
          title: privacyHidden
            ? t('privacy.shieldedProjectHeader')
            : `@${project.slug}`,
        }}
      />
      <FlatList
        data={projectTxs}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <GlowCard
            tone={privacyHidden ? 'green' : threshold.breached ? 'amber' : 'green'}
            style={styles.hero}
          >
            <View style={styles.heroTop}>
              <View style={{ flex: 1, gap: 4 }}>
                {privacyHidden ? (
                  <View style={{ gap: 6, marginBottom: 4 }}>
                    <RedactedTextBar
                      seed={`${project.id}-hdr-name`}
                      height={20}
                      minPct={50}
                      maxPct={76}
                    />
                    <RedactedTextBar
                      seed={`${project.id}-hdr-slug`}
                      height={12}
                      minPct={26}
                      maxPct={44}
                      subtle
                    />
                  </View>
                ) : (
                  <>
                    <Text
                      style={{
                        color: theme.colors.text.primary,
                        fontFamily: theme.fontBold,
                        fontSize: 22,
                      }}
                    >
                      {project.name}
                    </Text>
                    <LtrToken
                      style={{
                        color: theme.colors.accent.primary,
                        fontFamily: theme.fontBold,
                        fontSize: 14,
                      }}
                    >
                      @{project.slug}
                    </LtrToken>
                  </>
                )}
                <MoneyText
                  minor={project.balanceMillimes}
                  locale={settings.language}
                  provisional={project.provisionalCount > 0}
                  hero
                  style={{ fontSize: 34, marginTop: 4 }}
                />
              </View>
              <ProgressRing
                percent={privacyHidden ? 0 : threshold.spentPctDisplay}
                size={72}
                strokeWidth={7}
                tone={privacyHidden ? 'green' : threshold.breached ? 'amber' : 'green'}
                centerLabel={
                  privacyHidden
                    ? '••%'
                    : threshold.spentPctDisplay > 999
                      ? t('projects.overBudget')
                      : `${Math.round(threshold.spentPctDisplay)}%`
                }
              />
            </View>

            <View
              style={[
                styles.track,
                { backgroundColor: theme.colors.surface.inset },
              ]}
            >
              <View
                style={[
                  styles.fill,
                  {
                    width: privacyHidden
                      ? '0%'
                      : `${Math.min(100, Math.max(0, threshold.spentPctDisplay))}%`,
                    backgroundColor: threshold.breached
                      ? theme.colors.status.warning
                      : theme.colors.accent.primary,
                  },
                ]}
              />
            </View>

            <View style={styles.heroMetaRow}>
              <Text style={{ color: theme.colors.text.muted, fontSize: 13 }}>
                {t('projects.spent')}:{' '}
                {privacyHidden ? '••%' : `${threshold.spentPctDisplay}%`} ·{' '}
                {t('projects.netFunded')}:
              </Text>
              <MoneyText
                minor={project.totalFundedMillimes}
                locale={settings.language}
                tone="positive"
                style={{ fontSize: 13 }}
              />
            </View>

            <View style={styles.actions}>
              {!project.archivedAt ? (
                <>
                  <ScalePressable
                    testID="project-add-tx-btn"
                    onPress={() => setAddTxVisible(true)}
                    style={[
                      styles.actionBtn,
                      SHADOWS.accentGlow,
                      { backgroundColor: theme.colors.accent.primary },
                    ]}
                  >
                    <Plus size={16} color={theme.colors.text.onAccent} strokeWidth={2.5} />
                    <Text
                      style={{
                        color: theme.colors.text.onAccent,
                        fontFamily: theme.fontBold,
                        fontSize: 14,
                      }}
                    >
                      {t('home.addEntryShort')}
                    </Text>
                  </ScalePressable>
                  <ScalePressable
                    onPress={() => setTransferVisible(true)}
                    style={[
                      styles.actionBtn,
                      {
                        backgroundColor: theme.colors.surface.inset,
                        borderColor: theme.colors.border.hairline,
                        borderWidth: 1,
                      },
                    ]}
                  >
                    <ArrowLeftRight size={16} color={theme.colors.accent.primary} />
                    <Text
                      style={{
                        color: theme.colors.text.primary,
                        fontFamily: theme.fontSemiBold,
                        fontSize: 14,
                      }}
                    >
                      {t('projects.transferToProject')}
                    </Text>
                  </ScalePressable>
                </>
              ) : null}

              <ScalePressable
                onPress={() => setEditVisible(true)}
                style={[
                  styles.actionBtn,
                  {
                    backgroundColor: theme.colors.surface.inset,
                    borderColor: theme.colors.border.hairline,
                    borderWidth: 1,
                  },
                ]}
              >
                <Edit3 size={16} color={theme.colors.text.primary} />
                <Text
                  style={{
                    color: theme.colors.text.primary,
                    fontFamily: theme.fontSemiBold,
                    fontSize: 14,
                  }}
                >
                  {t('home.edit')}
                </Text>
              </ScalePressable>

              <ScalePressable
                onPress={() =>
                  void setProjectArchived(project.id, project.archivedAt === null)
                }
                style={[
                  styles.actionBtn,
                  {
                    backgroundColor: theme.colors.surface.inset,
                    borderColor: theme.colors.border.hairline,
                    borderWidth: 1,
                  },
                ]}
              >
                <Archive size={16} color={theme.colors.text.muted} />
                <Text
                  style={{
                    color: theme.colors.text.muted,
                    fontFamily: theme.fontSemiBold,
                    fontSize: 14,
                  }}
                >
                  {project.archivedAt
                    ? t('projects.unarchive')
                    : t('projects.archive')}
                </Text>
              </ScalePressable>
            </View>
          </GlowCard>
        }
        renderItem={({ item }) => {
          const cat = item.categoryId ? categoryById.get(item.categoryId) : undefined;
          const isOut =
            item.entryType === 'expense' || item.entryType === 'transfer_out';
          const isAi = isAiAddedTransactionId(item.id);
          const sameAsDefault = item.originalCurrency === defaultCurrency;
          const signedVal = sameAsDefault
            ? isOut
              ? -item.originalAmountMinor
              : item.originalAmountMinor
            : isOut
              ? -item.tndAmountMillimes
              : item.tndAmountMillimes;
          return (
            <ScalePressable
              scaleTo={0.985}
              onPress={() => router.push(`/transaction/${item.id}`)}
              style={[
                styles.rowCard,
                {
                  backgroundColor: theme.colors.surface.elevated,
                  borderColor: privacyHidden
                    ? theme.colors.border.hairline
                    : isAi
                      ? 'rgba(167, 139, 250, 0.36)'
                      : theme.colors.border.hairline,
                },
              ]}
            >
              {privacyHidden ? (
                <StealthTxBadge size={44} />
              ) : (
                <CategoryBadge
                  categorySlug={cat?.slug}
                  entryType={item.entryType}
                  size={44}
                />
              )}
              <View style={{ flex: 1, gap: 5 }}>
                {privacyHidden ? (
                  <>
                    <RedactedTextBar
                      seed={`${item.id}-ptx`}
                      height={14}
                      minPct={44}
                      maxPct={76}
                    />
                    <Text style={{ color: theme.colors.text.muted, fontSize: 12 }}>
                      {item.occurredLocalDate}
                    </Text>
                  </>
                ) : (
                  <>
                    <View style={styles.txTitleRow}>
                      <Text
                        numberOfLines={1}
                        style={{
                          color: theme.colors.text.primary,
                          fontFamily: theme.fontSemiBold,
                          fontSize: 16,
                          flexShrink: 1,
                        }}
                      >
                        {item.note || item.entryType}
                      </Text>
                      {isAi ? <AiOriginBadge /> : null}
                    </View>
                    <Text style={{ color: theme.colors.text.muted, fontSize: 13 }}>
                      {item.occurredLocalDate}
                    </Text>
                  </>
                )}
              </View>
              {privacyHidden ? (
                <VaultAmountMask fontSize={15} tone="muted" />
              ) : (
                <MoneyText
                  minor={signedVal}
                  currency={sameAsDefault ? item.originalCurrency : undefined}
                  locale={settings.language}
                  signed
                  provisional={!sameAsDefault && item.fxStatus === 'provisional'}
                  tone={isOut ? 'primary' : 'positive'}
                  style={{ fontSize: 16 }}
                />
              )}
            </ScalePressable>
          );
        }}
      />

      <ProjectFormModal
        visible={editVisible}
        editingProject={project}
        onClose={() => setEditVisible(false)}
      />

      <TransferModal
        visible={transferVisible}
        defaultProjectId={project.id}
        onClose={() => setTransferVisible(false)}
      />

      <TransactionFormModal
        visible={addTxVisible}
        mode="manual"
        defaultAccountId={project.id}
        onClose={() => setAddTxVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, gap: 10, paddingBottom: 32 },
  hero: { padding: 20, gap: 12, marginBottom: 6 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  track: { height: 8, borderRadius: 999, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 999 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 16,
    minHeight: 44,
    borderRadius: 14,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 16,
    borderWidth: 1,
  },
  txTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
});
