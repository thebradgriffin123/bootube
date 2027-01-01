import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bluetooth,
  Clock,
  FileUp,
  Film,
  ListFilter,
  Mic,
  MicOff,
  Moon,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Volume2,
} from 'lucide-react';
import type { AudioSettings, SyncMatchResult } from './types/theater';
import { DEMO_SCENE_SRT, DEMO_SCENE_TITLE } from './data/demoScene';
import { loadStoredFilterWords, saveFilterWords } from './lib/profanity';
import { computeFlaggedEvents, formatClockMs, formatCountdownMs, parseSrt } from './lib/srt';
import { sharedAudioEngine, type AmbientMetrics, type EngineStatusSnapshot } from './lib/audioEngine';
import { useWakeLock } from './hooks/useWakeLock';
import { useSpeechSync } from './hooks/useSpeechSync';
import { AudioPanel } from './components/AudioPanel';
import { TimelinePanel } from './components/TimelinePanel';
import { FilterModal } from './components/FilterModal';

const SETTINGS_STORAGE_KEY = 'bootube-theater-audio-settings-v1';

const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  mode: 'comfort',
  btLatencyMs: 200,
  prePadMs: 150,
  postPadMs: 150,
  manualVolume: 0.42,
  ambientScaling: false,
  minAmbientVolume: 0.2,
  maxAmbientVolume: 0.78,
  keepAliveEnabled: true,
};

function loadStoredAudioSettings(): AudioSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AudioSettings>;
      return { ...DEFAULT_AUDIO_SETTINGS, ...parsed };
    }
  } catch {
    // Fallback cleanly
  }
  return DEFAULT_AUDIO_SETTINGS;
}

const NUDGE_STEPS = [
  { label: '-1s', deltaMs: -1000 },
  { label: '-250ms', deltaMs: -250 },
  { label: '-50ms', deltaMs: -50 },
  { label: '+50ms', deltaMs: 50 },
  { label: '+250ms', deltaMs: 250 },
  { label: '+1s', deltaMs: 1000 },
];

export default function App() {
  const [srtRaw, setSrtRaw] = useState<string>(DEMO_SCENE_SRT);
  const [movieTitle, setMovieTitle] = useState<string>(DEMO_SCENE_TITLE);
  const [filterWords, setFilterWords] = useState<string[]>(() => loadStoredFilterWords());
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() => loadStoredAudioSettings());
  const [revealWords, setRevealWords] = useState<boolean>(false);
  const [ultraDim, setUltraDim] = useState<boolean>(false);
  const [filterModalOpen, setFilterModalOpen] = useState<boolean>(false);
  const [mobileTab, setMobileTab] = useState<'timeline' | 'audio'>('timeline');
  const [statusAnnouncement, setStatusAnnouncement] = useState<string>('');

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [clockMs, setClockMs] = useState<number>(0);
  const [hasSyncLock, setHasSyncLock] = useState<boolean>(false);

  const [engineStatus, setEngineStatus] = useState<EngineStatusSnapshot>(() =>
    sharedAudioEngine.getDebugSnapshot(DEFAULT_AUDIO_SETTINGS),
  );
  const [ambientMetrics, setAmbientMetrics] = useState<AmbientMetrics>({
    active: false,
    rms: 0,
    dbFs: -52,
    computedGain: DEFAULT_AUDIO_SETTINGS.manualVolume,
    error: null,
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const clockMsRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(false);
  const settingsRef = useRef<AudioSettings>(audioSettings);
  settingsRef.current = audioSettings;

  const cues = useMemo(() => parseSrt(srtRaw), [srtRaw]);
  const totalDurationMs = useMemo(
    () => (cues.length > 0 ? cues[cues.length - 1].endMs + 2000 : 0),
    [cues],
  );
  const flaggedEvents = useMemo(
    () => computeFlaggedEvents(cues, filterWords, audioSettings.prePadMs, audioSettings.postPadMs),
    [cues, filterWords, audioSettings.prePadMs, audioSettings.postPadMs],
  );
  const flaggedEventsRef = useRef(flaggedEvents);
  flaggedEventsRef.current = flaggedEvents;

  const updateClockAbsolute = useCallback((nextMs: number) => {
    const clamped = Math.max(0, nextMs);
    clockMsRef.current = clamped;
    setClockMs(clamped);
  }, []);

  const handleSpeechLock = useCallback(
    (targetMs: number, match: SyncMatchResult) => {
      const current = clockMsRef.current;
      const drift = targetMs - current;

      if (!hasSyncLock || Math.abs(drift) > 2600) {
        updateClockAbsolute(targetMs);
      } else if (match.confidence >= 0.62) {
        // Gentle phase lock correction inside +/-2.6s so active audio ramps stay smooth
        updateClockAbsolute(Math.round(current + drift * 0.65));
      }

      setHasSyncLock(true);
      if (!isPlayingRef.current) {
        isPlayingRef.current = true;
        setIsPlaying(true);
      }
      setStatusAnnouncement(`Synced to cue ${match.cueId} with ${Math.round(match.confidence * 100)}% confidence.`);
    },
    [hasSyncLock, updateClockAbsolute],
  );

  const speech = useSpeechSync({
    cues,
    getCurrentClockMs: () => clockMsRef.current,
    hasActiveLock: hasSyncLock,
    onClockLock: handleSpeechLock,
  });

  const wakeLock = useWakeLock(isPlaying || speech.isListening || engineStatus.keepAliveActive);

  // Persist user settings cleanly
  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(audioSettings));
    } catch {
      // Ignore quota errors
    }
    sharedAudioEngine.setKeepAlive(audioSettings.keepAliveEnabled);
    sharedAudioEngine.applyFilterMode(audioSettings.mode);
  }, [audioSettings]);

  const handleUpdateFilterWords = useCallback((next: string[]) => {
    setFilterWords(next);
    saveFilterWords(next);
  }, []);

  const handleChangeAudioSettings = useCallback((patch: Partial<AudioSettings>) => {
    setAudioSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  // Manage ambient microphone analyser cleanly when toggled or mic changed
  useEffect(() => {
    if (audioSettings.ambientScaling) {
      void sharedAudioEngine.startAmbientMonitor(speech.selectedMicId || undefined);
    } else {
      sharedAudioEngine.stopAmbientMonitor();
    }
    return () => {
      sharedAudioEngine.stopAmbientMonitor();
    };
  }, [audioSettings.ambientScaling, speech.selectedMicId]);

  // Master playback + Web Audio lookahead loop
  useEffect(() => {
    let lastPerf = performance.now();
    let rafId = 0;

    const stepClock = (nowPerf: number) => {
      const elapsed = nowPerf - lastPerf;
      lastPerf = nowPerf;
      if (isPlayingRef.current && elapsed > 0 && elapsed < 500) {
        clockMsRef.current += elapsed;
        setClockMs(clockMsRef.current);
      }

      const snap = sharedAudioEngine.syncClock(
        clockMsRef.current,
        isPlayingRef.current,
        flaggedEventsRef.current,
        settingsRef.current,
      );
      setEngineStatus(snap);
    };

    const onFrame = (nowPerf: number) => {
      stepClock(nowPerf);
      rafId = window.requestAnimationFrame(onFrame);
    };

    rafId = window.requestAnimationFrame(onFrame);

    // Secondary 35ms heartbeat ensures audio mask envelopes still schedule accurately if rAF slows
    const backupTimer = window.setInterval(() => {
      stepClock(performance.now());
      if (settingsRef.current.ambientScaling) {
        setAmbientMetrics(sharedAudioEngine.sampleAmbientMetrics(settingsRef.current));
      }
    }, 35);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearInterval(backupTimer);
    };
  }, []);

  const handlePlayPause = async () => {
    await sharedAudioEngine.ensureInitialized(audioSettings.keepAliveEnabled);
    if (audioSettings.ambientScaling) {
      await sharedAudioEngine.startAmbientMonitor(speech.selectedMicId || undefined);
    }
    const nextPlaying = !isPlaying;
    isPlayingRef.current = nextPlaying;
    setIsPlaying(nextPlaying);
    if (!nextPlaying) {
      sharedAudioEngine.forceSilence();
    }
  };

  const handleToggleAutoSync = async () => {
    await sharedAudioEngine.ensureInitialized(audioSettings.keepAliveEnabled);
    speech.toggleListening();
  };

  const handleTestBurst = async () => {
    await sharedAudioEngine.triggerTestBurst(audioSettings, 1000);
    setEngineStatus(sharedAudioEngine.getDebugSnapshot(audioSettings));
    setStatusAnnouncement('Triggered 1-second pink noise test burst.');
  };

  const handleNudge = (deltaMs: number) => {
    updateClockAbsolute(clockMsRef.current + deltaMs);
  };

  const handleLoadSrtFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseSrt(text);
      if (parsed.length === 0) {
        setStatusAnnouncement('Could not parse any valid subtitle cues from that file.');
        return;
      }
      setSrtRaw(text);
      setMovieTitle(file.name.replace(/\.srt$/i, ''));
      updateClockAbsolute(0);
      setHasSyncLock(false);
      isPlayingRef.current = false;
      setIsPlaying(false);
      sharedAudioEngine.forceSilence();
      setStatusAnnouncement(`Loaded ${parsed.length} captions from ${file.name}.`);
    } finally {
      e.target.value = '';
    }
  };

  const handleLoadDemoScene = () => {
    setSrtRaw(DEMO_SCENE_SRT);
    setMovieTitle(DEMO_SCENE_TITLE);
    updateClockAbsolute(0);
    setHasSyncLock(false);
    isPlayingRef.current = false;
    setIsPlaying(false);
    sharedAudioEngine.forceSilence();
    setStatusAnnouncement('Loaded Demo Scene preset.');
  };

  const activeCueIndex = useMemo(() => {
    for (let i = 0; i < cues.length; i++) {
      if (clockMs >= cues[i].startMs && clockMs <= cues[i].endMs) {
        return i;
      }
    }
    return -1;
  }, [cues, clockMs]);

  const nextFlaggedEvent = useMemo(() => {
    return flaggedEvents.find((ev) => Math.max(0, ev.windowEndMs - audioSettings.btLatencyMs) >= clockMs) ?? null;
  }, [flaggedEvents, clockMs, audioSettings.btLatencyMs]);

  const nextTriggerMs = nextFlaggedEvent
    ? Math.max(0, nextFlaggedEvent.windowStartMs - audioSettings.btLatencyMs)
    : 0;
  const countdownToNextMs = nextFlaggedEvent ? Math.max(0, nextTriggerMs - clockMs) : 0;

  return (
    <div className={`min-h-[100dvh] bg-black text-stone-200 safe-area-shell ${ultraDim ? 'theater-ultra-dim' : ''}`}>
      <div aria-live="polite" className="sr-only">
        {statusAnnouncement}
      </div>

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3">
        {/* Minimal Theater Header */}
        <header className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-amber-950/70 bg-[#050403] px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/favicon.svg"
              alt=""
              aria-hidden="true"
              className="h-9 w-9 shrink-0 rounded-xl border border-amber-900/60 bg-black"
            />
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold tracking-tight text-amber-400">
                BooTube Theater
              </h1>
              <p className="truncate text-[11px] text-stone-400">
                {movieTitle} • {cues.length} cues • {flaggedEvents.length} flagged
              </p>
            </div>
          </div>

          {/* Hardware Status Badges & Quick Loaders */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                wakeLock.active
                  ? 'border-amber-800/70 bg-amber-950/30 text-amber-400'
                  : 'border-stone-800 bg-black text-stone-500'
              }`}
              title={wakeLock.supported ? 'Screen Wake Lock API' : 'Wake Lock unavailable in browser'}
            >
              <Smartphone className="h-3 w-3" aria-hidden="true" />
              <span>{wakeLock.active ? 'Awake' : 'Wake Idle'}</span>
            </span>

            <span
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                engineStatus.keepAliveActive
                  ? 'border-amber-800/70 bg-amber-950/30 text-amber-400'
                  : 'border-stone-800 bg-black text-stone-500'
              }`}
            >
              <Bluetooth className="h-3 w-3" aria-hidden="true" />
              <span>{engineStatus.keepAliveActive ? 'BT Awake' : 'BT Armed on Play'}</span>
            </span>

            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-amber-800/70 bg-black px-3 text-xs font-medium text-amber-300 hover:bg-amber-950/30">
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Load .SRT</span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".srt,.txt,text/plain"
                onChange={handleLoadSrtFile}
                aria-label="Upload closed caption SRT file"
                className="sr-only"
              />
            </label>

            <button
              type="button"
              onClick={handleLoadDemoScene}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-stone-800 bg-black px-3 text-xs font-medium text-stone-300 hover:border-amber-800 hover:text-amber-300"
            >
              <Film className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
              <span>Demo Scene</span>
            </button>

            <button
              type="button"
              onClick={() => setFilterModalOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-stone-800 bg-black px-3 text-xs font-medium text-stone-300 hover:border-amber-800 hover:text-amber-300"
            >
              <ListFilter className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
              <span>Filter ({filterWords.length})</span>
            </button>

            <button
              type="button"
              aria-pressed={ultraDim}
              aria-label="Toggle extra-dim theater OLED filter"
              onClick={() => setUltraDim((d) => !d)}
              className={`inline-flex min-h-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-medium ${
                ultraDim
                  ? 'border-amber-700 bg-amber-950/40 text-amber-300'
                  : 'border-stone-800 bg-black text-stone-400'
              }`}
            >
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Dim</span>
            </button>
          </div>
        </header>

        {/* Unfolded Two-Column Grid / Fold Cover Stack */}
        <main className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-start">
          {/* LEFT COLUMN: Transport, Countdown, Micro-Nudge + Audio Engine */}
          <div className="min-w-0 space-y-3 md:col-span-5">
            {/* Hero Clock + Masking Indicator + Primary Transport */}
            <section
              aria-label="Theater Playback Clock and Mask Status"
              className={`@container rounded-2xl border p-3.5 transition-colors sm:p-4 ${
                engineStatus.maskingActive
                  ? 'border-red-700 bg-red-950/25'
                  : 'border-amber-900/70 bg-[#050403]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                    Synced Theater Clock
                  </span>
                  <div className="tabular-clock mt-0.5 font-mono text-3xl font-bold tracking-tight text-amber-400 sm:text-4xl">
                    {formatClockMs(clockMs)}
                  </div>
                  <div className="tabular-clock text-[11px] text-stone-500">
                    Duration {formatClockMs(totalDurationMs, false)} • Offset -{audioSettings.btLatencyMs}ms BT
                  </div>
                </div>

                {/* Live Masking Pill */}
                <div className="text-right">
                  {engineStatus.maskingActive ? (
                    <span className="inline-flex items-center gap-1.5 rounded-xl border border-red-600 bg-red-950/70 px-3 py-1.5 text-xs font-bold text-red-200 animate-pulse">
                      <ShieldCheck className="h-4 w-4 text-red-300" aria-hidden="true" />
                      <span>
                        {audioSettings.mode === 'duck' ? 'DUCK WINDOW' : 'MASKING ACTIVE'}
                      </span>
                    </span>
                  ) : nextFlaggedEvent ? (
                    <div className="rounded-xl border border-amber-950 bg-black px-2.5 py-1.5">
                      <span className="block text-[10px] uppercase tracking-wider text-stone-400">
                        Next Mask
                      </span>
                      <span className="tabular-clock inline-flex items-center gap-1 font-mono text-sm font-bold text-amber-400">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{formatCountdownMs(countdownToNextMs)}</span>
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-stone-900 bg-black px-2.5 py-1.5 text-xs text-stone-400">
                      Clear Ahead
                    </div>
                  )}
                </div>
              </div>

              {/* Primary Theater Buttons */}
              <div className="mt-3.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handlePlayPause}
                  className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors active:scale-[0.98] ${
                    isPlaying
                      ? 'border-amber-600 bg-amber-950/55 text-amber-200'
                      : 'border-amber-800 bg-amber-950/25 text-amber-400 hover:bg-amber-950/45'
                  }`}
                >
                  {isPlaying ? (
                    <>
                      <Pause className="h-4 w-4" aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" aria-hidden="true" />
                      <span>Start Sync</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  aria-pressed={speech.isListening}
                  onClick={handleToggleAutoSync}
                  className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors active:scale-[0.98] ${
                    speech.isListening
                      ? 'border-red-700 bg-red-950/55 text-red-200'
                      : 'border-stone-800 bg-black text-stone-200 hover:border-amber-800 hover:text-amber-300'
                  }`}
                >
                  {speech.isListening ? (
                    <>
                      <Mic className="h-4 w-4 animate-pulse text-red-300" aria-hidden="true" />
                      <span>Listening</span>
                    </>
                  ) : (
                    <>
                      <MicOff className="h-4 w-4 text-amber-500" aria-hidden="true" />
                      <span>Auto-Listen</span>
                    </>
                  )}
                </button>
              </div>

              {/* Micro-Nudge Bar & Reset */}
              <div className="mt-3">
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-stone-400">
                  <span>Manual Clock Micro-Nudge</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleTestBurst}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-amber-900/70 bg-black px-2 py-1 text-[11px] font-medium text-amber-400 md:hidden"
                    >
                      <Volume2 className="h-3 w-3" aria-hidden="true" />
                      <span>Burst 1s</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateClockAbsolute(0);
                        setHasSyncLock(false);
                        sharedAudioEngine.forceSilence();
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-stone-800 bg-black px-2 py-1 text-[11px] text-stone-300 hover:border-amber-800"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span>0:00</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5 @[430px]:grid-cols-6">
                  {NUDGE_STEPS.map((step) => (
                    <button
                      key={step.label}
                      type="button"
                      onClick={() => handleNudge(step.deltaMs)}
                      className="tabular-clock min-h-[44px] rounded-lg border border-stone-800/90 bg-black px-1.5 text-xs font-semibold text-stone-200 hover:border-amber-700 hover:text-amber-300 active:scale-[0.97]"
                    >
                      {step.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Mobile Fold Cover Tab Switcher (Hidden on Unfolded >= 768px) */}
            <div className="grid grid-cols-2 gap-2 md:hidden" role="tablist" aria-label="Cover screen panels">
              <button
                type="button"
                role="tab"
                aria-selected={mobileTab === 'timeline'}
                onClick={() => setMobileTab('timeline')}
                className={`min-h-[44px] rounded-xl border text-xs font-semibold ${
                  mobileTab === 'timeline'
                    ? 'border-amber-600 bg-amber-950/40 text-amber-300'
                    : 'border-stone-800 bg-black text-stone-400'
                }`}
              >
                Live CC &amp; Flags ({flaggedEvents.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileTab === 'audio'}
                onClick={() => setMobileTab('audio')}
                className={`min-h-[44px] rounded-xl border text-xs font-semibold ${
                  mobileTab === 'audio'
                    ? 'border-amber-600 bg-amber-950/40 text-amber-300'
                    : 'border-stone-800 bg-black text-stone-400'
                }`}
              >
                Audio &amp; Mic ({audioSettings.btLatencyMs}ms)
              </button>
            </div>

            {/* Audio Panel: always visible on unfolded left col, or selected on mobile */}
            <div className={mobileTab === 'audio' ? 'block' : 'hidden md:block'}>
              <AudioPanel
                settings={audioSettings}
                onChangeSettings={handleChangeAudioSettings}
                onTestBurst={handleTestBurst}
                engineStatus={engineStatus}
                ambientMetrics={ambientMetrics}
                micDevices={speech.micDevices}
                selectedMicId={speech.selectedMicId}
                onSelectMic={speech.setSelectedMicId}
                onRefreshMics={() => void speech.refreshMicDevices(true)}
                micLoading={speech.micLoading}
              />
            </div>
          </div>

          {/* RIGHT COLUMN: Dialogue Sync Lock + Live CC + Flagged Timeline & Script */}
          <div className={`min-w-0 md:col-span-7 ${mobileTab === 'timeline' ? 'block' : 'hidden md:block'}`}>
            <TimelinePanel
              cues={cues}
              flaggedEvents={flaggedEvents}
              currentClockMs={clockMs}
              btLatencyMs={audioSettings.btLatencyMs}
              activeCueIndex={activeCueIndex}
              activeMaskEvent={engineStatus.activeEvent}
              filterWords={filterWords}
              revealWords={revealWords}
              isListening={speech.isListening}
              liveTranscript={speech.liveTranscript}
              lastMatch={speech.lastMatch}
              speechSupported={speech.speechSupported}
              speechError={speech.speechError}
              onJumpToMs={(ms) => {
                void sharedAudioEngine.ensureInitialized(audioSettings.keepAliveEnabled);
                updateClockAbsolute(ms);
                setHasSyncLock(true);
              }}
              onTestDialogueMatch={(phrase) => {
                void sharedAudioEngine.ensureInitialized(audioSettings.keepAliveEnabled);
                speech.testMatchPhrase(phrase);
              }}
            />
          </div>
        </main>
      </div>

      <FilterModal
        open={filterModalOpen}
        onClose={() => setFilterModalOpen(false)}
        filterWords={filterWords}
        onUpdateWords={handleUpdateFilterWords}
        prePadMs={audioSettings.prePadMs}
        postPadMs={audioSettings.postPadMs}
        onUpdatePadding={(preMs, postMs) =>
          handleChangeAudioSettings({ prePadMs: preMs, postPadMs: postMs })
        }
        revealWords={revealWords}
        onToggleRevealWords={setRevealWords}
      />
    </div>
  );
}
