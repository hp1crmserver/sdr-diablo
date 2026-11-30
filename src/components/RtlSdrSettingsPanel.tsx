import React, { useState } from 'react';
import {
  Cpu,
  Globe,
  RefreshCw,
  Sliders,
  Trash2,
  Usb,
  Volume2,
} from 'lucide-react';
import { RTL_USB_KNOWN_DEVICES } from '../drivers/rtlDeviceCatalog';
import { getEffectiveTunerProfile } from '../drivers/tunerDrivers';
import { formatFreqMHz, formatSampleRate } from '../dsp/realTimeDsp';
import {
  AudioOutputDevice,
  DirectSamplingMode,
  HandErgonomics,
  RtlTunerType,
  SampleRateOption,
  SdrDeviceConfig,
  ThemeMode,
  UiCustomization,
  WaterfallPalette,
} from '../types/sdr';

interface RtlSdrSettingsPanelProps {
  devices: SdrDeviceConfig[];
  activeDevice: SdrDeviceConfig | null;
  audioOutputs: AudioOutputDevice[];
  selectedAudioOutputId: string;
  audioVolume: number;
  audioStatusMsg: string | null;
  driverStatusMsg: string | null;
  ui: UiCustomization;
  onSelectActiveDevice: (id: string) => void;
  onRemoveDevice: (id: string) => void;
  onConnectWebUsb: (preferredTuner: RtlTunerType) => void;
  onConnectWsRtlTcp: (wsEndpoint: string, preferredTuner: RtlTunerType) => void;
  onUpdateDevice: (id: string, patch: Partial<SdrDeviceConfig>) => void;
  onSelectAudioOutput: (deviceId: string) => void;
  onRefreshAudioOutputs: () => void;
  onVolumeChange: (vol: number) => void;
  onUpdateUi: (patch: Partial<UiCustomization>) => void;
}

const SAMPLE_RATES: SampleRateOption[] = [
  250000,
  1024000,
  1800000,
  2048000,
  2400000,
  2800000,
  3200000,
];

const TUNER_OPTIONS: Array<{ id: RtlTunerType; label: string }> = [
  { id: 'AUTO', label: 'Detección Automática I2C' },
  { id: 'R820T2', label: 'Rafael Micro R820T2 / R860 (V3 / NESDR)' },
  { id: 'R820T', label: 'Rafael Micro R820T' },
  { id: 'R828D', label: 'Rafael Micro R828D (RTL-SDR Blog V4 / Astrometa)' },
  { id: 'E4000', label: 'Elonics E4000 (52–2200 MHz)' },
  { id: 'FC0012', label: 'Fitipower FC0012' },
  { id: 'FC0013', label: 'Fitipower FC0013' },
  { id: 'FC2580', label: 'FCI FC2580' },
  { id: 'DIRECT_SAMPLING', label: 'RTL2832U Muestreo Directo ADC (HF)' },
];

export const RtlSdrSettingsPanel: React.FC<RtlSdrSettingsPanelProps> = ({
  devices,
  activeDevice,
  audioOutputs,
  selectedAudioOutputId,
  audioVolume,
  audioStatusMsg,
  driverStatusMsg,
  ui,
  onSelectActiveDevice,
  onRemoveDevice,
  onConnectWebUsb,
  onConnectWsRtlTcp,
  onUpdateDevice,
  onSelectAudioOutput,
  onRefreshAudioOutputs,
  onVolumeChange,
  onUpdateUi,
}) => {
  const [preferredTuner, setPreferredTuner] = useState<RtlTunerType>('AUTO');
  const [wsEndpoint, setWsEndpoint] = useState('ws://127.0.0.1:1234');
  const [showHardwareList, setShowHardwareList] = useState(false);

  const tunerProfile = activeDevice
    ? getEffectiveTunerProfile(activeDevice.tunerType, activeDevice.detectedTuner)
    : getEffectiveTunerProfile('R820T2');

  const gainSteps = tunerProfile.gainStepsDb;
  const nearestGainIndex = activeDevice
    ? gainSteps.reduce(
        (bestIdx, val, idx) =>
          Math.abs(val - activeDevice.gainDb) <
          Math.abs(gainSteps[bestIdx] - activeDevice.gainDb)
            ? idx
            : bestIdx,
        0,
      )
    : 0;

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Hardware Source & Driver Connection (WebUSB + rtl_tcp / SDR++ Server) */}
      <section className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B101B]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-cyan-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Fuentes RTL-SDR y Drivers Compatibles
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowHardwareList((v) => !v)}
            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-cyan-500"
          >
            {showHardwareList
              ? 'Ocultar catálogo USB'
              : `Ver ${RTL_USB_KNOWN_DEVICES.length} modelos USB soportados`}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
          <div>
            <label
              htmlFor="driver-tuner-select"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Driver de Sintonizador (Tuner IC)
            </label>
            <select
              id="driver-tuner-select"
              value={preferredTuner}
              onChange={(e) => setPreferredTuner(e.target.value as RtlTunerType)}
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
            >
              {TUNER_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={() => onConnectWebUsb(preferredTuner)}
              className="w-full min-h-[44px] px-4 rounded-lg bg-cyan-600 text-white text-sm font-semibold hover:bg-cyan-500 flex items-center justify-center gap-2"
            >
              <Usb className="w-4 h-4" />
              <span>Conectar RTL-SDR por WebUSB</span>
            </button>
          </div>
        </div>

        {/* Network rtl_tcp / SDR++ Server Source */}
        <div className="flex flex-col sm:flex-row gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex-1">
            <label
              htmlFor="ws-rtltcp-url"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Puente WebSocket rtl_tcp / SDR++ Server
            </label>
            <input
              id="ws-rtltcp-url"
              type="text"
              value={wsEndpoint}
              onChange={(e) => setWsEndpoint(e.target.value)}
              placeholder="ws://127.0.0.1:1234"
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => onConnectWsRtlTcp(wsEndpoint, preferredTuner)}
              className="w-full sm:w-auto min-h-[44px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm font-medium text-slate-800 dark:text-slate-100 hover:border-cyan-500 flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <Globe className="w-4 h-4 text-cyan-500" />
              <span>Conectar rtl_tcp</span>
            </button>
          </div>
        </div>

        {driverStatusMsg && (
          <p className="mt-3 px-3 py-2 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300">
            {driverStatusMsg}
          </p>
        )}

        {showHardwareList && (
          <div className="mt-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 max-h-56 overflow-y-auto">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
              IDs USB (VID:PID) soportados por el driver RTL2832U:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs font-mono text-slate-600 dark:text-slate-400">
              {RTL_USB_KNOWN_DEVICES.map((item) => (
                <div key={`${item.vendorId}-${item.productId}`} className="truncate">
                  {item.vendorId.toString(16).padStart(4, '0')}:
                  {item.productId.toString(16).padStart(4, '0')} · {item.name}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Connected Devices List */}
        {devices.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
            {devices.map((dev) => {
              const selected = activeDevice?.id === dev.id;
              return (
                <div
                  key={dev.id}
                  className={`p-3 rounded-lg border transition-colors ${
                    selected
                      ? 'border-cyan-500 bg-cyan-500/5'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectActiveDevice(dev.id)}
                      className="text-left flex-1 min-w-0"
                    >
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {dev.name}
                      </p>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                        {dev.detectedTuner || dev.tunerType} ·{' '}
                        {dev.driverType === 'webusb-rtl2832u' ? 'WebUSB' : 'rtl_tcp'}
                      </p>
                      <p className="text-xs font-mono text-cyan-600 dark:text-cyan-400 mt-1">
                        {formatFreqMHz(dev.centerFreqHz, 4)} MHz · {formatSampleRate(dev.sampleRateHz)}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => onRemoveDevice(dev.id)}
                      aria-label={`Desconectar ${dev.name}`}
                      className="min-h-[36px] min-w-[36px] rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-500 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Detailed RTL-SDR Driver Configuration */}
      {activeDevice && (
        <section className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B101B]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-cyan-500" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Parámetros del Driver RTL-SDR ({tunerProfile.label})
              </h2>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Rango {(tunerProfile.minFreqHz / 1e6).toFixed(1)}–{(tunerProfile.maxFreqHz / 1e6).toFixed(0)} MHz
            </span>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            {tunerProfile.notes}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Gain Control mapped to exact Tuner Gain Steps */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="rtl-gain-slider"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Ganancia RF ({gainSteps.length} pasos de hardware)
                </label>
                <span className="font-mono text-xs font-semibold text-cyan-600 dark:text-cyan-400">
                  {activeDevice.gainMode === 'agc'
                    ? 'Tuner AGC'
                    : `${activeDevice.gainDb.toFixed(1)} dB`}
                </span>
              </div>

              <input
                id="rtl-gain-slider"
                type="range"
                min={0}
                max={Math.max(0, gainSteps.length - 1)}
                step={1}
                disabled={activeDevice.gainMode === 'agc' || gainSteps.length <= 1}
                value={nearestGainIndex}
                onChange={(e) =>
                  onUpdateDevice(activeDevice.id, {
                    gainDb: gainSteps[Number(e.target.value)] ?? 0,
                  })
                }
                className="sdr-slider w-full bg-slate-200 dark:bg-slate-800 disabled:opacity-40"
              />

              <div className="flex items-center justify-between gap-2 mt-1">
                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => onUpdateDevice(activeDevice.id, { gainMode: 'manual' })}
                    className={`min-h-[34px] px-3 rounded-md text-xs font-medium ${
                      activeDevice.gainMode === 'manual'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                        : 'text-slate-500'
                    }`}
                  >
                    Manual
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateDevice(activeDevice.id, { gainMode: 'agc' })}
                    className={`min-h-[34px] px-3 rounded-md text-xs font-medium ${
                      activeDevice.gainMode === 'agc'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                        : 'text-slate-500'
                    }`}
                  >
                    Tuner AGC
                  </button>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-h-[40px]">
                  <input
                    type="checkbox"
                    checked={activeDevice.rtlAgc}
                    onChange={(e) =>
                      onUpdateDevice(activeDevice.id, { rtlAgc: e.target.checked })
                    }
                    className="w-4 h-4 accent-cyan-500 rounded"
                  />
                  <span>RTL2832 AGC Digital</span>
                </label>
              </div>
            </div>

            {/* PPM Correction */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="rtl-ppm-slider"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Corrección de Frecuencia (PPM)
                </label>
                <span className="font-mono text-xs font-semibold text-cyan-600 dark:text-cyan-400">
                  {activeDevice.ppmCorrection > 0
                    ? `+${activeDevice.ppmCorrection}`
                    : activeDevice.ppmCorrection}{' '}
                  ppm
                </span>
              </div>

              <input
                id="rtl-ppm-slider"
                type="range"
                min={-100}
                max={100}
                step={1}
                value={activeDevice.ppmCorrection}
                onChange={(e) =>
                  onUpdateDevice(activeDevice.id, {
                    ppmCorrection: Number(e.target.value),
                  })
                }
                className="sdr-slider w-full bg-slate-200 dark:bg-slate-800"
              />

              <div className="flex items-center justify-between gap-2 mt-1">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateDevice(activeDevice.id, {
                        ppmCorrection: Math.max(-100, activeDevice.ppmCorrection - 1),
                      })
                    }
                    className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-xs"
                  >
                    -1
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateDevice(activeDevice.id, { ppmCorrection: 0 })}
                    className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-xs"
                  >
                    0
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateDevice(activeDevice.id, {
                        ppmCorrection: Math.min(100, activeDevice.ppmCorrection + 1),
                      })
                    }
                    className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-xs"
                  >
                    +1
                  </button>
                </div>
                <span className="text-[11px] font-mono text-slate-500">
                  Δf: {Math.round(activeDevice.centerFreqHz * activeDevice.ppmCorrection * 1e-6)} Hz
                </span>
              </div>
            </div>

            {/* Sample Rate */}
            <div>
              <label
                htmlFor="rtl-sample-rate"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Tasa de Muestreo (Sample Rate)
              </label>
              <select
                id="rtl-sample-rate"
                value={activeDevice.sampleRateHz}
                onChange={(e) =>
                  onUpdateDevice(activeDevice.id, {
                    sampleRateHz: Number(e.target.value) as SampleRateOption,
                  })
                }
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm text-slate-900 dark:text-white"
              >
                {SAMPLE_RATES.map((sr) => (
                  <option key={sr} value={sr}>
                    {formatSampleRate(sr)} ({(sr / 1000).toFixed(0)} kHz)
                  </option>
                ))}
              </select>
            </div>

            {/* Direct Sampling & Hardware Flags */}
            <div>
              <label
                htmlFor="rtl-direct-sampling"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Muestreo Directo ADC (Bandas HF 0–28.8 MHz)
              </label>
              <select
                id="rtl-direct-sampling"
                disabled={!tunerProfile.supportsDirectSampling}
                value={activeDevice.directSampling}
                onChange={(e) =>
                  onUpdateDevice(activeDevice.id, {
                    directSampling: Number(e.target.value) as DirectSamplingMode,
                  })
                }
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white disabled:opacity-40"
              >
                <option value={0}>Desactivado (Sintonizador RF normal)</option>
                <option value={1}>Rama I-ADC (Direct Sampling I)</option>
                <option value={2}>Rama Q-ADC (Direct Sampling Q · V3)</option>
              </select>

              <div className="flex flex-wrap items-center gap-4 mt-2">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={activeDevice.biasTee}
                    onChange={(e) =>
                      onUpdateDevice(activeDevice.id, { biasTee: e.target.checked })
                    }
                    className="w-4 h-4 accent-cyan-500 rounded"
                  />
                  <span>Bias-T (4.5V LNA)</span>
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-h-[36px]">
                  <input
                    type="checkbox"
                    disabled={!tunerProfile.supportsOffsetTuning}
                    checked={activeDevice.offsetTuning}
                    onChange={(e) =>
                      onUpdateDevice(activeDevice.id, { offsetTuning: e.target.checked })
                    }
                    className="w-4 h-4 accent-cyan-500 rounded"
                  />
                  <span>Offset Tuning (E4000 / FCxxxx)</span>
                </label>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 3. Audio Output Selector */}
      <section className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B101B]">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-cyan-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Salida de Audio
            </h2>
          </div>
          <button
            type="button"
            onClick={onRefreshAudioOutputs}
            className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500 flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Detectar salidas</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="audio-output-select"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Dispositivo de salida de audio
            </label>
            <select
              id="audio-output-select"
              value={selectedAudioOutputId}
              onChange={(e) => onSelectAudioOutput(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
            >
              {audioOutputs.map((out) => (
                <option key={out.deviceId} value={out.deviceId}>
                  {out.label}
                </option>
              ))}
            </select>
            {audioStatusMsg && (
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                {audioStatusMsg}
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="audio-volume-slider"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Volumen de Demodulación
              </label>
              <span className="font-mono text-xs text-cyan-600 dark:text-cyan-400">
                {Math.round(audioVolume * 100)}%
              </span>
            </div>
            <input
              id="audio-volume-slider"
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={audioVolume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              className="sdr-slider w-full bg-slate-200 dark:bg-slate-800"
            />
          </div>
        </div>
      </section>

      {/* 4. Mobile UI & FFT Customization */}
      <section className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B101B]">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-1">
          Personalización de Interfaz Móvil y Analizador FFT
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
          Configura ergonomía táctil, resolución FFT, paleta de cascada y paneles visibles.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Tema visual
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
              {(
                [
                  { id: 'dark', label: 'Oscuro' },
                  { id: 'light', label: 'Claro' },
                  { id: 'contrast', label: 'Campo' },
                ] as Array<{ id: ThemeMode; label: string }>
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onUpdateUi({ theme: t.id })}
                  className={`min-h-[38px] rounded-md text-xs font-medium transition-colors ${
                    ui.theme === t.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                      : 'text-slate-500'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Paleta de cascada
            </label>
            <select
              value={ui.waterfallPalette}
              onChange={(e) =>
                onUpdateUi({ waterfallPalette: e.target.value as WaterfallPalette })
              }
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
            >
              <option value="cyan-amber">Cian / Ámbar</option>
              <option value="viridis">Viridis</option>
              <option value="magma">Magma</option>
              <option value="phosphor">Fósforo Verde</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Resolución FFT
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
              {([1024, 2048, 4096] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => onUpdateUi({ fftSize: sz })}
                  className={`min-h-[38px] rounded-md font-mono text-xs font-medium transition-colors ${
                    ui.fftSize === sz
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                      : 'text-slate-500'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Ergonomía móvil (pulgar)
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
              {(
                [
                  { id: 'right', label: 'Diestro' },
                  { id: 'balanced', label: 'Centro' },
                  { id: 'left', label: 'Zurdo' },
                ] as Array<{ id: HandErgonomics; label: string }>
              ).map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => onUpdateUi({ handMode: h.id })}
                  className={`min-h-[38px] rounded-md text-xs font-medium transition-colors ${
                    ui.handMode === h.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                      : 'text-slate-500'
                  }`}
                >
                  {h.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              División Espectro / Cascada
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
              {([40, 50, 60] as const).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => onUpdateUi({ spectrumRatio: ratio })}
                  className={`min-h-[38px] rounded-md font-mono text-xs font-medium transition-colors ${
                    ui.spectrumRatio === ratio
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                      : 'text-slate-500'
                  }`}
                >
                  {ratio}/{100 - ratio}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col justify-center gap-1">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-h-[30px]">
              <input
                type="checkbox"
                checked={ui.showPeakHold}
                onChange={(e) => onUpdateUi({ showPeakHold: e.target.checked })}
                className="w-4 h-4 accent-cyan-500 rounded"
              />
              <span>Traza Peak Hold</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-h-[30px]">
              <input
                type="checkbox"
                checked={ui.showBookmarksOnSpectrum}
                onChange={(e) =>
                  onUpdateUi({ showBookmarksOnSpectrum: e.target.checked })
                }
                className="w-4 h-4 accent-cyan-500 rounded"
              />
              <span>Mostrar memorias en espectro</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-h-[30px]">
              <input
                type="checkbox"
                checked={ui.visiblePanels.decoder}
                onChange={(e) =>
                  onUpdateUi({
                    visiblePanels: { ...ui.visiblePanels, decoder: e.target.checked },
                  })
                }
                className="w-4 h-4 accent-cyan-500 rounded"
              />
              <span>Decodificador bajo espectro</span>
            </label>
          </div>
        </div>
      </section>
    </div>
  );
};
