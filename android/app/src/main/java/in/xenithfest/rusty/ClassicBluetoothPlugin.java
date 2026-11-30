package in.xenithfest.rusty;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.os.Build;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
    name = "ClassicBluetooth",
    permissions = {
        @Permission(
            alias = "bluetooth",
            strings = {
                Manifest.permission.BLUETOOTH_CONNECT,
                Manifest.permission.BLUETOOTH_SCAN
            }
        )
    }
)
public class ClassicBluetoothPlugin extends Plugin {
    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private BluetoothSocket socket;
    private OutputStream outStream;
    private volatile boolean running = false;
    private String connectedName = "";
    private String connectedAddress = "";

    private BluetoothAdapter getAdapter() {
        BluetoothManager mgr = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return mgr != null ? mgr.getAdapter() : BluetoothAdapter.getDefaultAdapter();
    }

    private boolean hasBtPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        return getPermissionState("bluetooth") == PermissionState.GRANTED;
    }

    @PluginMethod
    public void listPaired(PluginCall call) {
        if (!hasBtPermission()) {
            requestPermissionForAlias("bluetooth", call, "listPairedCallback");
            return;
        }
        doListPaired(call);
    }

    @PermissionCallback
    private void listPairedCallback(PluginCall call) {
        if (!hasBtPermission()) {
            call.reject("Bluetooth permission denied. Allow Nearby Devices in App Settings.");
            return;
        }
        doListPaired(call);
    }

    @SuppressLint("MissingPermission")
    private void doListPaired(PluginCall call) {
        BluetoothAdapter adapter = getAdapter();
        if (adapter == null) {
            call.reject("Bluetooth not supported on this device.");
            return;
        }
        if (!adapter.isEnabled()) {
            call.reject("Bluetooth is turned OFF. Turn on Bluetooth in phone settings.");
            return;
        }
        Set<BluetoothDevice> bonded = adapter.getBondedDevices();
        JSArray devices = new JSArray();
        if (bonded != null) {
            for (BluetoothDevice d : bonded) {
                JSObject obj = new JSObject();
                obj.put("name", d.getName() != null ? d.getName() : "Unknown Device");
                obj.put("address", d.getAddress());
                devices.put(obj);
            }
        }
        JSObject ret = new JSObject();
        ret.put("devices", devices);
        ret.put("connected", isSocketOpen());
        ret.put("connectedAddress", connectedAddress);
        ret.put("connectedName", connectedName);
        call.resolve(ret);
    }

    @PluginMethod
    public void connect(PluginCall call) {
        if (!hasBtPermission()) {
            requestPermissionForAlias("bluetooth", call, "connectCallback");
            return;
        }
        doConnect(call);
    }

    @PermissionCallback
    private void connectCallback(PluginCall call) {
        if (!hasBtPermission()) {
            call.reject("Bluetooth permission denied.");
            return;
        }
        doConnect(call);
    }

    @SuppressLint("MissingPermission")
    private void doConnect(PluginCall call) {
        String address = call.getString("address");
        if (address == null || address.trim().isEmpty()) {
            call.reject("Device MAC address is required.");
            return;
        }
        BluetoothAdapter adapter = getAdapter();
        if (adapter == null || !adapter.isEnabled()) {
            call.reject("Bluetooth is turned OFF.");
            return;
        }

        executor.execute(() -> {
            closeSocketQuietly();
            try {
                adapter.cancelDiscovery();
                BluetoothDevice device = adapter.getRemoteDevice(address.trim());
                BluetoothSocket tmp;
                try {
                    tmp = device.createRfcommSocketToServiceRecord(SPP_UUID);
                    tmp.connect();
                } catch (IOException secureErr) {
                    try {
                        tmp = device.createInsecureRfcommSocketToServiceRecord(SPP_UUID);
                        tmp.connect();
                    } catch (IOException insecureErr) {
                        throw insecureErr;
                    }
                }
                socket = tmp;
                outStream = socket.getOutputStream();
                connectedName = device.getName() != null ? device.getName() : address;
                connectedAddress = address;
                running = true;
                startReaderThread(socket.getInputStream());

                JSObject res = new JSObject();
                res.put("connected", true);
                res.put("name", connectedName);
                res.put("address", connectedAddress);
                call.resolve(res);
            } catch (Exception e) {
                closeSocketQuietly();
                call.reject("Could not connect to ESP32: " + (e.getMessage() != null ? e.getMessage() : "Connection failed"));
            }
        });
    }

    private void startReaderThread(InputStream inStream) {
        Thread reader = new Thread(() -> {
            byte[] buf = new byte[512];
            StringBuilder lineBuf = new StringBuilder();
            while (running && isSocketOpen()) {
                try {
                    int n = inStream.read(buf);
                    if (n < 0) break;
                    String chunk = new String(buf, 0, n, StandardCharsets.UTF_8);
                    lineBuf.append(chunk);
                    int nl;
                    while ((nl = lineBuf.indexOf("\n")) >= 0) {
                        String line = lineBuf.substring(0, nl).trim();
                        lineBuf.delete(0, nl + 1);
                        if (!line.isEmpty()) {
                            JSObject ev = new JSObject();
                            ev.put("data", line);
                            notifyListeners("serialData", ev);
                        }
                    }
                } catch (IOException e) {
                    break;
                }
            }
            if (running) {
                closeSocketQuietly();
                JSObject ev = new JSObject();
                ev.put("connected", false);
                notifyListeners("disconnected", ev);
            }
        });
        reader.setDaemon(true);
        reader.start();
    }

    @PluginMethod
    public void write(PluginCall call) {
        String data = call.getString("data");
        if (data == null) {
            call.reject("Missing data");
            return;
        }
        if (!isSocketOpen() || outStream == null) {
            call.reject("Not connected to Bluetooth device.");
            return;
        }
        try {
            outStream.write(data.getBytes(StandardCharsets.UTF_8));
            outStream.flush();
            call.resolve();
        } catch (IOException e) {
            closeSocketQuietly();
            call.reject("Write failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        closeSocketQuietly();
        call.resolve();
    }

    @PluginMethod
    public void isConnected(PluginCall call) {
        JSObject res = new JSObject();
        res.put("connected", isSocketOpen());
        res.put("name", connectedName);
        res.put("address", connectedAddress);
        call.resolve(res);
    }

    private boolean isSocketOpen() {
        return socket != null && socket.isConnected();
    }

    private void closeSocketQuietly() {
        running = false;
        connectedName = "";
        connectedAddress = "";
        try { if (outStream != null) outStream.close(); } catch (Exception ignored) {}
        try { if (socket != null) socket.close(); } catch (Exception ignored) {}
        outStream = null;
        socket = null;
    }

    @Override
    protected void handleOnDestroy() {
        closeSocketQuietly();
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
