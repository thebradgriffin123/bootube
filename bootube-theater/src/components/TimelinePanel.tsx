import { useId, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  FileUp,
  Film,
  ListFilter,
  Search,
  Sparkles,
} from 'lucide-react';
import type { FlaggedEvent, SrtCue } from '../types/theater';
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
  onJumpToMs: (ms: number) => void;
  onTestDialogueMatch: (phrase: string) => void;
  onTriggerUploadSrt: () => void;
  onLoadDemoScene: () => void;
  onOpenFilterModal: () => void;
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
  onJumpToMs,
  onTestDialogueMatch,
  onTriggerUploadSrt,
  onLoadDemoScene,
  onOpenFilterModal,
}: TimelinePanelProps) {
  const [scriptSearch, setScriptSearch] = useState('');
  const [testPhrase, setTestPhrase] = useState('');
  const [viewMode, setViewMode] = useState<'upcoming' | 'script'>('upcoming');
  const scriptSearchId = useId();
  const testInputId = useId();

  const upcomingEvents = flaggedEvents.filter((ev) => ev.windowEndMs >= currentClockMs - 1200);
  const normalizedQuery = scriptSearch.trim().toLowerCase();
  const filteredCues = normalizedQuery
    ? cues.filter((c) => c.text.toLowerCase().includes(normalizedQuery))
    : cues;

  return (
    <div className="space-y-3.5">
      {/* Quick Loader Row + Phrase Snap */}
      <section className="bt-card p-3.5 sm:p-4">
        <div className="bt-timeline-top">
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onTriggerUploadSrt}
              className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-2 text-xs font-semibold text-white hover:bg-white/10"
            >
              <FileUp className="h-4 w-4 text-[#4789f0]" aria-hidden="true" />
              <span>Load .SRT</span>
            </button>
            <button
              type="button"
              onClick={onLoadDemoScene}
              className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-2 text-xs font-semibold text-white hover:bg-white/10"
            >
              <Film className="h-4 w-4 text-[#3aa5c2]" aria-hidden="true" />
              <span>Demo Scene</span>
            </button>
            <button
              type="button"
              onClick={onOpenFilterModal}
              className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-2 text-xs font-semibold text-white hover:bg-white/10"
            >
              <ListFilter className="h-4 w-4 text-[#4789f0]" aria-hidden="true" />
              <span>Filter ({filterWords.length})</span>
            </button>
          </div>

          {/* Manual Phrase Snap Test */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!testPhrase.trim()) return;
              onTestDialogueMatch(testPhrase.trim());
              setTestPhrase('');
            }}
            className="flex gap-2"
          >
            <label htmlFor={testInputId} className="sr-only">
              Test dialogue phrase sync
            </label>
            <input
              id={testInputId}
              type="text"
              value={testPhrase}
              onChange={(e) => setTestPhrase(e.target.value)}
              placeholder="Test spoken phrase match..."
              className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/30 px-3.5 py-2 text-sm text-white placeholder:text-[#8c9298]"
            />
            <button
              type="submit"
              className="bt-primary-btn inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>Snap</span>
            </button>
          </form>
        </div>
      </section>

      {/* Flagged Timeline / Full Script Explorer */}
      <section aria-label="Cue and Flagged Mask Timeline" className="bt-card p-3.5 sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="grid w-full grid-cols-2 gap-1.5 rounded-xl bg-black/35 p-1" role="tablist" aria-label="Timeline Views">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'upcoming'}
              onClick={() => setViewMode('upcoming')}
              className={`min-h-[44px] rounded-lg px-3 text-xs font-semibold transition-all ${
                viewMode === 'upcoming'
                  ? 'bt-alert-btn'
                  : 'text-[#a0a5aa] hover:text-white'
              }`}
            >
              Upcoming Masks ({upcomingEvents.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'script'}
              onClick={() => setViewMode('script')}
              className={`min-h-[44px] rounded-lg px-3 text-xs font-semibold transition-all ${
                viewMode === 'script'
                  ? 'bt-primary-btn'
                  : 'text-[#a0a5aa] hover:text-white'
              }`}
            >
              Full Script ({cues.length})
            </button>
          </div>
        </div>

        {viewMode === 'upcoming' ? (
          <div className="bt-cue-grid">
            {upcomingEvents.length === 0 ? (
              <div className="bt-card-dark bt-span-full p-6 text-center text-sm text-[#a0a5aa]">
                No upcoming flagged cues after {formatClockMs(currentClockMs, false)}.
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
                    className={`flex min-h-[60px] w-full items-start justify-between gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
                      isLiveNow
                        ? 'border-[#fd533b] bg-[#d7361f]/20'
                        : 'border-white/[0.06] bg-black/30 hover:border-[#4789f0]/60'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="tabular-clock text-sm font-semibold text-[#60a5fa]">
                          {formatClockMs(ev.wordStartMs)}
                        </span>
                        <span className="rounded-full bg-[#d7361f]/25 px-2.5 py-0.5 font-mono text-xs font-medium text-[#fda4af]">
                          {maskedWordsLabel}
                        </span>
                      </div>
                      <p className="text-sm leading-snug text-white/90">
                        {censorDisplayText(ev.cueText, filterWords, revealWords)}
                      </p>
                      <p className="tabular-clock text-xs text-[#8c9298]">
                        Triggers at {formatClockMs(triggerStartMs)} (-{btLatencyMs}ms BT)
                      </p>
                    </div>
                    <div className="shrink-0">
                      <span
                        className={`tabular-clock inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold ${
                          isLiveNow
                            ? 'bt-alert-btn'
                            : msUntilTrigger <= 5000
                              ? 'bg-[#ff8a00]/25 text-[#ffb357]'
                              : 'bg-white/[0.07] text-[#a0a5aa]'
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isLiveNow ? 'MASKING' : `in ${formatCountdownMs(msUntilTrigger)}`}</span>
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8c9298]" aria-hidden="true" />
              <label htmlFor={scriptSearchId} className="sr-only">
                Search loaded subtitle lines
              </label>
              <input
                id={scriptSearchId}
                type="text"
                value={scriptSearch}
                onChange={(e) => setScriptSearch(e.target.value)}
                placeholder="Search any line to jump..."
                className="w-full rounded-xl border border-white/15 bg-black/30 py-2.5 pl-10 pr-3.5 text-sm text-white placeholder:text-[#8c9298]"
              />
            </div>

            <div className="bt-cue-grid">
              {filteredCues.map((cue) => {
                const isCurrent = cue.index === activeCueIndex;
                const hasFlag = flaggedEvents.some((ev) => ev.cueIndex === cue.index);
                return (
                  <button
                    key={`${cue.id}-${cue.index}`}
                    type="button"
                    onClick={() => onJumpToMs(cue.startMs)}
                    className={`flex min-h-[54px] w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
                      isCurrent
                        ? 'border-[#4789f0] bg-[#4789f0]/15'
                        : hasFlag
                          ? 'border-[#fd533b]/35 bg-[#d7361f]/10 hover:border-[#fd533b]/70'
                          : 'border-white/[0.06] bg-black/25 hover:border-white/20'
                    }`}
                  >
                    <span className="tabular-clock shrink-0 pt-0.5 font-mono text-xs font-semibold text-[#60a5fa]">
                      {formatClockMs(cue.startMs, false)}
                    </span>
                    <span className="min-w-0 flex-1 text-sm leading-relaxed text-white/90">
                      {censorDisplayText(cue.text, filterWords, revealWords)}
                    </span>
                    {hasFlag && (
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#fd533b]"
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
