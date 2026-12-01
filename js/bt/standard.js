// Standard-GATT-Dienste der Bluetooth SIG für beliebige BLE-Geräte (Zubehör, Sensoren):
//   Battery Service 0x180F → Battery Level 0x2A19 (lesen, meist auch Benachrichtigung; Wert 0–100 %)
//   Device Information 0x180A → Hersteller 0x2A29, Modellnummer 0x2A24, Firmware 0x2A26, Software 0x2A28
// Keine herstellerspezifischen Befehle – nur, was der Standard offenlegt.

export const STD = Object.freeze({
  battery: '0000180f-0000-1000-8000-00805f9b34fb',
  batteryLevel: '00002a19-0000-1000-8000-00805f9b34fb',
  deviceInfo: '0000180a-0000-1000-8000-00805f9b34fb',
  manufacturer: '00002a29-0000-1000-8000-00805f9b34fb',
  model: '00002a24-0000-1000-8000-00805f9b34fb',
  firmware: '00002a26-0000-1000-8000-00805f9b34fb',
  software: '00002a28-0000-1000-8000-00805f9b34fb',
});

const text = (bytes) => { try { return new TextDecoder().decode(bytes).replace(/\0+$/, '').trim(); } catch { return String.fromCharCode(...bytes).trim(); } };

/** Liest Geräteinfo und Akku über Standarddienste. Fehlt ein Dienst, bleibt der Wert leer – kein Fehler. */
export class StandardDriver {
  static kind = 'standard';
  static displayName = 'Bluetooth-Gerät (Standarddienste)';
  static matches() { return true; }

  constructor(link, emit) {
    this.link = link;
    this.emit = emit;
    this.state = { battery: null };
    this.feat = [];
  }

  get features() { return this.feat; }
  get video() { return null; }

  async init() {
    const out = { model: null, firmware: null, manufacturer: null };
    const tryRead = async (svc, ch) => { try { return text(await this.link.read(svc, ch)); } catch { return null; } };
    out.manufacturer = await tryRead(STD.deviceInfo, STD.manufacturer);
    out.model = await tryRead(STD.deviceInfo, STD.model);
    out.firmware = (await tryRead(STD.deviceInfo, STD.firmware)) || (await tryRead(STD.deviceInfo, STD.software));
    if (out.manufacturer || out.model || out.firmware) this.feat.push('deviceInfo');
    try {
      const v = await this.link.read(STD.battery, STD.batteryLevel);
      if (v && v.length) { this.state.battery = Math.min(100, v[0]); this.feat.push('battery'); }
      try { await this.link.notify(STD.battery, STD.batteryLevel, (b) => { if (b && b.length) { this.state.battery = Math.min(100, b[0]); this.emit({ battery: this.state.battery }); } }); } catch { /* nur lesbar */ }
    } catch { /* kein Akkudienst */ }
    this.emit({ battery: this.state.battery });
    return { model: [out.manufacturer, out.model].filter(Boolean).join(' ') || null, firmware: out.firmware };
  }

  async command(type) {
    if (type === 'refreshStatus' && this.feat.includes('battery')) {
      const v = await this.link.read(STD.battery, STD.batteryLevel);
      this.state.battery = v?.length ? Math.min(100, v[0]) : null;
      this.emit({ battery: this.state.battery });
      return { ok: true, status: 0, text: 'Erfolg' };
    }
    throw new Error(`Nicht unterstützt: ${type}`);
  }

  close() {}
}
