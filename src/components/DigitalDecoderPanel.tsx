import React, { useState } from 'react';
import { Download, Pause, Play, Trash2 } from 'lucide-react';
import { formatFreqMHz } from '../dsp/realTimeDsp';
import { DecodedFrame, DigitalProtocol } from '../types/sdr';

interface DigitalDecoderPanelProps {
  frames: DecodedFrame[];
  activeProtocolFilter: 'ALL' | DigitalProtocol;
  isPaused: boolean;
  currentMode: string;
  onFilterChange: (filter: 'ALL' | DigitalProtocol) => void;
  onTogglePause: () => void;
  onClear: () => void;
}

const PROTOCOL_FILTERS: Array<{ id: 'ALL' | DigitalProtocol; label: string }> = [
  { id: 'ALL', label: 'Todos' },
  { id: 'DMR', label: 'DMR' },
  { id: 'P25', label: 'P25' },
  { id: 'TETRA', label: 'TETRA' },
  { id: 'POCSAG', label: 'POCSAG' },
];

export const DigitalDecoderPanel: React.FC<DigitalDecoderPanelProps> = ({
  frames,
  activeProtocolFilter,
  isPaused,
  currentMode,
  onFilterChange,
  onTogglePause,
  onClear,
}) => {
  const [showBits, setShowBits] = useState(false);

  const visibleFrames =
    activeProtocolFilter === 'ALL'
      ? frames
      : frames.filter((f) => f.protocol === activeProtocolFilter);

  const exportCsv = () => {
    if (visibleFrames.length === 0) return;
    const header = 'Timestamp,Protocolo,Frecuencia_MHz,RSSI_dBFS,SyncWord,Detalle,Bits\n';
    const rows = visibleFrames
      .map((f) =>
        [
          new Date(f.timestamp).toISOString(),
          f.protocol,
          formatFreqMHz(f.freqHz, 4),
          f.rssiDb,
          f.syncWordHex,
          `"${f.detailText.replace(/"/g, '""')}"`,
          f.rawBitsPreview,
        ].join(','),
      )
      .join('\n');

    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `decodificador-iq-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B101B] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Decodificador Digital en Banda Base (DMR · P25 · TETRA · POCSAG)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Correlación real sobre muestras I/Q recibidas del hardware · Modo VFO: {currentMode}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBits((v) => !v)}
            className={`min-h-[38px] px-3 rounded-lg text-xs font-mono border transition-colors whitespace-nowrap ${
              showBits
                ? 'bg-cyan-500/15 border-cyan-500 text-cyan-700 dark:text-cyan-300'
                : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            BITS
          </button>
          <button
            type="button"
            onClick={onTogglePause}
            aria-label={isPaused ? 'Reanudar decodificador' : 'Pausar decodificador'}
            className="min-h-[38px] min-w-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-cyan-500 flex items-center justify-center gap-1.5 text-xs font-medium"
          >
            {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{isPaused ? 'Reanudar' : 'Pausar'}</span>
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={visibleFrames.length === 0}
            aria-label="Exportar tramas a CSV"
            className="min-h-[38px] min-w-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-cyan-500 disabled:opacity-40 flex items-center justify-center"
          >
            <Download className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClear}
            disabled={frames.length === 0}
            aria-label="Limpiar registro"
            className="min-h-[38px] min-w-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-rose-500 disabled:opacity-40 flex items-center justify-center"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-1 p-2 bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        {PROTOCOL_FILTERS.map((tab) => {
          const active = activeProtocolFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onFilterChange(tab.id)}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[340px] overflow-y-auto">
        {visibleFrames.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Esperando palabras de sincronización reales en el flujo I/Q. Conecta tu RTL-SDR y sintoniza una portadora DMR, P25, TETRA o POCSAG con squelch abierto.
          </div>
        ) : (
          visibleFrames.map((frame) => {
            const timeStr = new Date(frame.timestamp).toLocaleTimeString('es-ES', {
              hour12: false,
            });
            return (
              <div key={frame.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-cyan-600 dark:text-cyan-400">
                    {frame.protocol}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{timeStr}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatFreqMHz(frame.freqHz, 4)} MHz</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-800 dark:text-slate-200">
                    SYNC {frame.syncWordHex}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{frame.rssiDb} dBFS</span>
                </div>
                <p className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                  {frame.detailText}
                </p>
                {showBits && (
                  <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 break-all">
                    {frame.rawBitsPreview}
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
