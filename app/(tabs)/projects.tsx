import { computeProjectSpentThreshold } from '@domain/ledger';
import { LtrToken } from '@ui/components/LtrToken';
import { MoneyText } from '@ui/components/MoneyText';
import {
  GlowCard,
  ProgressRing,
  ScalePressable,
  ScreenEntrance,
} from '@ui/components/MotionPrimitives';
import { ProjectFormModal } from '@ui/components/ProjectFormModal';
import { RedactedTextBar } from '@ui/components/PrivacyMask';
import { useLedger } from '@ui/state/LedgerContext';
import { useTheme } from '@ui/theme/ThemeProvider';
import { SHADOWS } from '@ui/theme/tokens';
import { useRouter } from 'expo-router';
import { FolderPlus, Plus } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function ProjectsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { accounts, settings, privacyHidden } = useLedger();

  const [createVisible, setCreateVisible] = useState(false);

  const projects = useMemo(
    () => accounts.filter((a) => a.kind === 'project'),
    [accounts]
  );

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.surface.canvas,
          paddingTop: insets.top,
        },
      ]}
    >
      <ScreenEntrance>
      <FlatList
        data={projects}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <ScalePressable
            testID="new-project-btn"
            onPress={() => setCreateVisible(true)}
            style={[
              styles.newBtn,
              SHADOWS.accentGlow,
              { backgroundColor: theme.colors.accent.primary },
            ]}
          >
            <Plus size={20} color={theme.colors.text.onAccent} strokeWidth={2.6} />
            <Text
              style={{
                color: theme.colors.text.onAccent,
                fontFamily: theme.fontBold,
                fontSize: 16,
              }}
            >
              {t('projects.newProject')}
            </Text>
          </ScalePressable>
        }
        ListEmptyComponent={
          <GlowCard style={styles.emptyCard}>
            <View
              style={[
                styles.emptyIcon,
                { backgroundColor: theme.colors.glow.greenSoft },
              ]}
            >
              <FolderPlus size={26} color={theme.colors.accent.primary} />
            </View>
            <Text
              style={{
                color: theme.colors.text.primary,
                fontFamily: theme.fontBold,
                fontSize: 16,
              }}
            >
              {t('projects.emptyTitle')}
            </Text>
            <Text
              style={{
                color: theme.colors.text.muted,
                textAlign: 'center',
                fontSize: 14,
                lineHeight: 20,
              }}
            >
              {t('projects.empty')}
            </Text>
          </GlowCard>
        }
        renderItem={({ item }) => {
          const threshold = computeProjectSpentThreshold(
            item.totalFundedMillimes,
            item.totalSpentMillimes,
            item.budgetAlertPct
          );
          const ringTone = threshold.breached ? 'amber' : 'green';
          const barColor = threshold.breached
            ? theme.colors.status.warning
            : theme.colors.accent.primary;

          return (
            <ScalePressable
              testID={`project-card-${item.slug}`}
              scaleTo={0.985}
              onPress={() => router.push(`/project/${item.id}`)}
            >
              <GlowCard
                tone={threshold.breached ? 'amber' : 'green'}
                style={[
                  styles.card,
                  { opacity: item.archivedAt ? 0.6 : 1 },
                ]}
              >
                <View style={styles.cardTop}>
                  <View style={styles.cardLeft}>
                    {privacyHidden ? (
                      <View style={{ gap: 6, marginBottom: 4 }}>
                        <RedactedTextBar
                          seed={`${item.id}-pname`}
                          height={17}
                          minPct={48}
                          maxPct={76}
                        />
                        <RedactedTextBar
                          seed={`${item.id}-pslug`}
                          height={11}
                          minPct={24}
                          maxPct={42}
                          subtle
                        />
                      </View>
                    ) : (
                      <View style={styles.nameRow}>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: theme.colors.text.primary,
                            fontFamily: theme.fontBold,
                            fontSize: 19,
                          }}
                        >
                          {item.name}
                        </Text>
                        <View
                          style={[
                            styles.slugBadge,
                            {
                              backgroundColor: theme.colors.glow.greenSoft,
                              borderColor: theme.colors.border.glowGreen,
                            },
                          ]}
                        >
                          <LtrToken
                            style={{
                              color: theme.colors.accent.primary,
                              fontFamily: theme.fontBold,
                              fontSize: 12,
                            }}
                          >
                            @{item.slug}
                          </LtrToken>
                        </View>
                      </View>
                    )}

                    <MoneyText
                      minor={item.balanceMillimes}
                      locale={settings.language}
                      provisional={item.provisionalCount > 0}
                      style={{ fontSize: 26, marginTop: 4 }}
                    />
                  </View>

                  <ProgressRing
                    percent={privacyHidden ? 0 : threshold.spentPctDisplay}
                    size={62}
                    strokeWidth={6}
                    tone={privacyHidden ? 'green' : ringTone}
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
                    styles.progressTrack,
                    { backgroundColor: theme.colors.surface.inset },
                  ]}
                >
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: privacyHidden
                          ? '0%'
                          : `${Math.min(100, Math.max(0, threshold.spentPctDisplay))}%`,
                        backgroundColor: barColor,
                      },
                    ]}
                  />
                </View>

                <View style={styles.metaFooter}>
                  <View style={styles.metaMetricRow}>
                    <Text style={{ color: theme.colors.text.muted, fontSize: 13 }}>
                      {t('projects.spent')}:
                    </Text>
                    <MoneyText
                      minor={item.totalSpentMillimes}
                      locale={settings.language}
                      tone="primary"
                      style={{ fontSize: 13 }}
                    />
                  </View>
                  <View style={styles.metaMetricRow}>
                    <Text style={{ color: theme.colors.text.muted, fontSize: 13 }}>
                      {t('projects.netFunded')}:
                    </Text>
                    <MoneyText
                      minor={item.totalFundedMillimes}
                      locale={settings.language}
                      tone="positive"
                      style={{ fontSize: 13 }}
                    />
                  </View>
                </View>
              </GlowCard>
            </ScalePressable>
          );
        }}
      />

      <ProjectFormModal
        visible={createVisible}
        onClose={() => setCreateVisible(false)}
      />
      </ScreenEntrance>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: 16, gap: 14, paddingBottom: 32 },
  newBtn: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 16,
    marginBottom: 2,
  },
  emptyCard: {
    padding: 28,
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
  },
  emptyIcon: {
    width: 54,
    height: 54,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    padding: 18,
    gap: 14,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  cardLeft: {
    flex: 1,
    gap: 4,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  slugBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  metaFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  metaMetricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
