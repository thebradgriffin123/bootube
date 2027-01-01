import type { SrtCue, SyncMatchResult } from '../types/theater';

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'am', 'are', 'was', 'were', 'be', 'been',
  'to', 'of', 'in', 'on', 'at', 'for', 'and', 'or', 'it', 'that',
  'this', 'i', 'you', 'he', 'she', 'we', 'they', 'my', 'your', 'me',
]);

const CONTRACTION_EXPANSIONS: Record<string, string[]> = {
  "don't": ['do', 'not'],
  "doesn't": ['does', 'not'],
  "didn't": ['did', 'not'],
  "can't": ['can', 'not'],
  "won't": ['will', 'not'],
  "isn't": ['is', 'not'],
  "aren't": ['are', 'not'],
  "wasn't": ['was', 'not'],
  "weren't": ['were', 'not'],
  "i'm": ['i', 'am'],
  "you're": ['you', 'are'],
  "we're": ['we', 'are'],
  "they're": ['they', 'are'],
  "it's": ['it', 'is'],
  "that's": ['that', 'is'],
  "what's": ['what', 'is'],
  "let's": ['let', 'us'],
  "i've": ['i', 'have'],
  "i'll": ['i', 'will'],
  "you'll": ['you', 'will'],
};

export function tokenizeDialogue(text: string): string[] {
  if (!text) return [];
  const cleaned = text
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/[’‘`]/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return [];

  const tokens: string[] = [];
  for (const rawWord of cleaned.split(' ')) {
    const w = rawWord.replace(/^'+|'+$/g, '');
    if (!w) continue;
    const expanded = CONTRACTION_EXPANSIONS[w];
    if (expanded) {
      tokens.push(...expanded);
    } else {
      tokens.push(w.replace(/'/g, ''));
    }
  }
  return tokens;
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

export function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen <= 2) return 0;
  if (Math.abs(a.length - b.length) > 2) return 0;
  const dist = levenshteinDistance(a, b);
  const sim = 1 - dist / maxLen;
  return sim >= 0.72 ? sim : 0;
}

function tokenWeight(token: string): number {
  if (STOP_WORDS.has(token) || token.length <= 2) return 0.35;
  if (token.length >= 7) return 1.25;
  return 1.0;
}

interface CandidateSpan {
  cue: SrtCue;
  endCue: SrtCue;
  tokens: string[];
  spanStartMs: number;
  spanEndMs: number;
}

function buildCandidateSpans(cues: SrtCue[]): CandidateSpan[] {
  const spans: CandidateSpan[] = [];
  for (let i = 0; i < cues.length; i++) {
    const t1 = tokenizeDialogue(cues[i].text);
    if (t1.length > 0) {
      spans.push({
        cue: cues[i],
        endCue: cues[i],
        tokens: t1,
        spanStartMs: cues[i].startMs,
        spanEndMs: cues[i].endMs,
      });
    }
    if (i + 1 < cues.length && cues[i + 1].startMs - cues[i].endMs <= 2200) {
      const t2 = tokenizeDialogue(cues[i + 1].text);
      if (t1.length > 0 && t2.length > 0) {
        spans.push({
          cue: cues[i + 1],
          endCue: cues[i + 1],
          tokens: [...t1, ...t2],
          spanStartMs: cues[i].startMs,
          spanEndMs: cues[i + 1].endMs,
        });
      }
    }
  }
  return spans;
}

export interface MatchOptions {
  currentClockMs?: number;
  hasActiveLock?: boolean;
  isFinal?: boolean;
}

export function matchTranscriptToSrt(
  transcript: string,
  cues: SrtCue[],
  options: MatchOptions = {},
): SyncMatchResult | null {
  if (!transcript || cues.length === 0) return null;
  const allSpokenTokens = tokenizeDialogue(transcript);
  if (allSpokenTokens.length < 2) return null;

  // Test slices of the trailing 5..10 words so stale earlier words never dilute fresh speech
  const slices: string[][] = [];
  const fullTail = allSpokenTokens.slice(-10);
  slices.push(fullTail);
  if (allSpokenTokens.length >= 7) {
    slices.push(allSpokenTokens.slice(-6));
  }
  if (allSpokenTokens.length >= 5) {
    slices.push(allSpokenTokens.slice(-4));
  }

  const spans = buildCandidateSpans(cues);
  const { currentClockMs = 0, hasActiveLock = false, isFinal = false } = options;

  let bestScore = 0;
  let bestResult: SyncMatchResult | null = null;

  for (const spoken of slices) {
    let spokenWeightTotal = 0;
    for (const st of spoken) spokenWeightTotal += tokenWeight(st);
    if (spokenWeightTotal <= 0) continue;

    for (const span of spans) {
      let matchedWeight = 0;
      let matchedCount = 0;
      let meaningfulMatched = 0;
      let lastCueTokenIdx = -1;
      let orderedMatches = 0;
      const usedIndices = new Set<number>();

      for (const st of spoken) {
        let bestTokSim = 0;
        let bestIdx = -1;
        for (let ci = 0; ci < span.tokens.length; ci++) {
          if (usedIndices.has(ci)) continue;
          const sim = tokenSimilarity(st, span.tokens[ci]);
          if (sim > bestTokSim) {
            bestTokSim = sim;
            bestIdx = ci;
          }
        }
        if (bestTokSim > 0 && bestIdx !== -1) {
          usedIndices.add(bestIdx);
          matchedWeight += bestTokSim * tokenWeight(st);
          matchedCount++;
          if (!STOP_WORDS.has(st) && st.length >= 3) meaningfulMatched++;
          if (bestIdx > lastCueTokenIdx) {
            orderedMatches++;
            lastCueTokenIdx = bestIdx;
          }
        }
      }

      if (matchedCount < 2 || meaningfulMatched < 1) continue;

      const recallOnSpoken = matchedWeight / spokenWeightTotal;
      const cueCoverage = Math.min(1, matchedCount / Math.min(span.tokens.length, spoken.length));
      const orderRatio = orderedMatches / matchedCount;

      let score = recallOnSpoken * 0.56 + cueCoverage * 0.28 + orderRatio * 0.16;

      if (hasActiveLock) {
        const deltaMs = span.cue.startMs - currentClockMs;
        if (deltaMs >= -15_000 && deltaMs <= 45_000) {
          score += 0.06;
        }
      }

      const clampedConfidence = Math.min(0.99, Math.max(0, score));
      if (clampedConfidence >= 0.48 && clampedConfidence > bestScore) {
        const spanDur = Math.max(300, span.spanEndMs - span.spanStartMs);
        const progressFraction =
          lastCueTokenIdx >= 0
            ? Math.min(1, (lastCueTokenIdx + 1) / Math.max(1, span.tokens.length))
            : 0.75;
        const asrLagCompensationMs = isFinal ? 340 : 160;
        const estimatedMovieMs = Math.round(span.spanStartMs + progressFraction * spanDur + asrLagCompensationMs);

        bestScore = clampedConfidence;
        bestResult = {
          cueId: span.cue.id,
          cueIndex: span.cue.index,
          cueText: span.cue.text,
          confidence: Number(clampedConfidence.toFixed(2)),
          estimatedMovieMs,
          matchedTokens: matchedCount,
          transcriptSample: spoken.join(' '),
        };
      }
    }
  }

  return bestResult;
}
