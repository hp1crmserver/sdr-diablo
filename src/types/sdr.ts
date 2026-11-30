export type DemodMode =
  | 'NFM'
  | 'WFM'
  | 'AM'
  | 'USB'
  | 'LSB'
  | 'DMR'
  | 'P25'
  | 'TETRA'
  | 'POCSAG';

export type DigitalProtocol = 'DMR' | 'P25' | 'TETRA' | 'POCSAG';

export type SampleRateOption =
  | 250000
  | 1024000
  | 1800000
  | 2048000
  | 2400000
  | 2800000
  | 3200000;

export type RtlTunerType =
  | 'AUTO'
  | 'R820T'
  | 'R820T2'
  | 'R828D'
  | 'E4000'
  | 'FC0012'
  | 'FC0013'
  | 'FC2580'
  | 'DIRECT_SAMPLING';

export type DirectSamplingMode = 0 | 1 | 2; // 0: Off, 1: I-ADC (HF), 2: Q-ADC (HF)

export type SourceDriverType = 'webusb-rtl2832u' | 'ws-rtl-tcp';

export interface TunerProfile {
  type: Exclude<RtlTunerType, 'AUTO'>;
  label: string;
  i2cAddr: number;
  chipIdReg: number;
  expectedChipIds: number[];
  minFreqHz: number;
  maxFreqHz: number;
  gapMinHz?: number;
  gapMaxHz?: number;
  gainStepsDb: number[];
  supportsOffsetTuning: boolean;
  supportsDirectSampling: boolean;
  hasHfUpconverter?: boolean;
  notes: string;
}

export interface VfoChannel {
  id: string;
  name: string;
  offsetHz: number; // Offset relative to SDR centerFreqHz
  bandwidthHz: number;
  demodMode: DemodMode;
  squelchDb: number;
  muted: boolean;
  active: boolean;
}

export interface SdrDeviceConfig {
  id: string;
  name: string;
  modelLabel: string;
  driverType: SourceDriverType;
  tunerType: RtlTunerType;
  detectedTuner?: Exclude<RtlTunerType, 'AUTO'>;
  serial: string;
  usbVendorId?: number;
  usbProductId?: number;
  wsEndpoint?: string;
  connected: boolean;
  streaming: boolean;
  centerFreqHz: number;
  sampleRateHz: SampleRateOption;
  gainMode: 'manual' | 'agc';
  gainDb: number;
  rtlAgc: boolean;
  ppmCorrection: number;
  directSampling: DirectSamplingMode;
  biasTee: boolean;
  offsetTuning: boolean;
  vfos: VfoChannel[];
  activeVfoId: string;
}

export interface AudioOutputDevice {
  deviceId: string;
  label: string;
  kind: 'audiooutput';
}

export interface DecodedFrame {
  id: string;
  timestamp: number;
  protocol: DigitalProtocol;
  freqHz: number;
  rssiDb: number;
  syncWordHex: string;
  detailText: string;
  rawBitsPreview: string;
}

export interface FrequencyBookmark {
  id: string;
  frequencyHz: number;
  stationId: string;
  label: string;
  mode: DemodMode;
  bandwidthHz: number;
  createdAt: number;
}

export type ThemeMode = 'dark' | 'light' | 'contrast';
export type WaterfallPalette = 'cyan-amber' | 'viridis' | 'magma' | 'phosphor';
export type HandErgonomics = 'right' | 'left' | 'balanced';

export interface UiCustomization {
  theme: ThemeMode;
  waterfallPalette: WaterfallPalette;
  handMode: HandErgonomics;
  density: 'compact' | 'comfortable';
  spectrumRatio: 40 | 50 | 60;
  fftSize: 1024 | 2048 | 4096;
  showPeakHold: boolean;
  showGrid: boolean;
  showBookmarksOnSpectrum: boolean;
  muteDigitalRawAudio: boolean;
  visiblePanels: {
    decoder: boolean;
    vfoManager: boolean;
  };
}

export interface TunedSignalTelemetry {
  rssiDb: number;
  noiseFloorDb: number;
  snrDb: number;
  squelchOpen: boolean;
  overloadWarning: boolean;
}
