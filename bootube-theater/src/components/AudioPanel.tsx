import { useId, useState } from 'react';
import {
  Activity,
  Bluetooth,
  Check,
  Database,
  FileUp,
  Film,
  Headphones,
  KeyRound,
  ListFilter,
  Mic,
  Moon,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Volume2,
  Waves,
} from 'lucide-react';
import type { AudioSettings, MaskingMode, MicDeviceOption } from '../types/theater';
import type { AmbientMetrics, EngineStatusSnapshot } from '../lib/audioEngine';
import type { StoredDbKeys, SubtitleProvider } from '../lib/subtitleDatabase';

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
  oledBlack: boolean;
  onToggleOledBlack: () => void;
  wakeLockActive: boolean;
  wakeLockSupported: boolean;
  filterWordCount: number;
  onOpenFilterModal: () => void;
  onTriggerUploadSrt: () => void;
  onLoadDemoScene: () => void;
  dbKeys: StoredDbKeys;
  onSaveDbKeys: (next: StoredDbKeys) => void;
}

const MODE_OPTIONS: { id: MaskingMode; label: string; spec: string }[] = [
  { id: 'comfort', label: 'Comfort Pink Noise', spec: '300 Hz – 4 kHz speech-shaped' },
  { id: 'warm', label: 'Warm Low Wash', spec: '250 Hz – 2.5 kHz softer filter' },
  { id: 'duck', label: 'Soft Duck / Silent', spec: '0 dB silent comparison' },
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
  oledBlack,
  onToggleOledBlack,
  wakeLockActive,
  wakeLockSupported,
  filterWordCount,
  onOpenFilterModal,
  onTriggerUploadSrt,
  onLoadDemoScene,
  dbKeys,
  onSaveDbKeys,
}: AudioPanelProps) {
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [providerDraft, setProviderDraft] = useState<SubtitleProvider>(
    dbKeys.preferredProvider === 'opensubtitles' ? 'opensubtitles' : 'subdl',
  );
  const [keyDraft, setKeyDraft] = useState('');
  const dbKeyInputId = useId();
  const hasSavedKey = Boolean(dbKeys.subdlKey.trim() || dbKeys.openSubtitlesKey.trim());
  const latencyId = useId();
  const manualVolId = useId();
  const minVolId = useId();
  const maxVolId = useId();
  const micSelectId = useId();
  const ambientSwitchId = useId();
  const passthroughSwitchId = useId();
  const passthroughVolId = useId();
  const keepAliveSwitchId = useId();
  const oledSwitchId = useId();

  const selectedMic = micDevices.find((m) => m.deviceId === selectedMicId);
  const ambientNormalizedPct = Math.round(Math.max(0, Math.min(1, (ambientMetrics.dbFs + 60) / 45)) * 100);

  return (
    <div className="bt-audio-grid">
      {/* Masking Profile + Test Burst + Latency (Primary Column) */}
      <section aria-label="Pink Noise Masking Engine" className="bt-card min-w-0 space-y-3.5 p-3 sm:space-y-4 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Waves className="h-5 w-5 text-[#4789f0]" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-white">Masking Sound</h2>
              <p className="text-xs text-[#a0a5aa]">40ms fade-in • 50ms fade-out</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onTestBurst}
            className="bt-primary-btn inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold"
          >
            <Volume2 className="h-4 w-4" aria-hidden="true" />
            <span>Test Burst (1s)</span>
          </button>
        </div>

        {/* Mode Selection */}
        <div className="space-y-2" role="group" aria-label="Masking Mode">
          {MODE_OPTIONS.map((opt) => {
            const active = settings.mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeSettings({ mode: opt.id })}
                className={`flex min-h-13 w-full items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-left transition-colors ${
                  active
                    ? 'border-[#4789f0] bg-[#4789f0]/15 text-white'
                    : 'border-white/[0.06] bg-black/25 text-[#d1d5db] hover:bg-white/5'
                }`}
              >
                <div>
                  <div className="text-sm font-semibold">{opt.label}</div>
                  <div className="text-xs text-[#a0a5aa]">{opt.spec}</div>
                </div>
                <span
                  className={`h-3 w-3 shrink-0 rounded-full ${
                    active ? 'bg-[#3aa5c2] shadow-[0_0_8px_#4789f0]' : 'border border-white/25 bg-transparent'
                  }`}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>

        {/* Bluetooth Latency Lead */}
        <div className="bt-card-dark p-3.5">
          <div className="mb-1 flex items-center justify-between gap-2">
            <label htmlFor={latencyId} className="flex items-center gap-2 text-sm font-medium text-white">
              <Bluetooth className="h-4 w-4 text-[#4789f0]" aria-hidden="true" />
              <span>Bluetooth Latency Offset</span>
            </label>
            <span className="tabular-clock rounded-lg bg-[#4789f0]/15 px-2.5 py-1 text-xs font-semibold text-[#60a5fa]">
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
            className="bt-range"
          />
          <div className="mt-0.5 flex justify-between text-xs text-[#8c9298]">
            <button type="button" className="min-h-8 px-1 hover:text-white" onClick={() => onChangeSettings({ btLatencyMs: 0 })}>
              0ms
            </button>
            <button
              type="button"
              className={`min-h-8 px-1 ${settings.btLatencyMs === 200 ? 'font-semibold text-[#4789f0]' : 'hover:text-white'}`}
              onClick={() => onChangeSettings({ btLatencyMs: 200 })}
            >
              200ms (Bose QC Ultra)
            </button>
            <button type="button" className="min-h-8 px-1 hover:text-white" onClick={() => onChangeSettings({ btLatencyMs: 500 })}>
              500ms
            </button>
          </div>
        </div>

        {/* Volume & Ambient Room Scaling */}
        <div className="bt-card-dark space-y-3 p-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Activity className="h-4 w-4 text-[#3aa5c2]" aria-hidden="true" />
              <div>
                <label htmlFor={ambientSwitchId} className="block text-sm font-medium text-white">
                  Ambient Volume Scaling
                </label>
                <span className="text-xs text-[#8c9298]">Match pink noise to theater loudness</span>
              </div>
            </div>
            <label className="bt-switch bt-switch-neutral">
              <input
                id={ambientSwitchId}
                type="checkbox"
                checked={settings.ambientScaling}
                onChange={(e) => onChangeSettings({ ambientScaling: e.target.checked })}
              />
              <span className="bt-switch-track">
                <span className="bt-switch-thumb" />
              </span>
            </label>
          </div>

          {!settings.ambientScaling ? (
            <div>
              <div className="flex justify-between text-xs text-[#a0a5aa]">
                <label htmlFor={manualVolId}>Mask Volume</label>
                <span className="tabular-clock font-semibold text-[#4789f0]">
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
                className="bt-range"
              />
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <div className="flex justify-between text-xs text-[#a0a5aa]">
                    <label htmlFor={minVolId}>Min Floor</label>
                    <span className="tabular-clock font-semibold text-[#4789f0]">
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
                    className="bt-range"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs text-[#a0a5aa]">
                    <label htmlFor={maxVolId}>Max Ceiling</label>
                    <span className="tabular-clock font-semibold text-[#3aa5c2]">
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
                    className="bt-range"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2.5">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="text-[#a0a5aa]">
                    {ambientMetrics.active ? `Room Mic: ${ambientMetrics.dbFs.toFixed(1)} dBFS` : 'Starting ambient mic...'}
                  </span>
                  <span className="tabular-clock font-semibold text-[#4789f0]">
                    Target Gain: {Math.round(ambientMetrics.computedGain * 100)}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#4789f0] to-[#3aa5c2] transition-all duration-100"
                    style={{ width: `${ambientNormalizedPct}%` }}
                  />
                </div>
                {ambientMetrics.error && (
                  <p className="mt-1.5 text-xs text-[#fd533b]">{ambientMetrics.error}</p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Toggleable Play-Through-Phone ANC Passthrough */}
        <div className="bt-card-dark space-y-3 p-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Headphones className="h-4 w-4 text-[#1ce783]" aria-hidden="true" />
              <div>
                <label htmlFor={passthroughSwitchId} className="block text-sm font-medium text-white">
                  Play Thru Phone (ANC Mode)
                </label>
                <span className="text-xs text-[#8c9298]">
                  Pipe room audio in Quiet ANC; cuts to 0% on profanity
                </span>
              </div>
            </div>
            <label className="bt-switch bt-switch-neutral">
              <input
                id={passthroughSwitchId}
                type="checkbox"
                checked={settings.passthroughEnabled}
                onChange={(e) => onChangeSettings({ passthroughEnabled: e.target.checked })}
              />
              <span className="bt-switch-track">
                <span className="bt-switch-thumb" />
              </span>
            </label>
          </div>

          {settings.passthroughEnabled && (
            <div className="space-y-2 border-t border-white/10 pt-2.5">
              <div className="flex justify-between text-xs text-[#a0a5aa]">
                <label htmlFor={passthroughVolId}>Room Passthrough Gain</label>
                <span className="tabular-clock font-semibold text-[#1ce783]">
                  {Math.round(settings.passthroughVolume * 100)}%
                </span>
              </div>
              <input
                id={passthroughVolId}
                type="range"
                min={20}
                max={150}
                step={5}
                value={Math.round(settings.passthroughVolume * 100)}
                onChange={(e) => onChangeSettings({ passthroughVolume: Number(e.target.value) / 100 })}
                className="bt-range"
              />
              <p className="text-xs text-[#8c9298]">
                Wear earbuds in Quiet (ANC) mode — normal dialogue passes through cleanly and cuts out during flagged cues.
              </p>
              {ambientMetrics.error && (
                <p className="text-xs text-[#fd533b]">{ambientMetrics.error}</p>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Captions + Hardware, Mic & Theater Display (Secondary Column) */}
      <div className="min-w-0 space-y-3 sm:space-y-4">
        <section aria-label="Movie Script and Filter" className="bt-card space-y-3 p-3 sm:p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Captions &amp; Word Filter</h2>
            <span className="text-xs text-[#a0a5aa]">Local &amp; Offline</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onTriggerUploadSrt}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 text-sm font-medium text-white hover:bg-white/10"
            >
              <FileUp className="h-4 w-4 text-[#4789f0]" aria-hidden="true" />
              <span>Load .SRT</span>
            </button>
            <button
              type="button"
              onClick={onLoadDemoScene}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 text-sm font-medium text-white hover:bg-white/10"
            >
              <Film className="h-4 w-4 text-[#3aa5c2]" aria-hidden="true" />
              <span>Demo Scene</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onOpenFilterModal}
            className="flex min-h-12 w-full items-center justify-between rounded-xl border border-white/10 bg-black/25 px-4 text-left hover:bg-white/5"
          >
            <span className="flex items-center gap-2.5 text-sm font-medium text-white">
              <ListFilter className="h-4 w-4 text-[#4789f0]" aria-hidden="true" />
              <span>Edit Censored Words &amp; Padding</span>
            </span>
            <span className="rounded-full bg-[#4789f0]/20 px-2.5 py-0.5 text-xs font-semibold text-[#4789f0]">
              {filterWordCount}
            </span>
          </button>

          {/* Mask Scope Selector: Whole Sentence vs Exact Word */}
          <div className="bt-card-dark space-y-2 p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-white">Masking Timing Scope</span>
              <span className="text-xs text-[#60a5fa]">
                {settings.maskScope === 'sentence' ? 'Full Line Buffer' : 'Tight Word'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Masking Timing Scope">
              <button
                type="button"
                aria-pressed={settings.maskScope === 'sentence'}
                onClick={() => onChangeSettings({ maskScope: 'sentence' })}
                className={`min-h-10 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                  settings.maskScope === 'sentence'
                    ? 'border-[#4789f0] bg-[#4789f0]/20 text-white'
                    : 'border-white/10 bg-white/5 text-[#a0a5aa]'
                }`}
              >
                Whole Sentence (Safe)
              </button>
              <button
                type="button"
                aria-pressed={settings.maskScope === 'word'}
                onClick={() => onChangeSettings({ maskScope: 'word' })}
                className={`min-h-10 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                  settings.maskScope === 'word'
                    ? 'border-[#4789f0] bg-[#4789f0]/20 text-white'
                    : 'border-white/10 bg-white/5 text-[#a0a5aa]'
                }`}
              >
                Exact Word (Tight)
              </button>
            </div>
          </div>

          <button
            type="button"
            aria-expanded={showKeyForm}
            onClick={() => setShowKeyForm((v) => !v)}
            className="flex min-h-12 w-full items-center justify-between rounded-xl border border-white/10 bg-black/25 px-4 text-left hover:bg-white/5"
          >
            <span className="flex items-center gap-2.5 text-sm font-medium text-white">
              <Database className="h-4 w-4 text-[#3aa5c2]" aria-hidden="true" />
              <span>Movie Database API Key</span>
            </span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              hasSavedKey ? 'bg-[#1ce783]/15 text-[#1ce783]' : 'bg-white/10 text-[#a0a5aa]'
            }`}>
              {hasSavedKey ? 'Device Saved' : 'Configure'}
            </span>
          </button>

          {showKeyForm && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const cleaned = keyDraft.trim();
                if (!cleaned) return;
                onSaveDbKeys({
                  preferredProvider: providerDraft,
                  subdlKey: providerDraft === 'subdl' ? cleaned : dbKeys.subdlKey,
                  openSubtitlesKey: providerDraft === 'opensubtitles' ? cleaned : dbKeys.openSubtitlesKey,
                });
                setKeyDraft('');
                setShowKeyForm(false);
              }}
              className="bt-card-dark space-y-2.5 p-3"
            >
              <p className="text-xs text-[#a0a5aa]">
                Free personal key: <span className="font-semibold text-[#60a5fa]">SubDL</span> (subdl.com/panel/api — recommended, 50/day free) or <span className="font-semibold text-white">OpenSubtitles</span>.
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(['subdl', 'opensubtitles'] as const).map((prov) => (
                  <button
                    key={prov}
                    type="button"
                    aria-pressed={providerDraft === prov}
                    onClick={() => setProviderDraft(prov)}
                    className={`min-h-9 rounded-lg border px-2.5 text-xs font-semibold ${
                      providerDraft === prov
                        ? 'border-[#4789f0] bg-[#4789f0]/20 text-white'
                        : 'border-white/10 bg-white/5 text-[#a0a5aa]'
                    }`}
                  >
                    {prov === 'subdl' ? 'SubDL (Recommended)' : 'OpenSubtitles'}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <label htmlFor={dbKeyInputId} className="sr-only">
                  Subtitle API Key
                </label>
                <div className="relative flex-1">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8c9298]" aria-hidden="true" />
                  <input
                    id={dbKeyInputId}
                    type="text"
                    value={keyDraft}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    onChange={(e) => setKeyDraft(e.target.value)}
                    placeholder="Paste API key..."
                    className="min-h-10 w-full rounded-xl border border-white/15 bg-black/45 py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-[#8c9298]"
                  />
                </div>
                <button
                  type="submit"
                  className="bt-primary-btn inline-flex min-h-10 shrink-0 items-center gap-1 rounded-xl px-3 text-xs font-semibold"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save</span>
                </button>
                {hasSavedKey && (
                  <button
                    type="button"
                    onClick={() => {
                      onSaveDbKeys({ preferredProvider: 'auto', subdlKey: '', openSubtitlesKey: '' });
                      setKeyDraft('');
                    }}
                    className="inline-flex min-h-10 shrink-0 items-center rounded-xl border border-[#fd533b]/35 bg-[#d7361f]/15 px-3 text-xs font-semibold text-[#fca5a5]"
                  >
                    Clear
                  </button>
                )}
              </div>
            </form>
          )}
        </section>

        <section aria-label="Hardware and Theater Display" className="bt-card space-y-3 p-3 sm:space-y-3.5 sm:p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Headphones className="h-4 w-4 text-[#4789f0]" aria-hidden="true" />
            <div>
              <label htmlFor={keepAliveSwitchId} className="block text-sm font-medium text-white">
                Bluetooth Keep-Alive (-80 dB)
              </label>
              <span className="text-xs text-[#8c9298]">
                {engineStatus.keepAliveActive ? 'Active (0.0001 gain)' : 'Prevents earbud sleep clipping'}
              </span>
            </div>
          </div>
          <label className="bt-switch">
            <input
              id={keepAliveSwitchId}
              type="checkbox"
              checked={settings.keepAliveEnabled}
              onChange={(e) => onChangeSettings({ keepAliveEnabled: e.target.checked })}
            />
            <span className="bt-switch-track">
              <span className="bt-switch-thumb" />
            </span>
          </label>
        </div>

        <div className="h-px bg-white/10" />

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Moon className="h-4 w-4 text-[#3aa5c2]" aria-hidden="true" />
            <div>
              <label htmlFor={oledSwitchId} className="block text-sm font-medium text-white">
                Pitch-Black OLED Theater Mode
              </label>
              <span className="text-xs text-[#8c9298]">Switch from BooTube Slate to #000000 black</span>
            </div>
          </div>
          <label className="bt-switch bt-switch-neutral">
            <input
              id={oledSwitchId}
              type="checkbox"
              checked={oledBlack}
              onChange={onToggleOledBlack}
            />
            <span className="bt-switch-track">
              <span className="bt-switch-thumb" />
            </span>
          </label>
        </div>

        <div className="h-px bg-white/10" />

        {/* Microphone Selector */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={micSelectId} className="flex items-center gap-2 text-sm font-medium text-white">
              <Mic className="h-4 w-4 text-[#4789f0]" aria-hidden="true" />
              <span>Input Microphone</span>
            </label>
            <button
              type="button"
              onClick={onRefreshMics}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 text-xs font-medium text-white hover:bg-white/10"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${micLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Scan Mics</span>
            </button>
          </div>
          <select
            id={micSelectId}
            value={selectedMicId}
            onChange={(e) => onSelectMic(e.target.value)}
            className="w-full rounded-xl border border-white/15 bg-black/35 px-3.5 py-2.5 text-sm text-white"
          >
            {micDevices.length === 0 ? (
              <option value="">Default Microphone (tap Scan Mics)</option>
            ) : (
              micDevices.map((dev) => (
                <option key={dev.deviceId} value={dev.deviceId}>
                  {dev.isBuiltInPreferred
                    ? `[Built-in Phone] ${dev.label}`
                    : dev.isBluetoothSuspected
                      ? `[BT Caution] ${dev.label}`
                      : dev.label}
                </option>
              ))
            )}
          </select>
          {selectedMic?.isBluetoothSuspected ? (
            <p className="flex items-start gap-2 rounded-xl border border-[#fd533b]/30 bg-[#d7361f]/15 px-3 py-2 text-xs text-[#fca5a5]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#fd533b]" aria-hidden="true" />
              <span>
                Bluetooth mic selected — Android may force earbuds into HFP call quality. Choose your built-in phone mic instead.
              </span>
            </p>
          ) : (
            <p className="text-xs text-[#8c9298]">
              Selects phone mic for Ambient Scaling so Bose QC Ultra earbuds stay in crisp stereo ANC mode.
            </p>
          )}
        </div>

        <div className="flex items-center justify-between rounded-xl bg-black/25 px-3.5 py-2.5 text-xs text-[#a0a5aa]">
          <span className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-[#1ce783]" aria-hidden="true" />
            <span>Screen Wake Lock API</span>
          </span>
          <span className="font-medium text-white">
            {wakeLockActive ? 'Keeping screen awake' : wakeLockSupported ? 'Arms during playback' : 'Unsupported'}
          </span>
        </div>
        </section>
      </div>
    </div>
  );
}
