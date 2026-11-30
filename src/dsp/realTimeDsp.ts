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

  for (let i = 0; i < fftSize; i++) {
    const iSample = (iqBytes[i * 2] - 127.5) / 127.5;
    const qSample = (iqBytes[i * 2 + 1] - 127.5) / 127.5;
    re[i] = iSample * win[i];
    im[i] = qSample * win[i];
  }

  fftRadix2(re, im);

  const scale = 2 / fftSize;
  const half = fftSize >> 1;

  // FFTShift so DC is centered at bin fftSize / 2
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

// Stateful DDC + Quadrature/Envelope Demodulator per VFO
export class VfoDspProcessor {
  private ncoPhase = 0;
  private prevI = 0;
  private prevQ = 0;
  private dcAvg = 0;
  private bitBuffer = '';

  public process(
    iqBytes: Uint8Array,
    sampleRateHz: number,
    vfo: VfoChannel,
    centerFreqHz: number,
    onDecodedFrame?: (frame: DecodedFrame) => void,
  ): DemodulationOutput {
    const numIqSamples = Math.floor(iqBytes.length / 2);
    if (numIqSamples === 0) {
      return {
        pcm: new Float32Array(0),
        telemetry: {
          rssiDb: -115,
          noiseFloorDb: -115,
          snrDb: 0,
          squelchOpen: false,
          overloadWarning: false,
        },
      };
    }

    const audioRate = 48000;
    const decimation = Math.max(1, Math.floor(sampleRateHz / audioRate));
    const phaseInc = (-2 * Math.PI * vfo.offsetHz) / sampleRateHz;

    const outSamples = Math.floor(numIqSamples / decimation);
    const pcm = new Float32Array(outSamples);

    let sumI = 0;
    let sumQ = 0;
    let countInBlock = 0;
    let outIdx = 0;
    let powerAcc = 0;
    let peakSample = 0;

    for (let n = 0; n < numIqSamples; n++) {
      const rawI = (iqBytes[n * 2] - 127.5) / 127.5;
      const rawQ = (iqBytes[n * 2 + 1] - 127.5) / 127.5;
      peakSample = Math.max(peakSample, Math.abs(rawI), Math.abs(rawQ));

      // NCO frequency translation of VFO offset to baseband DC
      const c = Math.cos(this.ncoPhase);
      const s = Math.sin(this.ncoPhase);
      this.ncoPhase += phaseInc;
      if (this.ncoPhase > Math.PI * 2 || this.ncoPhase < -Math.PI * 2) {
        this.ncoPhase %= Math.PI * 2;
      }

      const rotI = rawI * c - rawQ * s;
      const rotQ = rawI * s + rawQ * c;

      sumI += rotI;
      sumQ += rotQ;
      countInBlock++;

      if (countInBlock === decimation) {
        const iDec = sumI / decimation;
        const qDec = sumQ / decimation;
        sumI = 0;
        sumQ = 0;
        countInBlock = 0;

        powerAcc += iDec * iDec + qDec * qDec;

        let audioSample = 0;
        if (
          vfo.demodMode === 'NFM' ||
          vfo.demodMode === 'WFM' ||
          vfo.demodMode === 'DMR' ||
          vfo.demodMode === 'P25' ||
          vfo.demodMode === 'TETRA' ||
          vfo.demodMode === 'POCSAG'
        ) {
          // Polar quadrature FM discriminator: arg(z[n] * conj(z[n-1]))
          const re = iDec * this.prevI + qDec * this.prevQ;
          const im = qDec * this.prevI - iDec * this.prevQ;
          audioSample = Math.atan2(im, re) / Math.PI;
        } else if (vfo.demodMode === 'AM') {
          const env = Math.hypot(iDec, qDec);
          this.dcAvg = this.dcAvg * 0.995 + env * 0.005;
          audioSample = (env - this.dcAvg) * 1.5;
        } else if (vfo.demodMode === 'USB') {
          audioSample = iDec - qDec;
        } else {
          audioSample = iDec + qDec;
        }

        this.prevI = iDec;
        this.prevQ = qDec;

        if (outIdx < outSamples) {
          pcm[outIdx++] = Math.max(-1, Math.min(1, audioSample));
        }
      }
    }

    const avgPower = powerAcc / Math.max(1, outIdx);
    const rssiDb = Number(
      Math.max(-115, Math.min(0, 10 * Math.log10(Math.max(avgPower, 1e-11)))).toFixed(1),
    );
    const noiseFloorDb = -95;
    const snrDb = Number(Math.max(0, rssiDb - noiseFloorDb).toFixed(1));
    const squelchOpen = rssiDb >= vfo.squelchDb;

    if (!squelchOpen || vfo.muted) {
      pcm.fill(0);
    }

    // Real sync-word correlation on demodulated discriminator bitstream when squelch is open
    if (
      onDecodedFrame &&
      squelchOpen &&
      (vfo.demodMode === 'DMR' ||
        vfo.demodMode === 'P25' ||
        vfo.demodMode === 'TETRA' ||
        vfo.demodMode === 'POCSAG')
    ) {
      this.scanRealSyncWords(
        pcm,
        vfo.demodMode,
        centerFreqHz + vfo.offsetHz,
        rssiDb,
        onDecodedFrame,
      );
    }

    return {
      pcm,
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
    onDecodedFrame: (frame: DecodedFrame) => void,
  ): void {
    // Sub-sample discriminator output at symbol centers (approx every 10 samples at 48k -> 4800 sym/s)
    const step = protocol === 'POCSAG' ? 40 : 10;
    for (let i = 0; i < pcm.length; i += step) {
      this.bitBuffer += pcm[i] >= 0 ? '1' : '0';
    }
    if (this.bitBuffer.length > 512) {
      this.bitBuffer = this.bitBuffer.slice(-512);
    }

    // Standard protocol frame sync bit patterns
    const syncPatterns: Record<DigitalProtocol, { bits: string; hex: string; label: string }> = {
      DMR: {
        bits: '01110101010111111101011111011111', // 0x755FD7DF prefix
        hex: '0x755FD7DF75F7',
        label: 'Sincronismo DMR BS/MS detectado en banda base',
      },
      P25: {
        bits: '01010101011101011111010111111111', // 0x5575F5FF prefix
        hex: '0x5575F5FF77FF',
        label: 'Sincronismo APCO P25 NID detectado en banda base',
      },
      TETRA: {
        bits: '1101000011100101011001', // TETRA normal training sequence
        hex: '0x343959',
        label: 'Secuencia de entrenamiento TETRA detectada en banda base',
      },
      POCSAG: {
        bits: '01111100110100100001010111011000', // 0x7CD215D8 frame sync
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
