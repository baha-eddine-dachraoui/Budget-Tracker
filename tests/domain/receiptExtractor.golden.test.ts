import { extractReceiptDraft, mergeOcrBlocks } from '@domain/capture/receiptExtractor';
import type { OcrBlock } from '@domain/types';
import { describe, expect, it } from 'vitest';
import fixtures from '../fixtures/receipt-ocr-golden.json';

describe('Bilingual French + Arabic receipt extractor golden fixtures', () => {
  it('achieves >= 85% exact amount+currency extraction and flags 100% of ambiguous/missing totals', () => {
    const scorable = fixtures.filter((f) => !f.expectLowConfidence);
    const lowConfCases = fixtures.filter((f) => f.expectLowConfidence);

    let exactHits = 0;
    for (const fx of scorable) {
      const draft = extractReceiptDraft(
        fx.blocks as OcrBlock[],
        1_765_536_000_000,
        '2026-12-12',
        'acc-main'
      );
      expect(draft.requiresConfirmation).toBe(true);
      const matched =
        draft.amountMinor === BigInt(fx.expectedAmountMinor!) &&
        draft.currency === fx.expectedCurrency;
      if (matched) exactHits += 1;
      if (fx.expectedDate) {
        expect(draft.occurredLocalDate).toBe(fx.expectedDate);
      }
    }

    expect(exactHits / scorable.length).toBeGreaterThanOrEqual(0.85);

    for (const fx of lowConfCases) {
      const draft = extractReceiptDraft(
        fx.blocks as OcrBlock[],
        1_765_536_000_000,
        '2026-12-12',
        'acc-main'
      );
      expect(draft.confidence.amount).toBe('low');
      expect(draft.confidence.overall).toBe('low');
    }
  });

  it('prefers PaddleOCR Arabic over overlapping ML Kit Latin gibberish (IoU >= 0.5)', () => {
    const blocks: OcrBlock[] = [
      {
        text: 'll / I lll',
        bbox: { x: 0.15, y: 0.05, width: 0.6, height: 0.05 },
        confidence: 0.45,
        source: 'mlkit',
      },
      {
        text: 'مقهى الياسمين',
        bbox: { x: 0.16, y: 0.05, width: 0.58, height: 0.05 },
        confidence: 0.93,
        source: 'paddle_arabic',
      },
    ];
    const merged = mergeOcrBlocks(blocks);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.text).toBe('مقهى الياسمين');
  });

  it('handles adjacent-line total amounts, USD currency, and overlapping Latin confidence arbitration', () => {
    const blocks: OcrBlock[] = [
      {
        text: 'ACME CLOUD INC',
        bbox: { x: 0.1, y: 0.05, width: 0.6, height: 0.04 },
        confidence: 0.9,
        source: 'mlkit',
      },
      {
        text: 'ACME CL0UD INC',
        bbox: { x: 0.1, y: 0.05, width: 0.6, height: 0.04 },
        confidence: 0.7,
        source: 'paddle_arabic',
      },
      {
        text: 'NET A PAYER',
        bbox: { x: 0.1, y: 0.72, width: 0.35, height: 0.04 },
        confidence: 0.95,
        source: 'mlkit',
      },
      {
        text: '$42.50',
        bbox: { x: 0.6, y: 0.72, width: 0.25, height: 0.04 },
        confidence: 0.96,
        source: 'mlkit',
      },
    ];
    const draft = extractReceiptDraft(blocks, 1_765_536_000_000, '2026-12-12');
    expect(draft.amountMinor).toBe(4250n);
    expect(draft.currency).toBe('USD');
    expect(draft.confidence.amount).toBe('high');
  });
});
