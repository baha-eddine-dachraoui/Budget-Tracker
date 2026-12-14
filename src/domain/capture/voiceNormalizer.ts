import type { Account, FieldConfidence } from '../types';

export interface VoiceNormalizationResult {
  normalizedText: string;
  matchedProjectSlug?: string;
  confidence: FieldConfidence;
}

const SPOKEN_MULTIPLIERS: Array<[RegExp, string]> = [
  [/\b(?:one|a)\s+k\b/gi, '1k'],
  [/\btwo\s+k\b/gi, '2k'],
  [/\bthree\s+k\b/gi, '3k'],
  [/\bfour\s+k\b/gi, '4k'],
  [/\bfive\s+k\b/gi, '5k'],
  [/\bfive\s+hundred\s+millimes?\b/gi, '500 mil'],
  [/\bhalf\s+(?:a\s+)?dinar\b/gi, '0.5 tnd'],
];

const ASR_CURRENCY_FIXES: Array<[RegExp, string]> = [
  [/\b(?:tnt|t\s+and\s+d|t\s+n\s+d|t\.n\.d\.?|tea\s+and\s+d)\b/gi, 'tnd'],
  [/\bdinars?\b/gi, 'tnd'],
  [/\bmillimes?\b/gi, 'mil'],
  [/\bdollars?\b/gi, 'usd'],
  [/\beuros?\b/gi, 'eur'],
];

function foldProjectPhonetics(phrase: string): string {
  return phrase
    .toLowerCase()
    .replace(/\b(?:for|four|fore)\b/g, '4')
    .replace(/\b(?:to|too|two)\b/g, '2')
    .replace(/\b(?:one|won)\b/g, '1')
    .replace(/\b(?:three|tree)\b/g, '3')
    .replace(/\b(?:ate|eight)\b/g, '8')
    .replace(/\byou\s*th\b/g, 'youth')
    .replace(/[^a-z0-9]/g, '');
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (curr[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + cost
      );
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j] ?? 0;
  }
  return prev[n] ?? 0;
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  return 1 - levenshtein(a, b) / maxLen;
}

/**
 * Normalizes an offline English ASR transcript into clean parser-ready text
 * and resolves spoken "project <phrase>" mentions against active projects.
 * Callers pass `normalizedText` to `parseChatInput`.
 */
export function normalizeVoiceTranscript(
  transcript: string,
  activeProjects: Account[]
): VoiceNormalizationResult {
  let text = transcript.trim().replace(/\s+/g, ' ');
  for (const [pattern, replacement] of SPOKEN_MULTIPLIERS) {
    text = text.replace(pattern, replacement);
  }
  for (const [pattern, replacement] of ASR_CURRENCY_FIXES) {
    text = text.replace(pattern, replacement);
  }

  const projects = activeProjects.filter(
    (a) => a.kind === 'project' && a.archivedAt === null
  );

  // Match spoken "project <phrase>" (e.g. "1k tnd iphone 18 pro max project for youth")
  const projectRe = /\bproject\s+([a-z0-9][a-z0-9\s_-]{0,32})$/i;
  const match = projectRe.exec(text);
  if (!match || !match[1]) {
    return {
      normalizedText: text,
      confidence: text.length > 0 ? 'high' : 'low',
    };
  }

  const spokenPhrase = match[1].trim();
  const foldedSpoken = foldProjectPhonetics(spokenPhrase);

  if (projects.length === 0 || !foldedSpoken) {
    return {
      normalizedText: text.slice(0, match.index).trim(),
      confidence: 'low',
    };
  }

  const scored = projects
    .map((proj) => {
      const slugFolded = foldProjectPhonetics(proj.slug);
      const nameFolded = foldProjectPhonetics(proj.name);
      const score = Math.max(
        similarity(foldedSpoken, slugFolded),
        similarity(foldedSpoken, nameFolded)
      );
      return { project: proj, score };
    })
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  const second = scored[1];
  const isAmbiguousTie =
    best !== undefined && second !== undefined && best.score - second.score < 0.1;

  if (!best || best.score < 0.75 || isAmbiguousTie) {
    return {
      normalizedText: text.slice(0, match.index).trim(),
      confidence: 'low',
    };
  }

  const prefix = text.slice(0, match.index).trim();
  return {
    normalizedText: `${prefix} @${best.project.slug}`.trim(),
    matchedProjectSlug: best.project.slug,
    confidence: best.score >= 0.9 ? 'high' : 'medium',
  };
}
