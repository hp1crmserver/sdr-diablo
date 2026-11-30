import {
  DecodedFrame,
  DemodMode,
  DigitalProtocol,
  TunedSignalTelemetry,
  VfoChannel,
} from '../types/sdr';

export const DEFAULT_BANDWIDTH_BY_MODE: Record<DemodMode, number> = {
  WFM: 180000,
  NFM: 12500,
  AM: 10000,
  USB: 2800,
  LSB: 2800,
  DMR: 12500,
  P25: 12500,
  TETRA: 25000,
  POCSAG: 15000,
};

export function formatFreqMHz(freqHz: number, decimals = 4): string {
  return (freqHz / 1_000_000).toFixed(decimals);
}

export function formatSampleRate(srHz: number): string {
  return `${(srHz / 1_000_000).toFixed(srHz === 250000 ? 2 : 3)} MSPS`;
}

// Precomputed Hann windows keyed by FFT size
const hannCache = new Map<number, Float32Array>();

function getHannWindow(size: number): Float32Array {
  let w = hannCache.get(size);
  if (w) return w;
  w = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (size - 1)));
  }
  hannCache.set(size, w);
  return w;
}

// In-place Radix-2 Cooley-Tukey FFT
function fftRadix2(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = re[i];
      const ti = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = tr;
      im[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (-2 * Math.PI) / len;
    const wStepRe = Math.cos(angle);
    const wStepIm = Math.sin(angle);

    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let k = 0; k < half; k++) {
        const evenIdx = i + k;
        const oddIdx = evenIdx + half;
        const tRe = wRe * re[oddIdx] - wIm * im[oddIdx];
        const tIm = wRe * im[oddIdx] + wIm * re[oddIdx];

        re[oddIdx] = re[evenIdx] - tRe;
        im[oddIdx] = im[evenIdx] - tIm;
        re[evenIdx] += tRe;
        im[evenIdx] += tIm;

        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }
}

export function computeFftFromIq(
  iqBytes: Uint8Array,
  fftSize: 1024 | 2048 | 4096,
): Float32Array {
  const out = new Float32Array(fftSize);
  if (iqBytes.length < fftSize * 2) {
    out.fill(-110);
    return out;
  }

  const win = getHannWindow(fftSize);
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);

  // Compute chunk DC offset so RTL-SDR ADC center spike doesn't dominate FFT
  let meanI = 0;
  let meanQ = 0;
  for (let i = 0; i < fftSize; i++) {
    meanI += iqBytes[i * 2];
    meanQ += iqBytes[i * 2 + 1];
  }
  meanI /= fftSize;
  meanQ /= fftSize;

  for (let i = 0; i < fftSize; i++) {
    const iSample = (iqBytes[i * 2] - meanI) / 127.5;
    const qSample = (iqBytes[i * 2 + 1] - meanQ) / 127.5;
    re[i] = iSample * win[i];
    im[i] = qSample * win[i];
  }

  fftRadix2(re, im);

  const scale = 2 / fftSize;
  const half = fftSize >> 1;

  for (let i = 0; i < fftSize; i++) {
    const shiftedIdx = (i + half) % fftSize;
    const mag = Math.hypot(re[i], im[i]) * scale;
    const db = 20 * Math.log10(Math.max(mag, 1e-6));
    out[shiftedIdx] = Math.max(-115, Math.min(0, db));
  }

  return out;
}

export interface DemodulationOutput {
  pcm: Float32Array;
  telemetry: TunedSignalTelemetry;
}

// High-fidelity stateful DDC + Channel Filter + Demodulator + Fractional Resampler per VFO
export class VfoDspProcessor {
  // Complex NCO oscillator (avoids 4M trig calls/sec)
  private oscRe = 1;
  private oscIm = 0;
  private oscSamplesSinceNorm = 0;

  // Persistent Stage-1 decimation accumulator across USB transfers
  private accI = 0;
  private accQ = 0;
  private accCount = 0;

  // Persistent Stage-2 cascaded 2-pole channel low-pass filter (at fsIf)
  private lp1I = 0;
  private lp1Q = 0;
  private lp2I = 0;
  private lp2Q = 0;

  // RF DC removal & demodulator states
  private rfDcI = 0;
  private rfDcQ = 0;
  private prevI = 0;
  private prevQ = 0;

  // Audio post-processing: de-emphasis, audio anti-alias LPF, DC blocker, AM AGC, squelch ramp
  private deemphState = 0;
  private audioLp1 = 0;
  private audioLp2 = 0;
  private audioDcIn = 0;
  private audioDcOut = 0;
  private amCarrierAvg = 0.05;
  private ssbAgcGain = 4.0;
  private ssbWeaverPhase = 0;
  private squelchGain = 0;
  private noiseFloorEstimate = -98;

  // Fractional resampler state (fsIf -> audioSampleRate)
  private resamplePos = 0;
  private lastIfSample = 0;

  // Digital bitstream sync-word correlator
  private bitBuffer = '';

  public process(
    iqBytes: Uint8Array,
    sampleRateHz: number,
    vfo: VfoChannel,
    centerFreqHz: number,
    audioSampleRate = 48000,
    bufferDriftError = 0,
    onDecodedFrame?: (frame: DecodedFrame) => void,
  ): DemodulationOutput {
    const numIqSamples = Math.floor(iqBytes.length / 2);
    if (numIqSamples === 0) {
      return {
        pcm: new Float32Array(0),
        telemetry: {
          rssiDb: -115,
          noiseFloorDb: Number(this.noiseFloorEstimate.toFixed(1)),
          snrDb: 0,
          squelchOpen: false,
          overloadWarning: false,
        },
      };
    }

    const isWfm = vfo.demodMode === 'WFM';
    const isFmFamily =
      isWfm ||
      vfo.demodMode === 'NFM' ||
      vfo.demodMode === 'DMR' ||
      vfo.demodMode === 'P25' ||
      vfo.demodMode === 'TETRA' ||
      vfo.demodMode === 'POCSAG';

    // Choose intermediate IF rate high enough to prevent aliasing of modulated spectrum
    // WFM needs ~240-256 kHz for +-75 kHz deviation; narrow modes use ~48-64 kHz
    const targetIfRate = isWfm ? 256000 : 64000;
    const stage1Decim = Math.max(1, Math.round(sampleRateHz / targetIfRate));
    const fsIf = sampleRateHz / stage1Decim;

    // Complex NCO step for VFO offset translation to 0 Hz
    const phaseInc = (-2 * Math.PI * vfo.offsetHz) / sampleRateHz;
    const stepCos = Math.cos(phaseInc);
    const stepSin = Math.sin(phaseInc);

    // 2-pole channel LPF cutoff at fsIf (strictly <= 0.42 * fsIf)
    const chanCutoffHz = Math.min(
      fsIf * 0.42,
      Math.max(2400, (vfo.bandwidthHz || DEFAULT_BANDWIDTH_BY_MODE[vfo.demodMode]) * 0.55),
    );
    const chanAlpha = 1 - Math.exp((-2 * Math.PI * chanCutoffHz) / fsIf);

    // FM de-emphasis (75 us) and audio anti-alias LPF before resampling to audioSampleRate
    const deemphAlpha = 1 - Math.exp(-1 / (fsIf * 75e-6));
    const audioCutoffHz = isWfm ? 15000 : vfo.demodMode === 'AM' ? 4800 : 3600;
    const audioLpAlpha = 1 - Math.exp((-2 * Math.PI * Math.min(audioCutoffHz, audioSampleRate * 0.4)) / fsIf);

    // FM deviation scaling: full scale +-1.0 at rated deviation
    const fmMaxDevHz = isWfm ? 75000 : vfo.demodMode === 'TETRA' ? 9000 : 5000;
    const fmGain = fsIf / (2 * Math.PI * fmMaxDevHz);

    // Adaptive resampling step with +-0.4% clock-drift lock around target buffer fill
    const driftCorrection = 1 + bufferDriftError * 0.004;
    const resampleStep = (fsIf / audioSampleRate) * driftCorrection;

    // Estimated max output length
    const maxIfSamples = Math.ceil((numIqSamples + this.accCount) / stage1Decim) + 1;
    const maxAudioOut = Math.ceil(maxIfSamples / Math.max(0.5, resampleStep)) + 4;
    const pcm = new Float32Array(maxAudioOut);
    let outIdx = 0;

    let powerAcc = 0;
    let ifSampleCount = 0;
    let peakSample = 0;

    // Pre-allocate digital sync sample buffer if digital mode is active
    const isDigital =
      vfo.demodMode === 'DMR' ||
      vfo.demodMode === 'P25' ||
      vfo.demodMode === 'TETRA' ||
      vfo.demodMode === 'POCSAG';

    // Slew rate for squelch envelope (~8 ms ramp at fsIf)
    const squelchSlew = Math.min(1, 1 / Math.max(1, fsIf * 0.008));

    // Estimate block power for squelch decision after loop? Better: use running power from previous/current IF
    // Compute squelch target from smoothed RSSI
    let blockIfRssi = -115;

    for (let n = 0; n < numIqSamples; n++) {
      // Remove slow ADC DC offset per sample
      const rawI0 = (iqBytes[n * 2] - 127.5) / 127.5;
      const rawQ0 = (iqBytes[n * 2 + 1] - 127.5) / 127.5;
      if (Math.abs(rawI0) > peakSample) peakSample = Math.abs(rawI0);
      if (Math.abs(rawQ0) > peakSample) peakSample = Math.abs(rawQ0);

      this.rfDcI += (rawI0 - this.rfDcI) * 0.0002;
      this.rfDcQ += (rawQ0 - this.rfDcQ) * 0.0002;
      const rawI = rawI0 - this.rfDcI;
      const rawQ = rawQ0 - this.rfDcQ;

      // Complex NCO rotation
      const rotI = rawI * this.oscRe - rawQ * this.oscIm;
      const rotQ = rawI * this.oscIm + rawQ * this.oscRe;

      const nextRe = this.oscRe * stepCos - this.oscIm * stepSin;
      this.oscIm = this.oscRe * stepSin + this.oscIm * stepCos;
      this.oscRe = nextRe;
      this.oscSamplesSinceNorm++;
      if (this.oscSamplesSinceNorm >= 512) {
        this.oscSamplesSinceNorm = 0;
        const mag = Math.hypot(this.oscRe, this.oscIm) || 1;
        this.oscRe /= mag;
        this.oscIm /= mag;
      }

      this.accI += rotI;
      this.accQ += rotQ;
      this.accCount++;

      if (this.accCount >= stage1Decim) {
        const iDec = this.accI / this.accCount;
        const qDec = this.accQ / this.accCount;
        this.accI = 0;
        this.accQ = 0;
        this.accCount = 0;

        // 2-pole cascaded channel LPF at fsIf
        this.lp1I += (iDec - this.lp1I) * chanAlpha;
        this.lp1Q += (qDec - this.lp1Q) * chanAlpha;
        this.lp2I += (this.lp1I - this.lp2I) * chanAlpha;
        this.lp2Q += (this.lp1Q - this.lp2Q) * chanAlpha;

        const fi = this.lp2I;
        const fq = this.lp2Q;
        const instPower = fi * fi + fq * fq;
        powerAcc += instPower;
        ifSampleCount++;

        let demodSample = 0;
        if (isFmFamily) {
          // Polar quadrature FM discriminator: arg(z[n] * conj(z[n-1]))
          const re = fi * this.prevI + fq * this.prevQ;
          const im = fq * this.prevI - fi * this.prevQ;
          const dPhase = Math.atan2(im, re);
          demodSample = dPhase * fmGain;

          if (isWfm) {
            // 75 us FM Broadcast de-emphasis
            this.deemphState += (demodSample - this.deemphState) * deemphAlpha;
            demodSample = this.deemphState * 1.35;
          } else {
            // Remove NFM tuning offset DC component
            this.audioDcOut = demodSample - this.audioDcIn + 0.996 * this.audioDcOut;
            this.audioDcIn = demodSample;
            demodSample = this.audioDcOut;
          }
        } else if (vfo.demodMode === 'AM') {
          const env = Math.hypot(fi, fq);
          this.amCarrierAvg += (env - this.amCarrierAvg) * 0.0015;
          const normEnv = env / Math.max(this.amCarrierAvg, 0.002) - 1;
          this.audioDcOut = normEnv - this.audioDcIn + 0.996 * this.audioDcOut;
          this.audioDcIn = normEnv;
          demodSample = this.audioDcOut * 0.75;
        } else {
          // USB / LSB analytic baseband demodulation with Weaver BFO + AGC
          const bfoHz = vfo.demodMode === 'USB' ? 1400 : -1400;
          this.ssbWeaverPhase += (2 * Math.PI * bfoHz) / fsIf;
          if (this.ssbWeaverPhase > Math.PI * 2) this.ssbWeaverPhase -= Math.PI * 2;
          if (this.ssbWeaverPhase < -Math.PI * 2) this.ssbWeaverPhase += Math.PI * 2;
          const bc = Math.cos(this.ssbWeaverPhase);
          const bs = Math.sin(this.ssbWeaverPhase);
          const rawSsb = fi * bc - fq * bs;
          const env = Math.abs(rawSsb);
          const targetGain = Math.min(35, 0.25 / Math.max(env, 0.004));
          const atk = targetGain < this.ssbAgcGain ? 0.02 : 0.0008;
          this.ssbAgcGain += (targetGain - this.ssbAgcGain) * atk;
          demodSample = rawSsb * this.ssbAgcGain;
        }

        this.prevI = fi;
        this.prevQ = fq;

        // 2-pole audio anti-alias & fidelity LPF at fsIf before resampling
        this.audioLp1 += (demodSample - this.audioLp1) * audioLpAlpha;
        this.audioLp2 += (this.audioLp1 - this.audioLp2) * audioLpAlpha;

        // Smooth squelch envelope using instantaneous channel RSSI
        const instRssi = 10 * Math.log10(Math.max(instPower, 1e-11));
        const targetSquelch = !vfo.muted && instRssi >= vfo.squelchDb ? 1 : 0;
        this.squelchGain += (targetSquelch - this.squelchGain) * squelchSlew;

        // Soft limiter prevents harsh digital clipping on modulation peaks
        const gated = Math.tanh(this.audioLp2 * this.squelchGain * 0.9);

        // Linear fractional resampler from fsIf -> audioSampleRate
        while (this.resamplePos < 1.0) {
          const interp = this.lastIfSample + (gated - this.lastIfSample) * this.resamplePos;
          if (outIdx < maxAudioOut) {
            pcm[outIdx++] = interp;
          }
          this.resamplePos += resampleStep;
        }
        this.resamplePos -= 1.0;
        this.lastIfSample = gated;
      }
    }

    const finalPcm = outIdx === pcm.length ? pcm : pcm.subarray(0, outIdx);

    const avgPower = powerAcc / Math.max(1, ifSampleCount);
    blockIfRssi = Math.max(-115, Math.min(0, 10 * Math.log10(Math.max(avgPower, 1e-11))));
    const rssiDb = Number(blockIfRssi.toFixed(1));

    // Adaptive noise floor tracking (tracks down quickly, rises slowly)
    if (blockIfRssi < this.noiseFloorEstimate) {
      this.noiseFloorEstimate += (blockIfRssi - this.noiseFloorEstimate) * 0.2;
    } else {
      this.noiseFloorEstimate += (blockIfRssi - this.noiseFloorEstimate) * 0.01;
    }
    const noiseFloorDb = Number(this.noiseFloorEstimate.toFixed(1));
    const snrDb = Number(Math.max(0, rssiDb - noiseFloorDb).toFixed(1));
    const squelchOpen = rssiDb >= vfo.squelchDb;

    if (onDecodedFrame && squelchOpen && isDigital && finalPcm.length > 0) {
      this.scanRealSyncWords(
        finalPcm,
        vfo.demodMode as DigitalProtocol,
        centerFreqHz + vfo.offsetHz,
        rssiDb,
        audioSampleRate,
        onDecodedFrame,
      );
    }

    return {
      pcm: finalPcm,
      telemetry: {
        rssiDb,
        noiseFloorDb,
        snrDb,
        squelchOpen,
        overloadWarning: peakSample >= 0.98,
      },
    };
  }

  private scanRealSyncWords(
    pcm: Float32Array,
    protocol: DigitalProtocol,
    freqHz: number,
    rssiDb: number,
    audioSampleRate: number,
    onDecodedFrame: (frame: DecodedFrame) => void,
  ): void {
    const symRate = protocol === 'POCSAG' ? 1200 : 4800;
    const step = Math.max(1, Math.round(audioSampleRate / symRate));
    for (let i = 0; i < pcm.length; i += step) {
      this.bitBuffer += pcm[i] >= 0 ? '1' : '0';
    }
    if (this.bitBuffer.length > 512) {
      this.bitBuffer = this.bitBuffer.slice(-512);
    }

    const syncPatterns: Record<DigitalProtocol, { bits: string; hex: string; label: string }> = {
      DMR: {
        bits: '01110101010111111101011111011111',
        hex: '0x755FD7DF75F7',
        label: 'Sincronismo DMR BS/MS detectado en banda base',
      },
      P25: {
        bits: '01010101011101011111010111111111',
        hex: '0x5575F5FF77FF',
        label: 'Sincronismo APCO P25 NID detectado en banda base',
      },
      TETRA: {
        bits: '1101000011100101011001',
        hex: '0x343959',
        label: 'Secuencia de entrenamiento TETRA detectada en banda base',
      },
      POCSAG: {
        bits: '01111100110100100001010111011000',
        hex: '0x7CD215D8',
        label: 'Palabra de sincronización POCSAG detectada',
      },
    };

    const target = syncPatterns[protocol];
    const idx = this.bitBuffer.indexOf(target.bits);
    if (idx !== -1) {
      const payloadSlice = this.bitBuffer.slice(idx, idx + 64);
      this.bitBuffer = this.bitBuffer.slice(idx + target.bits.length);
      onDecodedFrame({
        id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        protocol,
        freqHz,
        rssiDb,
        syncWordHex: target.hex,
        detailText: target.label,
        rawBitsPreview: payloadSlice,
      });
    }
  }
}
