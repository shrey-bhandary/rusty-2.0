// Offline Web Bluetooth (BLE) controller for Rusty 2.0 ESP32
// Works natively in Chrome on Android/Desktop, and in Bluefy on iOS/iPadOS.

export const DEFAULT_BLE_CONFIG = Object.freeze({
  serviceUuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART Service (widely supported on ESP32)
  txCharUuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',  // Write to ESP32
  rxCharUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',  // Notify from ESP32
  devicePrefix: 'Rusty'
});

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function createBleController({ onStatus = () => {}, onTelemetry = () => {} } = {}) {
  let device = null;
  let server = null;
  let txChar = null;
  let rxChar = null;
  let connected = false;
  let lastSendAt = 0;
  let writing = false;
  let config = { ...DEFAULT_BLE_CONFIG };

  function loadConfig() {
    try {
      const saved = JSON.parse(localStorage.getItem('rusty-ble-config') || 'null');
      if (saved && typeof saved === 'object') config = { ...DEFAULT_BLE_CONFIG, ...saved };
    } catch {}
    return config;
  }

  function saveConfig(next) {
    config = { ...config, ...next };
    try { localStorage.setItem('rusty-ble-config', JSON.stringify(config)); } catch {}
    return config;
  }

  function isSupported() {
    return typeof navigator !== 'undefined' && Boolean(navigator.bluetooth);
  }

  async function connect(customConfig = null) {
    if (customConfig) saveConfig(customConfig);
    else loadConfig();

    if (!isSupported()) {
      onStatus({
        connected: false,
        message: 'Web Bluetooth unavailable in this browser. Use Chrome on Android/Desktop or Bluefy on iOS.'
      });
      return false;
    }

    try {
      onStatus({ connected: false, message: 'Scanning for ESP32 via Bluetooth…' });
      const filters = config.devicePrefix
        ? [{ namePrefix: config.devicePrefix }, { services: [config.serviceUuid] }]
        : [{ services: [config.serviceUuid] }];

      device = await navigator.bluetooth.requestDevice({
        filters,
        optionalServices: [config.serviceUuid]
      }).catch(() => navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: [config.serviceUuid]
      }));

      device.addEventListener('gattserverdisconnected', () => {
        connected = false;
        txChar = null;
        rxChar = null;
        onStatus({ connected: false, message: 'ESP32 Bluetooth disconnected.' });
      });

      server = await device.gatt.connect();
      const service = await server.getPrimaryService(config.serviceUuid);
      txChar = await service.getCharacteristic(config.txCharUuid);

      try {
        rxChar = await service.getCharacteristic(config.rxCharUuid);
        await rxChar.startNotifications();
        rxChar.addEventListener('characteristicvaluechanged', e => {
          const raw = decoder.decode(e.target.value).trim();
          try { onTelemetry(JSON.parse(raw)); }
          catch { onTelemetry({ raw }); }
        });
      } catch {
        // Telemetry characteristic is optional
      }

      connected = true;
      onStatus({ connected: true, deviceName: device.name || 'ESP32', message: `Connected to ${device.name || 'ESP32'} (Offline BLE)` });
      return true;
    } catch (err) {
      connected = false;
      onStatus({ connected: false, message: err?.message || 'Bluetooth connection cancelled.' });
      return false;
    }
  }

  function disconnect() {
    try { device?.gatt?.disconnect(); } catch {}
    connected = false;
    txChar = null;
    rxChar = null;
    onStatus({ connected: false, message: 'Disconnected from ESP32.' });
  }

  async function writeLine(payload, force = false) {
    if (!connected || !txChar) return false;
    const now = Date.now();
    if (!force && (writing || now - lastSendAt < 45)) return false;
    writing = true;
    lastSendAt = now;
    try {
      const bytes = encoder.encode(`${payload}\n`);
      if (txChar.properties?.writeWithoutResponse && txChar.writeValueWithoutResponse) {
        await txChar.writeValueWithoutResponse(bytes);
      } else {
        await txChar.writeValue(bytes);
      }
      return true;
    } catch {
      return false;
    } finally {
      writing = false;
    }
  }

  // Differential drive: x (-1..1 turn), y (-1..1 forward/back), speedCap (0.2..1)
  function sendDrive(x, y, speedCap = 0.7) {
    const cap = Math.max(0.15, Math.min(1, speedCap));
    const left = Math.max(-1, Math.min(1, y + x)) * cap;
    const right = Math.max(-1, Math.min(1, y - x)) * cap;
    const l = Math.round(left * 255);
    const r = Math.round(right * 255);
    return writeLine(`D:${l},${r}`);
  }

  function emergencyStop() {
    return writeLine('STOP', true);
  }

  function sendGesture(gesture) {
    return writeLine(`G:${gesture}`, true);
  }

  function sendMode(mode) {
    return writeLine(`M:${mode}`, true);
  }

  loadConfig();
  return {
    isSupported,
    isConnected: () => connected,
    getConfig: () => ({ ...config }),
    saveConfig,
    connect,
    disconnect,
    sendDrive,
    emergencyStop,
    sendGesture,
    sendMode
  };
}
