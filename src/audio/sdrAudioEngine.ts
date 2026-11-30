import { AudioOutputDevice } from '../types/sdr';

class SdrAudioEngine {
  private ctx: AudioContext | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private masterGain: GainNode | null = null;
  private streamDest: MediaStreamAudioDestinationNode | null = null;
  private outputAudioEl: HTMLAudioElement | null = null;

  // 2-second ring buffer at 48 kHz with ~60 ms jitter pre-buffer target
  private ringBuffer = new Float32Array(96000);
  private writePtr = 0;
  private readPtr = 0;
  private bufferedCount = 0;
  private targetBufferSamples = 3600; // ~75 ms steady-state jitter buffer
  private priming = true;
  private lastSample = 0;

  private isRunning = false;
  private isMuted = false;
  private volume = 0.7;
  private currentSinkId = 'default';

  public getSampleRate(): number {
    return this.ctx?.sampleRate || 48000;
  }

  // Returns normalized fill error around targetBufferSamples (-1..+1) for adaptive resampler pacing
  public getBufferDriftError(): number {
    if (!this.isRunning) return 0;
    const err = (this.bufferedCount - this.targetBufferSamples) / this.targetBufferSamples;
    return Math.max(-1, Math.min(1, err));
  }

  public async start(): Promise<void> {
    if (this.isRunning && this.ctx) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx({ sampleRate: 48000, latencyHint: 'interactive' });

    const sr = this.ctx.sampleRate || 48000;
    this.targetBufferSamples = Math.round(sr * 0.075);

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.isMuted ? 0 : this.volume;

    this.scriptNode = this.ctx.createScriptProcessor(2048, 0, 1);
    this.scriptNode.onaudioprocess = (e) => {
      const output = e.outputBuffer.getChannelData(0);

      if (this.priming) {
        if (this.bufferedCount >= Math.round(this.targetBufferSamples * 0.65)) {
          this.priming = false;
        } else {
          for (let i = 0; i < output.length; i++) {
            this.lastSample *= 0.95;
            output[i] = this.lastSample;
          }
          return;
        }
      }

      for (let i = 0; i < output.length; i++) {
        if (this.bufferedCount > 0) {
          const s = this.ringBuffer[this.readPtr];
          this.readPtr = (this.readPtr + 1) % this.ringBuffer.length;
          this.bufferedCount--;
          this.lastSample = s;
          output[i] = s;
        } else {
          // Smoothly decay to zero on brief underrun and re-prime jitter buffer
          this.lastSample *= 0.92;
          output[i] = this.lastSample;
          this.priming = true;
        }
      }
    };

    this.scriptNode.connect(this.masterGain);
    await this.routeOutputGraph();

    this.isRunning = true;
  }

  private async routeOutputGraph(): Promise<void> {
    if (!this.ctx || !this.masterGain) return;

    try {
      this.masterGain.disconnect();
    } catch {
      // Ignore
    }

    if (this.outputAudioEl) {
      this.outputAudioEl.pause();
      this.outputAudioEl.srcObject = null;
      this.outputAudioEl = null;
    }
    this.streamDest = null;

    if (this.currentSinkId === 'default') {
      // Direct hardware destination path avoids WebRTC/MediaStream resampling jitter
      this.masterGain.connect(this.ctx.destination);
      return;
    }

    // Non-default sink routing via MediaStreamDestination + setSinkId
    this.streamDest = this.ctx.createMediaStreamDestination();
    this.masterGain.connect(this.streamDest);
    this.outputAudioEl = new Audio();
    this.outputAudioEl.srcObject = this.streamDest.stream;
    this.outputAudioEl.autoplay = true;

    const el = this.outputAudioEl as HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    };
    if (typeof el.setSinkId === 'function') {
      try {
        await el.setSinkId(this.currentSinkId);
      } catch {
        this.masterGain.disconnect();
        this.masterGain.connect(this.ctx.destination);
        return;
      }
    }

    try {
      await this.outputAudioEl.play();
    } catch {
      // Handled on next user gesture
    }
  }

  public pushPcmSamples(samples: Float32Array): void {
    if (!this.isRunning || samples.length === 0) return;

    // Cap backlog at ~280 ms so latency never grows unbounded
    const maxBacklog = Math.round(this.getSampleRate() * 0.28);
    if (this.bufferedCount > maxBacklog) {
      const drop = this.bufferedCount - this.targetBufferSamples;
      this.readPtr = (this.readPtr + drop) % this.ringBuffer.length;
      this.bufferedCount -= drop;
    }

    for (let i = 0; i < samples.length; i++) {
      this.ringBuffer[this.writePtr] = samples[i];
      this.writePtr = (this.writePtr + 1) % this.ringBuffer.length;
      if (this.bufferedCount < this.ringBuffer.length) {
        this.bufferedCount++;
      } else {
        this.readPtr = (this.readPtr + 1) % this.ringBuffer.length;
      }
    }
  }

  public clearBuffer(): void {
    this.writePtr = 0;
    this.readPtr = 0;
    this.bufferedCount = 0;
    this.priming = true;
    this.lastSample = 0;
  }

  public stop(): void {
    this.clearBuffer();
    if (this.scriptNode) {
      this.scriptNode.disconnect();
      this.scriptNode = null;
    }
    if (this.outputAudioEl) {
      this.outputAudioEl.pause();
      this.outputAudioEl.srcObject = null;
      this.outputAudioEl = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.isRunning = false;
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.isMuted ? 0 : this.volume,
        this.ctx.currentTime,
        0.025,
      );
    }
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.isMuted ? 0 : this.volume,
        this.ctx.currentTime,
        0.02,
      );
    }
  }

  public async setAudioOutput(deviceId: string): Promise<{ ok: boolean; message: string }> {
    this.currentSinkId = deviceId;
    if (!this.isRunning || !this.ctx) {
      return { ok: true, message: 'Salida de audio configurada para la próxima conexión.' };
    }
    if (deviceId === 'default') {
      await this.routeOutputGraph();
      return { ok: true, message: 'Salida de audio directa del sistema activada.' };
    }
    const testEl = document.createElement('audio') as HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    };
    if (typeof testEl.setSinkId !== 'function') {
      return {
        ok: false,
        message: 'Este navegador no soporta enrutamiento setSinkId; usando salida directa.',
      };
    }
    try {
      await this.routeOutputGraph();
      return { ok: true, message: 'Salida de audio actualizada.' };
    } catch {
      return {
        ok: false,
        message: 'No se pudo cambiar la salida de audio seleccionada.',
      };
    }
  }

  public async enumerateAudioOutputs(): Promise<AudioOutputDevice[]> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      return [{ deviceId: 'default', label: 'Altavoz predeterminado del sistema', kind: 'audiooutput' }];
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputs = devices
        .filter((d) => d.kind === 'audiooutput')
        .map((d, idx) => ({
          deviceId: d.deviceId || `out-${idx}`,
          label: d.label || `Salida de Audio ${idx + 1}`,
          kind: 'audiooutput' as const,
        }));
      return outputs.length > 0
        ? outputs
        : [{ deviceId: 'default', label: 'Altavoz predeterminado del dispositivo', kind: 'audiooutput' }];
    } catch {
      return [{ deviceId: 'default', label: 'Altavoz predeterminado del dispositivo', kind: 'audiooutput' }];
    }
  }
}

export const sdrAudioEngine = new SdrAudioEngine();
