import React, { useState } from 'react';
import { Bookmark, Download, Plus, Radio, Trash2 } from 'lucide-react';
import { formatFreqMHz } from '../dsp/realTimeDsp';
import { DemodMode, FrequencyBookmark } from '../types/sdr';

interface FrequencyManagerPanelProps {
  currentFreqHz: number;
  currentMode: DemodMode;
  currentBandwidthHz: number;
  bookmarks: FrequencyBookmark[];
  onAddBookmark: (bm: Omit<FrequencyBookmark, 'id' | 'createdAt'>) => void;
  onDeleteBookmark: (id: string) => void;
  onTuneBookmark: (bm: FrequencyBookmark) => void;
}

const MODES: DemodMode[] = ['NFM', 'WFM', 'AM', 'USB', 'LSB', 'DMR', 'P25', 'TETRA', 'POCSAG'];

export const FrequencyManagerPanel: React.FC<FrequencyManagerPanelProps> = ({
  currentFreqHz,
  currentMode,
  currentBandwidthHz,
  bookmarks,
  onAddBookmark,
  onDeleteBookmark,
  onTuneBookmark,
}) => {
  const [freqMhzInput, setFreqMhzInput] = useState(formatFreqMHz(currentFreqHz, 4));
  const [stationIdInput, setStationIdInput] = useState('');
  const [labelInput, setLabelInput] = useState('');
  const [modeInput, setModeInput] = useState<DemodMode>(currentMode);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedMhz = parseFloat(freqMhzInput.replace(',', '.').trim());
    if (Number.isNaN(parsedMhz) || parsedMhz < 0.5 || parsedMhz > 2200) return;

    const freqHz = Math.round(parsedMhz * 1_000_000);
    onAddBookmark({
      frequencyHz: freqHz,
      stationId: stationIdInput.trim() || `CH-${parsedMhz.toFixed(3)}`,
      label: labelInput.trim() || `Frecuencia ${parsedMhz.toFixed(4)} MHz`,
      mode: modeInput,
      bandwidthHz: currentBandwidthHz,
    });
    setStationIdInput('');
    setLabelInput('');
  };

  const syncWithCurrentVfo = () => {
    setFreqMhzInput(formatFreqMHz(currentFreqHz, 4));
    setModeInput(currentMode);
  };

  const exportBookmarks = () => {
    if (bookmarks.length === 0) return;
    const blob = new Blob([JSON.stringify(bookmarks, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gestor-frecuencias-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-4">
      <form
        onSubmit={handleCreate}
        className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B101B]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Gestor de Frecuencias (Frequency Manager)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Guarda frecuencias, identificadores y modos para sintonización directa y marcadores en espectro
            </p>
          </div>
          <button
            type="button"
            onClick={syncWithCurrentVfo}
            className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500"
          >
            Usar VFO actual
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
          <div>
            <label
              htmlFor="bm-freq"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              Frecuencia (MHz)
            </label>
            <input
              id="bm-freq"
              type="text"
              inputMode="decimal"
              value={freqMhzInput}
              onChange={(e) => setFreqMhzInput(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div>
            <label
              htmlFor="bm-id"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              ID / Indicativo / TG
            </label>
            <input
              id="bm-id"
              type="text"
              value={stationIdInput}
              onChange={(e) => setStationIdInput(e.target.value)}
              placeholder="Ej. RPT-145"
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div>
            <label
              htmlFor="bm-label"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              Nombre / Descripción
            </label>
            <input
              id="bm-label"
              type="text"
              value={labelInput}
              onChange={(e) => setLabelInput(e.target.value)}
              placeholder="Ej. Repetidor Local"
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div>
            <label
              htmlFor="bm-mode"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              Modo
            </label>
            <select
              id="bm-mode"
              value={modeInput}
              onChange={(e) => setModeInput(e.target.value as DemodMode)}
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500"
            >
              {MODES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="submit"
          className="min-h-[44px] px-4 rounded-lg bg-cyan-600 text-white text-sm font-semibold hover:bg-cyan-500 flex items-center gap-2"
        >
          <Plus className="w-4 h-4" />
          <span>Añadir al Gestor</span>
        </button>
      </form>

      {/* Saved Bookmarks List */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B101B] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Bookmark className="w-4 h-4 text-amber-500" />
            <span>Memorias Guardadas ({bookmarks.length})</span>
          </div>
          <button
            type="button"
            onClick={exportBookmarks}
            disabled={bookmarks.length === 0}
            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar JSON</span>
          </button>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {bookmarks.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No hay frecuencias guardadas. Añade tus frecuencias reales desde el formulario superior o desde el sintonizador VFO.
            </div>
          ) : (
            bookmarks.map((bm) => (
              <div
                key={bm.id}
                className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-900/40"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs font-mono text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-cyan-600 dark:text-cyan-400">
                      {formatFreqMHz(bm.frequencyHz, 4)} MHz
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-900 dark:text-slate-200 font-medium">
                      {bm.stationId}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{bm.mode}</span>
                  </div>
                  <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                    {bm.label}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onTuneBookmark(bm)}
                    className="min-h-[38px] px-3 rounded-lg bg-cyan-600 text-white text-xs font-semibold hover:bg-cyan-500 flex items-center gap-1.5"
                  >
                    <Radio className="w-3.5 h-3.5" />
                    <span>Sintonizar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteBookmark(bm.id)}
                    aria-label="Eliminar frecuencia"
                    className="min-h-[38px] min-w-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-rose-500 flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
