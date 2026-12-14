import ar from '@i18n/locales/ar.json';
import en from '@i18n/locales/en.json';
import fr from '@i18n/locales/fr.json';
import { describe, expect, it } from 'vitest';

function flattenKeys(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flattenKeys(v as Record<string, unknown>, key));
    } else {
      out[key] = String(v ?? '');
    }
  }
  return out;
}

function extractInterpolationVars(text: string): string[] {
  const matches = text.match(/\{\{[^}]+\}\}/g) ?? [];
  return [...matches].sort();
}

describe('EN / FR / AR locale parity', () => {
  const enFlat = flattenKeys(en as Record<string, unknown>);
  const frFlat = flattenKeys(fr as Record<string, unknown>);
  const arFlat = flattenKeys(ar as Record<string, unknown>);
  const enKeys = Object.keys(enFlat).sort();

  it('has identical key sets across en, fr, and ar', () => {
    expect(Object.keys(frFlat).sort()).toEqual(enKeys);
    expect(Object.keys(arFlat).sort()).toEqual(enKeys);
  });

  it('has non-empty translations and matching interpolation tokens in every locale', () => {
    for (const key of enKeys) {
      expect(enFlat[key]?.trim().length, `en.${key} empty`).toBeGreaterThan(0);
      expect(frFlat[key]?.trim().length, `fr.${key} empty`).toBeGreaterThan(0);
      expect(arFlat[key]?.trim().length, `ar.${key} empty`).toBeGreaterThan(0);

      const expectedVars = extractInterpolationVars(enFlat[key] ?? '');
      expect(extractInterpolationVars(frFlat[key] ?? ''), `fr.${key} vars`).toEqual(
        expectedVars
      );
      expect(extractInterpolationVars(arFlat[key] ?? ''), `ar.${key} vars`).toEqual(
        expectedVars
      );
    }
  });
});
