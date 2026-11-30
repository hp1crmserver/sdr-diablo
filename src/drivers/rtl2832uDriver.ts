import { DirectSamplingMode, RtlTunerType } from '../types/sdr';
import { lookupUsbModelName, RTL_WEBUSB_FILTERS } from './rtlDeviceCatalog';
import { TUNER_PROFILES } from './tunerDrivers';

// USB Register Blocks (librtlsdr)
const BLOCK_DEMOD = 0;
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
  ) => Promise<{ status: string }>;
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
  private streaming = false;
  private abortController: AbortController | null = null;

  constructor(device: WebUsbDevice) {
    this.device = device;
  }

  public getTuner(): Exclude<RtlTunerType, 'AUTO'> {
    return this.tuner;
  }

  private async ctrlWrite(block: number, addr: number, data: Uint8Array): Promise<void> {
    await this.device.controlTransferOut(
      {
        requestType: 'vendor',
        recipient: 'device',
        request: 0,
        value: addr,
        index: (block << 8) | 0x10,
      },
      data.buffer as ArrayBuffer,
    );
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
    return res.data ? new Uint8Array(res.data.buffer) : new Uint8Array(len);
  }

  private async writeReg(block: number, addr: number, val: number, len: number): Promise<void> {
    const buf = new Uint8Array(len);
    if (len === 1) {
      buf[0] = val & 0xff;
    } else {
      buf[0] = (val >> 8) & 0xff;
      buf[1] = val & 0xff;
    }
    await this.ctrlWrite(block, addr, buf);
  }

  private async readReg(block: number, addr: number, len: number): Promise<number> {
    const data = await this.ctrlRead(block, addr, len);
    if (len === 1) return data[0] ?? 0;
    return ((data[1] ?? 0) << 8) | (data[0] ?? 0);
  }

  private async writeDemodReg(page: number, addr: number, val: number, len: number): Promise<void> {
    const buf = new Uint8Array(len);
    if (len === 1) {
      buf[0] = val & 0xff;
    } else {
      buf[0] = (val >> 8) & 0xff;
      buf[1] = val & 0xff;
    }
    await this.ctrlWrite(page, (addr << 8) | 0x20, buf);
    await this.ctrlRead(0x0a, 0x01, 1);
  }

  private async setI2cRepeater(on: boolean): Promise<void> {
    await this.writeDemodReg(1, 0x01, on ? 0x18 : 0x10, 1);
  }

  private async i2cReadReg(i2cAddr: number, reg: number): Promise<number> {
    await this.ctrlWrite(BLOCK_I2C, i2cAddr, new Uint8Array([reg]));
    const res = await this.ctrlRead(BLOCK_I2C, i2cAddr, 1);
    return res[0] ?? 0;
  }

  private async i2cWriteReg(i2cAddr: number, reg: number, val: number): Promise<void> {
    await this.ctrlWrite(BLOCK_I2C, i2cAddr, new Uint8Array([reg, val]));
  }

  public async initialize(preferredTuner: RtlTunerType = 'AUTO'): Promise<Exclude<RtlTunerType, 'AUTO'>> {
    if (!this.device.opened) {
      await this.device.open();
    }
    if (this.device.configuration === null) {
      await this.device.selectConfiguration(1);
    }
    await this.device.claimInterface(0);

    // Baseband initialization sequence (librtlsdr init_baseband)
    await this.writeReg(BLOCK_USB, USB_SYSCTL, 0x09, 1);
    await this.writeReg(BLOCK_USB, USB_EPA_MAXPKT, 0x0002, 2);
    await this.writeReg(BLOCK_USB, USB_EPA_CTL, 0x1002, 2);

    await this.writeReg(BLOCK_SYS, SYS_DEMOD_CTL_1, 0x22, 1);
    await this.writeReg(BLOCK_SYS, SYS_DEMOD_CTL, 0xe8, 1);

    await this.writeDemodReg(1, 0x01, 0x14, 1);
    await this.writeDemodReg(1, 0x01, 0x10, 1);
    await this.writeDemodReg(1, 0x15, 0x00, 1);
    await this.writeDemodReg(1, 0x16, 0x00, 2);
    await this.writeDemodReg(1, 0x19, 0x05, 1);
    await this.writeDemodReg(0, 0x19, 0x25, 1);

    // Probe connected RF tuner over I2C repeater
    if (preferredTuner !== 'AUTO') {
      this.tuner = preferredTuner;
    } else {
      this.tuner = await this.probeTuner();
    }

    // Configure IF frequency for R820T / R820T2 / R828D (3.57 MHz IF) or Zero-IF for E4000/FCxxxx
    if (this.tuner === 'R820T' || this.tuner === 'R820T2' || this.tuner === 'R828D') {
      await this.setIfFreq(3_570_000);
      await this.writeDemodReg(1, 0xb1, 0x1a, 1);
    } else {
      await this.setIfFreq(0);
      await this.writeDemodReg(1, 0xb1, 0x1b, 1);
    }

    return this.tuner;
  }

  private async probeTuner(): Promise<Exclude<RtlTunerType, 'AUTO'>> {
    await this.setI2cRepeater(true);
    try {
      const order: Array<Exclude<RtlTunerType, 'AUTO' | 'DIRECT_SAMPLING'>> = [
        'R820T2',
        'R828D',
        'E4000',
        'FC0013',
        'FC0012',
        'FC2580',
      ];
      for (const candidate of order) {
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
    // Reset demodulator after changing rate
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
        await this.tuneR82xxPll(targetRf + 3_570_000);
      } else {
        // Basic I2C write placeholder for legacy tuners (E4000 / FC0012 / FC0013 / FC2580)
        const profile = TUNER_PROFILES[this.tuner];
        const mhz = Math.round(targetRf / 1_000_000) & 0xff;
        await this.i2cWriteReg(profile.i2cAddr, 0x0a, mhz);
      }
    } finally {
      await this.setI2cRepeater(false);
    }
  }

  private async tuneR82xxPll(loFreqHz: number): Promise<void> {
    const profile = TUNER_PROFILES[this.tuner];
    const i2c = profile.i2cAddr;
    let mixDiv = 2;
    let divNum = 0;
    const vcoMin = 1_770_000_000;
    while (mixDiv <= 64 && loFreqHz * mixDiv < vcoMin) {
      mixDiv <<= 1;
      divNum++;
    }
    const vcoFreq = loFreqHz * mixDiv;
    const nint = Math.floor(vcoFreq / (2 * RTL_XTAL_FREQ));
    const sdm = Math.floor(((vcoFreq % (2 * RTL_XTAL_FREQ)) * 65536) / (2 * RTL_XTAL_FREQ));

    const ni = Math.floor((nint - 13) / 4);
    const si = (nint - 13) % 4;

    await this.i2cWriteReg(i2c, 0x10, (divNum << 5) | 0x10);
    await this.i2cWriteReg(i2c, 0x14, (si << 6) | (ni & 0x3f));
    await this.i2cWriteReg(i2c, 0x15, sdm & 0xff);
    await this.i2cWriteReg(i2c, 0x16, (sdm >> 8) & 0xff);
  }

  public async setTunerGain(gainMode: 'manual' | 'agc', gainDb: number): Promise<void> {
    if (this.tuner !== 'R820T' && this.tuner !== 'R820T2' && this.tuner !== 'R828D') {
      return;
    }
    const profile = TUNER_PROFILES[this.tuner];
    await this.setI2cRepeater(true);
    try {
      if (gainMode === 'agc') {
        await this.i2cWriteReg(profile.i2cAddr, 0x05, 0x00); // LNA Auto
        await this.i2cWriteReg(profile.i2cAddr, 0x07, 0x10); // Mixer Auto
      } else {
        const idx = Math.max(0, Math.min(28, Math.round((gainDb / 49.6) * 28)));
        const lnaGain = Math.min(15, Math.floor(idx * 0.55));
        const mixerGain = Math.min(15, idx - lnaGain);
        await this.i2cWriteReg(profile.i2cAddr, 0x05, 0x10 | lnaGain);
        await this.i2cWriteReg(profile.i2cAddr, 0x07, mixerGain);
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
      await this.writeDemodReg(1, 0x15, 0x00, 1);
    } else {
      // Enable I (1) or Q (2) direct ADC sampling
      await this.writeDemodReg(0, 0x05, mode === 1 ? 0x01 : 0x02, 1);
      await this.writeDemodReg(1, 0x15, 0x01, 1);
    }
  }

  public async setBiasTee(enabled: boolean): Promise<void> {
    // RTL-SDR Blog V3 / V4 uses GPIO0 for 4.5V Bias-T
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
      while (this.streaming && !this.abortController?.signal.aborted) {
        try {
          const result = await this.device.transferIn(1, 16384);
          if (result.status === 'ok' && result.data && result.data.byteLength > 0) {
            onIqBytes(new Uint8Array(result.data.buffer));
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

    let detectedTuner: Exclude<RtlTunerType, 'AUTO'> = known?.likelyTuner || 'R820T2';
    try {
      detectedTuner = await controller.initialize(preferredTuner);
    } catch (initErr) {
      const msg = initErr instanceof Error ? initErr.message : String(initErr);
      return {
        error: `Dispositivo reconocido (${usbDevice.productName || known?.name || 'RTL2832U'}), pero el sistema operativo bloqueó la interfaz USB (${msg}). En Windows instala el driver WinUSB con Zadig; en Linux descarga el módulo dvb_usb_rtl28xxu.`,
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
