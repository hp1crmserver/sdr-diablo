import { DirectSamplingMode, RtlTunerType } from '../types/sdr';
import { lookupUsbModelName, RTL_WEBUSB_FILTERS } from './rtlDeviceCatalog';
import { TUNER_PROFILES } from './tunerDrivers';

// USB Register Blocks (librtlsdr)
const BLOCK_USB = 1;
const BLOCK_SYS = 2;
const BLOCK_I2C = 6;

const USB_SYSCTL = 0x2000;
const USB_EPA_CTL = 0x2148;
const USB_EPA_MAXPKT = 0x2158;

const SYS_DEMOD_CTL = 0x3000;
const SYS_GPO = 0x3001;
const SYS_GPOE = 0x3003;
const SYS_GPD = 0x3004;
const SYS_SYSINTE = 0x3005;
const SYS_DEMOD_CTL_1 = 0x300b;

const RTL_XTAL_FREQ = 28_800_000;

// Default 16-tap symmetric FIR filter coefficients from librtlsdr
const FIR_DEFAULT = [
  -54, -36, -41, -40, -32, -14, 14, 53,
  101, 156, 215, 273, 327, 372, 404, 421,
];

// Initial shadow register array (0x05..0x1f) for Rafael Micro R820T / R820T2 / R828D
const R82XX_INIT_ARRAY = new Uint8Array([
  0x83, 0x32, 0x75,       // 0x05 - 0x07
  0xc0, 0x40, 0xd6, 0x6c, // 0x08 - 0x0b
  0xf5, 0x63, 0x75, 0x68, // 0x0c - 0x0f
  0x6c, 0x83, 0x80, 0x00, // 0x10 - 0x13
  0x0f, 0x00, 0xc0, 0x30, // 0x14 - 0x17
  0x48, 0xcc, 0x60, 0x00, // 0x18 - 0x1b
  0x54, 0xae, 0x4a, 0xc0, // 0x1c - 0x1f
]);

export interface WebUsbDevice {
  vendorId: number;
  productId: number;
  productName?: string;
  manufacturerName?: string;
  serialNumber?: string;
  opened: boolean;
  configuration: unknown;
  open: () => Promise<void>;
  close: () => Promise<void>;
  reset?: () => Promise<void>;
  selectConfiguration: (configurationValue: number) => Promise<void>;
  claimInterface: (interfaceNumber: number) => Promise<void>;
  releaseInterface: (interfaceNumber: number) => Promise<void>;
  controlTransferOut: (
    setup: {
      requestType: 'vendor' | 'standard' | 'class';
      recipient: 'device' | 'interface' | 'endpoint' | 'other';
      request: number;
      value: number;
      index: number;
    },
    data?: BufferSource,
  ) => Promise<{ status: string; bytesWritten?: number }>;
  controlTransferIn: (
    setup: {
      requestType: 'vendor' | 'standard' | 'class';
      recipient: 'device' | 'interface' | 'endpoint' | 'other';
      request: number;
      value: number;
      index: number;
    },
    length: number,
  ) => Promise<{ data?: DataView; status: string }>;
  transferIn: (
    endpointNumber: number,
    length: number,
  ) => Promise<{ data?: DataView; status: string }>;
}

export interface WebUsbDeviceHandle {
  usbDevice: WebUsbDevice;
  modelName: string;
  serial: string;
  detectedTuner: Exclude<RtlTunerType, 'AUTO'>;
  controller: Rtl2832uController;
}

export class Rtl2832uController {
  private device: WebUsbDevice;
  private tuner: Exclude<RtlTunerType, 'AUTO'> = 'R820T2';
  private r82Shadow = new Uint8Array(R82XX_INIT_ARRAY);
  private claimed = false;
  private streaming = false;
  private abortController: AbortController | null = null;

  constructor(device: WebUsbDevice) {
    this.device = device;
  }

  public getTuner(): Exclude<RtlTunerType, 'AUTO'> {
    return this.tuner;
  }

  private async ctrlWrite(block: number, addr: number, data: Uint8Array): Promise<void> {
    const payload = new Uint8Array(data);
    const res = await this.device.controlTransferOut(
      {
        requestType: 'vendor',
        recipient: 'device',
        request: 0,
        value: addr,
        index: (block << 8) | 0x10,
      },
      payload.buffer,
    );
    if (res.status && res.status !== 'ok') {
      throw new Error(`USB controlTransferOut status: ${res.status}`);
    }
  }

  private async ctrlRead(block: number, addr: number, len: number): Promise<Uint8Array> {
    const res = await this.device.controlTransferIn(
      {
        requestType: 'vendor',
        recipient: 'device',
        request: 0,
        value: addr,
        index: block << 8,
      },
      len,
    );
    if (res.status && res.status !== 'ok') {
      throw new Error(`USB controlTransferIn status: ${res.status}`);
    }
    return res.data
      ? new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength)
      : new Uint8Array(len);
  }

  private async writeReg(block: number, addr: number, val: number, len: 1 | 2): Promise<void> {
    const buf = new Uint8Array(len);
    if (len === 1) {
      buf[0] = val & 0xff;
    } else {
      buf[0] = (val >> 8) & 0xff;
      buf[1] = val & 0xff;
    }
    await this.ctrlWrite(block, addr, buf);
  }

  private async readReg(block: number, addr: number, len: 1 | 2): Promise<number> {
    const data = await this.ctrlRead(block, addr, len);
    if (len === 1) return data[0] ?? 0;
    return ((data[1] ?? 0) << 8) | (data[0] ?? 0);
  }

  // librtlsdr rtlsdr_demod_read_reg: index = page, wValue = (addr << 8) | 0x20
  private async readDemodReg(page: number, addr: number, len: 1 | 2): Promise<number> {
    const res = await this.device.controlTransferIn(
      {
        requestType: 'vendor',
        recipient: 'device',
        request: 0,
        value: (addr << 8) | 0x20,
        index: page,
      },
      len,
    );
    if (res.status && res.status !== 'ok') {
      throw new Error(`Demod read status: ${res.status}`);
    }
    const data = res.data
      ? new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength)
      : new Uint8Array(len);
    if (len === 1) return data[0] ?? 0;
    return ((data[1] ?? 0) << 8) | (data[0] ?? 0);
  }

  // librtlsdr rtlsdr_demod_write_reg: index = 0x10 | page, wValue = (addr << 8) | 0x20
  private async writeDemodReg(page: number, addr: number, val: number, len: 1 | 2): Promise<void> {
    const buf = new Uint8Array(len);
    if (len === 1) {
      buf[0] = val & 0xff;
    } else {
      buf[0] = (val >> 8) & 0xff;
      buf[1] = val & 0xff;
    }
    const res = await this.device.controlTransferOut(
      {
        requestType: 'vendor',
        recipient: 'device',
        request: 0,
        value: (addr << 8) | 0x20,
        index: 0x10 | page,
      },
      buf.buffer,
    );
    if (res.status && res.status !== 'ok') {
      throw new Error(`Demod write status: ${res.status}`);
    }
    await this.readDemodReg(0x0a, 0x01, 1);
  }

  private async setI2cRepeater(on: boolean): Promise<void> {
    await this.writeDemodReg(1, 0x01, on ? 0x18 : 0x10, 1);
  }

  private async i2cReadReg(i2cAddr: number, reg: number): Promise<number> {
    await this.ctrlWrite(BLOCK_I2C, i2cAddr, new Uint8Array([reg]));
    const res = await this.ctrlRead(BLOCK_I2C, i2cAddr, 1);
    return res[0] ?? 0;
  }

  private async i2cReadDirect(i2cAddr: number, len: number): Promise<Uint8Array> {
    return this.ctrlRead(BLOCK_I2C, i2cAddr, len);
  }

  private async i2cWriteReg(i2cAddr: number, reg: number, val: number): Promise<void> {
    await this.ctrlWrite(BLOCK_I2C, i2cAddr, new Uint8Array([reg, val]));
  }

  private async i2cWriteArray(i2cAddr: number, startReg: number, values: Uint8Array): Promise<void> {
    // RTL2832U I2C repeater FIFO supports max 8 bytes per transfer (1 reg byte + 7 data bytes)
    const maxDataPerMsg = 7;
    for (let offset = 0; offset < values.length; offset += maxDataPerMsg) {
      const chunk = values.subarray(offset, offset + maxDataPerMsg);
      const payload = new Uint8Array(chunk.length + 1);
      payload[0] = startReg + offset;
      payload.set(chunk, 1);
      await this.ctrlWrite(BLOCK_I2C, i2cAddr, payload);
    }
  }

  private async setFir(): Promise<void> {
    const fir = new Uint8Array(20);
    for (let i = 0; i < 8; i++) {
      fir[i] = FIR_DEFAULT[i] & 0xff;
    }
    for (let i = 0; i < 8; i += 2) {
      const val0 = FIR_DEFAULT[8 + i];
      const val1 = FIR_DEFAULT[8 + i + 1];
      const base = 8 + (i * 3) / 2;
      fir[base] = (val0 >> 4) & 0xff;
      fir[base + 1] = ((val0 << 4) & 0xf0) | ((val1 >> 8) & 0x0f);
      fir[base + 2] = val1 & 0xff;
    }
    for (let i = 0; i < fir.length; i++) {
      await this.writeDemodReg(1, 0x1c + i, fir[i], 1);
    }
  }

  private async initR82xxTuner(): Promise<void> {
    const profile = TUNER_PROFILES[this.tuner];
    this.r82Shadow = new Uint8Array(R82XX_INIT_ARRAY);
    await this.setI2cRepeater(true);
    try {
      await this.i2cWriteArray(profile.i2cAddr, 0x05, this.r82Shadow);
      // Configure 3.57 MHz IF wide passband (reg 0x0a keeps init cal code, 0x0b sets 3.57 MHz HPF corner)
      await this.r82WriteMasked(profile.i2cAddr, 0x0b, 0x6b, 0xef);
      await this.r82WriteMasked(profile.i2cAddr, 0x0c, 0x00, 0x20); // LNA top/VHF normal mode
    } finally {
      await this.setI2cRepeater(false);
    }
  }

  private async r82WriteMasked(i2cAddr: number, reg: number, val: number, mask: number): Promise<void> {
    const idx = reg - 0x05;
    if (idx < 0 || idx >= this.r82Shadow.length) {
      await this.i2cWriteReg(i2cAddr, reg, val);
      return;
    }
    const next = (this.r82Shadow[idx] & ~mask) | (val & mask);
    this.r82Shadow[idx] = next;
    await this.i2cWriteReg(i2cAddr, reg, next);
  }

  public async openAndClaim(): Promise<void> {
    if (!this.device.opened) {
      await this.device.open();
      this.claimed = false;
    }
    if (this.device.configuration === null) {
      await this.device.selectConfiguration(1);
    }
    if (!this.claimed) {
      await this.device.claimInterface(0);
      this.claimed = true;
    }
  }

  public async initialize(preferredTuner: RtlTunerType = 'AUTO'): Promise<Exclude<RtlTunerType, 'AUTO'>> {
    await this.openAndClaim();

    // Dummy write check matching librtlsdr rtlsdr_open; reset USB device if stale
    try {
      await this.writeReg(BLOCK_USB, USB_SYSCTL, 0x09, 1);
    } catch {
      if (typeof this.device.reset === 'function') {
        await this.device.reset();
        this.claimed = false;
        await this.openAndClaim();
      }
      await this.writeReg(BLOCK_USB, USB_SYSCTL, 0x09, 1);
    }

    // Baseband initialization sequence (librtlsdr init_baseband)
    await this.writeReg(BLOCK_USB, USB_SYSCTL, 0x09, 1);
    await this.writeReg(BLOCK_USB, USB_EPA_MAXPKT, 0x0002, 2);
    await this.writeReg(BLOCK_USB, USB_EPA_CTL, 0x1002, 2);

    await this.writeReg(BLOCK_SYS, SYS_DEMOD_CTL_1, 0x22, 1);
    await this.writeReg(BLOCK_SYS, SYS_DEMOD_CTL, 0xe8, 1);

    await this.writeDemodReg(1, 0x01, 0x14, 1);
    await this.writeDemodReg(1, 0x01, 0x10, 1);

    await this.writeDemodReg(1, 0x15, 0x00, 1);
    await this.writeDemodReg(1, 0x16, 0x0000, 2);
    for (let i = 0; i < 6; i++) {
      await this.writeDemodReg(1, 0x16 + i, 0x00, 1);
    }

    await this.setFir();

    await this.writeDemodReg(0, 0x19, 0x05, 1);
    await this.writeDemodReg(1, 0x93, 0xf0, 1);
    await this.writeDemodReg(1, 0x94, 0x0f, 1);
    await this.writeDemodReg(1, 0x11, 0x00, 1);
    await this.writeDemodReg(1, 0x04, 0x00, 1);
    await this.writeDemodReg(0, 0x61, 0x60, 1);
    await this.writeDemodReg(0, 0x06, 0x80, 1);
    await this.writeDemodReg(1, 0xb1, 0x1b, 1);
    await this.writeDemodReg(0, 0x0d, 0x83, 1);

    // Probe connected RF tuner over I2C repeater
    if (preferredTuner !== 'AUTO') {
      this.tuner = preferredTuner;
    } else {
      this.tuner = await this.probeTuner();
    }

    // Configure IF frequency and tuner init
    if (this.tuner === 'R820T' || this.tuner === 'R820T2' || this.tuner === 'R828D') {
      await this.setIfFreq(3_570_000);
      await this.writeDemodReg(1, 0x15, 0x01, 1); // Spectrum inversion for R82xx low-side IF
      await this.initR82xxTuner();
    } else {
      await this.setIfFreq(0);
      await this.writeDemodReg(1, 0x15, 0x00, 1);
    }

    return this.tuner;
  }

  private async probeTuner(): Promise<Exclude<RtlTunerType, 'AUTO'>> {
    await this.setI2cRepeater(true);
    try {
      // R820T / R820T2 (0x34) and R828D (0x74) return chip ID 0x69 directly from reg 0x00
      for (const candidate of ['R820T2', 'R828D'] as const) {
        try {
          const profile = TUNER_PROFILES[candidate];
          const r82Data = await this.i2cReadDirect(profile.i2cAddr, 1);
          const chipId = r82Data[0] ?? 0;
          if (profile.expectedChipIds.includes(chipId)) {
            return candidate;
          }
        } catch {
          // Tuner not present at this I2C address
        }
      }

      const legacyOrder: Array<Exclude<RtlTunerType, 'AUTO' | 'DIRECT_SAMPLING' | 'R820T' | 'R820T2' | 'R828D'>> = [
        'E4000',
        'FC0013',
        'FC0012',
        'FC2580',
      ];
      for (const candidate of legacyOrder) {
        const profile = TUNER_PROFILES[candidate];
        try {
          const val = await this.i2cReadReg(profile.i2cAddr, profile.chipIdReg);
          if (profile.expectedChipIds.includes(val)) {
            return candidate;
          }
        } catch {
          // Tuner not present at this I2C address
        }
      }
    } finally {
      await this.setI2cRepeater(false);
    }
    return 'R820T2';
  }

  private async setIfFreq(freqHz: number): Promise<void> {
    const ifFreq = Math.round((-freqHz * (1 << 22)) / RTL_XTAL_FREQ);
    await this.writeDemodReg(1, 0x19, (ifFreq >> 16) & 0x3f, 1);
    await this.writeDemodReg(1, 0x1a, (ifFreq >> 8) & 0xff, 1);
    await this.writeDemodReg(1, 0x1b, ifFreq & 0xff, 1);
  }

  public async setSampleRate(sampleRateHz: number): Promise<void> {
    const rsampRatio = Math.floor((RTL_XTAL_FREQ * (1 << 22)) / sampleRateHz) & 0x0ffffffc;
    const realRate = (RTL_XTAL_FREQ * (1 << 22)) / rsampRatio;
    if (realRate <= 0) return;

    await this.writeDemodReg(1, 0x9f, (rsampRatio >> 16) & 0xffff, 2);
    await this.writeDemodReg(1, 0xa1, rsampRatio & 0xffff, 2);
    await this.writeDemodReg(1, 0x01, 0x14, 1);
    await this.writeDemodReg(1, 0x01, 0x10, 1);
  }

  public async setCenterFrequency(freqHz: number, ppm: number, directSampling: DirectSamplingMode): Promise<void> {
    const correctedFreq = Math.round(freqHz * (1 + ppm * 1e-6));

    if (directSampling !== 0 || this.tuner === 'DIRECT_SAMPLING') {
      const dsFreq = correctedFreq > RTL_XTAL_FREQ / 2 ? RTL_XTAL_FREQ - correctedFreq : correctedFreq;
      await this.setIfFreq(dsFreq);
      return;
    }

    // RTL-SDR Blog V4 (R828D) uses built-in 28.8 MHz HF upconverter below 28.8 MHz
    const targetRf =
      this.tuner === 'R828D' && correctedFreq < 28_800_000
        ? correctedFreq + 28_800_000
        : correctedFreq;

    await this.setI2cRepeater(true);
    try {
      if (this.tuner === 'R820T' || this.tuner === 'R820T2' || this.tuner === 'R828D') {
        await this.setR82xxMux(targetRf);
        await this.tuneR82xxPll(targetRf + 3_570_000);
      } else {
        const profile = TUNER_PROFILES[this.tuner];
        const mhz = Math.round(targetRf / 1_000_000) & 0xff;
        await this.i2cWriteReg(profile.i2cAddr, 0x0a, mhz);
      }
    } finally {
      await this.setI2cRepeater(false);
    }
  }

  private async setR82xxMux(rfFreqHz: number): Promise<void> {
    const profile = TUNER_PROFILES[this.tuner];
    const i2c = profile.i2cAddr;
    const freqMhz = rfFreqHz / 1_000_000;

    // Band tracking filter & RF mux selection from librtlsdr tuner_r82xx.c
    let openD = 0x08;
    let rfMuxPloy = 0x02;
    let tfC = 0xdf;

    if (freqMhz >= 588) {
      openD = 0x00;
      rfMuxPloy = 0x80; // HPF high band
      tfC = 0x00;
    } else if (freqMhz >= 310) {
      openD = 0x00;
      rfMuxPloy = 0x41; // BPF mid band
      tfC = freqMhz >= 450 ? 0x00 : 0x08;
    } else {
      openD = 0x08;
      rfMuxPloy = 0x02; // LPF low band
      if (freqMhz < 50) tfC = 0xdf;
      else if (freqMhz < 65) tfC = 0xbe;
      else if (freqMhz < 90) tfC = 0x9b;
      else if (freqMhz < 120) tfC = 0x8a;
      else if (freqMhz < 180) tfC = 0x4b;
      else if (freqMhz < 250) tfC = 0x0b;
      else tfC = 0x08;
    }

    await this.r82WriteMasked(i2c, 0x17, openD, 0x08);
    await this.r82WriteMasked(i2c, 0x1a, rfMuxPloy, 0xc3);
    await this.r82WriteMasked(i2c, 0x1b, tfC, 0xff);
  }

  private async tuneR82xxPll(loFreqHz: number): Promise<void> {
    const profile = TUNER_PROFILES[this.tuner];
    const i2c = profile.i2cAddr;

    // Enable PLL auto-tune (0x1a[3:2]=0) and nominal VCO current (0x12[7:5]=0x80)
    await this.r82WriteMasked(i2c, 0x1a, 0x00, 0x0c);
    await this.r82WriteMasked(i2c, 0x12, 0x80, 0xe0);

    let mixDiv = 2;
    let divNum = 0;
    const vcoMin = 1_770_000_000;
    while (mixDiv <= 64 && loFreqHz * mixDiv < vcoMin) {
      mixDiv <<= 1;
      divNum++;
    }

    const writePllParams = async (dNum: number) => {
      const mDiv = 2 << dNum;
      const vcoFreq = loFreqHz * mDiv;
      const twoXtal = 2 * RTL_XTAL_FREQ;
      let nint = Math.floor(vcoFreq / twoXtal);
      const rem = vcoFreq % twoXtal;
      let sdm = Math.floor((rem * 65536 + RTL_XTAL_FREQ) / twoXtal);
      if (sdm >= 65536) {
        nint += 1;
        sdm = 0;
      }

      const ni = Math.floor((nint - 13) / 4);
      const si = (nint - 13) % 4;

      await this.r82WriteMasked(i2c, 0x10, (dNum & 0x07) << 5, 0xe0);
      await this.r82WriteMasked(i2c, 0x12, sdm === 0 ? 0x08 : 0x00, 0x08);
      await this.r82WriteMasked(i2c, 0x14, ((si & 0x03) << 6) | (ni & 0x3f), 0xff);
      await this.r82WriteMasked(i2c, 0x15, sdm & 0xff, 0xff);
      await this.r82WriteMasked(i2c, 0x16, (sdm >> 8) & 0xff, 0xff);
    };

    await writePllParams(divNum);

    // Check VCO fine-tune lock status (data[4] bit-reversed from I2C reg 0x00..0x04)
    try {
      const status = await this.i2cReadDirect(i2c, 5);
      if (status.length >= 5) {
        const b = status[4];
        const rev4 =
          ((b & 0x01) << 7) |
          ((b & 0x02) << 5) |
          ((b & 0x04) << 3) |
          ((b & 0x08) << 1) |
          ((b & 0x10) >> 1) |
          ((b & 0x20) >> 3) |
          ((b & 0x40) >> 5) |
          ((b & 0x80) >> 7);
        const vcoFineTune = (rev4 & 0x30) >> 4;
        const vcoPowerRef = this.tuner === 'R828D' ? 1 : 2;
        if (vcoFineTune > vcoPowerRef && divNum > 0) {
          await writePllParams(divNum - 1);
        } else if (vcoFineTune < vcoPowerRef && divNum < 5) {
          await writePllParams(divNum + 1);
        }
      }
    } catch {
      // Non-fatal if status read skipped
    }
  }

  public async setTunerGain(gainMode: 'manual' | 'agc', gainDb: number): Promise<void> {
    if (this.tuner !== 'R820T' && this.tuner !== 'R820T2' && this.tuner !== 'R828D') {
      return;
    }
    const profile = TUNER_PROFILES[this.tuner];
    await this.setI2cRepeater(true);
    try {
      if (gainMode === 'agc') {
        await this.r82WriteMasked(profile.i2cAddr, 0x05, 0x00, 0x1f); // LNA Auto
        await this.r82WriteMasked(profile.i2cAddr, 0x07, 0x10, 0x1f); // Mixer Auto
      } else {
        const idx = Math.max(0, Math.min(28, Math.round((gainDb / 49.6) * 28)));
        const lnaGain = Math.min(15, Math.floor(idx * 0.55));
        const mixerGain = Math.min(15, idx - lnaGain);
        await this.r82WriteMasked(profile.i2cAddr, 0x05, 0x10 | lnaGain, 0x1f);
        await this.r82WriteMasked(profile.i2cAddr, 0x07, mixerGain, 0x1f);
      }
    } finally {
      await this.setI2cRepeater(false);
    }
  }

  public async setRtlAgc(enabled: boolean): Promise<void> {
    await this.writeDemodReg(0, 0x19, enabled ? 0x25 : 0x05, 1);
  }

  public async setDirectSampling(mode: DirectSamplingMode): Promise<void> {
    if (mode === 0) {
      await this.writeDemodReg(0, 0x05, 0x00, 1);
      await this.writeDemodReg(1, 0x15, this.tuner === 'R820T' || this.tuner === 'R820T2' || this.tuner === 'R828D' ? 0x01 : 0x00, 1);
    } else {
      await this.writeDemodReg(0, 0x05, mode === 1 ? 0x01 : 0x02, 1);
      await this.writeDemodReg(1, 0x15, 0x01, 1);
    }
  }

  public async setBiasTee(enabled: boolean): Promise<void> {
    const gpd = await this.readReg(BLOCK_SYS, SYS_GPD, 1);
    await this.writeReg(BLOCK_SYS, SYS_GPD, gpd & ~0x01, 1);
    const gpoe = await this.readReg(BLOCK_SYS, SYS_GPOE, 1);
    await this.writeReg(BLOCK_SYS, SYS_GPOE, gpoe | 0x01, 1);
    const gpo = await this.readReg(BLOCK_SYS, SYS_GPO, 1);
    await this.writeReg(BLOCK_SYS, SYS_GPO, enabled ? gpo | 0x01 : gpo & ~0x01, 1);
  }

  public async startBulkStream(onIqBytes: (bytes: Uint8Array) => void, onError: (msg: string) => void): Promise<void> {
    if (this.streaming) return;
    this.streaming = true;
    this.abortController = new AbortController();

    // Reset USB endpoint buffer before streaming
    await this.writeReg(BLOCK_USB, USB_EPA_CTL, 0x1002, 2);
    await this.writeReg(BLOCK_USB, USB_EPA_CTL, 0x0000, 2);
    await this.writeReg(BLOCK_SYS, SYS_SYSINTE, 0x00, 1);

    const transferLoop = async () => {
      // Queue 3 concurrent 64 KB bulk IN transfers so USB FIFO never stalls between JS frames
      const queueDepth = 3;
      const chunkBytes = 65536;
      const pending: Array<Promise<{ data?: DataView; status: string }>> = [];

      for (let i = 0; i < queueDepth; i++) {
        pending.push(this.device.transferIn(1, chunkBytes));
      }

      while (this.streaming && !this.abortController?.signal.aborted) {
        try {
          const nextPromise = pending.shift()!;
          // Immediately replenish queue before awaiting/processing to keep host controller busy
          if (this.streaming && !this.abortController?.signal.aborted) {
            pending.push(this.device.transferIn(1, chunkBytes));
          }
          const result = await nextPromise;
          if (result.status === 'ok' && result.data && result.data.byteLength > 0) {
            onIqBytes(new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.byteLength));
          }
        } catch (err) {
          if (this.streaming) {
            onError(err instanceof Error ? err.message : 'Flujo USB interrumpido');
            this.streaming = false;
          }
          break;
        }
      }
    };

    transferLoop().catch(() => {});
  }

  public stopBulkStream(): void {
    this.streaming = false;
    this.abortController?.abort();
    this.abortController = null;
  }

  public async close(): Promise<void> {
    this.stopBulkStream();
    try {
      await this.device.releaseInterface(0);
    } catch {
      // Ignore
    }
    try {
      await this.device.close();
    } catch {
      // Ignore
    }
  }
}

export async function connectRtlSdrViaWebUsb(
  preferredTuner: RtlTunerType = 'AUTO',
): Promise<{ handle?: WebUsbDeviceHandle; error?: string }> {
  if (typeof navigator === 'undefined' || !('usb' in navigator)) {
    return {
      error:
        'WebUSB no está disponible en este navegador. Usa Chrome, Edge o Android Chromium sobre HTTPS, o conecta un servidor rtl_tcp / SDR++ vía WebSocket.',
    };
  }

  try {
    const usbNav = navigator as Navigator & {
      usb: {
        requestDevice: (opts: {
          filters: Array<{ vendorId: number; productId?: number }>;
        }) => Promise<WebUsbDevice>;
      };
    };

    const usbDevice = await usbNav.usb.requestDevice({
      filters: RTL_WEBUSB_FILTERS,
    });

    const known = lookupUsbModelName(usbDevice.vendorId, usbDevice.productId);
    const controller = new Rtl2832uController(usbDevice);

    try {
      await controller.openAndClaim();
    } catch (claimErr) {
      const msg = claimErr instanceof Error ? claimErr.message : String(claimErr);
      return {
        error: `Dispositivo reconocido (${usbDevice.productName || known?.name || 'RTL2832U'}), pero el sistema operativo bloqueó la interfaz USB (${msg}). En Windows instala el driver WinUSB con Zadig; en Linux descarga el módulo dvb_usb_rtl28xxu.`,
      };
    }

    let detectedTuner: Exclude<RtlTunerType, 'AUTO'> = known?.likelyTuner || 'R820T2';
    try {
      detectedTuner = await controller.initialize(preferredTuner);
    } catch (initErr) {
      const msg = initErr instanceof Error ? initErr.message : String(initErr);
      await controller.close();
      return {
        error: `Interfaz USB abierta (${usbDevice.productName || known?.name || 'RTL2832U'}), pero falló la inicialización de registros del demodulador (${msg}). Desconecta y reconecta el receptor o usa un puerto USB directo.`,
      };
    }

    return {
      handle: {
        usbDevice,
        modelName: usbDevice.productName || known?.name || 'RTL-SDR USB',
        serial: usbDevice.serialNumber || `USB-${usbDevice.vendorId.toString(16)}:${usbDevice.productId.toString(16)}`,
        detectedTuner,
        controller,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('no device selected') || msg.toLowerCase().includes('cancelled')) {
      return { error: 'Selección de dispositivo RTL-SDR cancelada.' };
    }
    if (msg.toLowerCase().includes('permissions policy') || msg.toLowerCase().includes('disallowed')) {
      return {
        error:
          'La política de permisos del iframe actual bloquea WebUSB directo. Abre la app en una ventana dedicada o conecta mediante puente WebSocket rtl_tcp / SDR++.',
      };
    }
    return { error: `Error al abrir RTL-SDR USB: ${msg}` };
  }
}
