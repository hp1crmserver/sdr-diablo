// Client for WebSocket-bridged rtl_tcp / SDR++ Server streams
// Standard rtl_tcp command format: 1 byte command + 4 bytes big-endian uint32 parameter

const CMD_SET_FREQ = 0x01;
const CMD_SET_SAMPLE_RATE = 0x02;
const CMD_SET_GAIN_MODE = 0x03;
const CMD_SET_GAIN = 0x04;
const CMD_SET_FREQ_CORRECTION = 0x05;
const CMD_SET_RTL_AGC = 0x08;
const CMD_SET_DIRECT_SAMPLING = 0x09;
const CMD_SET_OFFSET_TUNING = 0x0a;
const CMD_SET_BIAS_TEE = 0x0e;

export class WsRtlTcpClient {
  private ws: WebSocket | null = null;

  public connect(
    endpoint: string,
    callbacks: {
      onOpen: (headerInfo?: string) => void;
      onIqBytes: (bytes: Uint8Array) => void;
      onError: (msg: string) => void;
      onClose: () => void;
    },
  ): void {
    this.disconnect();
    let headerParsed = false;

    try {
      const ws = new WebSocket(endpoint);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      ws.onopen = () => {
        callbacks.onOpen('Conectado a servidor rtl_tcp / SDR++');
      };

      ws.onmessage = (event) => {
        if (!(event.data instanceof ArrayBuffer)) return;
        const view = new Uint8Array(event.data);
        // rtl_tcp sends a 12-byte magic header starting with 'RTL0'
        if (!headerParsed && view.length >= 12 && view[0] === 0x52 && view[1] === 0x54 && view[2] === 0x4c && view[3] === 0x30) {
          headerParsed = true;
          if (view.length > 12) {
            callbacks.onIqBytes(view.subarray(12));
          }
          return;
        }
        headerParsed = true;
        if (view.length > 0) {
          callbacks.onIqBytes(view);
        }
      };

      ws.onerror = () => {
        callbacks.onError(`No se pudo conectar al servidor I/Q en ${endpoint}`);
      };

      ws.onclose = () => {
        this.ws = null;
        callbacks.onClose();
      };
    } catch (err) {
      callbacks.onError(err instanceof Error ? err.message : 'Error de conexión WebSocket');
    }
  }

  private sendCommand(cmd: number, param: number): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const buf = new ArrayBuffer(5);
    const dv = new DataView(buf);
    dv.setUint8(0, cmd);
    dv.setInt32(1, Math.round(param), false);
    this.ws.send(buf);
  }

  public setFrequency(hz: number): void {
    this.sendCommand(CMD_SET_FREQ, hz);
  }

  public setSampleRate(hz: number): void {
    this.sendCommand(CMD_SET_SAMPLE_RATE, hz);
  }

  public setGainMode(manual: boolean): void {
    this.sendCommand(CMD_SET_GAIN_MODE, manual ? 1 : 0);
  }

  public setGain(gainDb: number): void {
    // rtl_tcp expects tenths of dB
    this.sendCommand(CMD_SET_GAIN, Math.round(gainDb * 10));
  }

  public setFreqCorrection(ppm: number): void {
    this.sendCommand(CMD_SET_FREQ_CORRECTION, ppm);
  }

  public setRtlAgc(enabled: boolean): void {
    this.sendCommand(CMD_SET_RTL_AGC, enabled ? 1 : 0);
  }

  public setDirectSampling(mode: 0 | 1 | 2): void {
    this.sendCommand(CMD_SET_DIRECT_SAMPLING, mode);
  }

  public setOffsetTuning(enabled: boolean): void {
    this.sendCommand(CMD_SET_OFFSET_TUNING, enabled ? 1 : 0);
  }

  public setBiasTee(enabled: boolean): void {
    this.sendCommand(CMD_SET_BIAS_TEE, enabled ? 1 : 0);
  }

  public disconnect(): void {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
  }
}
