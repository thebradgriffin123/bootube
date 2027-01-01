import { useCallback, useEffect, useRef, useState } from 'react';
import type { MicDeviceOption, SrtCue, SyncMatchResult } from '../types/theater';
import { matchTranscriptToSrt } from '../lib/syncMatcher';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstanceLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

const BT_HINT_RE = /bluetooth|bose|quietcomfort|qc|headset|earbud|airpod|buds|hfp|hands-free|sco/i;
const BUILTIN_HINT_RE = /built-in|internal|phone|bottom|back|speakerphone|android audio/i;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export interface UseSpeechSyncArgs {
  cues: SrtCue[];
  getCurrentClockMs: () => number;
  hasActiveLock: boolean;
  onClockLock: (targetMs: number, match: SyncMatchResult) => void;
}

export function useSpeechSync({
  cues,
  getCurrentClockMs,
  hasActiveLock,
  onClockLock,
}: UseSpeechSyncArgs) {
  const speechSupported = getSpeechCtor() !== null;
  const [isListening, setIsListening] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [lastMatch, setLastMatch] = useState<SyncMatchResult | null>(null);
  const [speechError, setSpeechError] = useState<string | null>(null);

  const [micDevices, setMicDevices] = useState<MicDeviceOption[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>('');
  const [micLoading, setMicLoading] = useState(false);

  const listeningRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const cuesRef = useRef(cues);
  const hasLockRef = useRef(hasActiveLock);
  const getClockRef = useRef(getCurrentClockMs);
  const onClockLockRef = useRef(onClockLock);

  cuesRef.current = cues;
  hasLockRef.current = hasActiveLock;
  getClockRef.current = getCurrentClockMs;
  onClockLockRef.current = onClockLock;

  const refreshMicDevices = useCallback(async (requestLabels = false) => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    setMicLoading(true);
    try {
      if (requestLabels && navigator.mediaDevices.getUserMedia) {
        const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        tempStream.getTracks().forEach((t) => t.stop());
      }
      const all = await navigator.mediaDevices.enumerateDevices();
      const audioInputs = all
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => {
          const rawLabel = d.label || `Microphone ${idx + 1}`;
          const isBluetoothSuspected = BT_HINT_RE.test(rawLabel);
          const isBuiltInPreferred = !isBluetoothSuspected && (BUILTIN_HINT_RE.test(rawLabel) || rawLabel.toLowerCase().includes('default'));
          return {
            deviceId: d.deviceId,
            label: rawLabel,
            isBluetoothSuspected,
            isBuiltInPreferred,
          };
        });

      setMicDevices(audioInputs);
      setSelectedMicId((prev) => {
        if (prev && audioInputs.some((m) => m.deviceId === prev)) return prev;
        const preferred = audioInputs.find((m) => m.isBuiltInPreferred) ?? audioInputs.find((m) => !m.isBluetoothSuspected);
        return preferred?.deviceId ?? audioInputs[0]?.deviceId ?? '';
      });
    } catch (err) {
      setSpeechError(err instanceof Error ? err.message : 'Unable to list audio input devices.');
    } finally {
      setMicLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshMicDevices(false);
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.addEventListener) return;
    const onChange = () => void refreshMicDevices(false);
    mediaDevices.addEventListener('devicechange', onChange);
    return () => mediaDevices.removeEventListener('devicechange', onChange);
  }, [refreshMicDevices]);

  const stopListening = useCallback(() => {
    listeningRef.current = false;
    setIsListening(false);
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore stop error if not started
      }
      recognitionRef.current = null;
    }
  }, []);

  const spawnRecognizer = useCallback(() => {
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setSpeechError('Web Speech API is unavailable in this browser. Use Manual Sync & Micro-Nudge.');
      setIsListening(false);
      listeningRef.current = false;
      return;
    }

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    rec.maxAlternatives = 1;

    let finalHistoryWords: string[] = [];

    rec.onresult = (event) => {
      let currentInterim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const alt = res[0]?.transcript?.trim() ?? '';
        if (!alt) continue;
        if (res.isFinal) {
          finalHistoryWords = [...finalHistoryWords, ...alt.split(/\s+/)].slice(-14);
        } else {
          currentInterim = `${currentInterim} ${alt}`.trim();
        }
      }

      const rollingWindow = [...finalHistoryWords, ...(currentInterim ? currentInterim.split(/\s+/) : [])]
        .filter(Boolean)
        .slice(-10)
        .join(' ');

      if (!rollingWindow) return;
      setLiveTranscript(rollingWindow);
      setSpeechError(null);

      const isFinalSegment = currentInterim.length === 0;
      const match = matchTranscriptToSrt(rollingWindow, cuesRef.current, {
        currentClockMs: getClockRef.current(),
        hasActiveLock: hasLockRef.current,
        isFinal: isFinalSegment,
      });

      if (match) {
        setLastMatch(match);
        if (match.confidence >= 0.56) {
          onClockLockRef.current(match.estimatedMovieMs, match);
        }
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        setSpeechError('Microphone permission denied. Enable mic access in Chrome to auto-sync dialogue.');
        stopListening();
      } else if (ev.error === 'audio-capture') {
        setSpeechError('No usable audio input found. Check phone microphone permissions.');
      } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        setSpeechError(`Speech engine: ${ev.error}`);
      }
    };

    rec.onend = () => {
      if (!listeningRef.current) return;
      restartTimerRef.current = window.setTimeout(() => {
        if (listeningRef.current) {
          spawnRecognizer();
        }
      }, 280);
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      // Handle rapid restart collisions cleanly
      restartTimerRef.current = window.setTimeout(() => {
        if (listeningRef.current) spawnRecognizer();
      }, 450);
    }
  }, [stopListening]);

  const startListening = useCallback(async () => {
    setSpeechError(null);
    await refreshMicDevices(false);
    listeningRef.current = true;
    setIsListening(true);
    spawnRecognizer();
  }, [refreshMicDevices, spawnRecognizer]);

  const toggleListening = useCallback(() => {
    if (listeningRef.current) {
      stopListening();
    } else {
      void startListening();
    }
  }, [startListening, stopListening]);

  useEffect(() => {
    return () => {
      stopListening();
    };
  }, [stopListening]);

  const testMatchPhrase = useCallback((phrase: string) => {
    setLiveTranscript(phrase);
    const match = matchTranscriptToSrt(phrase, cuesRef.current, {
      currentClockMs: getClockRef.current(),
      hasActiveLock: hasLockRef.current,
      isFinal: false,
    });
    if (match) {
      setLastMatch(match);
      onClockLockRef.current(match.estimatedMovieMs, match);
    }
    return match;
  }, []);

  return {
    speechSupported,
    isListening,
    liveTranscript,
    lastMatch,
    speechError,
    micDevices,
    selectedMicId,
    setSelectedMicId,
    micLoading,
    refreshMicDevices,
    startListening,
    stopListening,
    toggleListening,
    testMatchPhrase,
  };
}
