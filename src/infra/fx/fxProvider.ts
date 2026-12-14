import { parseDecimalToMicros } from '@domain/money';
import type { FxFetchResult, FxProviderPort, LedgerRepositoryPort } from '@domain/ports';

const DAY_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;

interface FetchResponseLike {
  ok: boolean;
  text(): Promise<string>;
}

export type FetchFn = (
  input: string,
  init?: { signal?: AbortSignal }
) => Promise<FetchResponseLike>;

/**
 * Extracts numeric TND rate directly from raw JSON text using decimal-string matching
 * so IEEE-754 float precision drift is avoided before scaling to integer micros.
 */
export function extractTndRateStringFromOpenErApi(rawJsonText: string): string | null {
  try {
    const parsed = JSON.parse(rawJsonText) as {
      result?: unknown;
      rates?: Record<string, unknown>;
    };
    if (parsed.result !== 'success' || !parsed.rates || typeof parsed.rates !== 'object') {
      return null;
    }
    const rawNum = parsed.rates.TND;
    if (typeof rawNum !== 'number' || !Number.isFinite(rawNum) || rawNum <= 0) {
      return null;
    }
    const exactMatch = /"TND"\s*:\s*(\d+(?:\.\d+)?)/.exec(rawJsonText);
    return exactMatch?.[1] ?? String(rawNum);
  } catch {
    return null;
  }
}

export function extractTndRateStringFromFallbackCdn(
  rawJsonText: string,
  baseLower: 'usd' | 'eur'
): string | null {
  try {
    const parsed = JSON.parse(rawJsonText) as Record<string, Record<string, unknown>>;
    const ratesObj = parsed[baseLower];
    if (!ratesObj || typeof ratesObj !== 'object') return null;
    const rawNum = ratesObj.tnd;
    if (typeof rawNum !== 'number' || !Number.isFinite(rawNum) || rawNum <= 0) {
      return null;
    }
    const exactMatch = /"tnd"\s*:\s*(\d+(?:\.\d+)?)/.exec(rawJsonText);
    return exactMatch?.[1] ?? String(rawNum);
  } catch {
    return null;
  }
}

export function isDeviationOver20Pct(oldMicros: bigint, newMicros: bigint): boolean {
  if (oldMicros <= 0n) return false;
  const diff = newMicros >= oldMicros ? newMicros - oldMicros : oldMicros - newMicros;
  return diff * 100n > oldMicros * 20n;
}

export class OnlineFxProvider implements FxProviderPort {
  constructor(
    private readonly repo: LedgerRepositoryPort,
    private readonly fetchImpl: FetchFn = (url, init) => fetch(url, init),
    private readonly nowProvider: () => number = () => Date.now()
  ) {}

  private async fetchWithTimeout(url: string): Promise<FetchResponseLike> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      return await this.fetchImpl(url, { signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchSinglePair(
    base: 'USD' | 'EUR'
  ): Promise<{ rateMicros: bigint; provider: string } | null> {
    const primaryUrl = `https://open.er-api.com/v6/latest/${base}`;
    try {
      const res = await this.fetchWithTimeout(primaryUrl);
      if (res.ok) {
        const text = await res.text();
        const rateStr = extractTndRateStringFromOpenErApi(text);
        if (rateStr) {
          return {
            rateMicros: parseDecimalToMicros(rateStr),
            provider: 'open.er-api.com',
          };
        }
      }
    } catch {
      // Fall through to secondary CDN fallback
    }

    const baseLower = base.toLowerCase() as 'usd' | 'eur';
    const fallbackUrl = `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${baseLower}.json`;
    try {
      const res = await this.fetchWithTimeout(fallbackUrl);
      if (res.ok) {
        const text = await res.text();
        const rateStr = extractTndRateStringFromFallbackCdn(text, baseLower);
        if (rateStr) {
          return {
            rateMicros: parseDecimalToMicros(rateStr),
            provider: 'fawazahmed0/currency-api',
          };
        }
      }
    } catch {
      return null;
    }

    return null;
  }

  async refreshRatesIfStale(force = false): Promise<{
    updated: FxFetchResult[];
    skippedBecauseFresh: boolean;
    offlineOrFailed: boolean;
  }> {
    const nowMs = this.nowProvider();
    const existingRates = await this.repo.listFxRates();

    if (!force && existingRates.length === 2) {
      const allFresh = existingRates.every((r) => {
        const ts = Date.parse(r.fetchedAt);
        return !Number.isNaN(ts) && nowMs - ts < DAY_MS;
      });
      if (allFresh) {
        return { updated: [], skippedBecauseFresh: true, offlineOrFailed: false };
      }
    }

    const updated: FxFetchResult[] = [];
    const nowIso = new Date(nowMs).toISOString();

    for (const base of ['USD', 'EUR'] as const) {
      const pair = `${base}_TND` as const;
      const fetched = await this.fetchSinglePair(base);
      if (!fetched) continue;

      const prev = existingRates.find((r) => r.pair === pair);
      const deviationOver20Pct = prev
        ? isDeviationOver20Pct(prev.rateMicros, fetched.rateMicros)
        : false;

      await this.repo.upsertFxRate({
        pair,
        rateMicros: fetched.rateMicros,
        provider: fetched.provider,
        fetchedAt: nowIso,
      });

      updated.push({
        pair,
        rateMicros: fetched.rateMicros,
        provider: fetched.provider,
        fetchedAt: nowIso,
        deviationOver20Pct,
      });
    }

    return {
      updated,
      skippedBecauseFresh: false,
      offlineOrFailed: updated.length === 0,
    };
  }
}
