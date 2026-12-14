import { extractReceiptDraft } from '@domain/capture/receiptExtractor';
import type {
  LedgerRepositoryPort,
  MediaStorePort,
  OcrEnginePort,
} from '@domain/ports';
import type { TransactionDraft } from '@domain/types';

export interface ReceiptOcrDraftResult {
  draft: TransactionDraft;
  savedImageUri: string;
  ocrSucceeded: boolean;
  ocrError?: string;
}

/**
 * Normalizes and persists the receipt JPEG BEFORE invoking OCR so photo storage
 * never depends on OCR success. Always produces a draft with requiresConfirmation = true.
 */
export async function runReceiptOcrDraft(params: {
  sourceImageUri: string;
  mediaStore: MediaStorePort;
  ocrEngine: OcrEnginePort;
  repo: LedgerRepositoryPort;
  nowUtcMs: number;
  localDate: string;
}): Promise<ReceiptOcrDraftResult> {
  const saved = await params.mediaStore.saveReceiptImage(params.sourceImageUri);
  const [mainAccount, settings] = await Promise.all([
    params.repo.getMainAccount(),
    params.repo.getSettings(),
  ]);
  const defaultCurrency = settings.defaultCurrency ?? 'TND';

  try {
    const ocrResult = await params.ocrEngine.recognizeReceipt(saved.absoluteUri);
    const ocrRawJson = JSON.stringify({
      engine: ocrResult.engine,
      durationMs: ocrResult.durationMs,
      blocks: ocrResult.blocks,
    });
    const draft = extractReceiptDraft(
      ocrResult.blocks,
      params.nowUtcMs,
      params.localDate,
      mainAccount.id,
      defaultCurrency
    );
    draft.attachmentTempRef = {
      sha256: saved.sha256,
      relativePath: saved.relativePath,
      byteSize: saved.byteSize,
      ocrRawJson,
    };
    return {
      draft,
      savedImageUri: saved.absoluteUri,
      ocrSucceeded: true,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const fallbackDraft = extractReceiptDraft(
      [],
      params.nowUtcMs,
      params.localDate,
      mainAccount.id,
      defaultCurrency
    );
    fallbackDraft.attachmentTempRef = {
      sha256: saved.sha256,
      relativePath: saved.relativePath,
      byteSize: saved.byteSize,
      ocrRawJson: JSON.stringify({ error: message, blocks: [] }),
    };
    return {
      draft: fallbackDraft,
      savedImageUri: saved.absoluteUri,
      ocrSucceeded: false,
      ocrError: message,
    };
  }
}
