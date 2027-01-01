export type MaskingMode = 'comfort' | 'warm' | 'duck';
export type MaskScope = 'word' | 'sentence';

export interface SrtCue {
  id: number;
  index: number;
  startMs: number;
  endMs: number;
  rawText: string;
  text: string;
}

export interface FlaggedWordMatch {
  word: string;
  matchIndex: number;
  matchLength: number;
}

export interface FlaggedEvent {
  id: string;
  cueId: number;
  cueIndex: number;
  cueStartMs: number;
  cueEndMs: number;
  cueText: string;
  words: string[];
  wordStartMs: number;
  wordEndMs: number;
  windowStartMs: number;
  windowEndMs: number;
}

export interface MicDeviceOption {
  deviceId: string;
  label: string;
  isBluetoothSuspected: boolean;
  isBuiltInPreferred: boolean;
}

export interface SyncMatchResult {
  cueId: number;
  cueIndex: number;
  cueText: string;
  confidence: number;
  estimatedMovieMs: number;
  matchedTokens: number;
  transcriptSample: string;
}

export interface AudioSettings {
  mode: MaskingMode;
  maskScope: MaskScope;
  btLatencyMs: number;
  prePadMs: number;
  postPadMs: number;
  manualVolume: number;
  ambientScaling: boolean;
  minAmbientVolume: number;
  maxAmbientVolume: number;
  keepAliveEnabled: boolean;
  passthroughEnabled: boolean;
  passthroughVolume: number;
}
