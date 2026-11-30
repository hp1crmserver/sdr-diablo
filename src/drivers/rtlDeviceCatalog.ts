// Complete USB Vendor/Product ID catalog from librtlsdr for all known RTL2832U SDR models

export interface RtlUsbHardwareEntry {
  vendorId: number;
  productId: number;
  name: string;
  likelyTuner?: 'R820T2' | 'R828D' | 'E4000' | 'FC0012' | 'FC0013' | 'FC2580';
}

export const RTL_USB_KNOWN_DEVICES: RtlUsbHardwareEntry[] = [
  { vendorId: 0x0bda, productId: 0x2832, name: 'Generic RTL2832U (e.g. NooElec / DVB-T)', likelyTuner: 'R820T2' },
  { vendorId: 0x0bda, productId: 0x2838, name: 'RTL2832U / RTL-SDR Blog V3 / V4 / NooElec NESDR', likelyTuner: 'R820T2' },
  { vendorId: 0x0ccd, productId: 0x00a9, name: 'Terratec Cinergy T Stick Black (rev 1)', likelyTuner: 'E4000' },
  { vendorId: 0x0ccd, productId: 0x00b3, name: 'Terratec NOXON DAB/DAB+ USB Dongle (rev 1)', likelyTuner: 'E4000' },
  { vendorId: 0x0ccd, productId: 0x00b4, name: 'Terratec Deutschlandradio DAB Stick', likelyTuner: 'E4000' },
  { vendorId: 0x0ccd, productId: 0x00b5, name: 'Terratec NOXON DAB Stick - Radio Energy', likelyTuner: 'E4000' },
  { vendorId: 0x0ccd, productId: 0x00b7, name: 'Terratec Media Broadcast DAB Stick', likelyTuner: 'E4000' },
  { vendorId: 0x0ccd, productId: 0x00b8, name: 'Terratec BR DAB Stick', likelyTuner: 'E4000' },
  { vendorId: 0x0ccd, productId: 0x00b9, name: 'Terratec WDR DAB Stick', likelyTuner: 'E4000' },
  { vendorId: 0x0ccd, productId: 0x00c0, name: 'Terratec MuellerVerlag DAB Stick', likelyTuner: 'E4000' },
  { vendorId: 0x0ccd, productId: 0x00c6, name: 'Terratec Fraunhofer DAB Stick', likelyTuner: 'E4000' },
  { vendorId: 0x0ccd, productId: 0x00d3, name: 'Terratec Cinergy T Stick RC (Rev.3)', likelyTuner: 'E4000' },
  { vendorId: 0x0ccd, productId: 0x00d7, name: 'Terratec T Stick PLUS', likelyTuner: 'E4000' },
  { vendorId: 0x0ccd, productId: 0x00e0, name: 'Terratec NOXON DAB/DAB+ USB Dongle (rev 2)', likelyTuner: 'E4000' },
  { vendorId: 0x185b, productId: 0x0620, name: 'Compro Videomate U620F', likelyTuner: 'E4000' },
  { vendorId: 0x185b, productId: 0x0650, name: 'Compro Videomate U650F', likelyTuner: 'E4000' },
  { vendorId: 0x185b, productId: 0x0680, name: 'Compro Videomate U680F', likelyTuner: 'E4000' },
  { vendorId: 0x1f4d, productId: 0xa803, name: 'GIGABYTE GT-U7300', likelyTuner: 'FC0012' },
  { vendorId: 0x1f4d, productId: 0xb803, name: 'DIKOM USB-DVBT HD', likelyTuner: 'FC0012' },
  { vendorId: 0x1f4d, productId: 0xc803, name: 'Peak 102569AGPK', likelyTuner: 'FC0012' },
  { vendorId: 0x1f4d, productId: 0xd286, name: 'Sveon STV20 DVB-T USB & FM', likelyTuner: 'FC0012' },
  { vendorId: 0x1f4d, productId: 0xd803, name: 'GTek T803', likelyTuner: 'FC0012' },
  { vendorId: 0x1f4d, productId: 0xc280, name: 'Lifeview LV5TDeluxe', likelyTuner: 'FC0012' },
  { vendorId: 0x1b80, productId: 0xd393, name: 'MyGica TD312', likelyTuner: 'FC0012' },
  { vendorId: 0x1b80, productId: 0xd394, name: 'PROlectrix DV107669', likelyTuner: 'FC0012' },
  { vendorId: 0x1b80, productId: 0xd395, name: 'Sveon STV21', likelyTuner: 'FC0012' },
  { vendorId: 0x1b80, productId: 0xd397, name: 'Sveon STV27', likelyTuner: 'FC0013' },
  { vendorId: 0x1b80, productId: 0xd398, name: 'Turbox Twister DVB-T', likelyTuner: 'FC0013' },
  { vendorId: 0x1b80, productId: 0xd39d, name: 'MSI DIGIVOX Micro HD', likelyTuner: 'FC0013' },
  { vendorId: 0x1b80, productId: 0xd3a4, name: 'Twintech UT-40', likelyTuner: 'FC0013' },
  { vendorId: 0x1b80, productId: 0xd3a8, name: 'Genius TVGo DVB-T03 USB dongle (Ver. B)', likelyTuner: 'FC0013' },
  { vendorId: 0x1b80, productId: 0xd3af, name: 'SVEON STV20', likelyTuner: 'FC0013' },
  { vendorId: 0x1d19, productId: 0x1101, name: 'Dexatek DK DVB-T Dongle (Logilink VG0002A)', likelyTuner: 'FC2580' },
  { vendorId: 0x1d19, productId: 0x1102, name: 'Dexatek DK DVB-T Dongle (MSI DigiVox mini II V3.0)', likelyTuner: 'FC2580' },
  { vendorId: 0x1d19, productId: 0x1103, name: 'Dexatek Technology Ltd. DK 5217 DVB-T Dongle', likelyTuner: 'FC2580' },
  { vendorId: 0x1d19, productId: 0x1104, name: 'MSI DigiVox Micro HD', likelyTuner: 'FC2580' },
  { vendorId: 0x0413, productId: 0x6680, name: 'Leadtek WinFast DTV Dongle mini D', likelyTuner: 'FC0012' },
  { vendorId: 0x0413, productId: 0x6f0f, name: 'Leadtek WinFast DTV Dongle mini D (Rev B)', likelyTuner: 'FC0013' },
  { vendorId: 0x0458, productId: 0x707f, name: 'Genius TVGo DVB-T03 USB dongle', likelyTuner: 'FC0012' },
  { vendorId: 0x15f4, productId: 0x0131, name: 'Astrometa DVB-T/T2 (RTL2832U + R828D)', likelyTuner: 'R828D' },
  { vendorId: 0x15f4, productId: 0x0133, name: 'HanfTek DAB+FM+DVB-T', likelyTuner: 'R820T2' },
  { vendorId: 0x14aa, productId: 0x0620, name: 'Hama nano', likelyTuner: 'E4000' },
  { vendorId: 0x14aa, productId: 0x0621, name: 'Sweex DVB-T USB', likelyTuner: 'FC0012' },
];

export const RTL_WEBUSB_FILTERS = RTL_USB_KNOWN_DEVICES.map((d) => ({
  vendorId: d.vendorId,
  productId: d.productId,
}));

export function lookupUsbModelName(vendorId: number, productId: number): RtlUsbHardwareEntry | undefined {
  return RTL_USB_KNOWN_DEVICES.find(
    (d) => d.vendorId === vendorId && d.productId === productId,
  );
}
