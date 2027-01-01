import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioWaveform,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileUp,
  Film,
  Headphones,
  ListMusic,
  Mic,
  Moon,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Volume2,
} from 'lucide-react';
import type { AudioSettings, SyncMatchResult } from './types/theater';
import { DEMO_SCENE_SRT, DEMO_SCENE_TITLE } from './data/demoScene';
import { censorDisplayText, loadStoredFilterWords, saveFilterWords } from './lib/profanity';
import { computeFlaggedEvents, formatClockMs, formatCountdownMs, parseSrt } from './lib/srt';
import { sharedAudioEngine, type AmbientMetrics, type EngineStatusSnapshot } from './lib/audioEngine';
import { useWakeLock } from './hooks/useWakeLock';
import { useSpeechSync } from './hooks/useSpeechSync';
import { AudioPanel } from './components/AudioPanel';
import { TimelinePanel } from './components/TimelinePanel';
import { FilterModal } from './components/FilterModal';
import { MovieSearchBar } from './components/MovieSearchBar';
import { loadStoredDbKeys, saveStoredDbKeys, type StoredDbKeys } from './lib/subtitleDatabase';

const SETTINGS_STORAGE_KEY = 'bootube-theater-audio-settings-v1';
const OLED_STORAGE_KEY = 'bootube-theater-oled-mode-v1';

const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  mode: 'comfort',
  maskScope: 'sentence',
  btLatencyMs: 200,
  prePadMs: 150,
  postPadMs: 150,
  manualVolume: 0.42,
  ambientScaling: false,
  minAmbientVolume: 0.2,
  maxAmbientVolume: 0.78,
  keepAliveEnabled: true,
  passthroughEnabled: false,
  passthroughVolume: 0.9,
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

type MobileTab = 'sync' | 'timeline' | 'settings';

export default function App() {
  const [srtRaw, setSrtRaw] = useState<string>(DEMO_SCENE_SRT);
  const [movieTitle, setMovieTitle] = useState<string>(DEMO_SCENE_TITLE);
  const [filterWords, setFilterWords] = useState<string[]>(() => loadStoredFilterWords());
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() => loadStoredAudioSettings());
  const [oledBlack, setOledBlack] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(OLED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [revealWords, setRevealWords] = useState<boolean>(false);
  const [filterModalOpen, setFilterModalOpen] = useState<boolean>(false);
  const [dbKeys, setDbKeys] = useState<StoredDbKeys>(() => loadStoredDbKeys());
  const [activeTab, setActiveTab] = useState<MobileTab>('sync');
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
  const pendingResyncRef = useRef<{ targetMs: number; seenAtPerfMs: number } | null>(null);
  const settingsRef = useRef<AudioSettings>(audioSettings);
  settingsRef.current = audioSettings;

  const cues = useMemo(() => parseSrt(srtRaw), [srtRaw]);
  const totalDurationMs = useMemo(
    () => (cues.length > 0 ? cues[cues.length - 1].endMs + 2000 : 0),
    [cues],
  );
  const flaggedEvents = useMemo(
    () =>
      computeFlaggedEvents(
        cues,
        filterWords,
        audioSettings.prePadMs,
        audioSettings.postPadMs,
        audioSettings.maskScope,
      ),
    [cues, filterWords, audioSettings.prePadMs, audioSettings.postPadMs, audioSettings.maskScope],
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

      if (!hasSyncLock) {
        pendingResyncRef.current = null;
        updateClockAbsolute(targetMs);
      } else if (Math.abs(drift) <= 6000) {
        pendingResyncRef.current = null;
        if (match.confidence >= 0.58) {
          updateClockAbsolute(Math.round(current + drift * 0.65));
        }
      } else {
        // Large mid-movie jump: require strong confidence OR 2 consistent cues within 18s
        const nowPerf = performance.now();
        const prev = pendingResyncRef.current;
        const confirmedTwice =
          prev !== null &&
          nowPerf - prev.seenAtPerfMs <= 15000 &&
          Math.abs(targetMs - prev.targetMs) <= 18000;

        if (match.confidence >= 0.74 || confirmedTwice) {
          pendingResyncRef.current = null;
          updateClockAbsolute(targetMs);
        } else {
          pendingResyncRef.current = { targetMs, seenAtPerfMs: nowPerf };
          return;
        }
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

  // Sync OLED body background toggle
  useEffect(() => {
    document.body.classList.toggle('oled-black-mode', oledBlack);
    try {
      window.localStorage.setItem(OLED_STORAGE_KEY, String(oledBlack));
    } catch {
      // Ignore
    }
  }, [oledBlack]);

  // Persist audio settings
  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(audioSettings));
    } catch {
      // Ignore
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

  // Ambient microphone analyser & Play-Thru-Phone passthrough lifecycle
  useEffect(() => {
    void sharedAudioEngine.configureMicPipeline({
      deviceId: speech.selectedMicId || undefined,
      ambientScaling: audioSettings.ambientScaling,
      passthroughEnabled: audioSettings.passthroughEnabled,
      passthroughVolume: audioSettings.passthroughVolume,
    });
  }, [
    audioSettings.ambientScaling,
    audioSettings.passthroughEnabled,
    audioSettings.passthroughVolume,
    speech.selectedMicId,
  ]);

  useEffect(() => {
    return () => {
      sharedAudioEngine.stopAmbientMonitor();
    };
  }, []);

  // Playback clock + lookahead audio scheduling loop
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

    const backupTimer = window.setInterval(() => {
      stepClock(performance.now());
      if (settingsRef.current.ambientScaling || settingsRef.current.passthroughEnabled) {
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
    if (audioSettings.ambientScaling || audioSettings.passthroughEnabled) {
      await sharedAudioEngine.configureMicPipeline({
        deviceId: speech.selectedMicId || undefined,
        ambientScaling: audioSettings.ambientScaling,
        passthroughEnabled: audioSettings.passthroughEnabled,
        passthroughVolume: audioSettings.passthroughVolume,
      });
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

  const handleTogglePassthrough = async () => {
    await sharedAudioEngine.ensureInitialized(audioSettings.keepAliveEnabled);
    const next = !audioSettings.passthroughEnabled;
    handleChangeAudioSettings({ passthroughEnabled: next });
    setStatusAnnouncement(
      next
        ? 'Play Through Phone enabled. Keep earbuds in Quiet ANC mode.'
        : 'Play Through Phone turned off.',
    );
  };

  const handleTestBurst = async () => {
    await sharedAudioEngine.triggerTestBurst(audioSettings, 1000);
    setEngineStatus(sharedAudioEngine.getDebugSnapshot(audioSettings));
    setStatusAnnouncement('Triggered 1-second pink noise test burst.');
  };

  const handleNudge = (deltaMs: number) => {
    updateClockAbsolute(clockMsRef.current + deltaMs);
  };

  const handleSaveDbKeys = useCallback((next: StoredDbKeys) => {
    setDbKeys(next);
    saveStoredDbKeys(next);
  }, []);

  const triggerUploadSrt = () => {
    fileInputRef.current?.click();
  };

  const applyLoadedScript = useCallback(
    (text: string, title: string, label: string): boolean => {
      const parsed = parseSrt(text);
      if (parsed.length === 0) {
        setStatusAnnouncement(`Could not parse any valid subtitle cues from ${label}.`);
        return false;
      }
      setSrtRaw(text);
      setMovieTitle(title);
      updateClockAbsolute(0);
      setHasSyncLock(false);
      isPlayingRef.current = false;
      setIsPlaying(false);
      sharedAudioEngine.forceSilence();
      setActiveTab('sync');
      setStatusAnnouncement(`Loaded ${parsed.length} captions for ${title}.`);
      return true;
    },
    [updateClockAbsolute],
  );

  const handleLoadSrtFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      applyLoadedScript(text, file.name.replace(/\.srt$/i, ''), file.name);
    } finally {
      e.target.value = '';
    }
  };

  const handleLoadDemoScene = () => {
    applyLoadedScript(DEMO_SCENE_SRT, DEMO_SCENE_TITLE, 'Demo Scene preset');
  };

  const activeCueIndex = useMemo(() => {
    for (let i = 0; i < cues.length; i++) {
      if (clockMs >= cues[i].startMs && clockMs <= cues[i].endMs) {
        return i;
      }
    }
    return -1;
  }, [cues, clockMs]);

  const upcomingEvents = useMemo(
    () => flaggedEvents.filter((ev) => ev.windowEndMs >= clockMs - 1200),
    [flaggedEvents, clockMs],
  );

  const nextFlaggedEvent = useMemo(() => {
    return flaggedEvents.find((ev) => Math.max(0, ev.windowEndMs - audioSettings.btLatencyMs) >= clockMs) ?? null;
  }, [flaggedEvents, clockMs, audioSettings.btLatencyMs]);

  const nextTriggerMs = nextFlaggedEvent
    ? Math.max(0, nextFlaggedEvent.windowStartMs - audioSettings.btLatencyMs)
    : 0;
  const countdownToNextMs = nextFlaggedEvent ? Math.max(0, nextTriggerMs - clockMs) : 0;
  const rollingScriptCues = useMemo(() => {
    if (cues.length === 0) return [];
    let anchor = activeCueIndex;
    if (anchor < 0) {
      anchor = cues.findIndex((c) => c.endMs >= clockMs);
      if (anchor < 0) anchor = Math.max(0, cues.length - 1);
    }
    const startIdx = Math.max(0, anchor - 1);
    const endIdx = Math.min(cues.length, startIdx + 4);
    return cues.slice(startIdx, endIdx);
  }, [cues, activeCueIndex, clockMs]);
  const isBooActive = isPlaying || speech.isListening || engineStatus.maskingActive;

  return (
    <div className="bt-app-scale min-h-[100dvh] text-white">
      <div aria-live="polite" className="sr-only">
        {statusAnnouncement}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".srt,.txt,text/plain"
        onChange={handleLoadSrtFile}
        aria-label="Upload closed caption SRT file"
        className="sr-only"
      />

      {/* Sticky Frosted BooTube Chrome App Bar */}
      <header className="bt-app-bar sticky top-0 z-30">
        <div className="bt-shell flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <img
              src={isBooActive ? '/ic_boo_on.svg' : '/ic_boo_off.svg'}
              alt="BooTube Ghost"
              className="h-5 w-5 shrink-0"
            />
            <img
              src="/logo-bootube-haunted.svg"
              alt="BooTube"
              className="h-3.5 w-auto shrink-0"
            />
            <span className="shrink-0 rounded-md border border-[#4789f0]/30 bg-gradient-to-r from-[#4789f0]/25 to-[#3aa5c2]/25 px-1.5 py-0.5 text-xs font-bold tracking-wider text-[#67e8f9] uppercase">
              Theater
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={triggerUploadSrt}
              className="inline-flex min-h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-white/15 bg-white/5 px-2 text-xs font-semibold text-white hover:bg-white/10"
            >
              <FileUp className="h-3.5 w-3.5 text-[#4789f0]" aria-hidden="true" />
              <span>.SRT</span>
            </button>

            <button
              type="button"
              aria-pressed={oledBlack}
              onClick={() => setOledBlack((v) => !v)}
              aria-label="Toggle pitch-black OLED theater mode"
              className={`inline-flex min-h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 text-xs font-semibold transition-colors ${
                oledBlack
                  ? 'border-[#4789f0] bg-[#4789f0]/20 text-[#60a5fa]'
                  : 'border-white/15 bg-white/5 text-white/75 hover:text-white'
              }`}
            >
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>OLED</span>
            </button>
          </div>
        </div>

        {/* Sticky Movie Database Search + Quick Select Dropdown */}
        <MovieSearchBar
          currentTitle={movieTitle}
          dbKeys={dbKeys}
          onSaveDbKeys={handleSaveDbKeys}
          onSelectLoadedSrt={(srtText, loadedTitle, sourceLabel) => {
            applyLoadedScript(srtText, loadedTitle, sourceLabel);
          }}
          onSelectDemoScene={handleLoadDemoScene}
          onTriggerUploadSrt={triggerUploadSrt}
        />
      </header>

      {/* Main Mobile-First Responsive Shell */}
      <main className="bt-shell bt-main-container bt-shell-padding pt-2.5 sm:pt-3.5">
        {activeTab === 'sync' && (
          <div className="bt-sync-grid">
            {/* Official BooTube Domain / Script Row */}
            <section className="bt-card bt-span-full flex items-center gap-3 p-3 sm:px-4 sm:py-3.5">
              <div className="bt-domain-icon flex h-12 w-12 shrink-0 items-center justify-center rounded-xl">
                <Film className="h-6 w-6 text-[#60a5fa]" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-base font-semibold text-white">
                  {movieTitle}
                </h1>
                <p className="truncate text-xs text-[#a0a5aa]">
                  {isPlaying ? 'Masking active' : 'Paused'} &bull; {cues.length} cues &bull; {flaggedEvents.length} flagged
                </p>
              </div>
              <label className="bt-switch" aria-label="Toggle Theater Masking Sync">
                <input
                  type="checkbox"
                  checked={isPlaying}
                  onChange={() => void handlePlayPause()}
                />
                <span className="bt-switch-track">
                  <span className="bt-switch-thumb" />
                </span>
              </label>
            </section>

            {/* Hero Synced Clock + Mask State + Touch Controls */}
            <section
              aria-label="Theater Playback Clock and Mask Controls"
              className={`bt-sync-card min-w-0 rounded-2xl border p-3 transition-colors sm:p-4 ${
                engineStatus.maskingActive
                  ? 'border-[#fd533b] bg-[#d7361f]/15 shadow-[0_0_24px_rgba(253,83,59,0.2)]'
                  : 'bt-card'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-xs font-medium text-[#a0a5aa] sm:text-sm">
                    Synced Theater Clock
                  </span>
                  <div className="bt-clock-display tabular-clock mt-0.5 font-mono font-bold tracking-tight text-white">
                    {formatClockMs(clockMs)}
                  </div>
                  <p className="tabular-clock mt-0.5 text-xs text-[#8c9298]">
                    Duration {formatClockMs(totalDurationMs, false)} &bull; {audioSettings.btLatencyMs}ms BT lead
                  </p>
                </div>

                <div className="shrink-0 text-right">
                  {engineStatus.maskingActive ? (
                    <span className="bt-alert-btn inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold animate-pulse">
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>{audioSettings.mode === 'duck' ? 'DUCKING' : 'MASKING'}</span>
                    </span>
                  ) : nextFlaggedEvent ? (
                    <div className="bt-card-dark px-3 py-2 text-right">
                      <span className="block text-xs text-[#a0a5aa]">Next mask</span>
                      <span className="tabular-clock inline-flex items-center gap-1 font-mono text-sm font-bold text-[#60a5fa]">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{formatCountdownMs(countdownToNextMs)}</span>
                      </span>
                    </div>
                  ) : (
                    <div className="bt-card-dark px-3 py-2 text-xs text-[#1ce783]">
                      Clear ahead
                    </div>
                  )}
                </div>
              </div>

              {/* Big One-Handed Primary Controls (Auto-Listen Hero + Manual Start/Pause) */}
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  aria-pressed={speech.isListening}
                  onClick={() => void handleToggleAutoSync()}
                  className={`inline-flex min-h-13 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold transition-colors ${
                    speech.isListening
                      ? 'bt-alert-btn'
                      : 'bt-primary-btn'
                  }`}
                >
                  <Mic className={`h-5 w-5 ${speech.isListening ? 'animate-pulse' : ''}`} aria-hidden="true" />
                  <span>{speech.isListening ? 'Listening...' : 'Auto-Listen'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handlePlayPause()}
                  className="inline-flex min-h-13 items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-4 text-sm font-bold text-white hover:bg-white/10"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="h-5 w-5 text-[#4789f0]" aria-hidden="true" />
                      <span>Pause Sync</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-5 w-5 text-[#4789f0]" aria-hidden="true" />
                      <span>Manual Play</span>
                    </>
                  )}
                </button>
              </div>

              {/* Quick Toggle Strip: Play Thru Phone + Sentence/Word Masking */}
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={audioSettings.passthroughEnabled}
                  onClick={() => void handleTogglePassthrough()}
                  className={`inline-flex min-h-11 items-center justify-between gap-1.5 whitespace-nowrap rounded-xl border px-2.5 text-xs font-semibold transition-colors ${
                    audioSettings.passthroughEnabled
                      ? engineStatus.passthroughMuted
                        ? 'border-[#fd533b] bg-[#d7361f]/20 text-[#fca5a5]'
                        : 'border-[#1ce783]/60 bg-[#1ce783]/15 text-[#1ce783]'
                      : 'border-white/10 bg-black/25 text-[#a0a5aa] hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Headphones className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Thru Phone</span>
                  </span>
                  <span className="font-mono">
                    {audioSettings.passthroughEnabled
                      ? engineStatus.passthroughMuted
                        ? 'MUTED'
                        : 'ON'
                      : 'OFF'}
                  </span>
                </button>

                <button
                  type="button"
                  aria-pressed={audioSettings.maskScope === 'sentence'}
                  onClick={() =>
                    handleChangeAudioSettings({
                      maskScope: audioSettings.maskScope === 'sentence' ? 'word' : 'sentence',
                    })
                  }
                  className={`inline-flex min-h-11 items-center justify-between gap-1.5 whitespace-nowrap rounded-xl border px-2.5 text-xs font-semibold transition-colors ${
                    audioSettings.maskScope === 'sentence'
                      ? 'border-[#4789f0]/60 bg-[#4789f0]/15 text-[#60a5fa]'
                      : 'border-white/10 bg-black/25 text-[#a0a5aa] hover:text-white'
                  }`}
                >
                  <span>Mask Mode</span>
                  <span className="font-mono">
                    {audioSettings.maskScope === 'sentence' ? 'SENTENCE' : 'WORD'}
                  </span>
                </button>
              </div>

              {/* Micro-Nudge Pad & Test Burst */}
              <div className="mt-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#a0a5aa]">Micro-Nudge</span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleTestBurst()}
                      className="inline-flex min-h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#4789f0]/40 bg-[#4789f0]/15 px-3 text-xs font-semibold text-[#60a5fa] hover:bg-[#4789f0]/25"
                    >
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Test Burst 1s</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateClockAbsolute(0);
                        setHasSyncLock(false);
                        sharedAudioEngine.forceSilence();
                      }}
                      className="inline-flex min-h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-white/15 bg-white/5 px-2.5 text-xs font-medium text-white/80 hover:text-white"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>0:00</span>
                    </button>
                  </div>
                </div>

                <div className="bt-nudge-grid">
                  {NUDGE_STEPS.map((step) => (
                    <button
                      key={step.label}
                      type="button"
                      onClick={() => handleNudge(step.deltaMs)}
                      className="tabular-clock min-h-12 rounded-xl border border-white/10 bg-black/30 text-sm font-semibold text-white hover:border-[#4789f0]/60 hover:bg-white/5 active:scale-[0.97]"
                    >
                      {step.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* BooTube Censor Stream HUD */}
            <section aria-label="Censor Stream and Dialogue Lock" className="bt-card min-w-0 space-y-2.5 p-3 sm:space-y-3 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-semibold text-white">
                  <AudioWaveform className={`h-4 w-4 ${speech.isListening ? 'text-[#4789f0] animate-pulse' : 'text-[#8c9298]'}`} aria-hidden="true" />
                  <span>Censor Stream</span>
                </span>

                <div className="flex flex-wrap items-center gap-3 text-xs text-[#a0a5aa]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className={`h-2 w-2 rounded-full ${engineStatus.keepAliveActive ? 'bt-dot-green' : 'bg-white/25'}`} />
                    <span>{engineStatus.keepAliveActive ? 'BT Awake' : 'BT Armed'}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className={`h-2 w-2 rounded-full ${wakeLock.active ? 'bt-dot-orange' : 'bg-white/25'}`} />
                    <span>{wakeLock.active ? 'Awake' : 'Wake Idle'}</span>
                  </span>
                </div>
              </div>

              {/* Ear Heard Live Recognition Feed (always shown while listening or after match) */}
              {(speech.isListening || speech.liveTranscript || speech.lastMatch || speech.speechError) && (
                <div className="bt-card-dark space-y-1.5 px-3.5 py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium text-[#60a5fa]">
                      <Mic className={`h-3.5 w-3.5 ${speech.isListening ? 'animate-pulse text-[#4789f0]' : ''}`} aria-hidden="true" />
                      <span>Ear Heard (Live)</span>
                    </span>
                    {speech.lastMatch && (
                      <span className="inline-flex items-center gap-1 font-semibold text-[#1ce783]">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{Math.round(speech.lastMatch.confidence * 100)}% Lock #{speech.lastMatch.cueId}</span>
                      </span>
                    )}
                  </div>
                  <p className="font-mono text-white/95">
                    {speech.liveTranscript
                      ? `“${speech.liveTranscript}”`
                      : 'Listening for theater dialogue — clock auto-locks once 4+ words match...'}
                  </p>
                  {speech.speechError && (
                    <p className="text-xs text-[#fd533b]">{speech.speechError}</p>
                  )}
                </div>
              )}

              {/* Live Rolling Script Teleprompter */}
              <div className="bt-card-dark space-y-1.5 p-3">
                <div className="flex items-center justify-between px-1 text-xs text-[#8c9298]">
                  <span>Live Script Feed</span>
                  <span>Tap line to snap</span>
                </div>
                {rollingScriptCues.length === 0 ? (
                  <p className="px-1 py-2 text-sm text-[#a0a5aa]">
                    Load a movie or tap Auto-Listen when dialogue begins.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {rollingScriptCues.map((cue) => {
                      const isActive = cue.index === activeCueIndex;
                      const isPast = activeCueIndex >= 0 ? cue.index < activeCueIndex : cue.endMs < clockMs;
                      const cueHasFlag = flaggedEvents.some((ev) => ev.cueIndex === cue.index);
                      return (
                        <button
                          key={`${cue.id}-${cue.index}`}
                          type="button"
                          onClick={() => {
                            void sharedAudioEngine.ensureInitialized(audioSettings.keepAliveEnabled);
                            updateClockAbsolute(cue.startMs);
                            setHasSyncLock(true);
                          }}
                          className={`flex min-h-11 w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors ${
                            isActive
                              ? cueHasFlag
                                ? 'border-[#fd533b] bg-[#d7361f]/20 text-white'
                                : 'border-[#4789f0] bg-[#4789f0]/15 text-white'
                              : isPast
                                ? 'border-white/[0.03] bg-black/20 text-white/50 hover:text-white/80'
                                : 'border-white/[0.06] bg-white/[0.03] text-white/85 hover:border-[#4789f0]/40'
                          }`}
                        >
                          <span className="tabular-clock shrink-0 pt-0.5 font-mono text-xs font-semibold text-[#60a5fa]">
                            {formatClockMs(cue.startMs, false)}
                          </span>
                          <span className="min-w-0 flex-1 text-sm leading-snug">
                            {censorDisplayText(cue.text, filterWords, revealWords)}
                          </span>
                          {isActive && (
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${
                                cueHasFlag ? 'bt-alert-btn' : 'bg-[#4789f0]/25 text-[#60a5fa]'
                              }`}
                            >
                              {cueHasFlag ? 'MASK' : 'NOW'}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Quick Preview of Next 2 Upcoming Flagged Events */}
              {upcomingEvents.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#a0a5aa]">Coming up next</span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('timeline')}
                      className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-[#4789f0]"
                    >
                      <span>View all {upcomingEvents.length}</span>
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  {upcomingEvents.slice(0, 3).map((ev, idx) => {
                    const triggerStartMs = Math.max(0, ev.windowStartMs - audioSettings.btLatencyMs);
                    const msLeft = Math.max(0, triggerStartMs - clockMs);
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => {
                          void sharedAudioEngine.ensureInitialized(audioSettings.keepAliveEnabled);
                          updateClockAbsolute(Math.max(0, ev.cueStartMs - 1200));
                        }}
                        className={`${idx >= 2 ? 'bt-upcoming-extra' : 'flex'} min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-white/[0.05] bg-white/[0.04] px-3.5 py-2 text-left hover:border-[#4789f0]/50`}
                      >
                        <span className="min-w-0 truncate text-xs text-white/90">
                          <span className="tabular-clock mr-2 font-mono font-semibold text-[#60a5fa]">
                            {formatClockMs(ev.wordStartMs, false)}
                          </span>
                          {censorDisplayText(ev.cueText, filterWords, revealWords)}
                        </span>
                        <span className="tabular-clock shrink-0 text-xs font-semibold text-[#ff8a00]">
                          in {formatCountdownMs(msLeft)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'timeline' && (
          <TimelinePanel
            cues={cues}
            flaggedEvents={flaggedEvents}
            currentClockMs={clockMs}
            btLatencyMs={audioSettings.btLatencyMs}
            activeCueIndex={activeCueIndex}
            activeMaskEvent={engineStatus.activeEvent}
            filterWords={filterWords}
            revealWords={revealWords}
            onJumpToMs={(ms) => {
              void sharedAudioEngine.ensureInitialized(audioSettings.keepAliveEnabled);
              updateClockAbsolute(ms);
              setHasSyncLock(true);
              setActiveTab('sync');
            }}
            onTestDialogueMatch={(phrase) => {
              void sharedAudioEngine.ensureInitialized(audioSettings.keepAliveEnabled);
              speech.testMatchPhrase(phrase);
            }}
            onTriggerUploadSrt={triggerUploadSrt}
            onLoadDemoScene={handleLoadDemoScene}
            onOpenFilterModal={() => setFilterModalOpen(true)}
          />
        )}

        {activeTab === 'settings' && (
          <AudioPanel
            settings={audioSettings}
            onChangeSettings={handleChangeAudioSettings}
            onTestBurst={() => void handleTestBurst()}
            engineStatus={engineStatus}
            ambientMetrics={ambientMetrics}
            micDevices={speech.micDevices}
            selectedMicId={speech.selectedMicId}
            onSelectMic={speech.setSelectedMicId}
            onRefreshMics={() => void speech.refreshMicDevices(true)}
            micLoading={speech.micLoading}
            oledBlack={oledBlack}
            onToggleOledBlack={() => setOledBlack((v) => !v)}
            wakeLockActive={wakeLock.active}
            wakeLockSupported={wakeLock.supported}
            filterWordCount={filterWords.length}
            onOpenFilterModal={() => setFilterModalOpen(true)}
            onTriggerUploadSrt={triggerUploadSrt}
            onLoadDemoScene={handleLoadDemoScene}
            dbKeys={dbKeys}
            onSaveDbKeys={handleSaveDbKeys}
          />
        )}
      </main>

      {/* Fixed Bottom Mobile Navigation Bar */}
      <nav className="bt-bottom-nav fixed bottom-0 left-0 right-0 z-30" aria-label="Primary sections">
        <div className="bt-shell grid grid-cols-3 gap-1 pt-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('sync')}
            aria-current={activeTab === 'sync' ? 'page' : undefined}
            className={`flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-xs font-semibold transition-colors ${
              activeTab === 'sync' ? 'text-[#4789f0]' : 'text-[#8c9298] hover:text-white'
            }`}
          >
            <AudioWaveform className="h-5 w-5" aria-hidden="true" />
            <span>Live Sync</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('timeline')}
            aria-current={activeTab === 'timeline' ? 'page' : undefined}
            className={`flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-xs font-semibold transition-colors ${
              activeTab === 'timeline' ? 'text-[#4789f0]' : 'text-[#8c9298] hover:text-white'
            }`}
          >
            <ListMusic className="h-5 w-5" aria-hidden="true" />
            <span>Script ({upcomingEvents.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            aria-current={activeTab === 'settings' ? 'page' : undefined}
            className={`flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-xs font-semibold transition-colors ${
              activeTab === 'settings' ? 'text-[#4789f0]' : 'text-[#8c9298] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
            <span>Audio &amp; Setup</span>
          </button>
        </div>
      </nav>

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
