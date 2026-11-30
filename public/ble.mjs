// Unified Bluetooth Controller for Rusty 2.0 ESP32:
// 1. Native Android Classic Bluetooth Serial (SPP / RFCOMM) — same protocol as Serial Bluetooth Terminal!
// 2. Native Capacitor BLE fallback (for BLE-only ESP32-S3 / iOS)
// 3. Web Bluetooth fallback (for desktop/browser testing)

export const DEFAULT_BLE_CONFIG = Object.freeze({
  serviceUuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  txCharUuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
  rxCharUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
  devicePrefix: 'Rusty',
  protocol: 'fblrs' // 'fblrs' (F/B/L/R/S) or 'diff' (D:L,R)
});

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function textToHex(str) {
  const bytes = encoder.encode(str);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function getClassicBt() {
  return typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.()
    ? window.Capacitor?.Plugins?.ClassicBluetooth || null
    : null;
}

function getNativeBle() {
  return typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.()
    ? window.Capacitor?.Plugins?.BluetoothLe || null
    : null;
}

export function createBleController({ onStatus = () => {}, onTelemetry = () => {}, onPairedList = () => {} } = {}) {
  let device = null;
  let nativeDeviceId = null;
  let txChar = null;
  let rxChar = null;
  let connected = false;
  let transport = 'none'; // 'classic' | 'ble' | 'web' | 'none'
  let lastSendAt = 0;
  let lastCharCmd = '';
  let writing = false;
  let nativeReady = false;
  let classicListenersBound = false;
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

  function hasClassic() { return Boolean(getClassicBt()); }
  function isNative() { return hasClassic() || Boolean(getNativeBle()); }
  function isSupported() { return isNative() || (typeof navigator !== 'undefined' && Boolean(navigator.bluetooth)); }

  function bindClassicListeners(classic) {
    if (classicListenersBound || !classic.addListener) return;
    classicListenersBound = true;
    classic.addListener('serialData', ev => {
      if (!ev?.data) return;
      try { onTelemetry(JSON.parse(ev.data)); }
      catch { onTelemetry({ raw: ev.data }); }
    });
    classic.addListener('disconnected', () => {
      connected = false;
      transport = 'none';
      onStatus({ connected: false, message: 'ESP32 Serial Bluetooth disconnected.' });
    });
  }

  async function listPairedDevices() {
    const classic = getClassicBt();
    if (!classic) return [];
    bindClassicListeners(classic);
    try {
      const res = await classic.listPaired();
      const devices = Array.isArray(res?.devices) ? res.devices : [];
      onPairedList(devices, res?.connectedAddress || '');
      if (res?.connected) {
        connected = true;
        transport = 'classic';
        onStatus({ connected: true, deviceName: res.connectedName || 'ESP32', message: `Connected to ${res.connectedName || 'ESP32'} (Serial BT)` });
      }
      return devices;
    } catch (err) {
      onStatus({ connected: false, message: err?.message || 'Could not read paired Bluetooth devices.' });
      return [];
    }
  }

  async function connectClassicAddress(address, label = '') {
    const classic = getClassicBt();
    if (!classic) return false;
    bindClassicListeners(classic);
    try {
      onStatus({ connected: false, message: `Connecting to ${label || address}…` });
      const res = await classic.connect({ address });
      connected = Boolean(res?.connected);
      transport = connected ? 'classic' : 'none';
      if (connected) {
        try { localStorage.setItem('rusty-last-bt-addr', address); } catch {}
        try { await classic.write({ data: 'AUTH:2580\n' }); } catch {}
        onStatus({
          connected: true,
          deviceName: res.name || label || 'ESP32',
          message: `Connected to ${res.name || label || address} (Locked · Single Device)`
        });
      }
      return connected;
    } catch (err) {
      connected = false;
      transport = 'none';
      onStatus({ connected: false, message: err?.message || 'Failed to open Serial Bluetooth connection.' });
      return false;
    }
  }

  async function initNativeBle(blePlugin) {
    if (nativeReady) return;
    await blePlugin.initialize({ androidNeverForLocation: true });
    nativeReady = true;
  }

  async function attachNativeBleDevice(blePlugin, dev) {
    nativeDeviceId = dev.deviceId;
    await blePlugin.connect({ deviceId: nativeDeviceId });
    connected = true;
    transport = 'ble';
    onStatus({ connected: true, deviceName: dev.name || 'ESP32', message: `Connected to ${dev.name || 'ESP32'} (BLE Offline)` });
    return true;
  }

  async function autoDetect() {
    loadConfig();
    const classic = getClassicBt();
    if (classic) {
      const paired = await listPairedDevices();
      if (connected) return true;
      const lastAddr = (() => { try { return localStorage.getItem('rusty-last-bt-addr') || ''; } catch { return ''; } })();
      const prefix = (config.devicePrefix || '').toLowerCase();
      const match =
        paired.find(d => lastAddr && d.address === lastAddr) ||
        paired.find(d => prefix && (d.name || '').toLowerCase().includes(prefix)) ||
        paired.find(d => /esp32|rusty|hc-05|hc-06|bt/i.test(d.name || ''));
      if (match) return await connectClassicAddress(match.address, match.name);
      onStatus({
        connected: false,
        message: paired.length
          ? 'Tap your ESP32 below to connect (Classic Bluetooth Serial).'
          : 'Pair your ESP32 in Phone Bluetooth Settings first, then tap Refresh.'
      });
      return false;
    }

    const nativeBle = getNativeBle();
    if (nativeBle) {
      try {
        await initNativeBle(nativeBle);
        const { devices = [] } = await nativeBle.getConnectedDevices({ services: [config.serviceUuid] }).catch(() => ({ devices: [] }));
        if (devices[0]) return await attachNativeBleDevice(nativeBle, devices[0]);
      } catch {}
    }
    return false;
  }

  async function connect(customConfig = null) {
    if (customConfig) saveConfig(customConfig);
    else loadConfig();

    const classic = getClassicBt();
    if (classic) {
      return await autoDetect();
    }

    const nativeBle = getNativeBle();
    if (nativeBle) {
      try {
        await initNativeBle(nativeBle);
        onStatus({ connected: false, message: 'Scanning for ESP32 BLE…' });
        const dev = await nativeBle.requestDevice({
          services: [config.serviceUuid],
          namePrefix: config.devicePrefix || undefined,
          optionalServices: [config.serviceUuid]
        });
        return await attachNativeBleDevice(nativeBle, dev);
      } catch (err) {
        onStatus({ connected: false, message: err?.message || 'BLE cancelled.' });
        return false;
      }
    }

    if (!isSupported()) {
      onStatus({ connected: false, message: 'Use the native Rusty Android app for Serial Bluetooth.' });
      return false;
    }
    try {
      const chosen = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: [config.serviceUuid]
      });
      device = chosen;
      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(config.serviceUuid);
      txChar = await service.getCharacteristic(config.txCharUuid);
      connected = true;
      transport = 'web';
      onStatus({ connected: true, deviceName: device.name || 'ESP32', message: `Connected to ${device.name || 'ESP32'}` });
      return true;
    } catch (err) {
      onStatus({ connected: false, message: err?.message || 'Bluetooth cancelled.' });
      return false;
    }
  }

  async function disconnect() {
    const classic = getClassicBt();
    if (classic && transport === 'classic') {
      try { await classic.disconnect(); } catch {}
    }
    const nativeBle = getNativeBle();
    if (nativeBle && nativeDeviceId) {
      try { await nativeBle.disconnect({ deviceId: nativeDeviceId }); } catch {}
      nativeDeviceId = null;
    }
    try { device?.gatt?.disconnect(); } catch {}
    connected = false;
    transport = 'none';
    txChar = null;
    rxChar = null;
    onStatus({ connected: false, message: 'Disconnected from ESP32.' });
  }

  async function writeRaw(raw, force = false) {
    if (!connected) return false;
    const now = Date.now();
    if (!force && (writing || now - lastSendAt < 45)) return false;
    writing = true;
    lastSendAt = now;
    try {
      const classic = getClassicBt();
      if (classic && transport === 'classic') {
        await classic.write({ data: raw });
        return true;
      }
      const nativeBle = getNativeBle();
      if (nativeBle && nativeDeviceId) {
        const value = textToHex(raw);
        try {
          await nativeBle.writeWithoutResponse({ deviceId: nativeDeviceId, service: config.serviceUuid, characteristic: config.txCharUuid, value });
        } catch {
          await nativeBle.write({ deviceId: nativeDeviceId, service: config.serviceUuid, characteristic: config.txCharUuid, value });
        }
        return true;
      }
      if (!txChar) return false;
      const bytes = encoder.encode(raw);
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
    if (config.protocol === 'fblrs') {
      let cmd = 'S';
      if (Math.hypot(x, y) > 0.25) {
        if (Math.abs(y) >= Math.abs(x)) cmd = y > 0 ? 'F' : 'B';
        else cmd = x > 0 ? 'R' : 'L';
      }
      if (cmd === lastCharCmd && cmd !== 'S') return false;
      lastCharCmd = cmd;
      return writeRaw(`${cmd}\n`, cmd === 'S');
    }
    const cap = Math.max(0.15, Math.min(1, speedCap));
    const left = Math.max(-1, Math.min(1, y + x)) * cap;
    const right = Math.max(-1, Math.min(1, y - x)) * cap;
    return writeRaw(`D:${Math.round(left * 255)},${Math.round(right * 255)}\n`);
  }

  function emergencyStop() {
    lastCharCmd = 'S';
    return writeRaw(config.protocol === 'fblrs' ? 'S\n' : 'STOP\n', true);
  }
  function sendGesture(gesture) { return writeRaw(`G:${gesture}\n`, true); }
  function sendMode(mode) { return writeRaw(`M:${mode}\n`, true); }

  loadConfig();
  return {
    hasClassic,
    isNative,
    isSupported,
    isConnected: () => connected,
    getConfig: () => ({ ...config }),
    saveConfig,
    listPairedDevices,
    connectClassicAddress,
    autoDetect,
    connect,
    disconnect,
    writeRaw,
    sendDrive,
    emergencyStop,
    sendGesture,
    sendMode
  };
}
