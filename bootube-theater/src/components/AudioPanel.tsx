import { useId } from 'react';
import {
  Activity,
  Bluetooth,
  Headphones,
  Mic,
  RefreshCw,
  ShieldAlert,
  Volume2,
  Waves,
} from 'lucide-react';
import type { AudioSettings, MaskingMode, MicDeviceOption } from '../types/theater';
import type { AmbientMetrics, EngineStatusSnapshot } from '../lib/audioEngine';

interface AudioPanelProps {
  settings: AudioSettings;
  onChangeSettings: (patch: Partial<AudioSettings>) => void;
  onTestBurst: () => void;
  engineStatus: EngineStatusSnapshot;
  ambientMetrics: AmbientMetrics;
  micDevices: MicDeviceOption[];
  selectedMicId: string;
  onSelectMic: (deviceId: string) => void;
  onRefreshMics: () => void;
  micLoading: boolean;
}

const MODE_OPTIONS: { id: MaskingMode; label: string; spec: string }[] = [
  { id: 'comfort', label: 'Comfort Pink Noise', spec: '300 Hz – 4 kHz' },
  { id: 'warm', label: 'Warm Low Wash', spec: '250 Hz – 2.5 kHz' },
  { id: 'duck', label: 'Soft Duck / Silent', spec: '0 dB comparison' },
];

export function AudioPanel({
  settings,
  onChangeSettings,
  onTestBurst,
  engineStatus,
  ambientMetrics,
  micDevices,
  selectedMicId,
  onSelectMic,
  onRefreshMics,
  micLoading,
}: AudioPanelProps) {
  const latencyId = useId();
  const manualVolId = useId();
  const minVolId = useId();
  const maxVolId = useId();
  const micSelectId = useId();

  const selectedMic = micDevices.find((m) => m.deviceId === selectedMicId);
  const ambientNormalizedPct = Math.round(Math.max(0, Math.min(1, (ambientMetrics.dbFs + 60) / 45)) * 100);

  return (
    <section aria-label="Web Audio Masking Engine" className="@container space-y-3 rounded-2xl border border-amber-950/70 bg-[#050403] p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-950/50 pb-2.5">
        <div className="flex items-center gap-2">
          <Waves className="h-4 w-4 text-amber-500" aria-hidden="true" />
          <h2 className="text-sm font-semibold tracking-wide text-amber-400 uppercase">
            Audio Masking Engine
          </h2>
        </div>

        <button
          type="button"
          onClick={onTestBurst}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-amber-700 bg-amber-950/40 px-3.5 text-xs font-semibold text-amber-300 transition-colors hover:bg-amber-900/40 active:scale-[0.98]"
        >
          <Volume2 className="h-4 w-4" aria-hidden="true" />
          <span>Test Burst (1s)</span>
        </button>
      </div>

      {/* Masking Mode Selector */}
      <div>
        <span className="mb-1.5 block text-xs font-medium text-stone-400">
          Masking Envelope Profile (40ms fade-in / 50ms fade-out)
        </span>
        <div className="grid grid-cols-1 gap-2 @[400px]:grid-cols-3" role="group" aria-label="Masking Mode">
          {MODE_OPTIONS.map((opt) => {
            const active = settings.mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeSettings({ mode: opt.id })}
                className={`flex min-h-[48px] flex-row items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors @[400px]:flex-col @[400px]:items-start @[400px]:justify-center @[400px]:gap-0.5 ${
                  active
                    ? 'border-amber-600 bg-amber-950/45 text-amber-300'
                    : 'border-stone-800/90 bg-black text-stone-300 hover:border-amber-900/70'
                }`}
              >
                <span className="text-xs font-semibold">{opt.label}</span>
                <span className="text-[11px] text-stone-400">{opt.spec}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bluetooth Latency Compensation */}
      <div className="rounded-xl border border-stone-900 bg-black p-3">
        <div className="mb-1 flex items-center justify-between gap-2">
          <label htmlFor={latencyId} className="flex items-center gap-1.5 text-xs font-medium text-stone-200">
            <Bluetooth className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
            <span>Bluetooth AAC Latency Offset</span>
          </label>
          <span className="tabular-clock rounded-md border border-amber-900/60 bg-amber-950/30 px-2 py-0.5 text-xs font-semibold text-amber-400">
            {settings.btLatencyMs} ms early
          </span>
        </div>
        <input
          id={latencyId}
          type="range"
          min={0}
          max={500}
          step={10}
          value={settings.btLatencyMs}
          onChange={(e) => onChangeSettings({ btLatencyMs: Number(e.target.value) })}
          className="theater-slider"
        />
        <div className="flex justify-between text-[11px] text-stone-500">
          <span>0ms (Wired)</span>
          <span>200ms (Bose QC Ultra AAC)</span>
          <span>500ms</span>
        </div>
      </div>

      {/* Gain & Ambient Loudness Scaling */}
      <div className="rounded-xl border border-stone-900 bg-black p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="flex items-center gap-1.5 text-xs font-medium text-stone-200">
              <Activity className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
              <span>Ambient Volume Scaling</span>
            </span>
            <p className="text-[11px] text-stone-400">
              Scale mask gain to theater room loudness (AnalyserNode)
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.ambientScaling}
            onClick={() => onChangeSettings({ ambientScaling: !settings.ambientScaling })}
            className={`min-h-[44px] rounded-lg border px-3 text-xs font-semibold transition-colors ${
              settings.ambientScaling
                ? 'border-amber-600 bg-amber-950/50 text-amber-300'
                : 'border-stone-800 bg-[#080706] text-stone-400'
            }`}
          >
            {settings.ambientScaling ? 'Ambient Auto: ON' : 'Ambient Auto: OFF'}
          </button>
        </div>

        {!settings.ambientScaling ? (
          <div>
            <div className="flex justify-between text-xs text-stone-300">
              <label htmlFor={manualVolId}>Comfort Mask Level</label>
              <span className="tabular-clock text-amber-400">
                {Math.round(settings.manualVolume * 100)}%
              </span>
            </div>
            <input
              id={manualVolId}
              type="range"
              min={5}
              max={100}
              step={1}
              value={Math.round(settings.manualVolume * 100)}
              onChange={(e) => onChangeSettings({ manualVolume: Number(e.target.value) / 100 })}
              className="theater-slider"
            />
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <div className="flex justify-between text-xs text-stone-300">
                  <label htmlFor={minVolId}>Min Floor (Quiet Dialogue)</label>
                  <span className="tabular-clock text-amber-400">
                    {Math.round(settings.minAmbientVolume * 100)}%
                  </span>
                </div>
                <input
                  id={minVolId}
                  type="range"
                  min={5}
                  max={80}
                  step={1}
                  value={Math.round(settings.minAmbientVolume * 100)}
                  onChange={(e) => onChangeSettings({ minAmbientVolume: Number(e.target.value) / 100 })}
                  className="theater-slider"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs text-stone-300">
                  <label htmlFor={maxVolId}>Max Ceiling (Action Peak)</label>
                  <span className="tabular-clock text-amber-400">
                    {Math.round(settings.maxAmbientVolume * 100)}%
                  </span>
                </div>
                <input
                  id={maxVolId}
                  type="range"
                  min={15}
                  max={100}
                  step={1}
                  value={Math.round(settings.maxAmbientVolume * 100)}
                  onChange={(e) => onChangeSettings({ maxAmbientVolume: Number(e.target.value) / 100 })}
                  className="theater-slider"
                />
              </div>
            </div>

            <div className="rounded-lg border border-stone-900 bg-[#070504] px-2.5 py-2">
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <span className="text-stone-400">
                  {ambientMetrics.active
                    ? `Room Mic: ${ambientMetrics.dbFs.toFixed(1)} dBFS`
                    : 'Opening microphone analyser...'}
                </span>
                <span className="tabular-clock text-amber-400">
                  Target Mask Gain: {Math.round(ambientMetrics.computedGain * 100)}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-900" aria-hidden="true">
                <div
                  className="h-full rounded-full bg-amber-600 transition-all duration-100"
                  style={{ width: `${ambientNormalizedPct}%` }}
                />
              </div>
              {ambientMetrics.error && (
                <p className="mt-1.5 text-[11px] text-red-400">{ambientMetrics.error}</p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bluetooth Keep-Alive + Mic Input Selector */}
      <div className="grid grid-cols-1 gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-900 bg-black px-3 py-2.5">
          <div className="flex items-center gap-2">
            <Headphones className="h-4 w-4 text-amber-500" aria-hidden="true" />
            <div>
              <p className="text-xs font-medium text-stone-200">Bluetooth Keep-Alive (-80 dB)</p>
              <p className="text-[11px] text-stone-400">
                {engineStatus.keepAliveActive
                  ? 'Active (gain 0.0001) — earbuds stay awake'
                  : engineStatus.initialized
                    ? 'Paused — toggle on to prevent clip latency'
                    : 'Armed on first Play or Test Burst tap'}
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.keepAliveEnabled}
            onClick={() => onChangeSettings({ keepAliveEnabled: !settings.keepAliveEnabled })}
            className={`min-h-[44px] rounded-lg border px-3 text-xs font-semibold ${
              settings.keepAliveEnabled
                ? 'border-amber-700/80 bg-amber-950/35 text-amber-300'
                : 'border-stone-800 bg-[#080706] text-stone-400'
            }`}
          >
            {settings.keepAliveEnabled ? 'Keep-Alive ON' : 'Keep-Alive OFF'}
          </button>
        </div>

        <div className="rounded-xl border border-stone-900 bg-black p-3">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor={micSelectId} className="flex items-center gap-1.5 text-xs font-medium text-stone-200">
              <Mic className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
              <span>Input Mic (Avoid BT HFP Call Mode)</span>
            </label>
            <button
              type="button"
              onClick={onRefreshMics}
              aria-label="Refresh microphone list"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-stone-800 bg-[#080706] px-2.5 text-[11px] text-stone-300 hover:border-amber-800 hover:text-amber-400"
            >
              <RefreshCw className={`h-3 w-3 ${micLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Scan Mics</span>
            </button>
          </div>
          <select
            id={micSelectId}
            value={selectedMicId}
            onChange={(e) => onSelectMic(e.target.value)}
            className="w-full rounded-lg border border-amber-950/70 bg-[#070504] px-3 py-2 text-xs text-stone-200"
          >
            {micDevices.length === 0 ? (
              <option value="">Default Microphone (tap Scan Mics after permission)</option>
            ) : (
              micDevices.map((dev) => (
                <option key={dev.deviceId} value={dev.deviceId}>
                  {dev.isBuiltInPreferred
                    ? `[Built-in Recommended] ${dev.label}`
                    : dev.isBluetoothSuspected
                      ? `[BT Caution] ${dev.label}`
                      : dev.label}
                </option>
              ))
            )}
          </select>
          {selectedMic?.isBluetoothSuspected ? (
            <p className="mt-1.5 flex items-start gap-1.5 text-[11px] text-red-400">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Bluetooth mic selected — Android may drop Bose ANC to HFP call quality. Pick your phone’s built-in mic.
              </span>
            </p>
          ) : (
            <p className="mt-1.5 text-[11px] text-stone-500">
              Keeps earbuds in high-fidelity stereo A2DP/AAC while Ambient Scaling &amp; Sync use the handset mic.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
