import type { FlaggedEvent, MaskScope, SrtCue } from '../types/theater';
import { findProfanityMatches } from './profanity';

const TIMESTAMP_LINE_RE =
  /(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})\s*-->\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/;

function parseTimeParts(h: string | undefined, m: string, s: string, ms: string): number {
  const hours = h ? Number.parseInt(h, 10) : 0;
  const mins = Number.parseInt(m, 10);
  const secs = Number.parseInt(s, 10);
  const millis = Number.parseInt(ms.padEnd(3, '0').slice(0, 3), 10);
  return ((hours * 3600 + mins * 60 + secs) * 1000) + millis;
}

export function cleanSubtitleText(raw: string): string {
  return raw
    .replace(/\{\\[^}]*\}/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseSrt(rawInput: string): SrtCue[] {
  if (!rawInput) return [];
  const normalized = rawInput.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];

  const blocks = normalized.split(/\n{2,}/);
  const parsed: SrtCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    if (lines.length === 0) continue;

    let timeLineIdx = -1;
    let timeMatch: RegExpMatchArray | null = null;
    for (let i = 0; i < Math.min(lines.length, 3); i++) {
      const m = lines[i].match(TIMESTAMP_LINE_RE);
      if (m) {
        timeLineIdx = i;
        timeMatch = m;
        break;
      }
    }

    if (timeLineIdx === -1 || !timeMatch) continue;

    const startMs = parseTimeParts(timeMatch[1], timeMatch[2], timeMatch[3], timeMatch[4]);
    const rawEndMs = parseTimeParts(timeMatch[5], timeMatch[6], timeMatch[7], timeMatch[8]);
    const endMs = Math.max(startMs + 250, rawEndMs);

    const textLines = lines.slice(timeLineIdx + 1);
    const rawText = textLines.join('\n').trim();
    const text = cleanSubtitleText(rawText);
    if (!text) continue;

    const numericId = timeLineIdx > 0 ? Number.parseInt(lines[0], 10) : Number.NaN;
    parsed.push({
      id: Number.isFinite(numericId) ? numericId : parsed.length + 1,
      index: parsed.length,
      startMs,
      endMs,
      rawText,
      text,
    });
  }

  return parsed
    .toSorted((a, b) => a.startMs - b.startMs)
    .map((cue, idx) => ({ ...cue, index: idx }));
}

export function computeFlaggedEvents(
  cues: SrtCue[],
  filterWords: string[],
  prePadMs = 150,
  postPadMs = 150,
  maskScope: MaskScope = 'word',
): FlaggedEvent[] {
  if (cues.length === 0 || filterWords.length === 0) return [];

  const rawWindows: FlaggedEvent[] = [];
  const safePrePad = Math.max(0, prePadMs);
  const safePostPad = Math.max(0, postPadMs);

  for (const cue of cues) {
    const matches = findProfanityMatches(cue.text, filterWords);
    if (matches.length === 0) continue;

    if (maskScope === 'sentence') {
      const words: string[] = [];
      for (const m of matches) {
        const lower = m.word.toLowerCase();
        if (!words.includes(lower)) words.push(lower);
      }
      rawWindows.push({
        id: `${cue.id}-${cue.index}-sentence`,
        cueId: cue.id,
        cueIndex: cue.index,
        cueStartMs: cue.startMs,
        cueEndMs: cue.endMs,
        cueText: cue.text,
        words,
        wordStartMs: cue.startMs,
        wordEndMs: cue.endMs,
        windowStartMs: Math.max(0, cue.startMs - safePrePad),
        windowEndMs: cue.endMs + safePostPad,
      });
      continue;
    }

    const cueDuration = Math.max(250, cue.endMs - cue.startMs);
    const totalChars = Math.max(1, cue.text.length);

    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const startFraction = Math.min(1, Math.max(0, m.matchIndex / totalChars));
      const endFraction = Math.min(1, Math.max(startFraction, (m.matchIndex + m.matchLength) / totalChars));

      const wordStartMs = Math.round(cue.startMs + startFraction * cueDuration);
      const interpolatedEndMs = Math.round(cue.startMs + endFraction * cueDuration);
      const wordEndMs = Math.min(cue.endMs + 120, Math.max(wordStartMs + 280, interpolatedEndMs));

      const windowStartMs = Math.max(0, wordStartMs - safePrePad);
      const windowEndMs = wordEndMs + safePostPad;

      rawWindows.push({
        id: `${cue.id}-${cue.index}-${i}`,
        cueId: cue.id,
        cueIndex: cue.index,
        cueStartMs: cue.startMs,
        cueEndMs: cue.endMs,
        cueText: cue.text,
        words: [m.word.toLowerCase()],
        wordStartMs,
        wordEndMs,
        windowStartMs,
        windowEndMs,
      });
    }
  }

  if (rawWindows.length === 0) return [];

  const sorted = rawWindows.toSorted((a, b) => a.windowStartMs - b.windowStartMs);
  const merged: FlaggedEvent[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const next = sorted[i];
    if (next.windowStartMs <= prev.windowEndMs + 120) {
      prev.windowEndMs = Math.max(prev.windowEndMs, next.windowEndMs);
      prev.wordEndMs = Math.max(prev.wordEndMs, next.wordEndMs);
      for (const w of next.words) {
        if (!prev.words.includes(w)) {
          prev.words.push(w);
        }
      }
      if (next.cueIndex !== prev.cueIndex) {
        prev.cueEndMs = Math.max(prev.cueEndMs, next.cueEndMs);
      }
    } else {
      merged.push(next);
    }
  }

  return merged;
}

export function formatClockMs(ms: number, includeTenths = true): string {
  const clamped = Math.max(0, ms);
  const totalSeconds = Math.floor(clamped / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const tenths = Math.floor((clamped % 1000) / 100);

  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return includeTenths ? `${hh}:${mm}:${ss}.${tenths}` : `${hh}:${mm}:${ss}`;
}

export function formatCountdownMs(ms: number): string {
  const clamped = Math.max(0, ms);
  if (clamped < 60_000) {
    return `${(clamped / 1000).toFixed(1)}s`;
  }
  const totalSeconds = Math.ceil(clamped / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}
