// Native (Capacitor BluetoothLe) + Web Bluetooth fallback controller for Rusty 2.0 ESP32
// In the native iOS/Android app, automatically detects already-connected / bonded ESP32 devices offline!

export const DEFAULT_BLE_CONFIG = Object.freeze({
  serviceUuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART Service (standard on ESP32)
  txCharUuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',  // Write to ESP32
  rxCharUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',  // Notify from ESP32
  devicePrefix: 'Rusty'
});

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function textToHex(str) {
  const bytes = encoder.encode(str);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function getNativeBle() {
  return typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.()
    ? window.Capacitor?.Plugins?.BluetoothLe || null
    : null;
}

export function createBleController({ onStatus = () => {}, onTelemetry = () => {} } = {}) {
  let device = null;
  let nativeDeviceId = null;
  let txChar = null;
  let rxChar = null;
  let connected = false;
  let lastSendAt = 0;
  let writing = false;
  let nativeReady = false;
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

  function isNative() {
    return Boolean(getNativeBle());
  }

  function isSupported() {
    return isNative() || (typeof navigator !== 'undefined' && Boolean(navigator.bluetooth));
  }

  async function initNative(blePlugin) {
    if (nativeReady) return;
    await blePlugin.initialize({ androidNeverForLocation: true });
    nativeReady = true;
  }

  async function attachNativeDevice(blePlugin, dev) {
    nativeDeviceId = dev.deviceId;
    await blePlugin.connect({ deviceId: nativeDeviceId });
    try {
      await blePlugin.startNotifications({
        deviceId: nativeDeviceId,
        service: config.serviceUuid,
        characteristic: config.rxCharUuid
      });
    } catch {
      // Telemetry notifications optional
    }
    connected = true;
    const name = dev.name || 'ESP32';
    onStatus({ connected: true, deviceName: name, message: `Connected to ${name} (Native Offline BLE)` });
    return true;
  }

  // Automatically detect if the phone is already connected/bonded to the ESP32
  async function autoDetect() {
    loadConfig();
    const nativeBle = getNativeBle();
    if (nativeBle) {
      try {
        await initNative(nativeBle);
        // 1. Check already-connected OS BLE devices
        const { devices = [] } = await nativeBle.getConnectedDevices({ services: [config.serviceUuid] }).catch(() => ({ devices: [] }));
        const prefix = (config.devicePrefix || '').toLowerCase();
        let match = devices.find(d => !prefix || (d.name || '').toLowerCase().includes(prefix)) || devices[0];

        // 2. On Android, also check OS-bonded (paired in Phone Settings) devices
        if (!match && nativeBle.getBondedDevices) {
          const bonded = await nativeBle.getBondedDevices().catch(() => ({ devices: [] }));
          match = (bonded.devices || []).find(d =>
            (prefix && (d.name || '').toLowerCase().includes(prefix)) ||
            /esp32|rusty/i.test(d.name || '')
          );
        }

        if (match) {
          onStatus({ connected: false, message: `Detected paired ${match.name || 'ESP32'}. Linking…` });
          return await attachNativeDevice(nativeBle, match);
        }
        onStatus({ connected: false, message: 'Native Bluetooth ready. Pair ESP32 or tap Connect.' });
        return false;
      } catch (err) {
        onStatus({ connected: false, message: err?.message || 'Bluetooth check failed.' });
        return false;
      }
    }

    // Web Bluetooth auto-reconnect for previously authorized devices
    if (typeof navigator !== 'undefined' && navigator.bluetooth?.getDevices) {
      try {
        const list = await navigator.bluetooth.getDevices();
        const prefix = (config.devicePrefix || '').toLowerCase();
        const prev = list.find(d => !prefix || (d.name || '').toLowerCase().includes(prefix)) || list[0];
        if (prev) return await attachWebDevice(prev);
      } catch {}
    }
    return false;
  }

  async function attachWebDevice(webDevice) {
    device = webDevice;
    device.addEventListener('gattserverdisconnected', () => {
      connected = false; txChar = null; rxChar = null;
      onStatus({ connected: false, message: 'ESP32 Bluetooth disconnected.' });
    });
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(config.serviceUuid);
    txChar = await service.getCharacteristic(config.txCharUuid);
    try {
      rxChar = await service.getCharacteristic(config.rxCharUuid);
      await rxChar.startNotifications();
      rxChar.addEventListener('characteristicvaluechanged', e => {
        const raw = decoder.decode(e.target.value).trim();
        try { onTelemetry(JSON.parse(raw)); } catch { onTelemetry({ raw }); }
      });
    } catch {}
    connected = true;
    onStatus({ connected: true, deviceName: device.name || 'ESP32', message: `Connected to ${device.name || 'ESP32'} (Offline BLE)` });
    return true;
  }

  async function connect(customConfig = null) {
    if (customConfig) saveConfig(customConfig);
    else loadConfig();

    const nativeBle = getNativeBle();
    if (nativeBle) {
      try {
        await initNative(nativeBle);
        // Try auto-detecting already-paired/connected device first
        if (await autoDetect()) return true;
        onStatus({ connected: false, message: 'Scanning for ESP32 via native Bluetooth…' });
        const dev = await nativeBle.requestDevice({
          services: [config.serviceUuid],
          namePrefix: config.devicePrefix || undefined,
          optionalServices: [config.serviceUuid]
        });
        return await attachNativeDevice(nativeBle, dev);
      } catch (err) {
        connected = false;
        onStatus({ connected: false, message: err?.message || 'Native Bluetooth connect cancelled.' });
        return false;
      }
    }

    if (!isSupported()) {
      onStatus({
        connected: false,
        message: 'Install the native Rusty Android/iOS app for direct offline OS Bluetooth auto-detect.'
      });
      return false;
    }

    try {
      onStatus({ connected: false, message: 'Scanning for ESP32 via Bluetooth…' });
      const filters = config.devicePrefix
        ? [{ namePrefix: config.devicePrefix }, { services: [config.serviceUuid] }]
        : [{ services: [config.serviceUuid] }];

      const chosen = await navigator.bluetooth.requestDevice({
        filters,
        optionalServices: [config.serviceUuid]
      }).catch(() => navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: [config.serviceUuid]
      }));
      return await attachWebDevice(chosen);
    } catch (err) {
      connected = false;
      onStatus({ connected: false, message: err?.message || 'Bluetooth connection cancelled.' });
      return false;
    }
  }

  async function disconnect() {
    const nativeBle = getNativeBle();
    if (nativeBle && nativeDeviceId) {
      try { await nativeBle.disconnect({ deviceId: nativeDeviceId }); } catch {}
      nativeDeviceId = null;
    }
    try { device?.gatt?.disconnect(); } catch {}
    connected = false;
    txChar = null;
    rxChar = null;
    onStatus({ connected: false, message: 'Disconnected from ESP32.' });
  }

  async function writeLine(payload, force = false) {
    if (!connected) return false;
    const now = Date.now();
    if (!force && (writing || now - lastSendAt < 45)) return false;
    writing = true;
    lastSendAt = now;
    try {
      const nativeBle = getNativeBle();
      if (nativeBle && nativeDeviceId) {
        const value = textToHex(`${payload}\n`);
        try {
          await nativeBle.writeWithoutResponse({
            deviceId: nativeDeviceId,
            service: config.serviceUuid,
            characteristic: config.txCharUuid,
            value
          });
        } catch {
          await nativeBle.write({
            deviceId: nativeDeviceId,
            service: config.serviceUuid,
            characteristic: config.txCharUuid,
            value
          });
        }
        return true;
      }
      if (!txChar) return false;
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

  function sendDrive(x, y, speedCap = 0.7) {
    const cap = Math.max(0.15, Math.min(1, speedCap));
    const left = Math.max(-1, Math.min(1, y + x)) * cap;
    const right = Math.max(-1, Math.min(1, y - x)) * cap;
    return writeLine(`D:${Math.round(left * 255)},${Math.round(right * 255)}`);
  }

  function emergencyStop() { return writeLine('STOP', true); }
  function sendGesture(gesture) { return writeLine(`G:${gesture}`, true); }
  function sendMode(mode) { return writeLine(`M:${mode}`, true); }

  loadConfig();
  return {
    isNative,
    isSupported,
    isConnected: () => connected,
    getConfig: () => ({ ...config }),
    saveConfig,
    autoDetect,
    connect,
    disconnect,
    sendDrive,
    emergencyStop,
    sendGesture,
    sendMode
  };
}
