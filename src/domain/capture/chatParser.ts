import { normalizeDigits, parseDecimalToMinor } from '../money';
import type {
  Account,
  CurrencyCode,
  DisambiguationOption,
  FieldConfidence,
  Transaction,
  TransactionDraft,
} from '../types';

export interface ChatParseContext {
  accounts: Account[];
  recentTransactions: Transaction[];
  nowUtcMs: number;
  localDate: string;
  defaultCurrency?: CurrencyCode;
}

const INFLOW_TOKENS = new Set([
  'received',
  'salary',
  'inflow',
  'income',
  'earned',
  'deposit',
  'refund',
  'reçu',
  'recu',
  'salaire',
  'revenu',
  'entree',
  'entrée',
  'dakhalt',
  'dkhal',
  'dakhal',
  'flous',
  'khlaset',
  'دخلت',
  'راتب',
  'إيراد',
  'ايراد',
]);

const INCOME_CATEGORY_HINTS: Array<{ slug: string; keywords: string[] }> = [
  {
    slug: 'salary',
    keywords: ['salary', 'salaire', 'payroll', 'paycheck', 'راتب', 'شهرية', 'chahriya'],
  },
  {
    slug: 'freelance',
    keywords: ['freelance', 'upwork', 'fiverr', 'mission', 'consulting', 'عمل حر'],
  },
  {
    slug: 'client',
    keywords: ['client', 'invoice', 'facture', 'retainer', 'project', 'عميل', 'حريف'],
  },
  {
    slug: 'gift_refund',
    keywords: ['gift', 'cadeau', 'refund', 'remboursement', 'cashback', 'هدية', 'استرداد'],
  },
];

const CATEGORY_HINTS: Array<{ slug: string; keywords: string[] }> = [
  {
    slug: 'food',
    keywords: [
      'kaskrout',
      'kaskrout',
      'makloub',
      'chapati',
      'brik',
      'cake',
      'kahwa',
      'cafe',
      'café',
      'coffee',
      'pizza',
      'burger',
      'lunch',
      'dinner',
      'breakfast',
      'ftour',
      'mlawi',
      'mlewi',
      'sandwitch',
      'sandwich',
      'eau',
      'water',
      'restaurant',
      'resto',
      'grocery',
      'groceries',
      'supermarket',
      'monoprix',
      'carrefour',
      'aziza',
      'mg',
      'food',
      'bread',
      'khobz',
      'طعام',
      'قهوة',
      'فطور',
    ],
  },
  {
    slug: 'tech',
    keywords: [
      'clavier',
      'keyboard',
      'mouse',
      'souris',
      'iphone',
      'macbook',
      'laptop',
      'pc',
      'cable',
      'charger',
      'ssd',
      'ram',
      'monitor',
      'screen',
      'ecran',
      'airpods',
      'phone',
      'usb',
      'adapter',
      'mytek',
      'tunisianet',
      'scoop',
      'hardware',
    ],
  },
  {
    slug: 'transport',
    keywords: [
      'taxi',
      'bolt',
      'indrive',
      'uber',
      'essence',
      'fuel',
      'gas',
      'diesel',
      'mazout',
      'bus',
      'metro',
      'train',
      'louage',
      'parking',
      'peage',
      'péage',
      'ticket',
      'transport',
      'بنزين',
      'تاكسي',
    ],
  },
  {
    slug: 'bills',
    keywords: [
      'hosting',
      'server',
      'domain',
      'vercel',
      'aws',
      'cloudflare',
      'openai',
      'subscription',
      'internet',
      'wifi',
      'topnet',
      'ooredoo',
      'orange',
      'telecom',
      'steg',
      'sonede',
      'electricity',
      'water bill',
      'rent',
      'loyer',
      'kra',
      'facture',
      'bill',
      'فاتورة',
    ],
  },
  {
    slug: 'health',
    keywords: [
      'pharmacy',
      'pharmacie',
      'doctor',
      'medecin',
      'médecin',
      'clinic',
      'clinique',
      'dentist',
      'medicine',
      'dwa',
      'gym',
      'صيدلية',
      'طبيب',
    ],
  },
  {
    slug: 'shopping',
    keywords: [
      'shoes',
      'shirt',
      'jacket',
      'clothes',
      'zara',
      'bershka',
      'shopping',
      'gift',
      'cadeau',
      'parfum',
      'bag',
      'watch',
    ],
  },
];

const CURRENCY_TOKEN_REGEX =
  /^(tnd|dt|dinar|dinars|millime|millimes|mil|usd|\$|dollar|dollars|eur|€|euro|euros)$/i;

function foldKey(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function mapCurrencyToken(token: string): { currency: CurrencyCode; isMillimeUnit: boolean } | null {
  const lower = token.toLowerCase();
  if (lower === 'mil' || lower === 'millime' || lower === 'millimes') {
    return { currency: 'TND', isMillimeUnit: true };
  }
  if (lower === 'tnd' || lower === 'dt' || lower === 'dinar' || lower === 'dinars') {
    return { currency: 'TND', isMillimeUnit: false };
  }
  if (lower === 'usd' || lower === '$' || lower === 'dollar' || lower === 'dollars') {
    return { currency: 'USD', isMillimeUnit: false };
  }
  if (lower === 'eur' || lower === '€' || lower === 'euro' || lower === 'euros') {
    return { currency: 'EUR', isMillimeUnit: false };
  }
  return null;
}

interface AmountExtraction {
  amountMinor: bigint | null;
  currency: CurrencyCode;
  explicitCurrency: boolean;
  confidence: FieldConfidence;
  disambiguationOptions: DisambiguationOption[];
  matchedSpan: { start: number; end: number } | null;
  hasLeadingPlus: boolean;
}

function parseScaledAmount(numRaw: string, suffix: string | undefined, currency: CurrencyCode, isMillimeUnit: boolean): bigint | null {
  try {
    if (isMillimeUnit) {
      // Millimes are integer 1/1000 TND directly
      const val = parseDecimalToMinor(numRaw, 'TND');
      // parseDecimalToMinor multiplied by 1000; divide back by 1000 for millime unit
      const millimes = val / 1000n;
      return millimes > 0n ? millimes : null;
    }
    if (suffix && suffix.toLowerCase() === 'k') {
      const base = parseDecimalToMinor(numRaw, currency);
      return base * 1000n;
    }
    return parseDecimalToMinor(numRaw, currency);
  } catch {
    return null;
  }
}

function extractAmount(
  normalized: string,
  defaultCurrency: CurrencyCode
): AmountExtraction {
  // Mask out @project handles so numbers like @4youth are never parsed as amounts
  const masked = normalized.replace(/@[a-zA-Z0-9_-]+/g, (m) => ' '.repeat(m.length));

  // Priority 1a: Prefix currency symbol ($50, €19.99, +$200)
  const prefixCurrRe = /(^|\s)(\+)?([$€])\s*(\d+(?:[.,]\d+)?)(k)?(?=\s|$)/i;
  const prefixMatch = prefixCurrRe.exec(masked);
  if (prefixMatch) {
    const sym = prefixMatch[3] ?? '$';
    const mapped = mapCurrencyToken(sym);
    const currency = mapped?.currency ?? 'USD';
    const minor = parseScaledAmount(prefixMatch[4] ?? '', prefixMatch[5], currency, false);
    if (minor !== null) {
      const start = prefixMatch.index + (prefixMatch[1]?.length ?? 0);
      return {
        amountMinor: minor,
        currency,
        explicitCurrency: true,
        confidence: 'high',
        disambiguationOptions: [],
        matchedSpan: { start, end: prefixMatch.index + prefixMatch[0].length },
        hasLeadingPlus: prefixMatch[2] === '+',
      };
    }
  }

  // Priority 1b: Number followed immediately by currency token (10 tnd, 47,500 DT, 1k tnd, 500 mil, 50 usd, 20€)
  const numCurrRe =
    /(^|\s)(\+)?(\d+(?:[.,]\d+)?)(k)?\s*(tnd|dt|dinar|dinars|millimes|millime|mil|usd|\$|dollar|dollars|eur|€|euro|euros)(?=\s|$|[.,!?;])/i;
  const numCurrMatch = numCurrRe.exec(masked);
  if (numCurrMatch) {
    const mapped = mapCurrencyToken(numCurrMatch[5] ?? 'tnd');
    const currency = mapped?.currency ?? 'TND';
    const minor = parseScaledAmount(
      numCurrMatch[3] ?? '',
      numCurrMatch[4],
      currency,
      mapped?.isMillimeUnit ?? false
    );
    if (minor !== null) {
      const start = numCurrMatch.index + (numCurrMatch[1]?.length ?? 0);
      return {
        amountMinor: minor,
        currency,
        explicitCurrency: true,
        confidence: 'high',
        disambiguationOptions: [],
        matchedSpan: { start, end: numCurrMatch.index + numCurrMatch[0].length },
        hasLeadingPlus: numCurrMatch[2] === '+',
      };
    }
  }

  // Priority 1c: Leading bare number (e.g., "10 kaskrout", "5 pizza", "2500 kahwa", "+500 salary", "1k laptop")
  const leadingNumRe = /^\s*(\+)?(\d+(?:[.,]\d+)?)(k)?(?=\s|$)/i;
  const leadMatch = leadingNumRe.exec(masked);
  if (leadMatch) {
    return buildBareAmountExtraction(
      leadMatch[2] ?? '',
      leadMatch[3],
      leadMatch[1] === '+',
      { start: 0, end: leadMatch[0].length },
      defaultCurrency
    );
  }

  // Priority 2: Trailing bare number (e.g., "kaskrout 10", "pizza 5", "cafe 3.5")
  const trailingNumRe = /(?:^|\s)(\+)?(\d+(?:[.,]\d+)?)(k)?\s*$/i;
  const trailMatch = trailingNumRe.exec(masked);
  if (trailMatch) {
    const leadingSpace = trailMatch[0].startsWith(' ') ? 1 : 0;
    return buildBareAmountExtraction(
      trailMatch[2] ?? '',
      trailMatch[3],
      trailMatch[1] === '+',
      { start: trailMatch.index + leadingSpace, end: masked.length },
      defaultCurrency
    );
  }

  return {
    amountMinor: null,
    currency: defaultCurrency,
    explicitCurrency: false,
    confidence: 'low',
    disambiguationOptions: [],
    matchedSpan: null,
    hasLeadingPlus: normalized.trimStart().startsWith('+'),
  };
}

function buildBareAmountExtraction(
  numRaw: string,
  suffix: string | undefined,
  hasLeadingPlus: boolean,
  span: { start: number; end: number },
  defaultCurrency: CurrencyCode
): AmountExtraction {
  const isBareInteger = !suffix && !numRaw.includes('.') && !numRaw.includes(',');
  const minorUnits = parseScaledAmount(numRaw, suffix, defaultCurrency, false);
  if (minorUnits === null) {
    return {
      amountMinor: null,
      currency: defaultCurrency,
      explicitCurrency: false,
      confidence: 'low',
      disambiguationOptions: [],
      matchedSpan: null,
      hasLeadingPlus,
    };
  }

  if (isBareInteger && defaultCurrency === 'TND') {
    const intVal = Number(numRaw);
    // Tunisian colloquial millime pricing: bare 3–4 digit integers in 100..9999 (e.g. "2500 kahwa", "500 khobz")
    if (intVal >= 100 && intVal <= 9999) {
      const asMillimes = BigInt(intVal);
      const asDinars = BigInt(intVal) * 1000n;
      const defaultIsMillimes = intVal % 50 === 0;
      return {
        amountMinor: defaultIsMillimes ? asMillimes : asDinars,
        currency: 'TND',
        explicitCurrency: false,
        confidence: 'low',
        disambiguationOptions: [
          {
            label: `${(intVal / 1000).toFixed(3)} TND`,
            amountMinor: asMillimes,
            currency: 'TND',
          },
          {
            label: `${intVal.toLocaleString('en-US')}.000 TND`,
            amountMinor: asDinars,
            currency: 'TND',
          },
        ],
        matchedSpan: span,
        hasLeadingPlus,
      };
    }
  }

  return {
    amountMinor: minorUnits,
    currency: defaultCurrency,
    explicitCurrency: false,
    confidence: 'high',
    disambiguationOptions: [],
    matchedSpan: span,
    hasLeadingPlus,
  };
}

function extractPlaceAndSupplier(text: string): {
  placeName: string | null;
  supplierName: string | null;
  remainingText: string;
} {
  let remaining = text;
  let placeName: string | null = null;
  let supplierName: string | null = null;

  // Supplier prepositions: "chez <name>", "men <name>", "from <name>", "من <name>"
  const supplierRe = /(?:^|\s)(?:chez|from|men|من)\s+([^\s@][^@]*?)(?=\s+(?:fi|at|in|في|chez|from|men|من)\s|$)/i;
  const supMatch = supplierRe.exec(remaining);
  if (supMatch && supMatch[1]) {
    supplierName = supMatch[1].trim();
    remaining = (
      remaining.slice(0, supMatch.index) +
      ' ' +
      remaining.slice(supMatch.index + supMatch[0].length)
    ).trim();
  }

  // Place prepositions: "fi <place>", "at <place>", "in <place>", "في <place>"
  const placeRe = /(?:^|\s)(?:fi|at|in|في)\s+([^\s@][^@]*?)(?=\s+(?:chez|from|men|من)\s|$)/i;
  const placeMatch = placeRe.exec(remaining);
  if (placeMatch && placeMatch[1]) {
    placeName = placeMatch[1].trim();
    remaining = (
      remaining.slice(0, placeMatch.index) +
      ' ' +
      remaining.slice(placeMatch.index + placeMatch[0].length)
    ).trim();
  }

  return { placeName, supplierName, remainingText: remaining.replace(/\s+/g, ' ').trim() };
}

function detectDirection(text: string, hasLeadingPlus: boolean): 'expense' | 'income' {
  if (hasLeadingPlus) return 'income';
  const lowered = text.toLowerCase();
  if (lowered.includes('paid me')) return 'income';
  const words = lowered
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  for (const w of words) {
    if (INFLOW_TOKENS.has(w) || INFLOW_TOKENS.has(foldKey(w))) {
      return 'income';
    }
  }
  return 'expense';
}

function inferCategorySlug(
  note: string,
  direction: 'expense' | 'income',
  recentTransactions: Transaction[]
): { categoryId: string | null; categorySlugHint: string | null; placeHint: string | null; supplierHint: string | null } {
  const noteTokens = foldKey(note)
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !CURRENCY_TOKEN_REGEX.test(t));

  // 1. Check recent transactions for exact matching keyword suggestions (no stale cache table)
  if (noteTokens.length > 0 && recentTransactions.length > 0) {
    for (const tx of recentTransactions) {
      const txFolded = foldKey(`${tx.note} ${tx.rawInputText}`);
      if (noteTokens.some((tok) => txFolded.includes(tok))) {
        return {
          categoryId: tx.categoryId,
          categorySlugHint: null,
          placeHint: tx.placeName,
          supplierHint: tx.supplierName,
        };
      }
    }
  }

  if (direction === 'income') {
    const foldedIncome = foldKey(note);
    for (const rule of INCOME_CATEGORY_HINTS) {
      if (rule.keywords.some((kw) => foldedIncome.includes(foldKey(kw)))) {
        return {
          categoryId: null,
          categorySlugHint: rule.slug,
          placeHint: null,
          supplierHint: null,
        };
      }
    }
    return { categoryId: null, categorySlugHint: 'income', placeHint: null, supplierHint: null };
  }

  const folded = foldKey(note);
  for (const rule of CATEGORY_HINTS) {
    if (rule.keywords.some((kw) => folded.includes(foldKey(kw)))) {
      return { categoryId: null, categorySlugHint: rule.slug, placeHint: null, supplierHint: null };
    }
  }

  return { categoryId: null, categorySlugHint: 'other', placeHint: null, supplierHint: null };
}

export function parseChatInput(raw: string, ctx: ChatParseContext): TransactionDraft {
  const normalized = normalizeDigits(raw).trim();
  const activeAccounts = ctx.accounts.filter((a) => a.archivedAt === null);
  const mainAccount =
    activeAccounts.find((a) => a.kind === 'main') ??
    ctx.accounts.find((a) => a.kind === 'main') ?? {
      id: 'main',
      kind: 'main' as const,
      name: 'Main Money',
      slug: 'main',
    };

  // Resolve @project mentions
  const mentionMatches = Array.from(normalized.matchAll(/@([a-zA-Z0-9_-]+)/g));
  let targetAccount = mainAccount;
  let accountConfidence: FieldConfidence = 'high';

  if (mentionMatches.length === 1) {
    const slug = (mentionMatches[0]?.[1] ?? '').toLowerCase();
    const matched = activeAccounts.find(
      (a) => a.slug.toLowerCase() === slug || a.name.toLowerCase() === slug
    );
    if (matched) {
      targetAccount = matched;
    } else {
      accountConfidence = 'low';
    }
  } else if (mentionMatches.length > 1) {
    accountConfidence = 'low';
  }

  const defaultCurrency: CurrencyCode = ctx.defaultCurrency ?? 'TND';
  const amountResult = extractAmount(normalized, defaultCurrency);

  // Strip matched amount span and @mentions to derive clean note/metadata text
  let workingText = normalized;
  if (amountResult.matchedSpan) {
    workingText = (
      workingText.slice(0, amountResult.matchedSpan.start) +
      ' ' +
      workingText.slice(amountResult.matchedSpan.end)
    ).trim();
  }
  workingText = workingText.replace(/@[a-zA-Z0-9_-]+/g, ' ').replace(/\s+/g, ' ').trim();

  const direction = detectDirection(workingText, amountResult.hasLeadingPlus);
  const { placeName, supplierName, remainingText } = extractPlaceAndSupplier(workingText);
  const cleanNote = remainingText
    .replace(/^(?:chrit|shrit|bought|spent|paid|achete|acheté)\s+/i, '')
    .trim();

  const suggestion = inferCategorySlug(
    cleanNote || workingText,
    direction,
    ctx.recentTransactions
  );

  const finalPlace = placeName ?? suggestion.placeHint;
  const finalSupplier = supplierName ?? suggestion.supplierHint;

  const overall: FieldConfidence =
    amountResult.amountMinor === null ||
    amountResult.confidence === 'low' ||
    accountConfidence === 'low'
      ? 'low'
      : 'high';

  return {
    amountMinor: amountResult.amountMinor,
    currency: amountResult.currency,
    direction,
    accountId: targetAccount.id,
    accountSlug: targetAccount.slug,
    categoryId: suggestion.categoryId,
    categorySlugHint: suggestion.categorySlugHint,
    placeName: finalPlace,
    supplierName: finalSupplier,
    note: cleanNote || workingText || raw.trim(),
    occurredAtUtcMs: ctx.nowUtcMs,
    occurredLocalDate: ctx.localDate,
    captureSource: 'chat',
    rawInputText: raw,
    attachmentTempRef: null,
    confidence: {
      overall,
      amount: amountResult.confidence,
      currency: amountResult.explicitCurrency ? 'high' : 'medium',
      account: accountConfidence,
      date: 'high',
      supplier: supplierName ? 'high' : finalSupplier ? 'medium' : 'low',
      place: placeName ? 'high' : finalPlace ? 'medium' : 'low',
    },
    disambiguationOptions: amountResult.disambiguationOptions,
    requiresConfirmation: overall !== 'high' || amountResult.disambiguationOptions.length > 0,
  };
}
