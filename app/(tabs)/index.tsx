import {
  convertFromTndMillimes,
  formatMinorUnits,
  getRateMicrosForCurrency,
} from '@domain/money';
import type { Transaction, TransactionDraft } from '@domain/types';
import { feedback } from '@infra/feedback/feedbackEngine';
import { isAiAddedTransactionId } from '@infra/mcp/mcpTypes';
import { ChatCaptureBar } from '@ui/components/ChatCaptureBar';
import { LtrToken } from '@ui/components/LtrToken';
import { MoneyText } from '@ui/components/MoneyText';
import {
  AiOriginBadge,
  CategoryBadge,
  GlowCard,
  ScalePressable,
  ScreenEntrance,
  SegmentedPillBar,
} from '@ui/components/MotionPrimitives';
import { OcrReviewSheet } from '@ui/components/OcrReviewSheet';
import {
  PrivacyEyeButton,
  RedactedTextBar,
  StealthTxBadge,
  VaultAmountMask,
} from '@ui/components/PrivacyMask';
import { ProvisionalFxBanner } from '@ui/components/ProvisionalFxBanner';
import { TransactionFormModal } from '@ui/components/TransactionFormModal';
import { TransferModal } from '@ui/components/TransferModal';
import { formatLocalDate, useLedger } from '@ui/state/LedgerContext';
import { useTheme } from '@ui/theme/ThemeProvider';
import { PALETTE, SHADOWS } from '@ui/theme/tokens';
import { useRouter } from 'expo-router';
import {
  ArrowLeftRight,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react-native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

type HistoryFilter = 'all' | 'expense' | 'income' | 'transfer';

type FeedItem =
  | {
      kind: 'day_header';
      id: string;
      date: string;
      label: string;
      spendMillimes: bigint;
      inflowMillimes: bigint;
      count: number;
    }
  | {
      kind: 'tx';
      id: string;
      tx: Transaction;
    };

const HOURS_48_MS = 48 * 60 * 60 * 1000;

function formatDayHeading(
  localDate: string,
  todayStr: string,
  yesterdayStr: string,
  language: 'en' | 'fr' | 'ar',
  todayLabel: string,
  yesterdayLabel: string
): string {
  if (localDate === todayStr) return todayLabel;
  if (localDate === yesterdayStr) return yesterdayLabel;
  const parts = localDate.split('-').map(Number);
  if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    const localeTag =
      language === 'ar'
        ? 'ar-TN-u-nu-latn'
        : language === 'fr'
          ? 'fr-FR'
          : 'en-US';
    return d.toLocaleDateString(localeTag, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  }
  return localDate;
}

export default function HomeScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    accounts,
    categories,
    transactions,
    fxRates,
    provisionalTransactions,
    settings,
    defaultCurrency,
    privacyHidden,
    requestPrivacyToggle,
    refreshAll,
    refreshFxRates,
    settleFxNow,
    runReceiptOcr,
  } = useLedger();

  const [refreshing, setRefreshing] = useState(false);
  const [settlingFx, setSettlingFx] = useState(false);
  const [transferVisible, setTransferVisible] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (searchOpen) {
      const timer = setTimeout(() => {
        searchInputRef.current?.focus();
      }, 60);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [searchOpen]);
  const [txModalState, setTxModalState] = useState<{
    visible: boolean;
    mode: 'opening_balance' | 'manual' | 'edit';
    tx?: Transaction | null;
  }>({ visible: false, mode: 'manual', tx: null });
  const [ocrState, setOcrState] = useState<{
    visible: boolean;
    draft: TransactionDraft | null;
    imageUri: string | null;
  }>({ visible: false, draft: null, imageUri: null });

  const mainAccount = useMemo(
    () => accounts.find((a) => a.kind === 'main'),
    [accounts]
  );

  const combinedBalance = useMemo(
    () => accounts.reduce((acc, a) => acc + a.balanceMillimes, 0n),
    [accounts]
  );

  const accountById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );

  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const todayStr = formatLocalDate(new Date());
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterdayStr = formatLocalDate(yesterdayDate);

  const todaySpendMillimes = useMemo(() => {
    return transactions.reduce((sum, tx) => {
      if (tx.occurredLocalDate === todayStr && tx.entryType === 'expense') {
        return sum + tx.tndAmountMillimes;
      }
      return sum;
    }, 0n);
  }, [todayStr, transactions]);

  const hasStaleOver48h = useMemo(() => {
    const now = Date.now();
    return provisionalTransactions.some((tx) => now - tx.occurredAtUtcMs > HOURS_48_MS);
  }, [provisionalTransactions]);

  const filteredTransactions = useMemo(() => {
    const q = privacyHidden ? '' : searchQuery.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (historyFilter === 'expense' && tx.entryType !== 'expense') return false;
      if (
        historyFilter === 'income' &&
        tx.entryType !== 'income' &&
        tx.entryType !== 'opening_balance'
      ) {
        return false;
      }
      if (
        historyFilter === 'transfer' &&
        tx.entryType !== 'transfer_in' &&
        tx.entryType !== 'transfer_out'
      ) {
        return false;
      }
      if (!q) return true;
      const acc = accountById.get(tx.accountId);
      const cat = tx.categoryId ? categoryById.get(tx.categoryId) : undefined;
      const haystack = [
        tx.note,
        tx.rawInputText,
        tx.supplierName ?? '',
        tx.placeName ?? '',
        acc?.name ?? '',
        acc ? `@${acc.slug}` : '',
        cat?.customLabel ?? cat?.slug ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [transactions, historyFilter, searchQuery, privacyHidden, accountById, categoryById]);

  // Group history items cleanly by local date with daily spend / inflow totals
  const feedItems = useMemo<FeedItem[]>(() => {
    const items: FeedItem[] = [];
    const grouped = new Map<string, Transaction[]>();

    for (const tx of filteredTransactions) {
      const list = grouped.get(tx.occurredLocalDate);
      if (list) list.push(tx);
      else grouped.set(tx.occurredLocalDate, [tx]);
    }

    for (const [date, list] of grouped.entries()) {
      let spendMillimes = 0n;
      let inflowMillimes = 0n;
      for (const tx of list) {
        if (tx.entryType === 'expense') spendMillimes += tx.tndAmountMillimes;
        else if (tx.entryType === 'income' || tx.entryType === 'opening_balance') {
          inflowMillimes += tx.tndAmountMillimes;
        }
      }
      items.push({
        kind: 'day_header',
        id: `day-${date}`,
        date,
        label: formatDayHeading(
          date,
          todayStr,
          yesterdayStr,
          settings.language,
          t('home.today'),
          t('home.yesterday')
        ),
        spendMillimes,
        inflowMillimes,
        count: list.length,
      });
      for (const tx of list) {
        items.push({ kind: 'tx', id: tx.id, tx });
      }
    }
    return items;
  }, [filteredTransactions, todayStr, yesterdayStr]);

  const handleRefresh = async () => {
    setRefreshing(true);
    feedback.tap();
    try {
      await refreshFxRates(false);
      await refreshAll();
    } finally {
      setRefreshing(false);
    }
  };

  const handleSettleFx = async () => {
    setSettlingFx(true);
    try {
      const res = await settleFxNow();
      if (res.offlineOrFailed) {
        feedback.warning();
        Alert.alert(t('common.error'), t('home.fxOffline'));
      } else {
        feedback.confirm();
        Alert.alert(
          t('app.name'),
          t('home.fxSettledCount', { count: res.settledCount })
        );
      }
    } finally {
      setSettlingFx(false);
    }
  };

  const handleReceiptPicked = async (uri: string) => {
    try {
      const res = await runReceiptOcr(uri);
      feedback.select();
      setOcrState({
        visible: true,
        draft: res.draft,
        imageUri: res.savedImageUri,
      });
    } catch (err) {
      feedback.error();
      Alert.alert(
        t('common.error'),
        err instanceof Error ? err.message : String(err)
      );
    }
  };

  // Pass as a stable JSX element (NOT an inline function component) so FlatList
  // never unmounts/remounts the header TextInput on every keystroke!
  const headerElement = (
    <View style={styles.headerBlock}>
      {/* Luminous Hero Balance Card */}
      <GlowCard tone="green" style={styles.heroCardOuter}>
        {/* Edge-to-edge subtle vector ambient neon glow */}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg
            width="100%"
            height="100%"
            viewBox="0 0 360 220"
            preserveAspectRatio="none"
          >
            <Defs>
              <RadialGradient id="heroGlow" cx="84%" cy="14%" rx="62%" ry="76%">
                <Stop offset="0%" stopColor={PALETTE.neonGreen} stopOpacity="0.16" />
                <Stop offset="55%" stopColor={PALETTE.forestGreen} stopOpacity="0.05" />
                <Stop offset="100%" stopColor={PALETTE.charcoal} stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="360" height="220" fill="url(#heroGlow)" />
          </Svg>
        </View>

        <View style={styles.heroCard}>

        <View style={styles.heroTopRow}>
          <View style={styles.heroLabelRow}>
            <View
              style={[
                styles.heroDot,
                { backgroundColor: theme.colors.accent.primary },
              ]}
            />
            <Text
              style={{
                color: theme.colors.text.muted,
                fontFamily: theme.fontSemiBold,
                fontSize: 14,
              }}
            >
              {t('home.mainBalance')}
            </Text>
          </View>

          {privacyHidden ? (
            <View
              testID="privacy-active-badge"
              style={[
                styles.todayBadge,
                styles.privateBadgeRow,
                {
                  backgroundColor: theme.colors.glow.greenSoft,
                  borderColor: theme.colors.border.glowGreen,
                },
              ]}
            >
              <ShieldCheck size={13} color={theme.colors.accent.primary} strokeWidth={2.3} />
              <Text
                style={{
                  color: theme.colors.accent.primary,
                  fontFamily: theme.fontBold,
                  fontSize: 12,
                }}
              >
                {t('privacy.badgeActive')}
              </Text>
            </View>
          ) : todaySpendMillimes > 0n ? (
            <View
              style={[
                styles.todayBadge,
                {
                  backgroundColor: theme.colors.glow.amberSoft,
                  borderColor: theme.colors.border.glowAmber,
                },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.status.warning,
                  fontFamily: theme.fontSemiBold,
                  fontSize: 12,
                }}
              >
                {t('home.today')}{' '}
                {formatMinorUnits(
                  convertFromTndMillimes(
                    -todaySpendMillimes,
                    defaultCurrency,
                    getRateMicrosForCurrency(defaultCurrency, fxRates)
                  ),
                  defaultCurrency,
                  settings.language,
                  { signed: true }
                )}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.heroBalanceRow}>
          <View style={styles.heroBalanceWrap}>
            <MoneyText
              testID="main-balance-text"
              minor={mainAccount?.balanceMillimes ?? 0n}
              locale={settings.language}
              provisional={(mainAccount?.provisionalCount ?? 0) > 0}
              hero
              style={styles.heroBalance}
            />
          </View>
          <PrivacyEyeButton
            hidden={privacyHidden}
            accessibilityLabel={
              privacyHidden ? t('privacy.revealA11y') : t('privacy.hideA11y')
            }
            onPress={() => void requestPrivacyToggle()}
          />
        </View>

        <View style={styles.combinedPillRow}>
          <View
            style={[
              styles.combinedPill,
              {
                backgroundColor: theme.colors.glow.greenSoft,
                borderColor: theme.colors.border.glowGreen,
              },
            ]}
          >
            <Text
              style={{
                color: theme.colors.text.muted,
                fontFamily: theme.fontMedium,
                fontSize: 13,
              }}
            >
              {t('home.combinedNet')}:
            </Text>
            <MoneyText
              testID="combined-balance-text"
              minor={combinedBalance}
              locale={settings.language}
              tone="positive"
              style={{ fontSize: 14 }}
            />
          </View>
        </View>

        {/* 3 Large, Comfortable One-Thumb Quick Actions */}
        <View style={styles.quickActionsGrid}>
          <ScalePressable
            testID="home-opening-balance-btn"
            onPress={() =>
              setTxModalState({ visible: true, mode: 'opening_balance', tx: null })
            }
            style={[
              styles.actionTile,
              {
                backgroundColor: theme.colors.surface.inset,
                borderColor: theme.colors.border.hairline,
              },
            ]}
          >
            <View
              style={[
                styles.actionIconCircle,
                { backgroundColor: theme.colors.glow.greenSoft },
              ]}
            >
              <Wallet size={17} color={theme.colors.accent.primary} />
            </View>
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.text.primary,
                fontFamily: theme.fontSemiBold,
                fontSize: 12,
              }}
            >
              {t('home.openingShort')}
            </Text>
          </ScalePressable>

          <ScalePressable
            testID="home-transfer-btn"
            onPress={() => setTransferVisible(true)}
            style={[
              styles.actionTile,
              {
                backgroundColor: theme.colors.surface.inset,
                borderColor: theme.colors.border.hairline,
              },
            ]}
          >
            <View
              style={[
                styles.actionIconCircle,
                { backgroundColor: theme.colors.glow.blueSoft },
              ]}
            >
              <ArrowLeftRight size={17} color={PALETTE.skyBlue} />
            </View>
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.text.primary,
                fontFamily: theme.fontSemiBold,
                fontSize: 12,
              }}
            >
              {t('home.transfer')}
            </Text>
          </ScalePressable>

          <ScalePressable
            testID="home-manual-btn"
            onPress={() =>
              setTxModalState({ visible: true, mode: 'manual', tx: null })
            }
            style={[
              styles.actionTile,
              SHADOWS.accentGlow,
              {
                backgroundColor: theme.colors.accent.primary,
                borderColor: theme.colors.accent.primary,
              },
            ]}
          >
            <View
              style={[
                styles.actionIconCircle,
                { backgroundColor: 'rgba(12,13,12,0.16)' },
              ]}
            >
              <Plus size={18} color={theme.colors.text.onAccent} strokeWidth={2.6} />
            </View>
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.text.onAccent,
                fontFamily: theme.fontBold,
                fontSize: 12,
              }}
            >
              {t('home.addEntryShort')}
            </Text>
          </ScalePressable>
        </View>
        </View>
      </GlowCard>

      <ProvisionalFxBanner
        provisionalCount={provisionalTransactions.length}
        hasStaleOver48h={hasStaleOver48h}
        settling={settlingFx}
        onSettlePress={() => void handleSettleFx()}
      />

      {/* History Section Header + Search Toggle */}
      <View style={styles.historyHeaderRow}>
        <View style={styles.historyTitleGroup}>
          <Text
            style={{
              color: theme.colors.text.primary,
              fontFamily: theme.fontBold,
              fontSize: 20,
              letterSpacing: -0.3,
            }}
          >
            {t('home.recentActivity')}
          </Text>
          <View
            style={[
              styles.countBadge,
              {
                backgroundColor: theme.colors.surface.elevated,
                borderColor: theme.colors.border.hairline,
              },
            ]}
          >
            <Text
              style={{
                color: theme.colors.text.muted,
                fontFamily: theme.fontSemiBold,
                fontSize: 12,
                fontVariant: ['tabular-nums'],
              }}
            >
              {filteredTransactions.length}
            </Text>
          </View>
        </View>

        <ScalePressable
          testID="history-search-toggle"
          haptic="select"
          onPress={() => {
            setSearchOpen((prev) => {
              if (prev) setSearchQuery('');
              return !prev;
            });
          }}
          style={[
            styles.searchToggleBtn,
            {
              backgroundColor: searchOpen
                ? theme.colors.glow.greenSoft
                : theme.colors.surface.elevated,
              borderColor: searchOpen
                ? theme.colors.border.glowGreen
                : theme.colors.border.hairline,
            },
          ]}
        >
          {searchOpen ? (
            <X size={18} color={theme.colors.accent.primary} />
          ) : (
            <Search size={18} color={theme.colors.text.primary} />
          )}
        </ScalePressable>
      </View>

      {searchOpen ? (
        privacyHidden ? (
          <View
            style={[
              styles.searchBox,
              {
                backgroundColor: theme.colors.surface.elevated,
                borderColor: theme.colors.border.glowGreen,
              },
            ]}
          >
            <ShieldCheck size={17} color={theme.colors.accent.primary} />
            <Text
              style={{
                flex: 1,
                color: theme.colors.text.muted,
                fontFamily: theme.fontMedium,
                fontSize: 13,
              }}
            >
              {t('privacy.searchShieldHint')}
            </Text>
          </View>
        ) : (
          <View
            style={[
              styles.searchBox,
              {
                backgroundColor: theme.colors.surface.elevated,
                borderColor: theme.colors.border.glowGreen,
              },
            ]}
          >
            <Search size={17} color={theme.colors.accent.primary} />
            <TextInput
              ref={searchInputRef}
              testID="history-search-input"
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder={t('home.searchPlaceholder')}
              placeholderTextColor={theme.colors.text.muted}
              returnKeyType="search"
              style={[
                styles.searchInput,
                { color: theme.colors.text.primary, fontFamily: theme.fontRegular },
              ]}
            />
            {searchQuery.length > 0 ? (
              <Pressable onPress={() => setSearchQuery('')} hitSlop={10}>
                <X size={16} color={theme.colors.text.muted} />
              </Pressable>
            ) : null}
          </View>
        )
      ) : null}

      {/* Kalo-inspired Inset Segmented Filter Bar */}
      <SegmentedPillBar<HistoryFilter>
        value={historyFilter}
        onChange={setHistoryFilter}
        options={[
          { key: 'all', label: t('home.filterAll') },
          { key: 'expense', label: t('analytics.spend') },
          { key: 'income', label: t('analytics.inflow') },
          { key: 'transfer', label: t('home.filterTransfers') },
        ]}
      />
    </View>
  );

  const renderItem = ({ item }: { item: FeedItem }) => {
    if (item.kind === 'day_header') {
      const hasSpend = item.spendMillimes > 0n;
      const hasInflow = item.inflowMillimes > 0n;
      return (
        <View style={styles.dayHeaderRow}>
          <Text
            style={{
              color: theme.colors.text.primary,
              fontFamily: theme.fontSemiBold,
              fontSize: 14,
            }}
          >
            {item.label}
          </Text>
          <View style={styles.daySummaryPills}>
            {hasSpend ? (
              <MoneyText
                minor={-item.spendMillimes}
                locale={settings.language}
                signed
                tone="muted"
                style={{ fontSize: 12 }}
              />
            ) : null}
            {hasInflow ? (
              <MoneyText
                minor={item.inflowMillimes}
                locale={settings.language}
                signed
                tone="positive"
                style={{ fontSize: 12 }}
              />
            ) : null}
          </View>
        </View>
      );
    }

    const tx = item.tx;
    const acc = accountById.get(tx.accountId);
    const cat = tx.categoryId ? categoryById.get(tx.categoryId) : undefined;
    const isOutflow =
      tx.entryType === 'expense' || tx.entryType === 'transfer_out';
    const isTransfer =
      tx.entryType === 'transfer_in' || tx.entryType === 'transfer_out';
    const signedMillimes = isOutflow
      ? -tx.tndAmountMillimes
      : tx.tndAmountMillimes;

    const categoryLabel = cat
      ? cat.customLabel ?? t(`categories.${cat.slug}`, { defaultValue: cat.slug })
      : null;
    const isAi = isAiAddedTransactionId(tx.id);
    const sameAsDefaultCurrency = tx.originalCurrency === defaultCurrency;
    const primarySignedMinor = sameAsDefaultCurrency
      ? isOutflow
        ? -tx.originalAmountMinor
        : tx.originalAmountMinor
      : signedMillimes;

    return (
      <ScalePressable
        testID={`tx-row-${tx.id}`}
        haptic="tap"
        scaleTo={0.985}
        onPress={() => router.push(`/transaction/${tx.id}`)}
        style={[
          styles.txCard,
          {
            backgroundColor: theme.colors.surface.elevated,
            borderColor: privacyHidden
              ? theme.colors.border.hairline
              : tx.fxStatus === 'provisional'
                ? theme.colors.border.glowAmber
                : isAi
                  ? 'rgba(167, 139, 250, 0.36)'
                  : theme.colors.border.hairline,
          },
        ]}
      >
        {privacyHidden ? (
          <StealthTxBadge size={46} />
        ) : (
          <CategoryBadge
            categorySlug={cat?.slug}
            entryType={tx.entryType}
            size={46}
          />
        )}

        <View style={styles.txInfo}>
          {privacyHidden ? (
            <>
              <RedactedTextBar seed={`${tx.id}-title`} height={14} minPct={46} maxPct={78} />
              <RedactedTextBar
                seed={`${tx.id}-meta`}
                height={10}
                minPct={28}
                maxPct={52}
                subtle
              />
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
                  {tx.note || tx.rawInputText || tx.entryType}
                </Text>
                {isAi ? <AiOriginBadge /> : null}
              </View>
              <View style={styles.txMetaRow}>
                <View
                  style={[
                    styles.accountChip,
                    {
                      backgroundColor:
                        acc?.kind === 'project'
                          ? theme.colors.glow.greenSoft
                          : theme.colors.glow.neutralSoft,
                    },
                  ]}
                >
                  {acc?.kind === 'project' ? (
                    <LtrToken
                      style={{
                        color: theme.colors.accent.primary,
                        fontFamily: theme.fontSemiBold,
                        fontSize: 11,
                      }}
                    >
                      @{acc.slug}
                    </LtrToken>
                  ) : (
                    <Text
                      style={{
                        color: theme.colors.text.muted,
                        fontFamily: theme.fontSemiBold,
                        fontSize: 11,
                      }}
                    >
                      {t('home.mainBalance')}
                    </Text>
                  )}
                </View>

                {categoryLabel && !isTransfer ? (
                  <Text
                    numberOfLines={1}
                    style={{
                      color: theme.colors.text.muted,
                      fontFamily: theme.fontRegular,
                      fontSize: 12,
                      flexShrink: 1,
                    }}
                  >
                    {categoryLabel}
                    {tx.supplierName ? ` · ${tx.supplierName}` : ''}
                  </Text>
                ) : tx.supplierName ? (
                  <Text
                    numberOfLines={1}
                    style={{
                      color: theme.colors.text.muted,
                      fontFamily: theme.fontRegular,
                      fontSize: 12,
                      flexShrink: 1,
                    }}
                  >
                    {tx.supplierName}
                  </Text>
                ) : null}
              </View>
            </>
          )}
        </View>

        <View style={styles.txAmountCol}>
          {privacyHidden ? (
            <VaultAmountMask fontSize={15} tone="muted" />
          ) : (
            <>
              <MoneyText
                minor={primarySignedMinor}
                currency={sameAsDefaultCurrency ? tx.originalCurrency : undefined}
                locale={settings.language}
                signed
                provisional={
                  !sameAsDefaultCurrency && tx.fxStatus === 'provisional'
                }
                tone={
                  !sameAsDefaultCurrency && tx.fxStatus === 'provisional'
                    ? 'warning'
                    : isTransfer
                      ? 'muted'
                      : isOutflow
                        ? 'primary'
                        : 'positive'
                }
                style={{ fontSize: 16 }}
              />
              {!sameAsDefaultCurrency ? (
                <View
                  style={[
                    styles.fxPill,
                    { backgroundColor: theme.colors.surface.inset },
                  ]}
                >
                  <MoneyText
                    minor={tx.originalAmountMinor}
                    currency={tx.originalCurrency}
                    locale={settings.language}
                    tone="muted"
                    style={{ fontSize: 11 }}
                  />
                </View>
              ) : null}
            </>
          )}
        </View>
      </ScalePressable>
    );
  };

  return (
    <KeyboardAvoidingView
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.surface.canvas,
          paddingTop: insets.top,
        },
      ]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={0}
    >
      <ScreenEntrance>
      <FlatList
        data={feedItems}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={headerElement}
        ListEmptyComponent={
          <GlowCard style={styles.emptyCard}>
            <View
              style={[
                styles.emptyIconWrap,
                { backgroundColor: theme.colors.glow.greenSoft },
              ]}
            >
              <Sparkles size={24} color={theme.colors.accent.primary} />
            </View>
            <Text
              style={{
                color: theme.colors.text.primary,
                fontFamily: theme.fontBold,
                fontSize: 16,
                textAlign: 'center',
              }}
            >
              {searchQuery || historyFilter !== 'all'
                ? t('home.noMatchingHistory')
                : t('home.emptyLedgerTitle')}
            </Text>
            <Text
              style={{
                color: theme.colors.text.muted,
                fontFamily: theme.fontRegular,
                fontSize: 14,
                textAlign: 'center',
                lineHeight: 20,
              }}
            >
              {searchQuery || historyFilter !== 'all'
                ? t('home.noMatchingHistoryBody')
                : t('home.emptyLedger')}
            </Text>
          </GlowCard>
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={theme.colors.accent.primary}
          />
        }
        contentContainerStyle={styles.listContent}
      />

      <ChatCaptureBar
        onReceiptImagePicked={(uri) => void handleReceiptPicked(uri)}
        onEditTransaction={(tx) =>
          setTxModalState({ visible: true, mode: 'edit', tx })
        }
      />
      </ScreenEntrance>

      <OcrReviewSheet
        visible={ocrState.visible}
        draft={ocrState.draft}
        imageUri={ocrState.imageUri}
        onClose={() => setOcrState({ visible: false, draft: null, imageUri: null })}
      />

      <TransferModal
        visible={transferVisible}
        onClose={() => setTransferVisible(false)}
      />

      <TransactionFormModal
        visible={txModalState.visible}
        mode={txModalState.mode}
        editingTransaction={txModalState.tx}
        onClose={() =>
          setTxModalState({ visible: false, mode: 'manual', tx: null })
        }
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  listContent: { paddingHorizontal: 16, paddingBottom: 92, gap: 10 },
  headerBlock: { paddingTop: 8, paddingBottom: 6, gap: 14 },
  heroCardOuter: {
    padding: 0,
  },
  heroCard: {
    padding: 20,
    gap: 10,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  todayBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  privateBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  heroBalanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 2,
  },
  heroBalanceWrap: {
    flex: 1,
  },
  heroBalance: {
    fontSize: 38,
    letterSpacing: -0.8,
  },
  combinedPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  combinedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  quickActionsGrid: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  actionTile: {
    flex: 1,
    minHeight: 58,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  actionIconCircle: {
    width: 30,
    height: 30,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  historyTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  countBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  searchToggleBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    minHeight: 46,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 10,
  },
  dayHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    paddingBottom: 2,
    paddingHorizontal: 4,
  },
  daySummaryPills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  txCard: {
    minHeight: 80,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  txInfo: { flex: 1, gap: 6 },
  txTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  txMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  accountChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  txAmountCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  fxPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  emptyCard: {
    padding: 28,
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
  },
  emptyIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
});
