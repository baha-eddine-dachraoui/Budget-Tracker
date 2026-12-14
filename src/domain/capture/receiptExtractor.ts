import { normalizeDigits, parseDecimalToMinor } from '../money';
import type {
  CurrencyCode,
  FieldConfidence,
  OcrBlock,
  TransactionDraft,
} from '../types';

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF]/;
const POSITIVE_TOTAL_WEIGHTS: Array<{ pattern: RegExp; weight: number }> = [
  { pattern: /\bnet\s*[aà]\s*payer\b/i, weight: 5 },
  { pattern: /\btotal\s*ttc\b/i, weight: 4 },
  { pattern: /\b[aà]\s*payer\b/i, weight: 4 },
  { pattern: /المجموع|الصافي|الاجمالي|الإجمالي/, weight: 4 },
  { pattern: /\btotal\b/i, weight: 2 },
];
const NEGATIVE_TOTAL_PATTERNS: RegExp[] = [
  /\bsous[\s-]*total\b/i,
  /\btva\b/i,
  /\btimbre\b/i,
  /\brendu\b/i,
  /\besp[eè]ces\b/i,
  /\bmonnaie\b/i,
  /\bremise\b/i,
  /\bht\b/i,
];

function computeIoU(a: OcrBlock['bbox'], b: OcrBlock['bbox']): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  if (inter <= 0) return 0;
  const areaA = a.width * a.height;
  const areaB = b.width * b.height;
  const union = areaA + areaB - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Pure-TS dual-engine block deduplication: when ML Kit Latin and PaddleOCR Arabic
 * return overlapping boxes (IoU >= 0.5), prefer paddle_arabic for Arabic script
 * and mlkit for Latin/Western-digit boxes.
 */
export function mergeOcrBlocks(blocks: OcrBlock[]): OcrBlock[] {
  const kept: OcrBlock[] = [];
  for (const block of blocks) {
    const trimmed = block.text.trim();
    if (!trimmed) continue;

    let merged = false;
    for (let i = 0; i < kept.length; i++) {
      const existing = kept[i];
      if (!existing) continue;
      if (existing.source === block.source) continue;
      if (computeIoU(existing.bbox, block.bbox) < 0.5) continue;

      const blockHasArabic = ARABIC_SCRIPT_RE.test(trimmed);
      const existingHasArabic = ARABIC_SCRIPT_RE.test(existing.text);

      if (block.source === 'paddle_arabic' && blockHasArabic && !existingHasArabic) {
        kept[i] = block;
      } else if (block.source === 'mlkit' && !existingHasArabic && !blockHasArabic && block.confidence > existing.confidence) {
        kept[i] = block;
      }
      merged = true;
      break;
    }

    if (!merged) {
      kept.push(block);
    }
  }

  return kept.sort((a, b) => (a.bbox.y !== b.bbox.y ? a.bbox.y - b.bbox.y : a.bbox.x - b.bbox.x));
}

function detectCurrency(text: string, fallbackCurrency: CurrencyCode = 'TND'): CurrencyCode {
  if (/\b(?:tnd|dt|dinar|dinars)\b/i.test(text)) return 'TND';
  if (/\b(?:usd|\$)\b/i.test(text) || text.includes('$')) return 'USD';
  if (/\b(?:eur|€)\b/i.test(text) || text.includes('€')) return 'EUR';
  return fallbackCurrency;
}

function extractAmountsFromLine(line: string, fallbackCurrency: CurrencyCode): Array<{ minor: bigint; currency: CurrencyCode }> {
  const norm = normalizeDigits(line);
  const results: Array<{ minor: bigint; currency: CurrencyCode }> = [];
  const regex = /(\d{1,6}(?:[.,]\d{1,3}))\s*(tnd|dt|dinar|dinars|usd|\$|eur|€)?/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(norm)) !== null) {
    const numStr = match[1];
    if (!numStr) continue;
    const currToken = match[2] ?? '';
    const currency: CurrencyCode = currToken
      ? detectCurrency(currToken, fallbackCurrency)
      : fallbackCurrency;
    try {
      const minor = parseDecimalToMinor(numStr, currency);
      results.push({ minor, currency });
    } catch {
      // Ignore unparseable/over-precision tokens such as phone numbers or barcodes
    }
  }
  return results;
}

function extractReceiptDate(lines: string[], fallbackLocalDate: string): { date: string; confidence: FieldConfidence } {
  for (const rawLine of lines) {
    const norm = normalizeDigits(rawLine);
    // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
    const dmy = /\b([0-2]?\d|3[01])[/\-.](0?\d|1[0-2])[/\-.](20\d{2})\b/.exec(norm);
    if (dmy) {
      const dd = (dmy[1] ?? '').padStart(2, '0');
      const mm = (dmy[2] ?? '').padStart(2, '0');
      const yyyy = dmy[3] ?? '';
      return { date: `${yyyy}-${mm}-${dd}`, confidence: 'high' };
    }
    // YYYY-MM-DD
    const ymd = /\b(20\d{2})[/\-.](0?\d|1[0-2])[/\-.]([0-2]?\d|3[01])\b/.exec(norm);
    if (ymd) {
      const yyyy = ymd[1] ?? '';
      const mm = (ymd[2] ?? '').padStart(2, '0');
      const dd = (ymd[3] ?? '').padStart(2, '0');
      return { date: `${yyyy}-${mm}-${dd}`, confidence: 'high' };
    }
  }
  return { date: fallbackLocalDate, confidence: 'low' };
}

function extractSupplierAndPlace(blocks: OcrBlock[]): {
  supplierName: string | null;
  placeName: string | null;
  supplierConfidence: FieldConfidence;
  placeConfidence: FieldConfidence;
} {
  // Top-region (y <= 0.25) non-numeric headers for fournisseur
  const topBlocks = blocks.filter((b) => b.bbox.y <= 0.25);
  let supplierName: string | null = null;
  let placeName: string | null = null;

  for (const b of topBlocks) {
    const clean = b.text.trim();
    if (clean.length < 3) continue;
    // Skip lines that are mostly digits/dates/fiscal IDs
    const nonDigitChars = clean.replace(/[\d\s/\-.:,]/g, '');
    if (nonDigitChars.length < 3) continue;
    if (/^(?:mf|mat\.?\s*fisc|rc|tel|t[eé]l|facture|ticket|re[cç]u)\b/i.test(clean)) {
      continue;
    }
    if (!supplierName) {
      supplierName = clean;
      continue;
    }
    if (
      !placeName &&
      /\b(?:tunis|ariana|sousse|sfax|nabeul|bizerte|monastir|ben\s*arous|manouba|lac|marsa|menzah|avenue|av\.|rue|route|شارع|تونس|أريانة|سوسة|صفاقس)\b/i.test(
        clean
      )
    ) {
      placeName = clean;
    }
  }

  if (!placeName) {
    for (const b of blocks) {
      const clean = b.text.trim();
      if (
        /\b(?:tunis|ariana|sousse|sfax|nabeul|bizerte|monastir|lac|marsa|menzah|avenue|av\.|rue|شارع|تونس)\b/i.test(
          clean
        )
      ) {
        placeName = clean;
        break;
      }
    }
  }

  return {
    supplierName,
    placeName,
    supplierConfidence: supplierName ? 'medium' : 'low',
    placeConfidence: placeName ? 'medium' : 'low',
  };
}

export function extractReceiptDraft(
  rawBlocks: OcrBlock[],
  nowUtcMs: number,
  fallbackLocalDate: string,
  defaultMainAccountId = 'main',
  defaultCurrency: CurrencyCode = 'TND'
): TransactionDraft {
  const blocks = mergeOcrBlocks(rawBlocks);
  const fullText = blocks.map((b) => b.text).join('\n');
  const receiptCurrency = detectCurrency(fullText, defaultCurrency);

  interface ScoredCandidate {
    minor: bigint;
    currency: CurrencyCode;
    score: number;
    lineConfidence: number;
  }

  const candidates: ScoredCandidate[] = [];

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (!block) continue;
    const line = block.text.trim();
    let score = 0;

    for (const rule of POSITIVE_TOTAL_WEIGHTS) {
      if (rule.pattern.test(line)) {
        score += rule.weight;
      }
    }
    for (const neg of NEGATIVE_TOTAL_PATTERNS) {
      if (neg.test(line)) {
        score -= 4;
      }
    }

    // Check amounts on this line, or on the immediately adjacent right/next line if label-only
    let amounts = extractAmountsFromLine(line, receiptCurrency);
    if (amounts.length === 0 && score > 0 && i + 1 < blocks.length) {
      const nextBlock = blocks[i + 1];
      if (nextBlock && Math.abs(nextBlock.bbox.y - block.bbox.y) <= 0.05) {
        amounts = extractAmountsFromLine(nextBlock.text, receiptCurrency);
      }
    }

    for (const amt of amounts) {
      candidates.push({
        minor: amt.minor,
        currency: amt.currency,
        score: score + (block.bbox.y >= 0.45 ? 1 : 0),
        lineConfidence: block.confidence,
      });
    }
  }

  candidates.sort((a, b) =>
    b.score !== a.score
      ? b.score - a.score
      : b.minor > a.minor
        ? 1
        : b.minor < a.minor
          ? -1
          : 0
  );

  const best = candidates[0];
  const second = candidates[1];
  const ambiguousTotal =
    best === undefined ||
    best.score <= 0 ||
    (second !== undefined && second.score === best.score && second.minor !== best.minor);

  const amountConfidence: FieldConfidence = !best
    ? 'low'
    : ambiguousTotal || best.lineConfidence < 0.7
      ? 'low'
      : best.score >= 4
        ? 'high'
        : 'medium';

  const { date, confidence: dateConfidence } = extractReceiptDate(
    blocks.map((b) => b.text),
    fallbackLocalDate
  );
  const { supplierName, placeName, supplierConfidence, placeConfidence } =
    extractSupplierAndPlace(blocks);

  const overall: FieldConfidence =
    amountConfidence === 'low' ? 'low' : amountConfidence === 'high' ? 'high' : 'medium';

  return {
    amountMinor: best ? best.minor : null,
    currency: best ? best.currency : receiptCurrency,
    direction: 'expense',
    accountId: defaultMainAccountId,
    accountSlug: 'main',
    categoryId: null,
    categorySlugHint: 'other',
    placeName,
    supplierName,
    note: supplierName ? `Facture ${supplierName}` : 'Facture',
    occurredAtUtcMs: nowUtcMs,
    occurredLocalDate: date,
    captureSource: 'ocr',
    rawInputText: fullText,
    attachmentTempRef: null,
    confidence: {
      overall,
      amount: amountConfidence,
      currency: best ? 'high' : 'low',
      account: 'medium',
      date: dateConfidence,
      supplier: supplierConfidence,
      place: placeConfidence,
    },
    disambiguationOptions: [],
    requiresConfirmation: true, // Mandatory OCR Review Sheet before commit
  };
}
