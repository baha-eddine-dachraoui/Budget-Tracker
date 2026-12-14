import ar from '@i18n/locales/ar.json';
import en from '@i18n/locales/en.json';
import fr from '@i18n/locales/fr.json';
import { PALETTE, WCAG_CONTRAST_AUDIT_PAIRS } from '@ui/theme/tokens';
import { describe, expect, it } from 'vitest';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, next));
    } else {
      keys.push(next);
    }
  }
  return keys.sort();
}

describe('WCAG 2.2 AA semantic palette & trilingual catalog parity', () => {
  it('passes 0 contrast violations across every declared semantic pairing', () => {
    for (const pair of WCAG_CONTRAST_AUDIT_PAIRS) {
      const ratio = contrastRatio(pair.foreground, pair.background);
      expect(ratio, `${pair.name} (${ratio.toFixed(2)}:1)`).toBeGreaterThanOrEqual(
        pair.minRatio
      );
    }

    // Confirm #337418 is indeed < 3.0:1 on #202020, validating its restriction to decorative dividers
    expect(contrastRatio(PALETTE.forestGreen, PALETTE.charcoal)).toBeLessThan(3.0);
  });

  it('maintains 100% key parity across en.json, fr.json, and ar.json', () => {
    const enKeys = collectKeys(en);
    const frKeys = collectKeys(fr);
    const arKeys = collectKeys(ar);
    expect(frKeys).toEqual(enKeys);
    expect(arKeys).toEqual(enKeys);
  });
});
