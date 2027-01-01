import type { FlaggedWordMatch } from '../types/theater';
import { DEFAULT_PROFANITY_LIST } from '../data/demoScene';

const STORAGE_KEY = 'bootube-theater-filter-words-v1';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeWordList(words: string[]): string[] {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of words) {
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    clean.push(trimmed);
  }
  return clean;
}

export function loadStoredFilterWords(): string[] {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed: unknown = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const clean = normalizeWordList(parsed.filter((v): v is string => typeof v === 'string'));
        if (clean.length > 0) return clean;
      }
    }
  } catch {
    // Fallback to defaults if storage is unavailable
  }
  return [...DEFAULT_PROFANITY_LIST];
}

export function saveFilterWords(words: string[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeWordList(words)));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function buildWordRegex(word: string): RegExp | null {
  const clean = word.trim();
  if (!clean) return null;

  let charPattern = '';
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '*') {
      charPattern += '[a-z*]';
    } else if (i > 0 && i < clean.length - 1 && /[a-z]/i.test(ch)) {
      charPattern += `[${escapeRegExp(ch)}\\*]`;
    } else {
      charPattern += escapeRegExp(ch);
    }
  }

  const startBoundary = /^[a-z0-9]/i.test(clean) ? '\\b' : '';
  const endBoundary = /[a-z0-9']$/i.test(clean) ? '(?:\\b|(?=\\s)|$)' : '';
  return new RegExp(`${startBoundary}(?:${charPattern})${endBoundary}`, 'gi');
}

export function findProfanityMatches(text: string, filterWords: string[]): FlaggedWordMatch[] {
  if (!text || filterWords.length === 0) return [];
  const sortedWords = normalizeWordList(filterWords).toSorted((a, b) => b.length - a.length);
  const matches: FlaggedWordMatch[] = [];

  for (const word of sortedWords) {
    const rx = buildWordRegex(word);
    if (!rx) continue;
    let m: RegExpExecArray | null;
    while ((m = rx.exec(text)) !== null) {
      const start = m.index;
      const len = m[0].length;
      const end = start + len;
      const overlapsLonger = matches.some(
        (existing) => start >= existing.matchIndex && end <= existing.matchIndex + existing.matchLength,
      );
      if (!overlapsLonger) {
        matches.push({ word: m[0], matchIndex: start, matchLength: len });
      }
      if (m.index === rx.lastIndex) rx.lastIndex++;
    }
  }

  return matches.toSorted((a, b) => a.matchIndex - b.matchIndex);
}

export function censorDisplayText(text: string, filterWords: string[], revealWords: boolean): string {
  if (revealWords || !text) return text;
  const matches = findProfanityMatches(text, filterWords);
  if (matches.length === 0) return text;

  let cursor = 0;
  let result = '';
  for (const match of matches) {
    if (match.matchIndex < cursor) continue;
    result += text.slice(cursor, match.matchIndex);
    const matchedStr = text.slice(match.matchIndex, match.matchIndex + match.matchLength);
    if (matchedStr.length <= 2) {
      result += '*'.repeat(matchedStr.length);
    } else {
      result += `${matchedStr[0]}${'*'.repeat(matchedStr.length - 2)}${matchedStr.at(-1) ?? ''}`;
    }
    cursor = match.matchIndex + match.matchLength;
  }
  result += text.slice(cursor);
  return result;
}
