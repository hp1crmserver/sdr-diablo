import React, { useEffect, useRef, useState } from 'react';
import { Usb } from 'lucide-react';
import { formatFreqMHz } from '../dsp/realTimeDsp';
import {
  FrequencyBookmark,
  SdrDeviceConfig,
  ThemeMode,
  TunedSignalTelemetry,
  VfoChannel,
  WaterfallPalette,
} from '../types/sdr';

interface SpectrumAnalyzerProps {
  device: SdrDeviceConfig | null;
  activeVfo: VfoChannel;
  fftBinsRef: React.MutableRefObject<Float32Array>;
  fftSize: 1024 | 2048 | 4096;
  isStreaming: boolean;
  telemetry: TunedSignalTelemetry;
  bookmarks: FrequencyBookmark[];
  palette: WaterfallPalette;
  theme: ThemeMode;
  spectrumRatio: 40 | 50 | 60;
  showPeakHold: boolean;
  showGrid: boolean;
  showBookmarksOnSpectrum: boolean;
  onTuneVfoFreq: (newFreqHz: number) => void;
  onSelectBookmark: (bm: FrequencyBookmark) => void;
  onSquelchChange: (squelchDb: number) => void;
  onConnectWebUsb: () => void;
}

function paletteRgb(norm: number, palette: WaterfallPalette): [number, number, number] {
  const t = Math.max(0, Math.min(1, norm));
  if (palette === 'phosphor') {
    if (t < 0.35) return [4, Math.round(t * 90), Math.round(t * 45)];
    if (t < 0.75) return [12, Math.round(60 + t * 180), Math.round(35 + t * 90)];
    return [Math.round(140 + (t - 0.75) * 450), 255, Math.round(140 + (t - 0.75) * 350)];
  }
  if (palette === 'magma') {
    if (t < 0.3) return [Math.round(t * 140), 6, Math.round(30 + t * 220)];
    if (t < 0.65) return [Math.round(45 + (t - 0.3) * 480), Math.round((t - 0.3) * 180), Math.round(95 + (t - 0.3) * 90)];
    return [252, Math.round(65 + (t - 0.65) * 530), Math.round(125 + (t - 0.65) * 340)];
  }
  if (palette === 'viridis') {
    if (t < 0.33) return [Math.round(25 + t * 40), Math.round(14 + t * 180), Math.round(65 + t * 210)];
    if (t < 0.68) return [Math.round(38 + (t - 0.33) * 140), Math.round(75 + (t - 0.33) * 320), Math.round(135 - (t - 0.33) * 80)];
    return [Math.round(90 + (t - 0.68) * 510), Math.round(190 + (t - 0.68) * 190), Math.round(105 - (t - 0.68) * 190)];
  }
  if (t < 0.28) return [8, Math.round(14 + t * 120), Math.round(28 + t * 240)];
  if (t < 0.62) return [6, Math.round(50 + (t - 0.28) * 440), Math.round(95 + (t - 0.28) * 380)];
  if (t < 0.84) return [Math.round(15 + (t - 0.62) * 1050), Math.round(205 - (t - 0.62) * 80), Math.round(220 - (t - 0.62) * 800)];
  return [255, Math.round(188 - (t - 0.84) * 700), Math.round(42 + (t - 0.84) * 600)];
}

export const SpectrumAnalyzer: React.FC<SpectrumAnalyzerProps> = ({
  device,
  activeVfo,
  fftBinsRef,
  fftSize,
  isStreaming,
  telemetry,
  bookmarks,
  palette,
  theme,
  spectrumRatio,
  showPeakHold,
  showGrid,
  showBookmarksOnSpectrum,
  onTuneVfoFreq,
  onSelectBookmark,
  onSquelchChange,
  onConnectWebUsb,
}) => {
  const spectrumCanvasRef = useRef<HTMLCanvasElement>(null);
  const waterfallCanvasRef = useRef<HTMLCanvasElement>(null);
  const peakHoldRef = useRef<Float32Array>(new Float32Array(fftSize).fill(-115));
  const rowImageRef = useRef<ImageData | null>(null);
  const isDraggingRef = useRef(false);

  const [hoverInfo, setHoverInfo] = useState<{
    freqHz: number;
    db: number;
  } | null>(null);

  const centerFreqHz = device?.centerFreqHz ?? 100_000_000;
  const sampleRateHz = device?.sampleRateHz ?? 2_048_000;

  useEffect(() => {
    peakHoldRef.current = new Float32Array(fftSize).fill(-115);
  }, [centerFreqHz, sampleRateHz, fftSize]);

  useEffect(() => {
    let animId = 0;
    let lastDraw = 0;

    const renderFrame = (timestamp: number) => {
      animId = requestAnimationFrame(renderFrame);
      if (timestamp - lastDraw < 33) return;
      lastDraw = timestamp;

      const specCanvas = spectrumCanvasRef.current;
      const wfCanvas = waterfallCanvasRef.current;
      if (!specCanvas || !wfCanvas) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const specRect = specCanvas.getBoundingClientRect();
      const wfRect = wfCanvas.getBoundingClientRect();
      if (specRect.width === 0 || specRect.height === 0 || wfRect.width === 0 || wfRect.height === 0) {
        return;
      }

      if (
        specCanvas.width !== Math.floor(specRect.width * dpr) ||
        specCanvas.height !== Math.floor(specRect.height * dpr)
      ) {
        specCanvas.width = Math.floor(specRect.width * dpr);
        specCanvas.height = Math.floor(specRect.height * dpr);
      }

      if (
        wfCanvas.width !== Math.floor(wfRect.width) ||
        wfCanvas.height !== Math.floor(wfRect.height)
      ) {
        wfCanvas.width = Math.floor(wfRect.width);
        wfCanvas.height = Math.floor(wfRect.height);
        const wCtx = wfCanvas.getContext('2d');
        if (wCtx) {
          wCtx.fillStyle = theme === 'light' ? '#0F172A' : '#05080F';
          wCtx.fillRect(0, 0, wfCanvas.width, wfCanvas.height);
          rowImageRef.current = wCtx.createImageData(wfCanvas.width, 1);
        }
      }

      const bins = fftBinsRef.current;
      const binLen = bins.length;
      if (peakHoldRef.current.length !== binLen) {
        peakHoldRef.current = new Float32Array(binLen).fill(-115);
      }

      const peaks = peakHoldRef.current;
      if (isStreaming) {
        for (let i = 0; i < binLen; i++) {
          if (bins[i] > peaks[i]) peaks[i] = bins[i];
          else peaks[i] = Math.max(bins[i], peaks[i] - 0.15);
        }
      }

      const ctx = specCanvas.getContext('2d');
      if (ctx) {
        const isLight = theme === 'light';
        const isContrast = theme === 'contrast';

        ctx.save();
        ctx.scale(dpr, dpr);
        const cssW = specCanvas.width / dpr;
        const cssH = specCanvas.height / dpr;

        ctx.fillStyle = isLight ? '#F8FAFC' : isContrast ? '#000000' : '#080C14';
        ctx.fillRect(0, 0, cssW, cssH);

        const minDb = -110;
        const maxDb = 0;
        const dbToY = (db: number) =>
          Math.max(4, Math.min(cssH - 18, ((maxDb - db) / (maxDb - minDb)) * (cssH - 22) + 4));

        if (showGrid) {
          ctx.strokeStyle = isLight
            ? 'rgba(15, 23, 42, 0.08)'
            : isContrast
              ? 'rgba(255, 255, 255, 0.16)'
              : 'rgba(148, 163, 184, 0.11)';
          ctx.lineWidth = 1;
          ctx.font = '10px "JetBrains Mono", monospace';
          ctx.fillStyle = '#64748B';

          for (let db = -20; db >= -100; db -= 20) {
            const y = Math.round(dbToY(db)) + 0.5;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(cssW, y);
            ctx.stroke();
            ctx.fillText(`${db}`, 6, y - 3);
          }

          const startFreq = centerFreqHz - sampleRateHz / 2;
          const divisions = cssW < 500 ? 4 : 8;
          for (let d = 1; d < divisions; d++) {
            const x = Math.round((cssW * d) / divisions) + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, cssH - 16);
            ctx.stroke();
            const tickFreq = startFreq + (sampleRateHz * d) / divisions;
            const label = formatFreqMHz(tickFreq, 3);
            const txtW = ctx.measureText(label).width;
            ctx.fillText(label, x - txtW / 2, cssH - 4);
          }
        }

        // Render all VFO passband windows (SDR++ Multi-VFO style)
        const startFreq = centerFreqHz - sampleRateHz / 2;
        const freqToX = (f: number) => ((f - startFreq) / sampleRateHz) * cssW;
        const vfos = device?.vfos || [activeVfo];

        for (const vfo of vfos) {
          const vfoFreq = centerFreqHz + vfo.offsetHz;
          const vfoX = freqToX(vfoFreq);
          const bwPx = Math.max(4, (vfo.bandwidthHz / sampleRateHz) * cssW);
          const isCurrent = vfo.id === activeVfo.id;
          if (vfoX >= -bwPx && vfoX <= cssW + bwPx) {
            ctx.fillStyle = isCurrent
              ? 'rgba(6, 182, 212, 0.20)'
              : 'rgba(148, 163, 184, 0.12)';
            ctx.fillRect(vfoX - bwPx / 2, 0, bwPx, cssH - 16);

            ctx.strokeStyle = isCurrent ? '#06B6D4' : '#94A3B8';
            ctx.lineWidth = isCurrent ? 1.6 : 1;
            ctx.beginPath();
            ctx.moveTo(vfoX, 0);
            ctx.lineTo(vfoX, cssH - 16);
            ctx.stroke();
          }
        }

        // Squelch threshold line
        const sqlY = dbToY(activeVfo.squelchDb);
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = telemetry.squelchOpen
          ? 'rgba(16, 185, 129, 0.75)'
          : 'rgba(245, 158, 11, 0.65)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, sqlY);
        ctx.lineTo(cssW, sqlY);
        ctx.stroke();
        ctx.restore();

        // User-saved Frequency Manager bookmarks plotted over spectrum
        if (showBookmarksOnSpectrum && bookmarks.length > 0) {
          ctx.font = '600 10px "JetBrains Mono", monospace';
          for (const bm of bookmarks) {
            const bx = freqToX(bm.frequencyHz);
            if (bx > 20 && bx < cssW - 20) {
              ctx.fillStyle = '#F59E0B';
              const tag = `${bm.stationId}`;
              const tw = ctx.measureText(tag).width;
              ctx.fillText(tag, bx - tw / 2, 14);
            }
          }
        }

        if (isStreaming && binLen > 0) {
          if (showPeakHold) {
            ctx.strokeStyle = isLight
              ? 'rgba(245, 158, 11, 0.55)'
              : 'rgba(245, 158, 11, 0.45)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let i = 0; i < binLen; i++) {
              const x = (i / (binLen - 1)) * cssW;
              const y = dbToY(peaks[i]);
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          }

          ctx.beginPath();
          for (let i = 0; i < binLen; i++) {
            const x = (i / (binLen - 1)) * cssW;
            const y = dbToY(bins[i]);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = isLight ? '#0284C7' : isContrast ? '#38BDF8' : '#22D3EE';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.lineTo(cssW, cssH - 16);
          ctx.lineTo(0, cssH - 16);
          ctx.closePath();
          const grad = ctx.createLinearGradient(0, 0, 0, cssH - 16);
          grad.addColorStop(0, isLight ? 'rgba(2, 132, 199, 0.25)' : 'rgba(6, 182, 212, 0.34)');
          grad.addColorStop(1, 'rgba(6, 182, 212, 0.02)');
          ctx.fillStyle = grad;
          ctx.fill();
        }

        ctx.restore();
      }

      // Waterfall scroll update only when real I/Q stream is active
      const wCtx = wfCanvas.getContext('2d');
      if (wCtx && rowImageRef.current && isStreaming && binLen > 0) {
        const w = wfCanvas.width;
        const h = wfCanvas.height;
        if (w > 0 && h > 1) {
          wCtx.drawImage(wfCanvas, 0, 0, w, h - 1, 0, 1, w, h - 1);
          if (rowImageRef.current.width !== w) {
            rowImageRef.current = wCtx.createImageData(w, 1);
          }
          const buf = rowImageRef.current.data;
          const minDb = -105;
          const maxDb = -10;
          for (let x = 0; x < w; x++) {
            const binIdx = Math.min(binLen - 1, Math.floor((x / w) * binLen));
            const norm = (bins[binIdx] - minDb) / (maxDb - minDb);
            const [r, g, b] = paletteRgb(norm, palette);
            const p = x * 4;
            buf[p] = r;
            buf[p + 1] = g;
            buf[p + 2] = b;
            buf[p + 3] = 255;
          }
          wCtx.putImageData(rowImageRef.current, 0, 0);

          const startFreq = centerFreqHz - sampleRateHz / 2;
          const vfoX = Math.round(((centerFreqHz + activeVfo.offsetHz - startFreq) / sampleRateHz) * w);
          if (vfoX >= 0 && vfoX < w) {
            wCtx.fillStyle = 'rgba(255,255,255,0.85)';
            wCtx.fillRect(vfoX, 0, 1, 6);
          }
        }
      }
    };

    animId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(animId);
  }, [
    device,
    activeVfo,
    fftBinsRef,
    centerFreqHz,
    sampleRateHz,
    isStreaming,
    palette,
    theme,
    showPeakHold,
    showGrid,
    showBookmarksOnSpectrum,
    bookmarks,
    telemetry.squelchOpen,
  ]);

  const freqFromClientX = (clientX: number, target: HTMLElement) => {
    const rect = target.getBoundingClientRect();
    const xPct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const startFreq = centerFreqHz - sampleRateHz / 2;
    const snapped = Math.round((startFreq + xPct * sampleRateHz) / 1000) * 1000;
    return { freqHz: snapped, xPct };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!device) return;
    isDraggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    const { freqHz } = freqFromClientX(e.clientX, e.currentTarget);
    onTuneVfoFreq(freqHz);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const { freqHz, xPct } = freqFromClientX(e.clientX, e.currentTarget);
    const bins = fftBinsRef.current;
    const binIdx = Math.min(bins.length - 1, Math.max(0, Math.floor(xPct * bins.length)));
    const db = isStreaming ? Number((bins[binIdx] ?? -110).toFixed(1)) : -110;
    setHoverInfo({ freqHz, db });
    if (isDraggingRef.current && device) {
      onTuneVfoFreq(freqHz);
    }
  };

  const spanStart = centerFreqHz - sampleRateHz / 2;
  const spanEnd = centerFreqHz + sampleRateHz / 2;
  const visibleBookmarks = bookmarks.filter(
    (b) => b.frequencyHz >= spanStart && b.frequencyHz <= spanEnd,
  );

  return (
    <div className="flex flex-col w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B101B] overflow-hidden">
      {/* Spectrum Telemetry Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800 text-xs">
        <div className="flex items-center gap-3 font-mono text-slate-600 dark:text-slate-300">
          <span>SPAN {(sampleRateHz / 1_000_000).toFixed(2)} MHz</span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <span>FFT {fftSize}</span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <span>RSSI {isStreaming ? `${telemetry.rssiDb.toFixed(1)} dBFS` : '—'}</span>
        </div>

        <div className="flex items-center gap-3">
          {telemetry.overloadWarning && isStreaming && (
            <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
              Saturación ADC: reduce ganancia
            </span>
          )}
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <span className="whitespace-nowrap">SQL {activeVfo.squelchDb} dB</span>
            <input
              type="range"
              min={-110}
              max={-10}
              step={1}
              value={activeVfo.squelchDb}
              onChange={(e) => onSquelchChange(Number(e.target.value))}
              aria-label="Nivel de Squelch"
              className="sdr-slider w-20 sm:w-24 bg-slate-200 dark:bg-slate-800"
            />
          </label>
        </div>
      </div>

      {/* Dual Canvas Viewport */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={() => {
          isDraggingRef.current = false;
        }}
        onPointerLeave={() => {
          isDraggingRef.current = false;
          setHoverInfo(null);
        }}
        className="relative flex flex-col w-full h-[300px] sm:h-[360px] lg:h-[420px] cursor-crosshair select-none touch-none"
      >
        <canvas
          ref={spectrumCanvasRef}
          style={{ height: `${spectrumRatio}%` }}
          className="w-full block border-b border-slate-200 dark:border-slate-800"
        />
        <canvas
          ref={waterfallCanvasRef}
          style={{ height: `${100 - spectrumRatio}%` }}
          className="w-full block"
        />

        {/* Real Empty / Disconnected Hardware State */}
        {!isStreaming && (
          <div className="absolute inset-0 flex flex-col items-center justify-center px-4 text-center bg-slate-950/60 backdrop-blur-[2px]">
            <p className="text-sm font-semibold text-white">
              {device
                ? `${device.name} conectado · Flujo I/Q detenido`
                : 'Ningún receptor RTL-SDR conectado'}
            </p>
            <p className="text-xs text-slate-300 max-w-md mt-1">
              {device
                ? 'Pulsa «Iniciar RX» para comenzar la captura I/Q en tiempo real desde el hardware.'
                : 'Conecta un dongle RTL-SDR compatible (R820T/R820T2/R828D V4/E4000/FC0012/FC0013/FC2580) por WebUSB o mediante un servidor rtl_tcp / SDR++.'}
            </p>
            {!device && (
              <button
                type="button"
                onClick={onConnectWebUsb}
                className="mt-3 min-h-[42px] px-4 rounded-lg bg-cyan-600 text-white text-xs font-semibold hover:bg-cyan-500 flex items-center gap-2"
              >
                <Usb className="w-4 h-4" />
                <span>Conectar RTL-SDR USB</span>
              </button>
            )}
          </div>
        )}

        {hoverInfo && isStreaming && (
          <div className="pointer-events-none absolute top-2 right-2 px-2.5 py-1 rounded-md bg-slate-900/90 text-slate-100 border border-slate-700 font-mono text-[11px]">
            {formatFreqMHz(hoverInfo.freqHz, 4)} MHz · {hoverInfo.db} dBFS
          </div>
        )}
      </div>

      {/* User Bookmarks inside Current Span */}
      {visibleBookmarks.length > 0 && (
        <div className="flex items-center gap-2 px-3 py-2 border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            Memorias en rango:
          </span>
          {visibleBookmarks.map((bm) => (
            <button
              key={bm.id}
              type="button"
              onClick={() => onSelectBookmark(bm)}
              className="min-h-[34px] px-2.5 py-1 rounded-md text-xs font-mono whitespace-nowrap shrink-0 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-cyan-500"
            >
              {formatFreqMHz(bm.frequencyHz, 4)} · {bm.stationId}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
