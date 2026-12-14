import { parseChatInput } from '@domain/capture/chatParser';
import { normalizeVoiceTranscript } from '@domain/capture/voiceNormalizer';
import type { Account } from '@domain/types';
import { describe, expect, it } from 'vitest';

const PROJECTS: Account[] = [
  {
    id: 'acc-main',
    kind: 'main',
    name: 'Main Money',
    slug: 'main',
    lowBalanceFloorMillimes: null,
    budgetAlertPct: null,
    floorAlertArmed: true,
    budgetAlertArmed: true,
    archivedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'acc-4youth',
    kind: 'project',
    name: '4Youth',
    slug: '4youth',
    lowBalanceFloorMillimes: null,
    budgetAlertPct: 80,
    floorAlertArmed: true,
    budgetAlertArmed: true,
    archivedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
];

describe('Voice transcript normalizer', () => {
  it('resolves "1k tnd iphone 18 pro max project 4youth" and phonetic "for youth" / "tnt"', () => {
    const res1 = normalizeVoiceTranscript(
      '1k tnd iphone 18 pro max project 4youth',
      PROJECTS
    );
    expect(res1.matchedProjectSlug).toBe('4youth');
    expect(res1.normalizedText).toBe('1k tnd iphone 18 pro max @4youth');

    const draft1 = parseChatInput(res1.normalizedText, {
      accounts: PROJECTS,
      recentTransactions: [],
      nowUtcMs: 1_765_536_000_000,
      localDate: '2026-12-12',
    });
    expect(draft1.amountMinor).toBe(1_000_000n);
    expect(draft1.currency).toBe('TND');
    expect(draft1.accountSlug).toBe('4youth');

    const res2 = normalizeVoiceTranscript(
      'one k tnt iphone 18 pro max project for youth',
      PROJECTS
    );
    expect(res2.matchedProjectSlug).toBe('4youth');
    expect(res2.normalizedText).toContain('1k tnd');
    expect(res2.normalizedText).toContain('@4youth');
  });

  it('flags low confidence on ambiguous close project ties', () => {
    const closeProjects: Account[] = [
      ...PROJECTS,
      {
        ...PROJECTS[1]!,
        id: 'acc-2youth',
        name: '2Youth',
        slug: '2youth',
      },
    ];
    const tie = normalizeVoiceTranscript('50 tnd hosting project youth', closeProjects);
    expect(tie.confidence).toBe('low');
    expect(tie.matchedProjectSlug).toBeUndefined();
  });

  it('handles transcripts without a spoken project phrase, empty input, and no active projects', () => {
    const res = normalizeVoiceTranscript('five hundred millimes coffee', PROJECTS);
    expect(res.normalizedText).toBe('500 mil coffee');
    expect(res.confidence).toBe('high');

    expect(normalizeVoiceTranscript('', PROJECTS).confidence).toBe('low');
    expect(normalizeVoiceTranscript('20 tnd lunch project ghost', []).confidence).toBe('low');
  });
});
