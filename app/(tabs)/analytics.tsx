import { computeAnalyticsFromRollups } from '@domain/analytics/projections';
import type { AnalyticsRollupRow, AnalyticsScope } from '@domain/types';
import { feedback } from '@infra/feedback/feedbackEngine';
import { AnalyticsCharts } from '@ui/charts/AnalyticsCharts';
import { LtrToken } from '@ui/components/LtrToken';
import { MoneyText } from '@ui/components/MoneyText';
import { GlowCard, ScreenEntrance, SegmentedPillBar } from '@ui/components/MotionPrimitives';
import { RedactedTextBar } from '@ui/components/PrivacyMask';
import { formatLocalDate, useLedger } from '@ui/state/LedgerContext';
import { useTheme } from '@ui/theme/ThemeProvider';
import { SHADOWS } from '@ui/theme/tokens';
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type PeriodKey = 'day' | 'week' | 'month';

function computeDateRange(period: PeriodKey): {
  startLocalDate: string;
  endLocalDate: string;
  todayLocalDate: string;
} {
  const now = new Date();
  const todayLocalDate = formatLocalDate(now);
  if (period === 'day') {
    return { startLocalDate: todayLocalDate, endLocalDate: todayLocalDate, todayLocalDate };
  }
  if (period === 'week') {
    const start = new Date(now);
    const day = start.getDay() || 7;
    start.setDate(start.getDate() - (day - 1));
    return { startLocalDate: formatLocalDate(start), endLocalDate: todayLocalDate, todayLocalDate };
  }
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  return { startLocalDate: formatLocalDate(start), endLocalDate: todayLocalDate, todayLocalDate };
}

export default function AnalyticsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { accounts, categories, settings, privacyHidden, repo, transactions } = useLedger();

  const [scope, setScope] = useState<AnalyticsScope>({ kind: 'combined' });
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [rollups, setRollups] = useState<AnalyticsRollupRow[]>([]);

  const range = useMemo(() => computeDateRange(period), [period]);
  const mainAccount = useMemo(
    () => accounts.find((a) => a.kind === 'main'),
    [accounts]
  );

  const categoryLabels = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of categories) {
      map[c.id] = c.customLabel ?? t(`categories.${c.slug}`, { defaultValue: c.slug });
    }
    return map;
  }, [categories, t]);

  useEffect(() => {
    if (!repo) return;
    let active = true;
    const accountId =
      scope.kind === 'main'
        ? mainAccount?.id
        : scope.kind === 'project'
          ? scope.projectId
          : undefined;
    void repo
      .getAnalyticsRollups({
        startLocalDate: range.startLocalDate,
        endLocalDate: range.endLocalDate,
        accountId,
      })
      .then((rows) => {
        if (active) setRollups(rows);
      });
    return () => {
      active = false;
    };
  }, [repo, range, scope, mainAccount?.id, transactions]);

  const projection = useMemo(
    () =>
      computeAnalyticsFromRollups(
        rollups,
        scope,
        range,
        categoryLabels,
        mainAccount?.id ?? 'acc-main',
        {
          other: t('categories.other'),
          income: t('categories.income'),
        }
      ),
    [rollups, scope, range, categoryLabels, mainAccount?.id, t]
  );

  const projects = accounts.filter((a) => a.kind === 'project');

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
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
      {/* Scope Pill Strip */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.segmentRow}
      >
        <Pressable
          testID="scope-combined"
          onPress={() => {
            feedback.select();
            setScope({ kind: 'combined' });
          }}
          style={[
            styles.segBtn,
            scope.kind === 'combined' && SHADOWS.accentGlow,
            {
              backgroundColor:
                scope.kind === 'combined'
                  ? theme.colors.accent.primary
                  : theme.colors.surface.elevated,
              borderColor:
                scope.kind === 'combined'
                  ? theme.colors.accent.primary
                  : theme.colors.border.hairline,
            },
          ]}
        >
          <Text
            style={{
              color:
                scope.kind === 'combined'
                  ? theme.colors.text.onAccent
                  : theme.colors.text.primary,
              fontFamily: theme.fontBold,
              fontSize: 14,
            }}
          >
            {t('analytics.combined')}
          </Text>
        </Pressable>

        <Pressable
          testID="scope-main"
          onPress={() => {
            feedback.select();
            setScope({ kind: 'main' });
          }}
          style={[
            styles.segBtn,
            scope.kind === 'main' && SHADOWS.accentGlow,
            {
              backgroundColor:
                scope.kind === 'main'
                  ? theme.colors.accent.primary
                  : theme.colors.surface.elevated,
              borderColor:
                scope.kind === 'main'
                  ? theme.colors.accent.primary
                  : theme.colors.border.hairline,
            },
          ]}
        >
          <Text
            style={{
              color:
                scope.kind === 'main'
                  ? theme.colors.text.onAccent
                  : theme.colors.text.primary,
              fontFamily: theme.fontBold,
              fontSize: 14,
            }}
          >
            {t('analytics.main')}
          </Text>
        </Pressable>

        {projects.map((p, idx) => {
          const active = scope.kind === 'project' && scope.projectId === p.id;
          return (
            <Pressable
              key={p.id}
              testID={`scope-project-${p.slug}`}
              onPress={() => {
                feedback.select();
                setScope({ kind: 'project', projectId: p.id });
              }}
              style={[
                styles.segBtn,
                active && SHADOWS.accentGlow,
                {
                  backgroundColor: active
                    ? theme.colors.accent.primary
                    : theme.colors.surface.elevated,
                  borderColor: active
                    ? theme.colors.accent.primary
                    : theme.colors.border.hairline,
                },
              ]}
            >
              <LtrToken
                style={{
                  color: active
                    ? theme.colors.text.onAccent
                    : theme.colors.text.primary,
                  fontFamily: theme.fontBold,
                  fontSize: 14,
                }}
              >
                {privacyHidden ? `#${idx + 1}` : `@${p.slug}`}
              </LtrToken>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Kalo-style Inset Period Switcher */}
      <SegmentedPillBar<PeriodKey>
        value={period}
        onChange={setPeriod}
        options={[
          { key: 'day', label: t('analytics.day') },
          { key: 'week', label: t('analytics.week') },
          { key: 'month', label: t('analytics.month') },
        ]}
      />

      {/* Bigger, Higher-Clarity 2x2 KPI Cards */}
      <View style={styles.kpiGrid}>
        <GlowCard style={styles.kpiCard}>
          <Text style={{ color: theme.colors.text.muted, fontSize: 13, fontFamily: theme.fontMedium }}>
            {t('analytics.spend')}
          </Text>
          <MoneyText
            testID="analytics-spend-value"
            minor={projection.totalSpendMillimes}
            locale={settings.language}
            provisional={projection.provisionalSpendMillimes > 0n}
            tone="negative"
            style={{ fontSize: 21 }}
          />
        </GlowCard>

        <GlowCard tone="green" style={styles.kpiCard}>
          <Text style={{ color: theme.colors.text.muted, fontSize: 13, fontFamily: theme.fontMedium }}>
            {t('analytics.inflow')}
          </Text>
          <MoneyText
            testID="analytics-inflow-value"
            minor={projection.totalInflowMillimes}
            locale={settings.language}
            provisional={projection.provisionalInflowMillimes > 0n}
            tone="positive"
            style={{ fontSize: 21 }}
          />
        </GlowCard>

        <GlowCard style={styles.kpiCard}>
          <Text style={{ color: theme.colors.text.muted, fontSize: 13, fontFamily: theme.fontMedium }}>
            {t('analytics.burnRate')}
          </Text>
          <MoneyText
            minor={projection.burnRateMillimesPerDay}
            locale={settings.language}
            style={{ fontSize: 19 }}
          />
        </GlowCard>

        <GlowCard style={styles.kpiCard}>
          <Text style={{ color: theme.colors.text.muted, fontSize: 13, fontFamily: theme.fontMedium }}>
            {scope.kind === 'combined'
              ? t('analytics.net')
              : t('analytics.netTransfers')}
          </Text>
          <MoneyText
            minor={
              scope.kind === 'combined'
                ? projection.netCashflowMillimes
                : projection.netTransfersMillimes
            }
            locale={settings.language}
            signed
            style={{ fontSize: 19 }}
          />
        </GlowCard>
      </View>

      {projection.provisionalSpendMillimes > 0n ||
      projection.provisionalInflowMillimes > 0n ? (
        <Text
          style={{
            color: theme.colors.status.warning,
            fontFamily: theme.fontMedium,
            fontSize: 13,
          }}
        >
          {t('analytics.provisionalNote')}
        </Text>
      ) : null}

      <AnalyticsCharts projection={projection} locale={settings.language} />

      {/* Top Suppliers */}
      {!privacyHidden && projection.bySupplier.length > 0 ? (
        <GlowCard style={styles.breakdownCard}>
          <Text
            style={{
              color: theme.colors.text.primary,
              fontFamily: theme.fontBold,
              fontSize: 15,
              marginBottom: 4,
            }}
          >
            {t('analytics.bySupplier')}
          </Text>
          {projection.bySupplier.slice(0, 5).map((item) => (
            <View key={item.key} style={styles.breakdownRow}>
              <Text style={{ color: theme.colors.text.primary, fontSize: 15, fontFamily: theme.fontMedium }}>
                {item.label}
              </Text>
              <MoneyText
                minor={item.totalMillimes}
                locale={settings.language}
                style={{ fontSize: 15 }}
              />
            </View>
          ))}
        </GlowCard>
      ) : privacyHidden && projection.bySupplier.length > 0 ? (
        <GlowCard style={styles.breakdownCard}>
          <Text
            style={{
              color: theme.colors.text.primary,
              fontFamily: theme.fontBold,
              fontSize: 15,
              marginBottom: 4,
            }}
          >
            {t('analytics.bySupplier')}
          </Text>
          {projection.bySupplier.slice(0, 3).map((item) => (
            <View key={item.key} style={styles.breakdownRow}>
              <RedactedTextBar seed={`sup-${item.key}`} height={13} width={120} />
              <MoneyText
                minor={item.totalMillimes}
                locale={settings.language}
                style={{ fontSize: 15 }}
              />
            </View>
          ))}
        </GlowCard>
      ) : null}

      {/* Top Places */}
      {!privacyHidden && projection.byPlace.length > 0 ? (
        <GlowCard style={styles.breakdownCard}>
          <Text
            style={{
              color: theme.colors.text.primary,
              fontFamily: theme.fontBold,
              fontSize: 15,
              marginBottom: 4,
            }}
          >
            {t('analytics.byPlace')}
          </Text>
          {projection.byPlace.slice(0, 5).map((item) => (
            <View key={item.key} style={styles.breakdownRow}>
              <Text style={{ color: theme.colors.text.primary, fontSize: 15, fontFamily: theme.fontMedium }}>
                {item.label}
              </Text>
              <MoneyText
                minor={item.totalMillimes}
                locale={settings.language}
                style={{ fontSize: 15 }}
              />
            </View>
          ))}
        </GlowCard>
      ) : privacyHidden && projection.byPlace.length > 0 ? (
        <GlowCard style={styles.breakdownCard}>
          <Text
            style={{
              color: theme.colors.text.primary,
              fontFamily: theme.fontBold,
              fontSize: 15,
              marginBottom: 4,
            }}
          >
            {t('analytics.byPlace')}
          </Text>
          {projection.byPlace.slice(0, 3).map((item) => (
            <View key={item.key} style={styles.breakdownRow}>
              <RedactedTextBar seed={`place-${item.key}`} height={13} width={110} />
              <MoneyText
                minor={item.totalMillimes}
                locale={settings.language}
                style={{ fontSize: 15 }}
              />
            </View>
          ))}
        </GlowCard>
      ) : null}

      {projection.totalSpendMillimes === 0n && projection.totalInflowMillimes === 0n ? (
        <Text
          style={{
            color: theme.colors.text.muted,
            textAlign: 'center',
            marginTop: 20,
            fontSize: 15,
          }}
        >
          {t('analytics.noData')}
        </Text>
      ) : null}
      </ScrollView>
      </ScreenEntrance>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 36 },
  segmentRow: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  segBtn: {
    paddingHorizontal: 18,
    minHeight: 40,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiCard: {
    width: '48%',
    padding: 16,
    gap: 8,
  },
  breakdownCard: { padding: 18, gap: 10 },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});
