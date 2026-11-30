import { AudioOutputDevice } from '../types/sdr';

class SdrAudioEngine {
  private ctx: AudioContext | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private masterGain: GainNode | null = null;
  private streamDest: MediaStreamAudioDestinationNode | null = null;
  private outputAudioEl: HTMLAudioElement | null = null;

  // Ring buffer for real demodulated 48 kHz PCM samples
  private ringBuffer = new Float32Array(48000);
  private writePtr = 0;
  private readPtr = 0;
  private bufferedCount = 0;

  private isRunning = false;
  private isMuted = false;
  private volume = 0.7;
  private currentSinkId = 'default';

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
    this.ctx = new AudioCtx({ sampleRate: 48000 });

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.isMuted ? 0 : this.volume;

    this.scriptNode = this.ctx.createScriptProcessor(2048, 0, 1);
    this.scriptNode.onaudioprocess = (e) => {
      const output = e.outputBuffer.getChannelData(0);
      for (let i = 0; i < output.length; i++) {
        if (this.bufferedCount > 0) {
          output[i] = this.ringBuffer[this.readPtr];
          this.readPtr = (this.readPtr + 1) % this.ringBuffer.length;
          this.bufferedCount--;
        } else {
          output[i] = 0;
        }
      }
    };

    this.scriptNode.connect(this.masterGain);

    this.streamDest = this.ctx.createMediaStreamDestination();
    this.masterGain.connect(this.streamDest);

    this.outputAudioEl = new Audio();
    this.outputAudioEl.srcObject = this.streamDest.stream;
    this.outputAudioEl.autoplay = true;

    if (this.currentSinkId !== 'default') {
      await this.setAudioOutput(this.currentSinkId);
    }

    try {
      await this.outputAudioEl.play();
    } catch {
      // Handled on user gesture
    }

    this.isRunning = true;
  }

  public pushPcmSamples(samples: Float32Array): void {
    if (!this.isRunning || samples.length === 0) return;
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
        0.03,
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
    if (!this.outputAudioEl) {
      return { ok: true, message: 'Salida de audio configurada para la próxima conexión.' };
    }
    const el = this.outputAudioEl as HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    };
    if (typeof el.setSinkId !== 'function') {
      return {
        ok: false,
        message: 'Este navegador no soporta enrutamiento setSinkId; usando salida del sistema.',
      };
    }
    try {
      await el.setSinkId(deviceId);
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
