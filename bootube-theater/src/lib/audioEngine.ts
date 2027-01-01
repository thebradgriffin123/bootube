import type { AudioSettings, FlaggedEvent, MaskingMode } from '../types/theater';

export interface AmbientMetrics {
  active: boolean;
  rms: number;
  dbFs: number;
  computedGain: number;
  error: string | null;
}

export interface EngineStatusSnapshot {
  initialized: boolean;
  contextState: AudioContextState | 'uninitialized';
  keepAliveActive: boolean;
  maskingActive: boolean;
  passthroughActive: boolean;
  passthroughMuted: boolean;
  activeEvent: FlaggedEvent | null;
  activeOutputGain: number;
}

/**
 * Generates a seamless looping stereo buffer of pink noise using Paul Kellet's
 * refined 7-state filter algorithm, normalized safely below 0 dBFS.
 */
export function generatePaulKelletPinkSamples(sampleCount: number): Float32Array {
  const out = new Float32Array(sampleCount);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;

  for (let i = 0; i < sampleCount; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    // Scale and soft-limit so stereo headroom stays safe for ANC earbuds
    const scaled = pink * 0.11;
    out[i] = Math.tanh(scaled);
  }

  // Smooth loop boundary crossfade over 50ms worth of samples (~2400 samples @ 48kHz)
  const fadeLen = Math.min(2400, Math.floor(sampleCount / 8));
  if (fadeLen > 1) {
    for (let i = 0; i < fadeLen; i++) {
      const t = i / fadeLen;
      const head = out[i];
      const tail = out[sampleCount - fadeLen + i];
      out[i] = head * t + tail * (1 - t);
    }
  }

  return out;
}

export class TheaterAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private highpass: BiquadFilterNode | null = null;
  private lowpass: BiquadFilterNode | null = null;
  private presencePeak: BiquadFilterNode | null = null;
  private envelopeGain: GainNode | null = null;

  private keepAliveOsc: OscillatorNode | null = null;
  private keepAliveGain: GainNode | null = null;

  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private passthroughHighpass: BiquadFilterNode | null = null;
  private passthroughGain: GainNode | null = null;
  private activeMicDeviceId: string | undefined = undefined;
  private passthroughEnabledState = false;
  private passthroughDesiredVolume = 0.9;
  private timeDomainBuf: Float32Array<ArrayBuffer> | null = null;
  private smoothedDbFs = -50;
  private ambientError: string | null = null;

  private isMaskActive = false;
  private currentMode: MaskingMode = 'comfort';
  private activeEvent: FlaggedEvent | null = null;
  private manualBurstUntilPerfMs = 0;
  private lastComputedGain = 0;

  public async ensureInitialized(keepAliveEnabled = true): Promise<AudioContext> {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!this.ctx) {
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.setupGraph(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      await Promise.race([
        this.ctx.resume().catch(() => {}),
        new Promise<void>((resolve) => window.setTimeout(resolve, 100)),
      ]);
    }

    this.setKeepAlive(keepAliveEnabled);
    return this.ctx;
  }

  private setupGraph(ctx: AudioContext): void {
    const durationSec = 6;
    const frameCount = ctx.sampleRate * durationSec;
    const buffer = ctx.createBuffer(2, frameCount, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      buffer.copyToChannel(generatePaulKelletPinkSamples(frameCount), ch);
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.Q.value = 0.707;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.707;

    const peak = ctx.createBiquadFilter();
    peak.type = 'peaking';
    peak.Q.value = 0.7;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0, ctx.currentTime);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-6, ctx.currentTime);
    comp.knee.setValueAtTime(12, ctx.currentTime);
    comp.ratio.setValueAtTime(6, ctx.currentTime);
    comp.attack.setValueAtTime(0.003, ctx.currentTime);
    comp.release.setValueAtTime(0.08, ctx.currentTime);

    const ptHp = ctx.createBiquadFilter();
    ptHp.type = 'highpass';
    ptHp.frequency.setValueAtTime(120, ctx.currentTime);

    const ptLp = ctx.createBiquadFilter();
    ptLp.type = 'lowpass';
    ptLp.frequency.setValueAtTime(6800, ctx.currentTime);

    const ptGain = ctx.createGain();
    ptGain.gain.setValueAtTime(0, ctx.currentTime);

    src.connect(hp);
    hp.connect(lp);
    lp.connect(peak);
    peak.connect(env);
    env.connect(comp);
    ptHp.connect(ptLp);
    ptLp.connect(ptGain);
    ptGain.connect(comp);
    comp.connect(ctx.destination);

    src.start(ctx.currentTime);

    this.noiseSource = src;
    this.highpass = hp;
    this.lowpass = lp;
    this.presencePeak = peak;
    this.envelopeGain = env;
    this.passthroughHighpass = ptHp;
    this.passthroughGain = ptGain;

    this.applyFilterMode(this.currentMode);
  }

  public setKeepAlive(enabled: boolean): void {
    if (!this.ctx) return;
    if (enabled && !this.keepAliveOsc) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(45, this.ctx.currentTime);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, this.ctx.currentTime);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(this.ctx.currentTime);

      this.keepAliveOsc = osc;
      this.keepAliveGain = gain;
    } else if (this.keepAliveGain) {
      this.keepAliveGain.gain.setTargetAtTime(enabled ? 0.0001 : 0, this.ctx.currentTime, 0.015);
    }
  }

  public applyFilterMode(mode: MaskingMode): void {
    this.currentMode = mode;
    if (!this.ctx || !this.highpass || !this.lowpass || !this.presencePeak) return;
    const now = this.ctx.currentTime;

    if (mode === 'comfort') {
      // 300 Hz - 4,000 Hz speech-shaped pink noise
      this.highpass.frequency.setTargetAtTime(300, now, 0.02);
      this.lowpass.frequency.setTargetAtTime(4000, now, 0.02);
      this.presencePeak.frequency.setTargetAtTime(1150, now, 0.02);
      this.presencePeak.gain.setTargetAtTime(2.5, now, 0.02);
    } else if (mode === 'warm') {
      // 250 Hz - 2,500 Hz softer warm low wash
      this.highpass.frequency.setTargetAtTime(250, now, 0.02);
      this.lowpass.frequency.setTargetAtTime(2500, now, 0.02);
      this.presencePeak.frequency.setTargetAtTime(1800, now, 0.02);
      this.presencePeak.gain.setTargetAtTime(-2.5, now, 0.02);
    } else {
      // Soft Duck / Silent mode
      this.highpass.frequency.setTargetAtTime(300, now, 0.02);
      this.lowpass.frequency.setTargetAtTime(3000, now, 0.02);
      this.presencePeak.gain.setTargetAtTime(0, now, 0.02);
    }
  }

  public async triggerTestBurst(settings: AudioSettings, durationMs = 1000): Promise<void> {
    const ctx = await this.ensureInitialized(settings.keepAliveEnabled);
    this.applyFilterMode(settings.mode);
    this.manualBurstUntilPerfMs = performance.now() + durationMs;

    const targetGain = settings.mode === 'duck' ? 0 : this.resolveTargetGain(settings);
    this.lastComputedGain = targetGain;

    if (!this.envelopeGain) return;
    const t0 = ctx.currentTime;
    const holdEnd = t0 + Math.max(0.15, durationMs / 1000 - 0.05);
    const fadeOutEnd = holdEnd + 0.05;

    const g = this.envelopeGain.gain;
    g.cancelScheduledValues(t0);
    g.setValueAtTime(g.value, t0);
    // 40ms fade-in
    g.linearRampToValueAtTime(targetGain, t0 + 0.04);
    g.setValueAtTime(targetGain, holdEnd);
    // 50ms fade-out
    g.linearRampToValueAtTime(0, fadeOutEnd);

    if (this.passthroughGain && this.passthroughEnabledState) {
      const pt = this.passthroughGain.gain;
      const restoreVol = Math.max(0, Math.min(1.5, settings.passthroughVolume));
      pt.cancelScheduledValues(t0);
      pt.setValueAtTime(pt.value, t0);
      // Cut phone-mic passthrough cleanly during burst, then restore
      pt.linearRampToValueAtTime(0, t0 + 0.035);
      pt.setValueAtTime(0, holdEnd);
      pt.linearRampToValueAtTime(restoreVol, fadeOutEnd);
    }

    this.isMaskActive = true;
  }

  public resolveTargetGain(settings: AudioSettings): number {
    if (settings.mode === 'duck') return 0;
    if (!settings.ambientScaling || !this.analyser) {
      return Math.max(0, Math.min(1, settings.manualVolume));
    }

    const minV = Math.min(settings.minAmbientVolume, settings.maxAmbientVolume);
    const maxV = Math.max(settings.minAmbientVolume, settings.maxAmbientVolume);
    // Normalize room loudness across -55 dBFS (quiet hall) to -20 dBFS (loud scene)
    const normalized = Math.max(0, Math.min(1, (this.smoothedDbFs + 55) / 35));
    return Number((minV + normalized * (maxV - minV)).toFixed(3));
  }

  public syncClock(
    clockMs: number,
    isPlaying: boolean,
    events: FlaggedEvent[],
    settings: AudioSettings,
  ): EngineStatusSnapshot {
    if (this.currentMode !== settings.mode) {
      this.applyFilterMode(settings.mode);
    }

    const nowPerf = performance.now();
    const inManualBurst = nowPerf < this.manualBurstUntilPerfMs;

    let matchingEvent: FlaggedEvent | null = null;
    if (isPlaying && events.length > 0) {
      for (const ev of events) {
        const triggerStart = Math.max(0, ev.windowStartMs - settings.btLatencyMs);
        const triggerEnd = Math.max(triggerStart + 200, ev.windowEndMs - settings.btLatencyMs);
        // Trigger right when within window or inside 25ms lookahead buffer
        if (clockMs >= triggerStart - 25 && clockMs <= triggerEnd) {
          matchingEvent = ev;
          break;
        }
      }
    }

    this.activeEvent = matchingEvent;
    const shouldMask = inManualBurst || matchingEvent !== null;
    const targetGain = shouldMask && settings.mode !== 'duck' ? this.resolveTargetGain(settings) : 0;
    this.lastComputedGain = targetGain;
    this.passthroughDesiredVolume = Math.max(0, Math.min(1.5, settings.passthroughVolume));

    if (!inManualBurst && this.ctx && this.envelopeGain) {
      const nowAudio = this.ctx.currentTime;
      const g = this.envelopeGain.gain;

      if (shouldMask && !this.isMaskActive) {
        let startDelaySec = 0;
        if (matchingEvent) {
          const triggerStart = Math.max(0, matchingEvent.windowStartMs - settings.btLatencyMs);
          if (clockMs < triggerStart) {
            startDelaySec = Math.min(0.03, (triggerStart - clockMs) / 1000);
          }
        }
        const t0 = nowAudio + startDelaySec;
        g.cancelScheduledValues(t0);
        g.setValueAtTime(g.value, t0);
        // 40ms smooth fade-in
        g.linearRampToValueAtTime(targetGain, t0 + 0.04);

        if (this.passthroughGain && this.passthroughEnabledState) {
          const pt = this.passthroughGain.gain;
          pt.cancelScheduledValues(t0);
          pt.setValueAtTime(pt.value, t0);
          pt.linearRampToValueAtTime(0, t0 + 0.035);
        }
      } else if (shouldMask && this.isMaskActive) {
        // Gentle tracking if ambient volume changes while holding a burst
        g.setTargetAtTime(targetGain, nowAudio, 0.05);
        if (this.passthroughGain && this.passthroughEnabledState && this.passthroughGain.gain.value > 0.001) {
          this.passthroughGain.gain.setTargetAtTime(0, nowAudio, 0.015);
        }
      } else if (!shouldMask && this.isMaskActive) {
        g.cancelScheduledValues(nowAudio);
        g.setValueAtTime(g.value, nowAudio);
        // 50ms smooth fade-out
        g.linearRampToValueAtTime(0, nowAudio + 0.05);

        if (this.passthroughGain) {
          const pt = this.passthroughGain.gain;
          const restoreVol = this.passthroughEnabledState ? this.passthroughDesiredVolume : 0;
          pt.cancelScheduledValues(nowAudio);
          pt.setValueAtTime(pt.value, nowAudio);
          pt.linearRampToValueAtTime(restoreVol, nowAudio + 0.05);
        }
      } else if (!shouldMask && this.passthroughGain) {
        const desiredPt = this.passthroughEnabledState ? this.passthroughDesiredVolume : 0;
        if (Math.abs(this.passthroughGain.gain.value - desiredPt) > 0.015) {
          this.passthroughGain.gain.setTargetAtTime(desiredPt, nowAudio, 0.03);
        }
      }
    }

    this.isMaskActive = shouldMask;

    const passthroughActive =
      this.ctx !== null &&
      this.micSource !== null &&
      this.passthroughEnabledState &&
      this.ambientError === null;

    return {
      initialized: this.ctx !== null,
      contextState: this.ctx ? this.ctx.state : 'uninitialized',
      keepAliveActive: this.ctx !== null && this.ctx.state === 'running' && settings.keepAliveEnabled,
      maskingActive: this.isMaskActive,
      passthroughActive,
      passthroughMuted: passthroughActive && this.isMaskActive,
      activeEvent: this.activeEvent,
      activeOutputGain: targetGain,
    };
  }

  public forceSilence(): void {
    this.manualBurstUntilPerfMs = 0;
    this.activeEvent = null;
    if (this.ctx && this.envelopeGain && this.isMaskActive) {
      const now = this.ctx.currentTime;
      this.envelopeGain.gain.cancelScheduledValues(now);
      this.envelopeGain.gain.setValueAtTime(this.envelopeGain.gain.value, now);
      this.envelopeGain.gain.linearRampToValueAtTime(0, now + 0.05);
      if (this.passthroughGain) {
        const restoreVol = this.passthroughEnabledState ? this.passthroughDesiredVolume : 0;
        this.passthroughGain.gain.cancelScheduledValues(now);
        this.passthroughGain.gain.setValueAtTime(this.passthroughGain.gain.value, now);
        this.passthroughGain.gain.linearRampToValueAtTime(restoreVol, now + 0.05);
      }
    }
    this.isMaskActive = false;
  }

  public async configureMicPipeline(options: {
    deviceId?: string;
    ambientScaling: boolean;
    passthroughEnabled: boolean;
    passthroughVolume: number;
  }): Promise<void> {
    this.passthroughEnabledState = options.passthroughEnabled;
    this.passthroughDesiredVolume = Math.max(0, Math.min(1.5, options.passthroughVolume));

    const needsMic = options.ambientScaling || options.passthroughEnabled;
    if (!needsMic) {
      if (this.ctx && this.passthroughGain) {
        this.passthroughGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
      }
      this.stopAmbientMonitor();
      return;
    }

    const deviceChanged = this.activeMicDeviceId !== options.deviceId;
    if (!this.micStream || deviceChanged) {
      await this.startAmbientMonitor(options.deviceId);
    }

    if (this.micSource && this.ctx && this.passthroughHighpass && this.passthroughGain) {
      if (options.passthroughEnabled) {
        try {
          this.micSource.disconnect(this.passthroughHighpass);
        } catch {
          // Not previously connected
        }
        this.micSource.connect(this.passthroughHighpass);
        const target = this.isMaskActive ? 0 : this.passthroughDesiredVolume;
        this.passthroughGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03);
      } else {
        this.passthroughGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
        try {
          this.micSource.disconnect(this.passthroughHighpass);
        } catch {
          // Not connected
        }
      }
    }
  }

  public async startAmbientMonitor(deviceId?: string): Promise<void> {
    this.stopAmbientMonitor();
    this.ambientError = null;
    this.activeMicDeviceId = deviceId;

    if (!navigator.mediaDevices?.getUserMedia) {
      this.ambientError = 'Microphone capture requires HTTPS or localhost.';
      return;
    }

    try {
      const ctx = await this.ensureInitialized(true);
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      });

      const micSrc = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.8;

      micSrc.connect(analyser);
      if (this.passthroughEnabledState && this.passthroughHighpass && this.passthroughGain) {
        micSrc.connect(this.passthroughHighpass);
        this.passthroughGain.gain.setTargetAtTime(
          this.isMaskActive ? 0 : this.passthroughDesiredVolume,
          ctx.currentTime,
          0.03,
        );
      }

      this.micStream = stream;
      this.micSource = micSrc;
      this.analyser = analyser;
      this.timeDomainBuf = new Float32Array(analyser.fftSize);
    } catch (err) {
      this.ambientError = err instanceof Error ? err.message : 'Unable to open selected microphone.';
    }
  }

  public stopAmbientMonitor(): void {
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.micSource = null;
    }
    if (this.passthroughGain && this.ctx) {
      this.passthroughGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
    }
    if (this.analyser) {
      this.analyser = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((track) => track.stop());
      this.micStream = null;
    }
    this.timeDomainBuf = null;
    this.activeMicDeviceId = undefined;
  }

  public sampleAmbientMetrics(settings: AudioSettings): AmbientMetrics {
    if (!this.analyser || !this.timeDomainBuf) {
      return {
        active: false,
        rms: 0,
        dbFs: this.smoothedDbFs,
        computedGain: settings.ambientScaling
          ? this.resolveTargetGain(settings)
          : settings.manualVolume,
        error: this.ambientError,
      };
    }

    this.analyser.getFloatTimeDomainData(this.timeDomainBuf);
    let sumSq = 0;
    for (let i = 0; i < this.timeDomainBuf.length; i++) {
      const s = this.timeDomainBuf[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, this.timeDomainBuf.length));
    const instantDb = 20 * Math.log10(Math.max(0.0001, rms));
    // Smooth transitions so brief theater thuds don't cause pumping
    this.smoothedDbFs = this.smoothedDbFs * 0.85 + instantDb * 0.15;

    return {
      active: true,
      rms,
      dbFs: Number(this.smoothedDbFs.toFixed(1)),
      computedGain: this.resolveTargetGain(settings),
      error: null,
    };
  }

  public getDebugSnapshot(settings: AudioSettings): EngineStatusSnapshot {
    const passthroughActive =
      this.ctx !== null &&
      this.micSource !== null &&
      this.passthroughEnabledState &&
      this.ambientError === null;

    return {
      initialized: this.ctx !== null,
      contextState: this.ctx ? this.ctx.state : 'uninitialized',
      keepAliveActive: this.ctx !== null && this.ctx.state === 'running' && settings.keepAliveEnabled,
      maskingActive: this.isMaskActive,
      passthroughActive,
      passthroughMuted: passthroughActive && this.isMaskActive,
      activeEvent: this.activeEvent,
      activeOutputGain: this.lastComputedGain,
    };
  }

  public dispose(): void {
    this.stopAmbientMonitor();
    if (this.noiseSource) {
      try {
        this.noiseSource.stop();
      } catch {
        // Ignore
      }
    }
    if (this.keepAliveOsc) {
      try {
        this.keepAliveOsc.stop();
      } catch {
        // Ignore
      }
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

export const sharedAudioEngine = new TheaterAudioEngine();
