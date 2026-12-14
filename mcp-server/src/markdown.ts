import type {
  McpPermissions,
  RamSnapshot,
  SnapshotAnalyticsSummary,
  SnapshotTransaction,
} from './state.js';

function fmtTnd(val: number, signed = false): string {
  const prefix = signed && val > 0 ? '+' : '';
  return `${prefix}${val.toFixed(3)} TND`;
}

export function renderOverviewMarkdown(params: {
  source: 'live_device' | 'cached_snapshot';
  syncedAt: string;
  overview: NonNullable<RamSnapshot['overview']>;
  permissions: McpPermissions;
  pendingQueueCount: number;
}): string {
  const { source, syncedAt, overview, permissions, pendingQueueCount } = params;
  const lines: string[] = [
    `# BD Tracker Overview`,
    `- **Source**: \`${source}\` (synced: \`${syncedAt}\`)`,
    `- **Main Money Balance**: **${fmtTnd(overview.mainBalanceTnd)}**`,
    `- **Combined Net Balance**: **${fmtTnd(overview.combinedBalanceTnd)}**`,
    `- **Pending Offline Queue**: ${pendingQueueCount}`,
    '',
    '## Accounts & Projects',
    '| Account | Handle | Balance | Net Funded | Spent | Status |',
    '|---|---|---:|---:|---:|---|',
  ];

  for (const acc of overview.accounts) {
    const handle = acc.kind === 'main' ? 'main' : `@${acc.slug}`;
    const status = acc.archived ? 'Archived' : 'Active';
    lines.push(
      `| ${acc.name} | \`${handle}\` | ${fmtTnd(acc.balanceTnd)} | ${fmtTnd(acc.totalFundedTnd)} | ${fmtTnd(acc.totalSpentTnd)} | ${status} |`
    );
  }

  if (overview.recurringBills.length > 0) {
    lines.push(
      '',
      '## Recurring Bills',
      '| Bill ID | Title | Amount | Cadence | Account | Cycle Status |',
      '|---|---|---:|---|---|---|'
    );
    for (const b of overview.recurringBills) {
      const dec = b.currency === 'TND' ? 3 : 2;
      lines.push(
        `| \`${b.id}\` | ${b.title} | ${b.amount.toFixed(dec)} ${b.currency} | ${b.cadence} (${b.reminderTimeLocal}) | \`@${b.accountSlug}\` | ${b.paidThisCycle ? 'Paid' : 'Due'} |`
      );
    }
  }

  if (overview.fxRates.length > 0) {
    lines.push('', '## Cached FX Rates');
    for (const r of overview.fxRates) {
      lines.push(`- **${r.pair.replace('_', ' → ')}**: ${r.rate.toFixed(4)} (${r.provider})`);
    }
  }

  const activeScopes = Object.entries(permissions)
    .filter(([, v]) => v)
    .map(([k]) => `\`${k}\``)
    .join(', ');
  lines.push('', `## Active Permissions`, activeScopes || '_None_');

  return lines.join('\n');
}

export function renderAnalyticsMarkdown(params: {
  source: 'live_device' | 'cached_snapshot';
  syncedAt?: string;
  summary: SnapshotAnalyticsSummary;
}): string {
  const { source, syncedAt, summary } = params;
  const lines: string[] = [
    `# BD Tracker Analytics — \`${summary.scope}\` (${summary.period})`,
    `- **Window**: ${summary.startLocalDate} → ${summary.endLocalDate} (${summary.elapsedDays} elapsed day(s))`,
    `- **Source**: \`${source}\`${syncedAt ? ` (synced: \`${syncedAt}\`)` : ''}`,
    '',
    '## Summary KPIs',
    `- **Total Spend**: **${fmtTnd(summary.totalSpendTnd)}**`,
    `- **Total Inflow (Income)**: **${fmtTnd(summary.totalInflowTnd)}**`,
    `- **Net Cashflow**: **${fmtTnd(summary.netCashflowTnd, true)}**`,
    `- **Daily Burn Rate**: **${fmtTnd(summary.burnRateTndPerDay)}/day**`,
  ];

  if (summary.scope !== 'combined') {
    lines.push(`- **Net Transfers**: ${fmtTnd(summary.netTransfersTnd, true)}`);
  }

  const appendRanked = (title: string, items: SnapshotAnalyticsSummary['byCategory']) => {
    if (items.length === 0) return;
    lines.push('', `## ${title}`);
    for (const item of items) {
      lines.push(
        `- **${item.label}**: ${fmtTnd(item.totalTnd)} (${item.sharePct.toFixed(1)}%, ${item.txCount} tx)`
      );
    }
  };

  appendRanked('Income Streams & Sources', summary.byIncomeSource);
  appendRanked('Spending by Category', summary.byCategory);
  appendRanked('Top Suppliers', summary.bySupplier);
  appendRanked('Top Places', summary.byPlace);

  if (summary.totalSpendTnd === 0 && summary.totalInflowTnd === 0) {
    lines.push('', '_No spending or income activity recorded in this window._');
  }

  return lines.join('\n');
}

export function renderTransactionsMarkdown(params: {
  source: 'live_device' | 'cached_snapshot';
  syncedAt?: string;
  transactions: SnapshotTransaction[];
  totalMatched?: number;
  offset?: number;
  hasMore?: boolean;
}): string {
  const {
    source,
    syncedAt,
    transactions,
    totalMatched = transactions.length,
    offset = 0,
    hasMore = false,
  } = params;
  const rangeLabel =
    transactions.length > 0
      ? `${offset + 1}–${offset + transactions.length} of ${totalMatched}`
      : `0 of ${totalMatched}`;
  const lines: string[] = [
    `# BD Tracker Ledger History (${rangeLabel})`,
    `- **Source**: \`${source}\`${syncedAt ? ` (synced: \`${syncedAt}\`)` : ''}`,
    ...(hasMore
      ? [
          `- **More Available**: Call \`bd_list_transactions\` with \`offset: ${offset + transactions.length}\` to read older history.`,
        ]
      : []),
    '',
  ];

  if (transactions.length === 0) {
    lines.push('_No matching transactions found._');
    return lines.join('\n');
  }

  lines.push(
    '| ID | Date | Account | Type | Origin | Amount (TND) | Source / Supplier | Note |',
    '|---|---|---|---|---|---:|---|---|'
  );
  for (const tx of transactions) {
    const isOut = tx.entryType === 'expense' || tx.entryType === 'transfer_out';
    const signedAmt = isOut ? -tx.tndAmount : tx.tndAmount;
    const origSuffix =
      tx.originalCurrency !== 'TND'
        ? ` (${tx.originalAmount.toFixed(2)} ${tx.originalCurrency})`
        : '';
    const noteSafe = tx.note.replace(/\|/g, '/').slice(0, 60);
    const srcSafe = (tx.sourceOrSupplier ?? tx.categoryLabel ?? '—').replace(/\|/g, '/');
    const origin = tx.addedByAi || tx.id.startsWith('mcp-') ? 'AI' : 'User';
    lines.push(
      `| \`${tx.id}\` | ${tx.occurredLocalDate} | \`@${tx.accountSlug}\` | ${tx.entryType} | ${origin} | ${fmtTnd(signedAmt, true)}${origSuffix} | ${srcSafe} | ${noteSafe} |`
    );
  }
  return lines.join('\n');
}
