import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Bookmark, Sliders, Terminal } from 'lucide-react';
import { sdrAudioEngine } from './audio/sdrAudioEngine';
import { DigitalDecoderPanel } from './components/DigitalDecoderPanel';
import { FrequencyManagerPanel } from './components/FrequencyManagerPanel';
import { QuickControlSidebar } from './components/QuickControlSidebar';
import { RtlSdrSettingsPanel } from './components/RtlSdrSettingsPanel';
import { SpectrumAnalyzer } from './components/SpectrumAnalyzer';
import { VfoTunerBar } from './components/VfoTunerBar';
import {
  connectRtlSdrViaWebUsb,
  Rtl2832uController,
} from './drivers/rtl2832uDriver';
import { WsRtlTcpClient } from './drivers/wsRtlTcpClient';
import {
  computeFftFromIq,
  formatFreqMHz,
  VfoDspProcessor,
} from './dsp/realTimeDsp';
import {
  AudioOutputDevice,
  DecodedFrame,
  DemodMode,
  DigitalProtocol,
  FrequencyBookmark,
  RtlTunerType,
  SdrDeviceConfig,
  TunedSignalTelemetry,
  UiCustomization,
  VfoChannel,
} from './types/sdr';

type AppTab = 'espectro' | 'decodificador' | 'frecuencias' | 'ajustes';

const DEFAULT_VFO: VfoChannel = {
  id: 'vfo-1',
  name: 'VFO 1',
  offsetHz: 0,
  bandwidthHz: 12500,
  demodMode: 'NFM',
  squelchDb: -80,
  muted: false,
  active: true,
};

const DEFAULT_UI: UiCustomization = {
  theme: 'dark',
  waterfallPalette: 'cyan-amber',
  handMode: 'right',
  density: 'comfortable',
  spectrumRatio: 50,
  fftSize: 2048,
  showPeakHold: true,
  showGrid: true,
  showBookmarksOnSpectrum: true,
  muteDigitalRawAudio: false,
  visiblePanels: {
    decoder: true,
    vfoManager: true,
  },
};

const STORAGE_KEYS = {
  bookmarks: 'espectrosdr_bookmarks_v2',
  ui: 'espectrosdr_ui_v2',
};

function loadUiConfig(): UiCustomization {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ui);
    if (!raw) return DEFAULT_UI;
    const parsed = JSON.parse(raw) as Partial<UiCustomization> | null;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_UI;
    return {
      ...DEFAULT_UI,
      ...parsed,
      visiblePanels: {
        ...DEFAULT_UI.visiblePanels,
        ...(parsed.visiblePanels && typeof parsed.visiblePanels === 'object'
          ? parsed.visiblePanels
          : {}),
      },
    };
  } catch {
    return DEFAULT_UI;
  }
}

function loadBookmarks(): FrequencyBookmark[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.bookmarks);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('espectro');
  const [devices, setDevices] = useState<SdrDeviceConfig[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string>('');

  const [ui, setUi] = useState<UiCustomization>(loadUiConfig);
  const [bookmarks, setBookmarks] = useState<FrequencyBookmark[]>(loadBookmarks);

  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [isAudioStarted, setIsAudioStarted] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [audioVolume, setAudioVolume] = useState<number>(0.7);
  const [audioOutputs, setAudioOutputs] = useState<AudioOutputDevice[]>([
    { deviceId: 'default', label: 'Altavoz predeterminado del dispositivo', kind: 'audiooutput' },
  ]);
  const [selectedAudioOutputId, setSelectedAudioOutputId] = useState<string>('default');
  const [audioStatusMsg, setAudioStatusMsg] = useState<string | null>(null);
  const [driverStatusMsg, setDriverStatusMsg] = useState<string | null>(null);

  const [decodedFrames, setDecodedFrames] = useState<DecodedFrame[]>([]);
  const [protocolFilter, setProtocolFilter] = useState<'ALL' | DigitalProtocol>('ALL');
  const [decoderPaused, setDecoderPaused] = useState<boolean>(false);

  const [telemetry, setTelemetry] = useState<TunedSignalTelemetry>({
    rssiDb: -115,
    noiseFloorDb: -115,
    snrDb: 0,
    squelchOpen: false,
    overloadWarning: false,
  });

  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Live hardware controller refs keyed by device id
  const usbControllersRef = useRef<Map<string, Rtl2832uController>>(new Map());
  const wsClientsRef = useRef<Map<string, WsRtlTcpClient>>(new Map());
  const fftBinsRef = useRef<Float32Array>(new Float32Array(ui.fftSize).fill(-115));
  const vfoDspRef = useRef<VfoDspProcessor>(new VfoDspProcessor());
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 3200);
  }, []);

  const activeDevice = useMemo(
    () => devices.find((d) => d.id === activeDeviceId) || devices[0] || null,
    [devices, activeDeviceId],
  );

  const activeVfo = useMemo(() => {
    if (!activeDevice) return DEFAULT_VFO;
    return (
      activeDevice.vfos.find((v) => v.id === activeDevice.activeVfoId) ||
      activeDevice.vfos[0] ||
      DEFAULT_VFO
    );
  }, [activeDevice]);

  // Persist user UI customization and Frequency Manager bookmarks
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.ui, JSON.stringify(ui));
    } catch {
      // Ignore
    }
  }, [ui]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.bookmarks, JSON.stringify(bookmarks));
    } catch {
      // Ignore
    }
  }, [bookmarks]);

  useEffect(() => {
    const root = document.documentElement;
    if (ui.theme === 'light') {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }
  }, [ui.theme]);

  const refreshAudioOutputs = useCallback(async () => {
    const list = await sdrAudioEngine.enumerateAudioOutputs();
    setAudioOutputs(list);
  }, []);

  useEffect(() => {
    refreshAudioOutputs();
  }, [refreshAudioOutputs]);

  const lastFftTimeRef = useRef<number>(0);
  const lastTelTimeRef = useRef<number>(0);

  // Process incoming real 8-bit interleaved I/Q bytes from WebUSB or rtl_tcp
  const handleIncomingIqBytes = useCallback(
    (bytes: Uint8Array, sourceDevice: SdrDeviceConfig) => {
      const now = performance.now();
      if (now - lastFftTimeRef.current >= 32) {
        lastFftTimeRef.current = now;
        fftBinsRef.current = computeFftFromIq(bytes, ui.fftSize);
      }

      const vfo =
        sourceDevice.vfos.find((v) => v.id === sourceDevice.activeVfoId) ||
        sourceDevice.vfos[0] ||
        DEFAULT_VFO;

      const { pcm, telemetry: nextTel } = vfoDspRef.current.process(
        bytes,
        sourceDevice.sampleRateHz,
        vfo,
        sourceDevice.centerFreqHz,
        sdrAudioEngine.getSampleRate(),
        sdrAudioEngine.getBufferDriftError(),
        decoderPaused
          ? undefined
          : (frame) => {
              setDecodedFrames((prev) => [frame, ...prev].slice(0, 100));
            },
      );

      if (now - lastTelTimeRef.current >= 80) {
        lastTelTimeRef.current = now;
        setTelemetry(nextTel);
      }

      const isDigital =
        vfo.demodMode === 'DMR' ||
        vfo.demodMode === 'P25' ||
        vfo.demodMode === 'TETRA' ||
        vfo.demodMode === 'POCSAG';

      if (isAudioStarted && (!isDigital || !ui.muteDigitalRawAudio)) {
        sdrAudioEngine.pushPcmSamples(pcm);
      }
    },
    [ui.fftSize, ui.muteDigitalRawAudio, decoderPaused, isAudioStarted],
  );

  // Keep latest device ref for async bulk/ws callbacks
  const activeDeviceRef = useRef<SdrDeviceConfig | null>(activeDevice);
  activeDeviceRef.current = activeDevice;
  const handleIqRef = useRef(handleIncomingIqBytes);
  handleIqRef.current = handleIncomingIqBytes;

  const ensureAudioStarted = useCallback(async () => {
    if (!isAudioStarted) {
      await sdrAudioEngine.start();
      sdrAudioEngine.setVolume(audioVolume);
      sdrAudioEngine.setMuted(isMuted);
      setIsAudioStarted(true);
    }
  }, [isAudioStarted, audioVolume, isMuted]);

  const stopDeviceStream = useCallback((deviceId: string) => {
    const usbCtrl = usbControllersRef.current.get(deviceId);
    if (usbCtrl) usbCtrl.stopBulkStream();
    const wsClient = wsClientsRef.current.get(deviceId);
    if (wsClient) wsClient.disconnect();
    sdrAudioEngine.clearBuffer();
    setIsStreaming(false);
  }, []);

  const startDeviceStream = useCallback(
    async (dev: SdrDeviceConfig) => {
      await ensureAudioStarted();
      if (dev.driverType === 'webusb-rtl2832u') {
        const ctrl = usbControllersRef.current.get(dev.id);
        if (!ctrl) return;
        await ctrl.setSampleRate(dev.sampleRateHz);
        await ctrl.setDirectSampling(dev.directSampling);
        await ctrl.setCenterFrequency(dev.centerFreqHz, dev.ppmCorrection, dev.directSampling);
        await ctrl.setTunerGain(dev.gainMode, dev.gainDb);
        await ctrl.setRtlAgc(dev.rtlAgc);
        await ctrl.setBiasTee(dev.biasTee);

        setIsStreaming(true);
        ctrl.startBulkStream(
          (bytes) => {
            const current = activeDeviceRef.current;
            if (current && current.id === dev.id) {
              handleIqRef.current(bytes, current);
            }
          },
          (errMsg) => {
            setDriverStatusMsg(errMsg);
            setIsStreaming(false);
          },
        );
      } else if (dev.driverType === 'ws-rtl-tcp' && dev.wsEndpoint) {
        const client = wsClientsRef.current.get(dev.id) || new WsRtlTcpClient();
        wsClientsRef.current.set(dev.id, client);
        client.connect(dev.wsEndpoint, {
          onOpen: (info) => {
            setIsStreaming(true);
            client.setSampleRate(dev.sampleRateHz);
            client.setFrequency(dev.centerFreqHz);
            client.setGainMode(dev.gainMode === 'manual');
            client.setGain(dev.gainDb);
            client.setFreqCorrection(dev.ppmCorrection);
            client.setRtlAgc(dev.rtlAgc);
            client.setDirectSampling(dev.directSampling);
            client.setOffsetTuning(dev.offsetTuning);
            client.setBiasTee(dev.biasTee);
            if (info) showToast(info);
          },
          onIqBytes: (bytes) => {
            const current = activeDeviceRef.current;
            if (current && current.id === dev.id) {
              handleIqRef.current(bytes, current);
            }
          },
          onError: (msg) => {
            setDriverStatusMsg(msg);
            setIsStreaming(false);
          },
          onClose: () => {
            setIsStreaming(false);
          },
        });
      }
    },
    [ensureAudioStarted, showToast],
  );

  const handleToggleStream = async () => {
    if (!activeDevice) {
      setActiveTab('ajustes');
      return;
    }
    if (isStreaming) {
      stopDeviceStream(activeDevice.id);
    } else {
      await startDeviceStream(activeDevice);
    }
  };

  const handleConnectWebUsb = async (preferredTuner: RtlTunerType = 'AUTO') => {
    const res = await connectRtlSdrViaWebUsb(preferredTuner);
    if (res.error || !res.handle) {
      setDriverStatusMsg(res.error || 'No se pudo conectar el dispositivo RTL-SDR.');
      setActiveTab('ajustes');
      return;
    }

    const { handle } = res;
    const newId = `usb-${Date.now()}`;
    const newDevice: SdrDeviceConfig = {
      id: newId,
      name: handle.modelName,
      modelLabel: handle.modelName,
      driverType: 'webusb-rtl2832u',
      tunerType: preferredTuner,
      detectedTuner: handle.detectedTuner,
      serial: handle.serial,
      usbVendorId: handle.usbDevice.vendorId,
      usbProductId: handle.usbDevice.productId,
      connected: true,
      streaming: false,
      centerFreqHz: 100_000_000,
      sampleRateHz: 2_048_000,
      gainMode: 'manual',
      gainDb: 28.0,
      rtlAgc: false,
      ppmCorrection: 0,
      directSampling: 0,
      biasTee: false,
      offsetTuning: false,
      vfos: [{ ...DEFAULT_VFO, demodMode: 'WFM', bandwidthHz: 180000 }],
      activeVfoId: DEFAULT_VFO.id,
    };

    usbControllersRef.current.set(newId, handle.controller);
    setDevices((prev) => [...prev, newDevice]);
    setActiveDeviceId(newId);
    setDriverStatusMsg(`Conectado: ${handle.modelName} (Sintonizador ${handle.detectedTuner})`);
    showToast(`RTL-SDR conectado · ${handle.detectedTuner}`);
  };

  const handleConnectWsRtlTcp = (endpoint: string, preferredTuner: RtlTunerType) => {
    const cleanUrl = endpoint.trim();
    if (!cleanUrl.startsWith('ws://') && !cleanUrl.startsWith('wss://')) {
      setDriverStatusMsg('Introduce una URL WebSocket válida (ws:// o wss://).');
      return;
    }
    const newId = `rtltcp-${Date.now()}`;
    const newDevice: SdrDeviceConfig = {
      id: newId,
      name: `rtl_tcp (${cleanUrl.replace(/^wss?:\/\//, '')})`,
      modelLabel: 'Puente rtl_tcp / SDR++ Server',
      driverType: 'ws-rtl-tcp',
      tunerType: preferredTuner,
      detectedTuner: preferredTuner === 'AUTO' ? 'R820T2' : preferredTuner,
      serial: 'NETWORK-IQ',
      wsEndpoint: cleanUrl,
      connected: true,
      streaming: false,
      centerFreqHz: 145_500_000,
      sampleRateHz: 2_048_000,
      gainMode: 'manual',
      gainDb: 28.0,
      rtlAgc: false,
      ppmCorrection: 0,
      directSampling: 0,
      biasTee: false,
      offsetTuning: false,
      vfos: [{ ...DEFAULT_VFO }],
      activeVfoId: DEFAULT_VFO.id,
    };

    setDevices((prev) => [...prev, newDevice]);
    setActiveDeviceId(newId);
    setDriverStatusMsg(`Fuente de red añadida: ${cleanUrl}. Pulsa «Iniciar RX» para recibir I/Q.`);
    startDeviceStream(newDevice).catch(() => {});
  };

  // Update SDR hardware parameters and forward commands to active WebUSB / rtl_tcp driver
  const updateDevice = useCallback(
    (id: string, patch: Partial<SdrDeviceConfig>) => {
      setDevices((prev) =>
        prev.map((d) => {
          if (d.id !== id) return d;
          const updated = { ...d, ...patch };

          const usbCtrl = usbControllersRef.current.get(id);
          const wsClient = wsClientsRef.current.get(id);

          if (patch.sampleRateHz !== undefined) {
            usbCtrl?.setSampleRate(updated.sampleRateHz).catch(() => {});
            wsClient?.setSampleRate(updated.sampleRateHz);
          }
          if (patch.centerFreqHz !== undefined || patch.ppmCorrection !== undefined || patch.directSampling !== undefined) {
            if (patch.directSampling !== undefined) {
              usbCtrl?.setDirectSampling(updated.directSampling).catch(() => {});
              wsClient?.setDirectSampling(updated.directSampling);
            }
            usbCtrl
              ?.setCenterFrequency(updated.centerFreqHz, updated.ppmCorrection, updated.directSampling)
              .catch(() => {});
            if (patch.centerFreqHz !== undefined) wsClient?.setFrequency(updated.centerFreqHz);
            if (patch.ppmCorrection !== undefined) wsClient?.setFreqCorrection(updated.ppmCorrection);
          }
          if (patch.gainMode !== undefined || patch.gainDb !== undefined) {
            usbCtrl?.setTunerGain(updated.gainMode, updated.gainDb).catch(() => {});
            if (patch.gainMode !== undefined) wsClient?.setGainMode(updated.gainMode === 'manual');
            if (patch.gainDb !== undefined) wsClient?.setGain(updated.gainDb);
          }
          if (patch.rtlAgc !== undefined) {
            usbCtrl?.setRtlAgc(updated.rtlAgc).catch(() => {});
            wsClient?.setRtlAgc(updated.rtlAgc);
          }
          if (patch.biasTee !== undefined) {
            usbCtrl?.setBiasTee(updated.biasTee).catch(() => {});
            wsClient?.setBiasTee(updated.biasTee);
          }
          if (patch.offsetTuning !== undefined) {
            wsClient?.setOffsetTuning(updated.offsetTuning);
          }

          return updated;
        }),
      );
    },
    [],
  );

  const updateActiveVfo = useCallback(
    (patch: Partial<VfoChannel>) => {
      if (!activeDevice) return;
      const nextVfos = activeDevice.vfos.map((v) =>
        v.id === activeVfo.id ? { ...v, ...patch } : v,
      );
      updateDevice(activeDevice.id, { vfos: nextVfos });
    },
    [activeDevice, activeVfo.id, updateDevice],
  );

  const handleTuneVfoFreq = useCallback(
    (targetFreqHz: number, recenterCenter = false) => {
      if (!activeDevice) return;
      const clamped = Math.max(500_000, Math.min(2_200_000_000, Math.round(targetFreqHz)));
      const halfSpan = activeDevice.sampleRateHz / 2;
      const offset = clamped - activeDevice.centerFreqHz;

      if (recenterCenter || Math.abs(offset) > halfSpan * 0.9) {
        updateDevice(activeDevice.id, {
          centerFreqHz: clamped,
          vfos: activeDevice.vfos.map((v) =>
            v.id === activeVfo.id ? { ...v, offsetHz: 0 } : v,
          ),
        });
      } else {
        updateActiveVfo({ offsetHz: offset });
      }
    },
    [activeDevice, activeVfo.id, updateDevice, updateActiveVfo],
  );

  const handleAddVfo = () => {
    if (!activeDevice || activeDevice.vfos.length >= 4) return;
    const idx = activeDevice.vfos.length + 1;
    const newVfo: VfoChannel = {
      id: `vfo-${Date.now()}`,
      name: `VFO ${idx}`,
      offsetHz: Math.min(activeDevice.sampleRateHz * 0.25, 100_000 * (idx - 1)),
      bandwidthHz: 12500,
      demodMode: 'NFM',
      squelchDb: -80,
      muted: false,
      active: true,
    };
    updateDevice(activeDevice.id, {
      vfos: [...activeDevice.vfos, newVfo],
      activeVfoId: newVfo.id,
    });
  };

  const handleRemoveVfo = (vfoId: string) => {
    if (!activeDevice || activeDevice.vfos.length <= 1) return;
    const next = activeDevice.vfos.filter((v) => v.id !== vfoId);
    updateDevice(activeDevice.id, {
      vfos: next,
      activeVfoId: activeDevice.activeVfoId === vfoId ? next[0].id : activeDevice.activeVfoId,
    });
  };

  const handleRemoveDevice = async (id: string) => {
    stopDeviceStream(id);
    const usbCtrl = usbControllersRef.current.get(id);
    if (usbCtrl) {
      await usbCtrl.close();
      usbControllersRef.current.delete(id);
    }
    wsClientsRef.current.delete(id);
    setDevices((prev) => {
      const next = prev.filter((d) => d.id !== id);
      if (activeDeviceId === id) {
        setActiveDeviceId(next[0]?.id || '');
      }
      return next;
    });
  };

  const handleToggleMute = async () => {
    await ensureAudioStarted();
    const next = !isMuted;
    setIsMuted(next);
    sdrAudioEngine.setMuted(next);
  };

  const handleVolumeChange = async (vol: number) => {
    await ensureAudioStarted();
    setAudioVolume(vol);
    sdrAudioEngine.setVolume(vol);
  };

  const handleSelectAudioOutput = async (deviceId: string) => {
    setSelectedAudioOutputId(deviceId);
    const res = await sdrAudioEngine.setAudioOutput(deviceId);
    setAudioStatusMsg(res.message);
  };

  const handleSaveBookmarkQuick = (freqHz: number, mode: DemodMode, bwHz: number) => {
    const bm: FrequencyBookmark = {
      id: `bm-${Date.now()}`,
      frequencyHz: freqHz,
      stationId: `CH-${formatFreqMHz(freqHz, 3)}`,
      label: `Frecuencia ${formatFreqMHz(freqHz, 4)} MHz`,
      mode,
      bandwidthHz: bwHz,
      createdAt: Date.now(),
    };
    setBookmarks((prev) => [bm, ...prev]);
    showToast(`Frecuencia guardada: ${formatFreqMHz(freqHz, 4)} MHz`);
  };

  const handleTuneBookmark = (bm: FrequencyBookmark) => {
    if (!activeDevice) {
      showToast('Conecta primero un receptor RTL-SDR para sintonizar.');
      setActiveTab('ajustes');
      return;
    }
    updateDevice(activeDevice.id, {
      centerFreqHz: bm.frequencyHz,
      vfos: activeDevice.vfos.map((v) =>
        v.id === activeVfo.id
          ? { ...v, offsetHz: 0, demodMode: bm.mode, bandwidthHz: bm.bandwidthHz }
          : v,
      ),
    });
    setActiveTab('espectro');
  };

  const rootBg =
    ui.theme === 'contrast'
      ? 'bg-black text-white'
      : 'bg-slate-50 text-slate-900 dark:bg-[#07090E] dark:text-slate-100';

  const currentTunedFreqHz = (activeDevice?.centerFreqHz ?? 100_000_000) + activeVfo.offsetHz;

  return (
    <div className={`min-h-screen flex flex-col ${rootBg}`}>
      {/* Desktop Top Bar (3-zone contract) & Mobile Compact Top App Bar */}
      <header className="sticky top-0 z-30 h-12 lg:h-14 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-[#07090E]/90 backdrop-blur-md px-4 lg:px-6 flex items-center justify-between gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('espectro');
          }}
          className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
        >
          SDR-Diablo <span className="ml-1 text-xs font-mono font-medium text-cyan-500">Beta</span>
        </a>

        <nav className="hidden lg:flex items-center gap-6 text-sm font-medium">
          {(
            [
              { id: 'espectro', label: 'Espectro' },
              { id: 'decodificador', label: 'Decodificador' },
              { id: 'frecuencias', label: 'Frecuencias' },
              { id: 'ajustes', label: 'Dispositivos' },
            ] as Array<{ id: AppTab; label: string }>
          ).map((nav) => (
            <button
              key={nav.id}
              type="button"
              onClick={() => setActiveTab(nav.id)}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
                activeTab === nav.id
                  ? 'border-cyan-500 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {nav.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={activeDevice ? handleToggleStream : () => handleConnectWebUsb('AUTO')}
            className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5 ${
              isStreaming
                ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                : 'bg-cyan-600 text-white hover:bg-cyan-500'
            }`}
          >
            {isStreaming && (
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" aria-hidden="true" />
            )}
            <span>
              {activeDevice
                ? isStreaming
                  ? 'RX En Vivo'
                  : 'Iniciar RX'
                : 'Conectar SDR'}
            </span>
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-4 lg:px-6 pt-3 pb-20 lg:pb-8 flex gap-5">
        <QuickControlSidebar
          devices={devices}
          activeDevice={activeDevice}
          audioOutputs={audioOutputs}
          selectedAudioOutputId={selectedAudioOutputId}
          audioVolume={audioVolume}
          onSelectActiveDevice={(id) => {
            if (activeDevice && isStreaming) stopDeviceStream(activeDevice.id);
            setActiveDeviceId(id);
          }}
          onUpdateDevice={updateDevice}
          onSelectAudioOutput={handleSelectAudioOutput}
          onRefreshAudioOutputs={refreshAudioOutputs}
          onVolumeChange={handleVolumeChange}
          onConnectWebUsb={() => handleConnectWebUsb('AUTO')}
        />

        <div className="flex-1 min-w-0 flex flex-col gap-4">
          {activeTab === 'espectro' && (
            <>
              <VfoTunerBar
                device={activeDevice}
                activeVfo={activeVfo}
                telemetry={telemetry}
                isStreaming={isStreaming}
                isMuted={isMuted}
                handMode={ui.handMode}
                density={ui.density}
                onToggleStream={handleToggleStream}
                onToggleMute={handleToggleMute}
                onTuneFreq={handleTuneVfoFreq}
                onModeChange={(mode, bwHz) =>
                  updateActiveVfo({ demodMode: mode, bandwidthHz: bwHz })
                }
                onSelectVfo={(vfoId) =>
                  activeDevice && updateDevice(activeDevice.id, { activeVfoId: vfoId })
                }
                onAddVfo={handleAddVfo}
                onRemoveVfo={handleRemoveVfo}
                onSaveBookmark={handleSaveBookmarkQuick}
              />

              <SpectrumAnalyzer
                device={activeDevice}
                activeVfo={activeVfo}
                fftBinsRef={fftBinsRef}
                fftSize={ui.fftSize}
                isStreaming={isStreaming}
                telemetry={telemetry}
                bookmarks={bookmarks}
                palette={ui.waterfallPalette}
                theme={ui.theme}
                spectrumRatio={ui.spectrumRatio}
                showPeakHold={ui.showPeakHold}
                showGrid={ui.showGrid}
                showBookmarksOnSpectrum={ui.showBookmarksOnSpectrum}
                onTuneVfoFreq={(freqHz) => handleTuneVfoFreq(freqHz, false)}
                onSelectBookmark={handleTuneBookmark}
                onSquelchChange={(squelchDb) => updateActiveVfo({ squelchDb })}
                onConnectWebUsb={() => handleConnectWebUsb('AUTO')}
              />

              {ui.visiblePanels.decoder && (
                <DigitalDecoderPanel
                  frames={decodedFrames}
                  activeProtocolFilter={protocolFilter}
                  isPaused={decoderPaused}
                  currentMode={activeVfo.demodMode}
                  onFilterChange={setProtocolFilter}
                  onTogglePause={() => setDecoderPaused((p) => !p)}
                  onClear={() => setDecodedFrames([])}
                />
              )}
            </>
          )}

          {activeTab === 'decodificador' && (
            <DigitalDecoderPanel
              frames={decodedFrames}
              activeProtocolFilter={protocolFilter}
              isPaused={decoderPaused}
              currentMode={activeVfo.demodMode}
              onFilterChange={setProtocolFilter}
              onTogglePause={() => setDecoderPaused((p) => !p)}
              onClear={() => setDecodedFrames([])}
            />
          )}

          {activeTab === 'frecuencias' && (
            <FrequencyManagerPanel
              currentFreqHz={currentTunedFreqHz}
              currentMode={activeVfo.demodMode}
              currentBandwidthHz={activeVfo.bandwidthHz}
              bookmarks={bookmarks}
              onAddBookmark={(bm) => {
                setBookmarks((prev) => [
                  { ...bm, id: `bm-${Date.now()}`, createdAt: Date.now() },
                  ...prev,
                ]);
                showToast(`Frecuencia añadida: ${formatFreqMHz(bm.frequencyHz, 4)} MHz`);
              }}
              onDeleteBookmark={(id) =>
                setBookmarks((prev) => prev.filter((b) => b.id !== id))
              }
              onTuneBookmark={handleTuneBookmark}
            />
          )}

          {activeTab === 'ajustes' && (
            <RtlSdrSettingsPanel
              devices={devices}
              activeDevice={activeDevice}
              audioOutputs={audioOutputs}
              selectedAudioOutputId={selectedAudioOutputId}
              audioVolume={audioVolume}
              audioStatusMsg={audioStatusMsg}
              driverStatusMsg={driverStatusMsg}
              ui={ui}
              onSelectActiveDevice={(id) => {
                if (activeDevice && isStreaming) stopDeviceStream(activeDevice.id);
                setActiveDeviceId(id);
              }}
              onRemoveDevice={handleRemoveDevice}
              onConnectWebUsb={handleConnectWebUsb}
              onConnectWsRtlTcp={handleConnectWsRtlTcp}
              onUpdateDevice={updateDevice}
              onSelectAudioOutput={handleSelectAudioOutput}
              onRefreshAudioOutputs={refreshAudioOutputs}
              onVolumeChange={handleVolumeChange}
              onUpdateUi={(patch) => setUi((prev) => ({ ...prev, ...patch }))}
            />
          )}
        </div>
      </main>

      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-16 lg:bottom-5 right-4 z-50 px-3.5 py-2.5 rounded-lg border border-cyan-500/40 bg-slate-900/95 text-white text-xs font-medium shadow-lg"
        >
          {toastMsg}
        </div>
      )}

      {/* Mobile Fixed Bottom Thumb-Zone Navigation (56px height) */}
      <nav
        aria-label="Navegación principal móvil"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-14 pb-safe bg-white/95 dark:bg-[#0B101B]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-4 items-center"
      >
        {(
          [
            { id: 'espectro', label: 'Espectro', Icon: Activity },
            { id: 'decodificador', label: 'Protocolos', Icon: Terminal },
            { id: 'frecuencias', label: 'Memorias', Icon: Bookmark },
            { id: 'ajustes', label: 'Drivers/UI', Icon: Sliders },
          ] as Array<{ id: AppTab; label: string; Icon: React.FC<{ className?: string }> }>
        ).map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active
                  ? 'text-cyan-600 dark:text-cyan-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[11px] leading-none">{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
