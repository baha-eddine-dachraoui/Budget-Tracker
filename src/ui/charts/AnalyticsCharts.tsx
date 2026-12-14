import {
  CURRENCY_EXPONENT,
  convertFromTndMillimes,
  getRateMicrosForCurrency,
} from '@domain/money';
import type { AnalyticsProjection, AppLanguage, CurrencyCode } from '@domain/types';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import { LtrToken } from '../components/LtrToken';
import { MoneyText } from '../components/MoneyText';
import { GlowCard, ProgressRing } from '../components/MotionPrimitives';
import { StealthShieldCard } from '../components/PrivacyMask';
import { useLedger } from '../state/LedgerContext';
import { useTheme } from '../theme/ThemeProvider';
import { PALETTE } from '../theme/tokens';

interface AnalyticsChartsProps {
  projection: AnalyticsProjection;
  locale: AppLanguage;
}

const DONUT_COLORS = [
  PALETTE.neonGreen,
  PALETTE.warningAmber,
  PALETTE.skyBlue,
  PALETTE.violetSoft,
  PALETTE.coralSoft,
];

function formatShortScale(
  millimes: bigint,
  currency: CurrencyCode,
  rateMicros: bigint
): string {
  const minor = convertFromTndMillimes(millimes, currency, rateMicros);
  const scale = 10 ** CURRENCY_EXPONENT[currency];
  const val = Number(minor) / scale;
  if (val >= 1000) return `${(val / 1000).toFixed(1)}k`;
  if (val >= 10) return Math.round(val).toString();
  return val.toFixed(1);
}

export function AnalyticsCharts({ projection, locale }: AnalyticsChartsProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { defaultCurrency, fxRates, privacyHidden, requestPrivacyToggle } = useLedger();

  if (privacyHidden) {
    return (
      <StealthShieldCard
        testID="analytics-privacy-shield"
        title={t('privacy.analyticsShieldTitle')}
        body={t('privacy.analyticsShieldBody')}
        actionLabel={t('privacy.revealAction')}
        onRevealPress={() => void requestPrivacyToggle()}
      />
    );
  }

  const rateMicros = getRateMicrosForCurrency(defaultCurrency, fxRates);
  const series = projection.dailySpendSeries.slice(-10);

  const maxSpend = series.reduce(
    (acc, pt) => (pt.spendMillimes > acc ? pt.spendMillimes : acc),
    0n
  );
  const maxAny = maxSpend > 0n ? maxSpend : 1n;

  const peakPoint = series.reduce<(typeof series)[number] | null>((best, pt) => {
    if (pt.spendMillimes <= 0n) return best;
    if (!best || pt.spendMillimes > best.spendMillimes) return pt;
    return best;
  }, null);

  const avgSpendMillimes =
    series.length > 0
      ? series.reduce((acc, p) => acc + p.spendMillimes, 0n) / BigInt(series.length)
      : 0n;

  // Bar Chart Geometry (Kalo-inspired glowing gradient vertical bars + dashed avg line + right Y scale)
  const barChartH = 178;
  const plotLeft = 10;
  const plotRight = 276;
  const plotTop = 14;
  const plotBottom = 146;
  const plotH = plotBottom - plotTop;
  const svgW = 324;
  const slotW = (plotRight - plotLeft) / Math.max(series.length, 1);
  const barW = Math.max(12, Math.min(24, slotW * 0.44));
  const avgY =
    maxAny > 0n
      ? plotBottom - Number((avgSpendMillimes * BigInt(plotH)) / maxAny)
      : plotBottom;

  // Trend Line Geometry (cumulative net or daily spend trajectory)
  const trendChartH = 148;
  const trendTop = 16;
  const trendBottom = 118;
  const trendH = trendBottom - trendTop;
  const trendPoints = series.map((pt, idx) => {
    const cx =
      series.length === 1
        ? (plotLeft + plotRight) / 2
        : plotLeft + 14 + (idx * (plotRight - plotLeft - 28)) / (series.length - 1);
    const ratio = maxAny > 0n ? Number((pt.spendMillimes * 1000n) / maxAny) / 1000 : 0;
    const cy = trendBottom - ratio * trendH;
    return { x: cx, y: cy, date: pt.date, val: pt.spendMillimes };
  });

  const linePath = trendPoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    trendPoints.length > 1
      ? `${linePath} L ${trendPoints[trendPoints.length - 1]!.x.toFixed(1)} ${trendBottom} L ${trendPoints[0]!.x.toFixed(1)} ${trendBottom} Z`
      : '';

  // Donut Ring Geometry (Top categories)
  const topCategories = projection.byCategory.slice(0, 4);
  const donutSize = 96;
  const donutStroke = 12;
  const donutR = (donutSize - donutStroke) / 2;
  const donutCirc = 2 * Math.PI * donutR;

  const topCat = projection.byCategory[0] ?? null;

  return (
    <View style={styles.container}>
      {/* 1. Kalo-Inspired Glowing Gradient Bar Chart */}
      {series.length > 0 ? (
        <GlowCard tone="green" style={styles.chartCard}>
          <View style={styles.cardHeaderRow}>
            <View>
              <Text style={{ color: theme.colors.text.muted, fontSize: 13, fontFamily: theme.fontMedium }}>
                {t('analytics.dailySpending')}
              </Text>
              <View style={styles.heroMetricInline}>
                <MoneyText
                  minor={projection.burnRateMillimesPerDay}
                  locale={locale}
                  style={{ fontSize: 26 }}
                />
                <Text style={{ color: theme.colors.text.muted, fontSize: 13 }}>
                  {t('analytics.perDayAvg')}
                </Text>
              </View>
            </View>

            {peakPoint ? (
              <View style={styles.deltaCol}>
                <View
                  style={[
                    styles.deltaPill,
                    {
                      backgroundColor: theme.colors.glow.amberSoft,
                      borderColor: theme.colors.border.glowAmber,
                    },
                  ]}
                >
                  <LtrToken
                    style={{
                      color: theme.colors.status.warning,
                      fontFamily: theme.fontBold,
                      fontSize: 12,
                    }}
                  >
                    {t('analytics.peak', {
                      amount: formatShortScale(
                        peakPoint.spendMillimes,
                        defaultCurrency,
                        rateMicros
                      ),
                    })}
                  </LtrToken>
                </View>
                <Text style={{ color: theme.colors.text.muted, fontSize: 11 }}>
                  {peakPoint.date.slice(5)}
                </Text>
              </View>
            ) : null}
          </View>

          <Svg width="100%" height={barChartH} viewBox={`0 0 ${svgW} ${barChartH}`}>
            <Defs>
              <LinearGradient id="barGreenGrad" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={PALETTE.limeBright} />
                <Stop offset="55%" stopColor={PALETTE.neonGreen} />
                <Stop offset="100%" stopColor="#265412" />
              </LinearGradient>
              <LinearGradient id="barPeakGrad" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor="#FFE17D" />
                <Stop offset="55%" stopColor={PALETTE.warningAmber} />
                <Stop offset="100%" stopColor="#8A520B" />
              </LinearGradient>
              <LinearGradient id="barPeakHalo" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={PALETTE.warningAmber} stopOpacity="0.34" />
                <Stop offset="100%" stopColor={PALETTE.warningAmber} stopOpacity="0" />
              </LinearGradient>
            </Defs>

            {/* Horizontal subtle reference gridlines + Y-axis labels */}
            {[1, 0.5, 0].map((frac, idx) => {
              const y = plotBottom - frac * plotH;
              const val = (maxAny * BigInt(Math.round(frac * 100))) / 100n;
              return (
                <React.Fragment key={idx}>
                  <Line
                    x1={plotLeft}
                    y1={y}
                    x2={plotRight}
                    y2={y}
                    stroke="rgba(255,255,255,0.06)"
                    strokeWidth={1}
                  />
                  <SvgText
                    x={plotRight + 8}
                    y={y + 4}
                    fontSize={10}
                    fill={theme.colors.text.muted}
                  >
                    {frac === 0
                      ? '0'
                      : formatShortScale(val, defaultCurrency, rateMicros)}
                  </SvgText>
                </React.Fragment>
              );
            })}

            {/* Dashed Average Reference Line */}
            {avgSpendMillimes > 0n ? (
              <Line
                x1={plotLeft}
                y1={avgY}
                x2={plotRight}
                y2={avgY}
                stroke="rgba(255,255,255,0.28)"
                strokeDasharray="3 4"
                strokeWidth={1}
              />
            ) : null}

            {/* Bars */}
            {series.map((pt, idx) => {
              const cx = plotLeft + idx * slotW + slotW / 2;
              const rawH =
                maxAny > 0n
                  ? Number((pt.spendMillimes * BigInt(plotH)) / maxAny)
                  : 0;
              const h = pt.spendMillimes > 0n ? Math.max(8, rawH) : 4;
              const y = plotBottom - h;
              const isPeak =
                maxSpend > 0n && pt.spendMillimes === maxSpend && series.length > 1;
              return (
                <React.Fragment key={pt.date}>
                  {isPeak ? (
                    <Rect
                      x={cx - barW / 2 - 5}
                      y={Math.max(plotTop, y - 4)}
                      width={barW + 10}
                      height={h + 6}
                      rx={8}
                      fill="url(#barPeakHalo)"
                    />
                  ) : null}
                  <Rect
                    x={cx - barW / 2}
                    y={y}
                    width={barW}
                    height={h}
                    rx={6}
                    fill={
                      pt.spendMillimes === 0n
                        ? 'rgba(255,255,255,0.08)'
                        : isPeak
                          ? 'url(#barPeakGrad)'
                          : 'url(#barGreenGrad)'
                    }
                  />
                  <SvgText
                    x={cx}
                    y={barChartH - 8}
                    fontSize={10}
                    fill={isPeak ? PALETTE.warningAmber : theme.colors.text.muted}
                    fontWeight={isPeak ? '700' : '500'}
                    textAnchor="middle"
                  >
                    {pt.date.slice(5)}
                  </SvgText>
                </React.Fragment>
              );
            })}
          </Svg>
        </GlowCard>
      ) : null}

      {/* 2. Glowing Spending Trend Line Card */}
      {trendPoints.length > 1 ? (
        <GlowCard style={styles.chartCard}>
          <View style={styles.cardHeaderRow}>
            <View>
              <Text style={{ color: theme.colors.text.muted, fontSize: 13, fontFamily: theme.fontMedium }}>
                {t('analytics.spendTrend')}
              </Text>
              <MoneyText
                minor={projection.totalSpendMillimes}
                locale={locale}
                style={{ fontSize: 24, marginTop: 2 }}
              />
            </View>
            <View
              style={[
                styles.deltaPill,
                {
                  backgroundColor: theme.colors.glow.greenSoft,
                  borderColor: theme.colors.border.glowGreen,
                },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.accent.primary,
                  fontFamily: theme.fontBold,
                  fontSize: 12,
                }}
              >
                {t('analytics.windowDays', { days: series.length })}
              </Text>
            </View>
          </View>

          <Svg width="100%" height={trendChartH} viewBox={`0 0 ${svgW} ${trendChartH}`}>
            <Defs>
              <LinearGradient id="trendAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={PALETTE.neonGreen} stopOpacity="0.26" />
                <Stop offset="100%" stopColor={PALETTE.neonGreen} stopOpacity="0" />
              </LinearGradient>
            </Defs>
            {areaPath ? <Path d={areaPath} fill="url(#trendAreaGrad)" /> : null}
            {/* Subtle glow stroke behind main line */}
            <Path
              d={linePath}
              fill="none"
              stroke="rgba(93, 214, 44, 0.28)"
              strokeWidth={7}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Path
              d={linePath}
              fill="none"
              stroke={PALETTE.limeBright}
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {trendPoints.map((pt, i) => (
              <React.Fragment key={pt.date}>
                <Circle
                  cx={pt.x}
                  cy={pt.y}
                  r={6}
                  fill="rgba(132, 240, 78, 0.24)"
                />
                <Circle
                  cx={pt.x}
                  cy={pt.y}
                  r={3.5}
                  fill={PALETTE.limeBright}
                />
                {i === 0 || i === trendPoints.length - 1 || i % 2 === 0 ? (
                  <SvgText
                    x={pt.x}
                    y={trendChartH - 6}
                    fontSize={10}
                    fill={theme.colors.text.muted}
                    textAnchor="middle"
                  >
                    {pt.date.slice(5)}
                  </SvgText>
                ) : null}
              </React.Fragment>
            ))}
          </Svg>
        </GlowCard>
      ) : null}

      {/* 3. Kalo-Style Insights Pair: Glowing Category Donut + Top Category Ring */}
      {topCategories.length > 0 ? (
        <View style={styles.insightsGrid}>
          <GlowCard style={styles.donutCard}>
            <Text
              style={{
                color: theme.colors.text.primary,
                fontFamily: theme.fontBold,
                fontSize: 15,
              }}
            >
              {t('analytics.byCategory')}
            </Text>

            <View style={styles.donutBody}>
              <Svg width={donutSize} height={donutSize}>
                <Circle
                  cx={donutSize / 2}
                  cy={donutSize / 2}
                  r={donutR}
                  stroke="rgba(255,255,255,0.07)"
                  strokeWidth={donutStroke}
                  fill="none"
                />
                {(() => {
                  let offsetPct = 0;
                  return topCategories.map((cat, idx) => {
                    const segPct = Math.max(2, cat.sharePct);
                    const dashLen = (segPct / 100) * donutCirc;
                    const dashGap = Math.max(0, donutCirc - dashLen);
                    const rotation = -90 + (offsetPct / 100) * 360;
                    offsetPct += segPct;
                    return (
                      <Circle
                        key={cat.key}
                        cx={donutSize / 2}
                        cy={donutSize / 2}
                        r={donutR}
                        stroke={DONUT_COLORS[idx % DONUT_COLORS.length]}
                        strokeWidth={donutStroke}
                        strokeDasharray={`${Math.max(2, dashLen - 3)} ${dashGap + 3}`}
                        strokeLinecap="round"
                        fill="none"
                        rotation={rotation}
                        origin={`${donutSize / 2}, ${donutSize / 2}`}
                      />
                    );
                  });
                })()}
              </Svg>

              <View style={styles.donutLegend}>
                {topCategories.map((cat, idx) => (
                  <View key={cat.key} style={styles.legendRow}>
                    <View
                      style={[
                        styles.legendDot,
                        { backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] },
                      ]}
                    />
                    <Text
                      numberOfLines={1}
                      style={{
                        color: theme.colors.text.primary,
                        fontFamily: theme.fontMedium,
                        fontSize: 13,
                        flex: 1,
                      }}
                    >
                      {cat.label}
                    </Text>
                    <LtrToken
                      style={{
                        color: theme.colors.text.muted,
                        fontFamily: theme.fontSemiBold,
                        fontSize: 12,
                      }}
                    >
                      {Math.round(cat.sharePct)}%
                    </LtrToken>
                  </View>
                ))}
              </View>
            </View>
          </GlowCard>

          {topCat ? (
            <GlowCard tone="amber" style={styles.topCatCard}>
              <View style={styles.topCatRow}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text
                    style={{
                      color: theme.colors.text.muted,
                      fontFamily: theme.fontMedium,
                      fontSize: 12,
                    }}
                  >
                    {t('analytics.topCategory')}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{
                      color: theme.colors.text.primary,
                      fontFamily: theme.fontBold,
                      fontSize: 18,
                    }}
                  >
                    {topCat.label}
                  </Text>
                  <MoneyText
                    minor={topCat.totalMillimes}
                    locale={locale}
                    tone="warning"
                    style={{ fontSize: 15 }}
                  />
                </View>
                <ProgressRing
                  percent={topCat.sharePct}
                  size={68}
                  strokeWidth={6}
                  tone="amber"
                  centerLabel={`${Math.round(topCat.sharePct)}%`}
                />
              </View>
            </GlowCard>
          ) : null}
        </View>
      ) : null}

      {/* 4. Detailed Category Bars */}
      {projection.byCategory.length > 0 ? (
        <GlowCard style={styles.chartCard}>
          {projection.byCategory.slice(0, 6).map((item, idx) => (
            <View key={item.key} style={styles.barRow}>
              <View style={styles.barHeader}>
                <View style={styles.barLabelGroup}>
                  <View
                    style={[
                      styles.legendDot,
                      { backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] },
                    ]}
                  />
                  <Text
                    style={{
                      color: theme.colors.text.primary,
                      fontFamily: theme.fontSemiBold,
                      fontSize: 14,
                    }}
                  >
                    {item.label}
                  </Text>
                </View>
                <View style={styles.barValues}>
                  <LtrToken
                    style={{
                      color: theme.colors.text.muted,
                      fontFamily: theme.fontMedium,
                      fontSize: 12,
                    }}
                  >
                    {item.sharePct.toFixed(1)}%
                  </LtrToken>
                  <MoneyText
                    minor={item.totalMillimes}
                    locale={locale}
                    style={{ fontSize: 14 }}
                  />
                </View>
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
                      width: `${Math.min(100, Math.max(3, item.sharePct))}%`,
                      backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length],
                    },
                  ]}
                />
              </View>
            </View>
          ))}
        </GlowCard>
      ) : null}

      {/* 5. Income Streams & Sources Breakdown */}
      {projection.byIncomeSource.length > 0 ? (
        <GlowCard tone="green" style={styles.chartCard}>
          <Text
            style={{
              color: theme.colors.text.primary,
              fontFamily: theme.fontBold,
              fontSize: 16,
            }}
          >
            {t('analytics.byIncomeStream')}
          </Text>
          {projection.byIncomeSource.slice(0, 6).map((item) => (
            <View key={item.key} style={styles.barRow}>
              <View style={styles.barHeader}>
                <View style={styles.barLabelGroup}>
                  <View
                    style={[
                      styles.legendDot,
                      { backgroundColor: PALETTE.neonGreen },
                    ]}
                  />
                  <Text
                    style={{
                      color: theme.colors.text.primary,
                      fontFamily: theme.fontSemiBold,
                      fontSize: 14,
                    }}
                  >
                    {item.label}
                  </Text>
                </View>
                <View style={styles.barValues}>
                  <LtrToken
                    style={{
                      color: theme.colors.text.muted,
                      fontFamily: theme.fontMedium,
                      fontSize: 12,
                    }}
                  >
                    {item.sharePct.toFixed(1)}%
                  </LtrToken>
                  <MoneyText
                    minor={item.totalMillimes}
                    locale={locale}
                    tone="positive"
                    style={{ fontSize: 14 }}
                  />
                </View>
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
                      width: `${Math.min(100, Math.max(4, item.sharePct))}%`,
                      backgroundColor: PALETTE.neonGreen,
                    },
                  ]}
                />
              </View>
            </View>
          ))}
        </GlowCard>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 14 },
  chartCard: {
    padding: 18,
    gap: 12,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  heroMetricInline: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginTop: 2,
  },
  deltaCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  deltaPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  insightsGrid: {
    gap: 12,
  },
  donutCard: {
    padding: 18,
    gap: 14,
  },
  donutBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  donutLegend: {
    flex: 1,
    gap: 9,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  legendDot: {
    width: 9,
    height: 9,
    borderRadius: 999,
  },
  topCatCard: {
    padding: 18,
  },
  topCatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  barRow: { gap: 7 },
  barHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  barLabelGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  barValues: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  track: {
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 999,
  },
});
