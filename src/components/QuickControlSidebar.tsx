import React from 'react';
import { Cpu, RefreshCw, Sliders, Usb, Volume2 } from 'lucide-react';
import { getEffectiveTunerProfile } from '../drivers/tunerDrivers';
import { formatFreqMHz, formatSampleRate } from '../dsp/realTimeDsp';
import {
  AudioOutputDevice,
  DirectSamplingMode,
  SampleRateOption,
  SdrDeviceConfig,
} from '../types/sdr';

interface QuickControlSidebarProps {
  devices: SdrDeviceConfig[];
  activeDevice: SdrDeviceConfig | null;
  audioOutputs: AudioOutputDevice[];
  selectedAudioOutputId: string;
  audioVolume: number;
  onSelectActiveDevice: (id: string) => void;
  onUpdateDevice: (id: string, patch: Partial<SdrDeviceConfig>) => void;
  onSelectAudioOutput: (deviceId: string) => void;
  onRefreshAudioOutputs: () => void;
  onVolumeChange: (vol: number) => void;
  onConnectWebUsb: () => void;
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

export const QuickControlSidebar: React.FC<QuickControlSidebarProps> = ({
  devices,
  activeDevice,
  audioOutputs,
  selectedAudioOutputId,
  audioVolume,
  onSelectActiveDevice,
  onUpdateDevice,
  onSelectAudioOutput,
  onRefreshAudioOutputs,
  onVolumeChange,
  onConnectWebUsb,
}) => {
  const profile = activeDevice
    ? getEffectiveTunerProfile(activeDevice.tunerType, activeDevice.detectedTuner)
    : getEffectiveTunerProfile('R820T2');
  const gainSteps = profile.gainStepsDb;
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
    <aside className="hidden lg:flex flex-col gap-3 w-[320px] xl:w-[340px] shrink-0">
      {/* Connected SDR Sources */}
      <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B101B]">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-1.5">
            <Cpu className="w-4 h-4 text-cyan-500" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Receptores RTL-SDR
            </h2>
          </div>
          <button
            type="button"
            onClick={onConnectWebUsb}
            className="px-2.5 py-1 rounded-md bg-cyan-600/15 text-cyan-700 dark:text-cyan-300 text-xs font-medium hover:bg-cyan-600/25 flex items-center gap-1"
          >
            <Usb className="w-3.5 h-3.5" />
            <span>USB</span>
          </button>
        </div>

        {devices.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
            Ningún receptor conectado. Usa «USB» o configura rtl_tcp en Dispositivos.
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {devices.map((d) => {
              const selected = activeDevice?.id === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => onSelectActiveDevice(d.id)}
                  className={`w-full text-left px-3 py-2 rounded-lg border transition-colors ${
                    selected
                      ? 'border-cyan-500 bg-cyan-500/10'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {d.name}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 shrink-0">
                      {d.detectedTuner || d.tunerType}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {formatFreqMHz(d.centerFreqHz, 4)} MHz · {formatSampleRate(d.sampleRateHz)}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Hardware Driver Controls */}
      {activeDevice && (
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B101B] flex flex-col gap-3">
          <div className="flex items-center gap-1.5">
            <Sliders className="w-4 h-4 text-cyan-500" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Driver {profile.type}
            </h2>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-slate-600 dark:text-slate-300">Ganancia RF</span>
              <span className="font-mono font-semibold text-cyan-600 dark:text-cyan-400">
                {activeDevice.gainMode === 'agc'
                  ? 'AGC'
                  : `${activeDevice.gainDb.toFixed(1)} dB`}
              </span>
            </div>
            <input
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
              aria-label="Ganancia RF"
              className="sdr-slider w-full bg-slate-200 dark:bg-slate-800 disabled:opacity-40"
            />
            <div className="flex items-center justify-between mt-1.5 text-xs">
              <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeDevice.gainMode === 'agc'}
                  onChange={(e) =>
                    onUpdateDevice(activeDevice.id, {
                      gainMode: e.target.checked ? 'agc' : 'manual',
                    })
                  }
                  className="accent-cyan-500"
                />
                <span>Tuner AGC</span>
              </label>
              <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeDevice.rtlAgc}
                  onChange={(e) =>
                    onUpdateDevice(activeDevice.id, { rtlAgc: e.target.checked })
                  }
                  className="accent-cyan-500"
                />
                <span>RTL AGC</span>
              </label>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-slate-600 dark:text-slate-300">Corrección PPM</span>
              <span className="font-mono font-semibold text-cyan-600 dark:text-cyan-400">
                {activeDevice.ppmCorrection > 0
                  ? `+${activeDevice.ppmCorrection}`
                  : activeDevice.ppmCorrection}{' '}
                ppm
              </span>
            </div>
            <input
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
              aria-label="Corrección PPM"
              className="sdr-slider w-full bg-slate-200 dark:bg-slate-800"
            />
          </div>

          <div>
            <label
              htmlFor="sidebar-sample-rate"
              className="block text-xs text-slate-600 dark:text-slate-300 mb-1"
            >
              Tasa de Muestreo
            </label>
            <select
              id="sidebar-sample-rate"
              value={activeDevice.sampleRateHz}
              onChange={(e) =>
                onUpdateDevice(activeDevice.id, {
                  sampleRateHz: Number(e.target.value) as SampleRateOption,
                })
              }
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-xs text-slate-900 dark:text-white"
            >
              {SAMPLE_RATES.map((sr) => (
                <option key={sr} value={sr}>
                  {formatSampleRate(sr)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="sidebar-direct-sampling"
              className="block text-xs text-slate-600 dark:text-slate-300 mb-1"
            >
              Muestreo Directo HF
            </label>
            <select
              id="sidebar-direct-sampling"
              disabled={!profile.supportsDirectSampling}
              value={activeDevice.directSampling}
              onChange={(e) =>
                onUpdateDevice(activeDevice.id, {
                  directSampling: Number(e.target.value) as DirectSamplingMode,
                })
              }
              className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-white disabled:opacity-40"
            >
              <option value={0}>Desactivado</option>
              <option value={1}>I-ADC</option>
              <option value={2}>Q-ADC (V3)</option>
            </select>
          </div>

          <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-100 dark:border-slate-800">
            <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={activeDevice.biasTee}
                onChange={(e) =>
                  onUpdateDevice(activeDevice.id, { biasTee: e.target.checked })
                }
                className="accent-cyan-500"
              />
              <span>Bias-T</span>
            </label>
            <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                disabled={!profile.supportsOffsetTuning}
                checked={activeDevice.offsetTuning}
                onChange={(e) =>
                  onUpdateDevice(activeDevice.id, { offsetTuning: e.target.checked })
                }
                className="accent-cyan-500"
              />
              <span>Offset</span>
            </label>
          </div>
        </div>
      )}

      {/* Audio Output Device & Volume */}
      <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B101B] flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Volume2 className="w-4 h-4 text-cyan-500" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Salida de Audio
            </h2>
          </div>
          <button
            type="button"
            onClick={onRefreshAudioOutputs}
            aria-label="Actualizar salidas de audio"
            className="p-1.5 rounded-md text-slate-500 hover:text-cyan-500"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <select
          value={selectedAudioOutputId}
          onChange={(e) => onSelectAudioOutput(e.target.value)}
          aria-label="Seleccionar salida de audio"
          className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
        >
          {audioOutputs.map((o) => (
            <option key={o.deviceId} value={o.deviceId}>
              {o.label}
            </option>
          ))}
        </select>

        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-slate-600 dark:text-slate-400">Volumen</span>
            <span className="font-mono text-cyan-600 dark:text-cyan-400">
              {Math.round(audioVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={audioVolume}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            aria-label="Volumen maestro"
            className="sdr-slider w-full bg-slate-200 dark:bg-slate-800"
          />
        </div>
      </div>
    </aside>
  );
};
