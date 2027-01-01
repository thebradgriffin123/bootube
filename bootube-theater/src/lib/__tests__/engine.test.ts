import { describe, expect, it } from 'vitest';
import { DEMO_SCENE_SRT, DEFAULT_PROFANITY_LIST } from '../../data/demoScene';
import { computeFlaggedEvents, formatClockMs, parseSrt } from '../srt';
import { censorDisplayText, findProfanityMatches } from '../profanity';
import { matchTranscriptToSrt } from '../syncMatcher';
import { generatePaulKelletPinkSamples } from '../audioEngine';

describe('SRT parser and word-level timing interpolation', () => {
  it('parses the built-in Demo Scene SRT preset accurately', () => {
    const cues = parseSrt(DEMO_SCENE_SRT);
    expect(cues).toHaveLength(20);
    expect(cues[0]).toMatchObject({
      id: 1,
      startMs: 1200,
      endMs: 4900,
    });
    expect(cues[2].text).toContain('hell');
  });

  it('strips HTML/ASS formatting tags and supports dot decimals', () => {
    const raw = `1\n00:01:10.250 --> 00:01:14.750\n{\\an8}<i>What the fuck</i> are you doing?`;
    const cues = parseSrt(raw);
    expect(cues).toHaveLength(1);
    expect(cues[0].text).toBe('What the fuck are you doing?');
    expect(cues[0].startMs).toBe(70250);
  });

  it('interpolates sub-cue word start/end using character position and configurable padding', () => {
    const cue = parseSrt(`1\n00:00:10,000 --> 00:00:20,000\n0123456789 damn 0123456789`)[0];
    const events = computeFlaggedEvents([cue], ['damn'], 150, 150);
    expect(events).toHaveLength(1);
    const ev = events[0];
    // "damn" starts near char 11 of 25 (~44% across 10s = ~4400ms after 10000ms -> ~14400ms)
    expect(ev.wordStartMs).toBeGreaterThan(13800);
    expect(ev.wordStartMs).toBeLessThan(15000);
    expect(ev.windowStartMs).toBe(ev.wordStartMs - 150);
    expect(ev.windowEndMs).toBe(ev.wordEndMs + 150);
  });

  it('merges overlapping/adjacent profanity windows cleanly', () => {
    const cue = parseSrt(`1\n00:00:10,000 --> 00:00:12,000\nshit damn`)[0];
    const events = computeFlaggedEvents([cue], ['shit', 'damn'], 150, 150);
    expect(events).toHaveLength(1);
    expect(events[0].words).toEqual(['shit', 'damn']);
  });

  it('masks the entire cue window in whole-sentence mode even if the word is at the end', () => {
    const cue = parseSrt(`1\n00:00:10,000 --> 00:00:16,500\nLook at the readout before we open, oh shit`)[0];
    const events = computeFlaggedEvents([cue], ['shit'], 150, 200, 'sentence');
    expect(events).toHaveLength(1);
    expect(events[0].windowStartMs).toBe(9850);
    expect(events[0].windowEndMs).toBe(16700);
    expect(events[0].words).toEqual(['shit']);
  });
});

describe('Profanity word-boundary matching & display redaction', () => {
  it('avoids false positives inside substrings like hello or glass', () => {
    const matches = findProfanityMatches('Hello from the glass pavilion shell!', DEFAULT_PROFANITY_LIST);
    expect(matches).toHaveLength(0);
  });

  it('censors profanity for dark-room script preview unless reveal is on', () => {
    expect(censorDisplayText('What the fuck happened?', ['fuck'], false)).toBe('What the f**k happened?');
    expect(censorDisplayText('What the fuck happened?', ['fuck'], true)).toBe('What the fuck happened?');
  });
});

describe('Audio Sync Fuzzy Dialogue Matcher', () => {
  const cues = parseSrt(DEMO_SCENE_SRT);

  it('locks onto the right cue from 6-8 spoken words with minor ASR error', () => {
    const result = matchTranscriptToSrt('thermal readout before we open the hatch', cues);
    expect(result).not.toBeNull();
    expect(result!.cueId).toBe(6);
    expect(result!.confidence).toBeGreaterThan(0.6);
    expect(result!.estimatedMovieMs).toBeGreaterThanOrEqual(23100);
    expect(result!.estimatedMovieMs).toBeLessThanOrEqual(28500);
  });

  it('handles slight ASR mishearings via Levenshtein similarity', () => {
    const result = matchTranscriptToSrt('rusted wrench to a titanum lock', cues);
    expect(result).not.toBeNull();
    expect(result!.cueId).toBe(8);
  });

  it('formats timestamps deterministically', () => {
    expect(formatClockMs(3661500)).toBe('01:01:01.5');
  });
});

describe('Paul Kellet Pink Noise Buffer', () => {
  it('generates bounded non-clipping stereo-ready pink noise samples', () => {
    const samples = generatePaulKelletPinkSamples(8192);
    expect(samples).toHaveLength(8192);
    let maxAbs = 0;
    for (const s of samples) {
      expect(Number.isFinite(s)).toBe(true);
      if (Math.abs(s) > maxAbs) maxAbs = Math.abs(s);
    }
    expect(maxAbs).toBeGreaterThan(0.05);
    expect(maxAbs).toBeLessThanOrEqual(1);
  });
});
