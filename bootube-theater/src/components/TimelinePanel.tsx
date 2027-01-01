import { useId, useState } from 'react';
import {
  AlertTriangle,
  AudioWaveform,
  CheckCircle2,
  Clock,
  Search,
  Sparkles,
} from 'lucide-react';
import type { FlaggedEvent, SrtCue, SyncMatchResult } from '../types/theater';
import { censorDisplayText } from '../lib/profanity';
import { formatClockMs, formatCountdownMs } from '../lib/srt';

interface TimelinePanelProps {
  cues: SrtCue[];
  flaggedEvents: FlaggedEvent[];
  currentClockMs: number;
  btLatencyMs: number;
  activeCueIndex: number;
  activeMaskEvent: FlaggedEvent | null;
  filterWords: string[];
  revealWords: boolean;
  isListening: boolean;
  liveTranscript: string;
  lastMatch: SyncMatchResult | null;
  speechSupported: boolean;
  speechError: string | null;
  onJumpToMs: (ms: number) => void;
  onTestDialogueMatch: (phrase: string) => void;
}

export function TimelinePanel({
  cues,
  flaggedEvents,
  currentClockMs,
  btLatencyMs,
  activeCueIndex,
  activeMaskEvent,
  filterWords,
  revealWords,
  isListening,
  liveTranscript,
  lastMatch,
  speechSupported,
  speechError,
  onJumpToMs,
  onTestDialogueMatch,
}: TimelinePanelProps) {
  const [scriptSearch, setScriptSearch] = useState('');
  const [testPhrase, setTestPhrase] = useState('');
  const [viewMode, setViewMode] = useState<'upcoming' | 'script'>('upcoming');
  const scriptSearchId = useId();
  const testInputId = useId();

  const upcomingEvents = flaggedEvents.filter((ev) => ev.windowEndMs >= currentClockMs - 1200);
  const currentCue = activeCueIndex >= 0 ? cues[activeCueIndex] : null;
  const normalizedQuery = scriptSearch.trim().toLowerCase();
  const filteredCues = normalizedQuery
    ? cues.filter((c) => c.text.toLowerCase().includes(normalizedQuery))
    : cues;

  return (
    <div className="space-y-3">
      {/* Live Speech Lock & Closed Caption Monitor */}
      <section aria-label="Auto-Listen Dialogue Lock" className="rounded-2xl border border-amber-950/70 bg-[#050403] p-3.5 sm:p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AudioWaveform className={`h-4 w-4 ${isListening ? 'text-amber-400 animate-pulse' : 'text-stone-500'}`} aria-hidden="true" />
            <h2 className="text-sm font-semibold uppercase tracking-wide text-amber-400">
              Dialogue Lock &amp; Live CC
            </h2>
          </div>
          {lastMatch ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-700/70 bg-amber-950/40 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              <span>{Math.round(lastMatch.confidence * 100)}% Match Lock</span>
            </span>
          ) : (
            <span className="rounded-full border border-stone-800 bg-black px-2.5 py-0.5 text-[11px] text-stone-400">
              {isListening ? 'Listening for speech...' : 'Awaiting sync lock'}
            </span>
          )}
        </div>

        {/* Active cue box */}
        <div className="rounded-xl border border-stone-900 bg-black p-3">
          <div className="mb-1 flex items-center justify-between text-[11px] text-stone-500">
            <span>{currentCue ? `Cue #${currentCue.id} • ${formatClockMs(currentCue.startMs, false)}` : 'No active dialogue at clock'}</span>
            {currentCue && <span>to {formatClockMs(currentCue.endMs, false)}</span>}
          </div>
          <p className="min-h-[2.75rem] text-sm leading-relaxed text-stone-200">
            {currentCue
              ? censorDisplayText(currentCue.text, filterWords, revealWords)
              : 'Press Play, tap a subtitle line below, or turn on Auto-Listen Sync to track the film.'}
          </p>
        </div>

        {/* Live transcript & verified match */}
        <div className="mt-2.5 space-y-1.5 rounded-xl border border-stone-900/90 bg-black/80 px-3 py-2 text-xs">
          <div className="flex items-start justify-between gap-2">
            <span className="shrink-0 font-medium text-stone-400">Heard:</span>
            <span className="text-right font-mono text-stone-300">
              {liveTranscript ? `“${liveTranscript}”` : '—'}
            </span>
          </div>
          {lastMatch && (
            <div className="flex items-start justify-between gap-2 border-t border-stone-900 pt-1.5">
              <span className="shrink-0 font-medium text-amber-500">Matched #{lastMatch.cueId}:</span>
              <span className="text-right text-stone-300">
                {censorDisplayText(lastMatch.cueText, filterWords, revealWords)}
              </span>
            </div>
          )}
          {speechError && (
            <p className="border-t border-stone-900 pt-1.5 text-[11px] text-red-400">{speechError}</p>
          )}
          {!speechSupported && (
            <p className="border-t border-stone-900 pt-1.5 text-[11px] text-amber-500">
              SpeechRecognition isn’t supported in this browser; Manual Sync &amp; Micro-Nudge stay active.
            </p>
          )}
        </div>

        {/* Dialogue matcher manual test box */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!testPhrase.trim()) return;
            onTestDialogueMatch(testPhrase.trim());
            setTestPhrase('');
          }}
          className="mt-2.5 flex gap-2"
        >
          <label htmlFor={testInputId} className="sr-only">
            Test dialogue phrase match
          </label>
          <input
            id={testInputId}
            type="text"
            value={testPhrase}
            onChange={(e) => setTestPhrase(e.target.value)}
            placeholder="Type 5+ spoken words to test fuzzy sync..."
            className="min-w-0 flex-1 rounded-lg border border-stone-800/90 bg-black px-3 py-1.5 text-xs text-stone-200 placeholder:text-stone-500"
          />
          <button
            type="submit"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-amber-900/70 bg-amber-950/30 px-3 text-xs font-medium text-amber-400 hover:bg-amber-900/40"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Snap</span>
          </button>
        </form>
      </section>

      {/* Flagged Timeline / Full Script Explorer */}
      <section aria-label="Cue and Flagged Mask Timeline" className="rounded-2xl border border-amber-950/70 bg-[#050403] p-3.5 sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl border border-stone-800 bg-black p-1" role="tablist" aria-label="Timeline Views">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'upcoming'}
              onClick={() => setViewMode('upcoming')}
              className={`min-h-[40px] rounded-lg px-3 text-xs font-semibold transition-colors ${
                viewMode === 'upcoming'
                  ? 'bg-red-950/50 text-red-300 border border-red-900/60'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              Flagged Queue ({upcomingEvents.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'script'}
              onClick={() => setViewMode('script')}
              className={`min-h-[40px] rounded-lg px-3 text-xs font-semibold transition-colors ${
                viewMode === 'script'
                  ? 'bg-amber-950/50 text-amber-300 border border-amber-800/60'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              Full Script ({cues.length})
            </button>
          </div>
          <span className="text-[11px] text-stone-400">
            Tap any row to jump clock
          </span>
        </div>

        {viewMode === 'upcoming' ? (
          <div className="max-h-[42dvh] space-y-2 overflow-y-auto pr-1">
            {upcomingEvents.length === 0 ? (
              <div className="rounded-xl border border-stone-900 bg-black p-4 text-center text-xs text-stone-400">
                No remaining flagged words after {formatClockMs(currentClockMs, false)}.
              </div>
            ) : (
              upcomingEvents.map((ev) => {
                const triggerStartMs = Math.max(0, ev.windowStartMs - btLatencyMs);
                const msUntilTrigger = triggerStartMs - currentClockMs;
                const isLiveNow = activeMaskEvent?.id === ev.id;
                const maskedWordsLabel = revealWords
                  ? ev.words.join(', ')
                  : ev.words
                      .map((w) =>
                        w.length <= 2 ? '*'.repeat(w.length) : `${w[0]}${'*'.repeat(w.length - 2)}${w.at(-1) ?? ''}`,
                      )
                      .join(', ');

                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => onJumpToMs(Math.max(0, ev.cueStartMs - 1200))}
                    className={`flex w-full items-start justify-between gap-3 rounded-xl border p-3 text-left transition-colors ${
                      isLiveNow
                        ? 'border-red-700 bg-red-950/35'
                        : 'border-stone-900 bg-black hover:border-amber-900/70'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="tabular-clock text-xs font-semibold text-amber-400">
                          {formatClockMs(ev.wordStartMs)}
                        </span>
                        <span className="rounded border border-red-900/70 bg-red-950/40 px-1.5 py-0.5 font-mono text-[11px] text-red-300">
                          {maskedWordsLabel}
                        </span>
                        <span className="tabular-clock text-[11px] text-stone-500">
                          fires @{formatClockMs(triggerStartMs)}
                        </span>
                      </div>
                      <p className="text-xs text-stone-300">
                        {censorDisplayText(ev.cueText, filterWords, revealWords)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span
                        className={`tabular-clock inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold ${
                          isLiveNow
                            ? 'bg-red-900/60 text-red-200'
                            : msUntilTrigger <= 5000
                              ? 'bg-amber-950/60 text-amber-300'
                              : 'bg-stone-950 text-stone-400'
                        }`}
                      >
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        <span>{isLiveNow ? 'MASKING' : `in ${formatCountdownMs(msUntilTrigger)}`}</span>
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500" aria-hidden="true" />
              <label htmlFor={scriptSearchId} className="sr-only">
                Search loaded subtitle lines
              </label>
              <input
                id={scriptSearchId}
                type="text"
                value={scriptSearch}
                onChange={(e) => setScriptSearch(e.target.value)}
                placeholder="Search dialogue line to jump..."
                className="w-full rounded-lg border border-stone-800 bg-black py-2 pl-9 pr-3 text-xs text-stone-200 placeholder:text-stone-500"
              />
            </div>

            <div className="max-h-[38dvh] space-y-1.5 overflow-y-auto pr-1">
              {filteredCues.map((cue) => {
                const isCurrent = cue.index === activeCueIndex;
                const hasFlag = flaggedEvents.some((ev) => ev.cueIndex === cue.index);
                return (
                  <button
                    key={`${cue.id}-${cue.index}`}
                    type="button"
                    onClick={() => onJumpToMs(cue.startMs)}
                    className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                      isCurrent
                        ? 'border-amber-600 bg-amber-950/35'
                        : hasFlag
                          ? 'border-red-950/70 bg-[#0d0505] hover:border-red-800'
                          : 'border-stone-900 bg-black hover:border-stone-700'
                    }`}
                  >
                    <span className="tabular-clock shrink-0 pt-0.5 text-[11px] font-mono text-amber-500">
                      {formatClockMs(cue.startMs, false)}
                    </span>
                    <span className="min-w-0 flex-1 text-xs leading-relaxed text-stone-200">
                      {censorDisplayText(cue.text, filterWords, revealWords)}
                    </span>
                    {hasFlag && (
                      <AlertTriangle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400"
                        aria-label="Contains flagged word"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
