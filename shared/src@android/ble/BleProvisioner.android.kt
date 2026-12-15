package org.unesa.agc.ble

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.unesa.agc.data.AndroidContextHolder

private val bleServiceUuid: UUID = UUID.fromString(BLE_PROVISION_SERVICE_UUID)
private val bleWriteUuid: UUID = UUID.fromString(BLE_PROVISION_WRITE_UUID)
private val bleStatusUuid: UUID = UUID.fromString(BLE_PROVISION_STATUS_UUID)
private val cccdUuid: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
private val bleMainHandler = Handler(Looper.getMainLooper())

private class AndroidBleProvisioner : BleProvisioner {
    @SuppressLint("MissingPermission")
    override suspend fun scan(timeoutMs: Long, onDevice: (BleProvisionDevice) -> Unit) {
        val context = AndroidContextHolder.appContext
            ?: throw BleProvisionException("Bluetooth is not available on this device.")
        ensurePermissions(context)
        val adapter = bluetoothAdapter(context)
        if (!adapter.isEnabled) throw BleProvisionException("Turn on Bluetooth to find a nearby node.")
        val scanner = adapter.bluetoothLeScanner
            ?: throw BleProvisionException("Bluetooth scanning is unavailable on this device.")

        val failure = CompletableDeferred<Exception>()
        val callback = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult) {
                val name = result.scanRecord?.deviceName ?: result.device.name ?: return
                if (name.isBlank()) return
                val found = BleProvisionDevice(result.device.address, name, result.rssi)
                bleMainHandler.post { onDevice(found) }
            }

            override fun onScanFailed(errorCode: Int) {
                if (!failure.isCompleted) {
                    failure.complete(BleProvisionException("Bluetooth scanning failed ($errorCode)."))
                }
            }
        }
        val filter = ScanFilter.Builder()
            .setServiceUuid(ParcelUuid(bleServiceUuid))
            .build()
        val settings = ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .build()

        try {
            scanner.startScan(listOf(filter), settings, callback)
            withTimeoutOrNull(timeoutMs) {
                val error = failure.await()
                throw error
            }
        } finally {
            runCatching { scanner.stopScan(callback) }
        }
    }

    @SuppressLint("MissingPermission")
    override suspend fun provision(
        device: BleProvisionDevice,
        config: BleProvisionConfig,
        onStatus: (String) -> Unit,
    ) {
        val context = AndroidContextHolder.appContext
            ?: throw BleProvisionException("Bluetooth is not available on this device.")
        ensurePermissions(context)
        val adapter = bluetoothAdapter(context)
        if (!adapter.isEnabled) throw BleProvisionException("Turn on Bluetooth to connect to the node.")
        val remote = try {
            adapter.getRemoteDevice(device.address)
        } catch (_: IllegalArgumentException) {
            throw BleProvisionException("The selected Bluetooth device is invalid.")
        }

        val connected = CompletableDeferred<BluetoothGatt>()
        val servicesReady = CompletableDeferred<BluetoothGatt>()
        val notificationsReady = CompletableDeferred<Unit>()
        val writeResults = Channel<Boolean>(Channel.UNLIMITED)
        val statusChannel = Channel<String>(Channel.UNLIMITED)
        val finished = AtomicBoolean(false)
        val assembler = BleLineAssembler()

        fun fail(error: Exception) {
            if (!finished.compareAndSet(false, true)) return
            if (!connected.isCompleted) connected.completeExceptionally(error)
            if (!servicesReady.isCompleted) servicesReady.completeExceptionally(error)
            if (!notificationsReady.isCompleted) notificationsReady.completeExceptionally(error)
            writeResults.close(error)
            statusChannel.close(error)
        }

        fun handleLine(line: String) {
            val parsed = parseBleStatusLine(line) ?: return
            if (parsed.state == "error") {
                fail(BleProvisionException(bleStatusErrorText(parsed.message)))
            } else {
                statusChannel.trySend(parsed.state)
            }
        }

        val callback = object : BluetoothGattCallback() {
            override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    fail(BleProvisionException("Bluetooth connection failed ($status)."))
                    runCatching { gatt.close() }
                    return
                }
                when (newState) {
                    BluetoothProfile.STATE_CONNECTED -> {
                        if (!connected.isCompleted) connected.complete(gatt)
                        if (!gatt.discoverServices()) {
                            fail(BleProvisionException("Could not discover the node's Bluetooth service."))
                        }
                    }
                    BluetoothProfile.STATE_DISCONNECTED -> {
                        fail(BleProvisionException("The node disconnected during setup."))
                        runCatching { gatt.close() }
                    }
                }
            }

            override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
                if (status == BluetoothGatt.GATT_SUCCESS) {
                    if (!servicesReady.isCompleted) servicesReady.complete(gatt)
                } else {
                    fail(BleProvisionException("Could not read the node's Bluetooth service."))
                }
            }

            @Deprecated("Deprecated in Java")
            override fun onDescriptorWrite(
                gatt: BluetoothGatt,
                descriptor: BluetoothGattDescriptor,
                status: Int,
            ) {
                if (descriptor.uuid != cccdUuid) return
                if (status == BluetoothGatt.GATT_SUCCESS) {
                    if (!notificationsReady.isCompleted) notificationsReady.complete(Unit)
                } else {
                    fail(BleProvisionException("Could not receive status updates from the node."))
                }
            }

            override fun onCharacteristicWrite(
                gatt: BluetoothGatt,
                characteristic: BluetoothGattCharacteristic,
                status: Int,
            ) {
                if (characteristic.uuid == bleWriteUuid) {
                    writeResults.trySend(status == BluetoothGatt.GATT_SUCCESS)
                }
            }

            override fun onCharacteristicChanged(
                gatt: BluetoothGatt,
                characteristic: BluetoothGattCharacteristic,
                value: ByteArray,
            ) {
                if (characteristic.uuid != bleStatusUuid) return
                val lines = synchronized(assembler) { assembler.append(value) }
                lines.forEach(::handleLine)
            }

            @Deprecated("Deprecated in Java")
            override fun onCharacteristicChanged(
                gatt: BluetoothGatt,
                characteristic: BluetoothGattCharacteristic,
            ) {
                if (characteristic.uuid != bleStatusUuid) return
                val value = characteristic.value ?: return
                val lines = synchronized(assembler) { assembler.append(value) }
                lines.forEach(::handleLine)
            }
        }

        var gatt: BluetoothGatt? = null
        try {
            @Suppress("DEPRECATION")
            gatt = remote.connectGatt(context, false, callback, BluetoothDevice.TRANSPORT_LE)
                ?: throw BleProvisionException("Could not connect to the node over Bluetooth.")
            bleWithTimeout(10_000) { connected.await() }
            bleWithTimeout(10_000) { servicesReady.await() }

            val service = gatt.getService(bleServiceUuid)
                ?: throw BleProvisionException("This device does not support AntiGasChamber setup.")
            val writeCharacteristic = service.getCharacteristic(bleWriteUuid)
                ?: throw BleProvisionException("The node is missing its provisioning characteristic.")
            val statusCharacteristic = service.getCharacteristic(bleStatusUuid)
                ?: throw BleProvisionException("The node is missing its status characteristic.")

            if (!gatt.setCharacteristicNotification(statusCharacteristic, true)) {
                throw BleProvisionException("Could not enable Bluetooth status updates.")
            }
            val cccd = statusCharacteristic.getDescriptor(cccdUuid)
                ?: throw BleProvisionException("The node is missing its notification descriptor.")
            @Suppress("DEPRECATION")
            cccd.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
            @Suppress("DEPRECATION")
            if (!gatt.writeDescriptor(cccd)) {
                throw BleProvisionException("Could not enable Bluetooth status updates.")
            }
            bleWithTimeout(5_000) { notificationsReady.await() }

            val payload = encodeBleConfigureRequest(config).encodeToByteArray()
            var offset = 0
            while (offset < payload.size) {
                val end = minOf(offset + BLE_CHUNK_SIZE, payload.size)
                val chunk = payload.copyOfRange(offset, end)
                @Suppress("DEPRECATION")
                writeCharacteristic.value = chunk
                @Suppress("DEPRECATION")
                writeCharacteristic.writeType = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
                @Suppress("DEPRECATION")
                if (!gatt.writeCharacteristic(writeCharacteristic)) {
                    throw BleProvisionException("Could not send the setup settings to the node.")
                }
                val accepted = bleWithTimeout(5_000) { writeResults.receive() }
                if (!accepted) {
                    throw BleProvisionException("The node rejected part of the setup settings.")
                }
                offset = end
            }

            bleWithTimeout(45_000) {
                while (true) {
                    val state = statusChannel.receive()
                    onStatus(state)
                    if (state == "online") break
                }
            }
            finished.set(true)
        } finally {
            finished.set(true)
            runCatching { gatt?.disconnect() }
            runCatching { gatt?.close() }
            writeResults.cancel()
            statusChannel.cancel()
            assembler.reset()
        }
    }

    private suspend fun ensurePermissions(context: Context) {
        val required = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            arrayOf(
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_CONNECT,
            )
        } else {
            arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)
        }
        val missing = required.filter {
            context.checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) return
        val granted = withContext(Dispatchers.Main) {
            AndroidContextHolder.requestBlePermissions(missing.toTypedArray())
        }
        if (!granted) {
            throw BleProvisionException("Bluetooth permission is required to set up a node.")
        }
    }

    private fun bluetoothAdapter(context: Context): BluetoothAdapter {
        val manager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        return manager?.adapter
            ?: throw BleProvisionException("Bluetooth is not available on this device.")
    }
}

actual fun createBleProvisioner(): BleProvisioner = AndroidBleProvisioner()
