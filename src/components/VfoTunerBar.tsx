import React, { useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Plus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { DEFAULT_BANDWIDTH_BY_MODE, formatFreqMHz } from '../dsp/realTimeDsp';
import {
  DemodMode,
  HandErgonomics,
  SdrDeviceConfig,
  TunedSignalTelemetry,
  VfoChannel,
} from '../types/sdr';

interface VfoTunerBarProps {
  device: SdrDeviceConfig | null;
  activeVfo: VfoChannel;
  telemetry: TunedSignalTelemetry;
  isStreaming: boolean;
  isMuted: boolean;
  handMode: HandErgonomics;
  density: 'compact' | 'comfortable';
  onToggleStream: () => void;
  onToggleMute: () => void;
  onTuneFreq: (freqHz: number, recenterCenter?: boolean) => void;
  onModeChange: (mode: DemodMode, bwHz: number) => void;
  onSelectVfo: (vfoId: string) => void;
  onAddVfo: () => void;
  onRemoveVfo: (vfoId: string) => void;
  onSaveBookmark: (freqHz: number, mode: DemodMode, bwHz: number) => void;
}

const MODES: DemodMode[] = [
  'NFM',
  'WFM',
  'AM',
  'USB',
  'LSB',
  'DMR',
  'P25',
  'TETRA',
  'POCSAG',
];

export const VfoTunerBar: React.FC<VfoTunerBarProps> = ({
  device,
  activeVfo,
  telemetry,
  isStreaming,
  isMuted,
  handMode,
  density,
  onToggleStream,
  onToggleMute,
  onTuneFreq,
  onModeChange,
  onSelectVfo,
  onAddVfo,
  onRemoveVfo,
  onSaveBookmark,
}) => {
  const [editingFreq, setEditingFreq] = useState(false);
  const [freqInput, setFreqInput] = useState('');
  const [stepHz, setStepHz] = useState(12500);

  const btnHeight = density === 'comfortable' ? 'min-h-[44px]' : 'min-h-[38px]';
  const centerFreqHz = device?.centerFreqHz ?? 100_000_000;
  const tunedFreqHz = centerFreqHz + activeVfo.offsetHz;

  const commitFreqInput = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = freqInput.replace(',', '.').trim();
    const mhz = parseFloat(cleaned);
    if (!Number.isNaN(mhz) && mhz >= 0.5 && mhz <= 2200) {
      onTuneFreq(Math.round(mhz * 1_000_000), true);
    }
    setEditingFreq(false);
  };

  const openFreqEditor = () => {
    setFreqInput(formatFreqMHz(tunedFreqHz, 4));
    setEditingFreq(true);
  };

  const vfos = device?.vfos || [activeVfo];

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B101B]">
      {/* Multi-VFO Tabs (SDR++ Multi-VFO Architecture) */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-100 dark:border-slate-800/80">
        {vfos.map((vfo) => {
          const isCurrent = vfo.id === activeVfo.id;
          return (
            <div
              key={vfo.id}
              className={`flex items-center rounded-lg border text-xs font-mono shrink-0 ${
                isCurrent
                  ? 'border-cyan-500 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 font-semibold'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-400'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectVfo(vfo.id)}
                className="min-h-[34px] px-2.5 whitespace-nowrap"
              >
                {vfo.name} · {formatFreqMHz(centerFreqHz + vfo.offsetHz, 3)}
              </button>
              {vfos.length > 1 && (
                <button
                  type="button"
                  onClick={() => onRemoveVfo(vfo.id)}
                  aria-label={`Cerrar ${vfo.name}`}
                  className="pr-2 pl-0.5 min-h-[34px] text-slate-400 hover:text-rose-500"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}
        {device && vfos.length < 4 && (
          <button
            type="button"
            onClick={onAddVfo}
            className="min-h-[34px] px-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-400 hover:border-cyan-500 hover:text-cyan-500 flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Añadir VFO</span>
          </button>
        )}
      </div>

      {/* Primary Frequency Display + Controls */}
      <div
        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          handMode === 'left' ? 'sm:flex-row-reverse' : ''
        }`}
      >
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="truncate font-medium">
              {device ? device.name : 'Sin hardware conectado'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{activeVfo.demodMode}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">
              {(activeVfo.bandwidthHz / 1000).toFixed(1)} kHz
            </span>
          </div>

          {editingFreq ? (
            <form onSubmit={commitFreqInput} className="flex items-center gap-2 mt-1">
              <input
                type="text"
                inputMode="decimal"
                autoFocus
                value={freqInput}
                onChange={(e) => setFreqInput(e.target.value)}
                onBlur={commitFreqInput}
                placeholder="Ej. 145.5000"
                className="w-44 px-2.5 py-1.5 rounded-lg border border-cyan-500 bg-slate-50 dark:bg-slate-900 font-mono text-2xl font-bold text-slate-900 dark:text-white focus:outline-none"
              />
              <span className="text-sm font-mono text-slate-500">MHz</span>
            </form>
          ) : (
            <button
              type="button"
              onClick={openFreqEditor}
              title="Tocar para introducir frecuencia manualmente en MHz"
              className="text-left group mt-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded-md"
            >
              <span className="font-mono text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white group-hover:text-cyan-500 transition-colors">
                {formatFreqMHz(tunedFreqHz, 4)}
              </span>
              <span className="ml-2 text-xs font-mono uppercase text-slate-500 dark:text-slate-400">
                MHz
              </span>
            </button>
          )}

          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isStreaming
              ? telemetry.squelchOpen
                ? `Squelch abierto · SNR ${telemetry.snrDb.toFixed(1)} dB`
                : 'Squelch cerrado · Esperando señal por encima del umbral'
              : 'Conecta un RTL-SDR para iniciar la recepción'}
          </div>
        </div>

        {/* Thumb-Accessible Controls (No Recording) */}
        <div
          className={`flex flex-wrap items-center gap-2 shrink-0 ${
            handMode === 'left' ? 'justify-start' : 'justify-end'
          }`}
        >
          <button
            type="button"
            disabled={!device}
            onClick={onToggleStream}
            className={`${btnHeight} px-4 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors flex items-center gap-2 disabled:opacity-40 ${
              isStreaming
                ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                : 'bg-cyan-600 text-white hover:bg-cyan-500'
            }`}
          >
            {isStreaming && (
              <span className="w-2 h-2 rounded-full bg-white animate-pulse" aria-hidden="true" />
            )}
            <span>{isStreaming ? 'Detener RX' : 'Iniciar RX'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? 'Activar audio' : 'Silenciar audio'}
            className={`${btnHeight} min-w-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-cyan-500 transition-colors flex items-center justify-center gap-1.5 text-xs font-medium`}
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-rose-500" /> : <Volume2 className="w-4 h-4" />}
            <span className="hidden sm:inline">{isMuted ? 'Silencio' : 'Audio'}</span>
          </button>

          <button
            type="button"
            onClick={() => onSaveBookmark(tunedFreqHz, activeVfo.demodMode, activeVfo.bandwidthHz)}
            className={`${btnHeight} px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-500 transition-colors flex items-center gap-1.5 text-xs font-medium whitespace-nowrap`}
          >
            <Bookmark className="w-4 h-4 text-amber-500" />
            <span>Guardar Frecuencia</span>
          </button>
        </div>
      </div>

      {/* Step Tuning Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onTuneFreq(tunedFreqHz - stepHz * 10, true)}
            className={`${btnHeight} px-2.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-700 dark:text-slate-200 hover:border-cyan-500 whitespace-nowrap`}
          >
            -{((stepHz * 10) / 1000).toFixed(0)}k
          </button>
          <button
            type="button"
            onClick={() => onTuneFreq(tunedFreqHz - stepHz, true)}
            aria-label="Bajar frecuencia un paso"
            className={`${btnHeight} min-w-[44px] px-2.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-cyan-500 flex items-center justify-center`}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <select
            value={stepHz}
            onChange={(e) => setStepHz(Number(e.target.value))}
            aria-label="Paso de sintonización"
            className={`${btnHeight} px-2.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-cyan-500`}
          >
            <option value={1000}>Paso 1 kHz</option>
            <option value={6250}>Paso 6.25 kHz</option>
            <option value={12500}>Paso 12.5 kHz</option>
            <option value={25000}>Paso 25 kHz</option>
            <option value={100000}>Paso 100 kHz</option>
            <option value={1000000}>Paso 1 MHz</option>
          </select>

          <button
            type="button"
            onClick={() => onTuneFreq(tunedFreqHz + stepHz, true)}
            aria-label="Subir frecuencia un paso"
            className={`${btnHeight} min-w-[44px] px-2.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-cyan-500 flex items-center justify-center`}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onTuneFreq(tunedFreqHz + stepHz * 10, true)}
            className={`${btnHeight} px-2.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-700 dark:text-slate-200 hover:border-cyan-500 whitespace-nowrap`}
          >
            +{((stepHz * 10) / 1000).toFixed(0)}k
          </button>
        </div>

        <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
          Centro SDR: {formatFreqMHz(centerFreqHz, 4)} MHz · Offset VFO: {(activeVfo.offsetHz / 1000).toFixed(1)} kHz
        </span>
      </div>

      {/* Demodulation & Digital Protocol Modes */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {MODES.map((m) => {
          const active = activeVfo.demodMode === m;
          return (
            <button
              key={m}
              type="button"
              onClick={() => onModeChange(m, DEFAULT_BANDWIDTH_BY_MODE[m])}
              className={`min-h-[38px] px-3 rounded-lg font-mono text-xs font-semibold whitespace-nowrap shrink-0 transition-colors border ${
                active
                  ? 'bg-cyan-600 border-cyan-500 text-white'
                  : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-cyan-500/60'
              }`}
            >
              {m}
            </button>
          );
        })}
      </div>
    </div>
  );
};
