import {
  OnlineFxProvider,
  extractTndRateStringFromFallbackCdn,
  extractTndRateStringFromOpenErApi,
  isDeviationOver20Pct,
} from '@infra/fx/fxProvider';
import { describe, expect, it } from 'vitest';
import { createTestSqliteDriver } from '../helpers/testDb';

describe('OnlineFxProvider (open.er-api.com primary + CDN fallback + decimal parsing)', () => {
  it('parses primary open.er-api.com responses, falls back to CDN on failure, and flags >20% rate jumps', async () => {
    expect(
      extractTndRateStringFromOpenErApi(
        '{"result":"success","rates":{"TND":3.124567}}'
      )
    ).toBe('3.124567');
    expect(
      extractTndRateStringFromFallbackCdn('{"usd":{"tnd":3.15}}', 'usd')
    ).toBe('3.15');
    expect(isDeviationOver20Pct(3_000_000n, 3_700_000n)).toBe(true);
    expect(isDeviationOver20Pct(3_000_000n, 3_200_000n)).toBe(false);

    const { rawDb, repo } = createTestSqliteDriver();
    try {
      const mockFetch = async (url: string) => {
        if (url.includes('open.er-api.com/v6/latest/USD')) {
          return {
            ok: true,
            text: async () => '{"result":"success","rates":{"TND":3.12}}',
          };
        }
        if (url.includes('open.er-api.com/v6/latest/EUR')) {
          throw new Error('Primary EUR timeout');
        }
        if (url.includes('currencies/eur.json')) {
          return {
            ok: true,
            text: async () => '{"eur":{"tnd":3.385}}',
          };
        }
        return { ok: false, text: async () => '' };
      };

      const provider = new OnlineFxProvider(
        repo,
        mockFetch,
        () => Date.parse('2026-12-12T12:00:00.000Z')
      );

      const first = await provider.refreshRatesIfStale(false);
      expect(first.offlineOrFailed).toBe(false);
      expect(first.updated).toHaveLength(2);
      expect((await repo.getFxRate('USD_TND'))?.rateMicros).toBe(3_120_000n);
      expect((await repo.getFxRate('EUR_TND'))?.rateMicros).toBe(3_385_000n);
      expect((await repo.getFxRate('EUR_TND'))?.provider).toBe(
        'fawazahmed0/currency-api'
      );

      // Within 24h window -> skipped cleanly
      const second = await provider.refreshRatesIfStale(false);
      expect(second.skippedBecauseFresh).toBe(true);
    } finally {
      rawDb.close();
    }
  });
});
