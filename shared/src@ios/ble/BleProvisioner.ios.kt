@file:OptIn(ExperimentalForeignApi::class)

package org.unesa.agc.ble

import kotlinx.cinterop.ExperimentalForeignApi
import kotlinx.cinterop.ObjCSignatureOverride
import kotlinx.cinterop.addressOf
import kotlinx.cinterop.usePinned
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import platform.CoreBluetooth.CBAdvertisementDataLocalNameKey
import platform.CoreBluetooth.CBCentralManager
import platform.CoreBluetooth.CBCentralManagerDelegateProtocol
import platform.CoreBluetooth.CBCharacteristic
import platform.CoreBluetooth.CBCharacteristicWriteWithResponse
import platform.CoreBluetooth.CBManagerStatePoweredOff
import platform.CoreBluetooth.CBManagerStatePoweredOn
import platform.CoreBluetooth.CBManagerStateUnauthorized
import platform.CoreBluetooth.CBManagerStateUnsupported
import platform.CoreBluetooth.CBPeripheral
import platform.CoreBluetooth.CBPeripheralDelegateProtocol
import platform.CoreBluetooth.CBService
import platform.CoreBluetooth.CBUUID
import platform.Foundation.NSData
import platform.Foundation.NSError
import platform.Foundation.NSNumber
import platform.Foundation.dataWithBytes
import platform.darwin.NSObject
import platform.posix.memcpy

private var retainedIosDelegate: Any? = null

private fun ByteArray.toNSData(): NSData {
    if (isEmpty()) return NSData()
    return usePinned { pinned ->
        NSData.dataWithBytes(pinned.addressOf(0), size.toULong())
    }
}

private fun NSData.toByteArray(): ByteArray {
    val size = length.toInt()
    if (size <= 0) return ByteArray(0)
    val result = ByteArray(size)
    result.usePinned { pinned ->
        memcpy(pinned.addressOf(0), bytes, length)
    }
    return result
}

private fun NSError.describe(): String = localizedDescription

private class IosBleProvisioner : BleProvisioner {
    override suspend fun scan(timeoutMs: Long, onDevice: (BleProvisionDevice) -> Unit) {
        val stateReady = CompletableDeferred<CBCentralManager>()
        val seen = mutableMapOf<String, Int>()

        val delegate = object : NSObject(), CBCentralManagerDelegateProtocol {
            override fun centralManagerDidUpdateState(central: CBCentralManager) {
                when (central.state) {
                    CBManagerStatePoweredOn -> if (!stateReady.isCompleted) stateReady.complete(central)
                    CBManagerStateUnsupported -> if (!stateReady.isCompleted) {
                        stateReady.completeExceptionally(BleProvisionException("Bluetooth is not supported on this device."))
                    }
                    CBManagerStateUnauthorized -> if (!stateReady.isCompleted) {
                        stateReady.completeExceptionally(BleProvisionException("Bluetooth permission is required to set up a node."))
                    }
                    CBManagerStatePoweredOff -> if (!stateReady.isCompleted) {
                        stateReady.completeExceptionally(BleProvisionException("Turn on Bluetooth to find a nearby node."))
                    }
                }
            }

            override fun centralManager(
                central: CBCentralManager,
                didDiscoverPeripheral: CBPeripheral,
                advertisementData: Map<Any?, *>,
                RSSI: NSNumber,
            ) {
                val name = didDiscoverPeripheral.name
                    ?: (advertisementData[CBAdvertisementDataLocalNameKey] as? String)
                    ?: return
                if (name.isBlank()) return
                val address = didDiscoverPeripheral.identifier.UUIDString
                val signal = RSSI.intValue
                if (seen[address] == signal) return
                seen[address] = signal
                onDevice(BleProvisionDevice(address, name, signal))
            }
        }
        retainedIosDelegate = delegate
        val manager = CBCentralManager(delegate = delegate, queue = null, options = null)
        try {
            bleWithTimeout(30_000) { stateReady.await() }
            val service = CBUUID.UUIDWithString(BLE_PROVISION_SERVICE_UUID)
            manager.scanForPeripheralsWithServices(listOf(service), null)
            delay(timeoutMs)
        } finally {
            manager.stopScan()
            retainedIosDelegate = null
        }
    }

    override suspend fun provision(
        device: BleProvisionDevice,
        config: BleProvisionConfig,
        onStatus: (String) -> Unit,
    ) {
        val stateReady = CompletableDeferred<CBCentralManager>()
        val targetReady = CompletableDeferred<CBPeripheral>()
        val connected = CompletableDeferred<CBPeripheral>()
        val characteristicsReady = CompletableDeferred<Pair<CBCharacteristic, CBCharacteristic>>()
        val notificationsReady = CompletableDeferred<Unit>()
        val writeResults = Channel<Boolean>(Channel.UNLIMITED)
        val statusChannel = Channel<String>(Channel.UNLIMITED)
        val assembler = BleLineAssembler()
        var finished = false
        val serviceUuid = CBUUID.UUIDWithString(BLE_PROVISION_SERVICE_UUID)
        val writeUuid = BLE_PROVISION_WRITE_UUID
        val statusUuid = BLE_PROVISION_STATUS_UUID

        fun fail(error: Exception) {
            if (finished) return
            finished = true
            if (!stateReady.isCompleted) stateReady.completeExceptionally(error)
            if (!targetReady.isCompleted) targetReady.completeExceptionally(error)
            if (!connected.isCompleted) connected.completeExceptionally(error)
            if (!characteristicsReady.isCompleted) characteristicsReady.completeExceptionally(error)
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

        fun matchesCharacteristic(characteristic: CBCharacteristic, uuid: String): Boolean =
            characteristic.UUID.UUIDString.equals(uuid, ignoreCase = true)

        val delegate = object : NSObject(), CBCentralManagerDelegateProtocol, CBPeripheralDelegateProtocol {
            override fun centralManagerDidUpdateState(central: CBCentralManager) {
                when (central.state) {
                    CBManagerStatePoweredOn -> if (!stateReady.isCompleted) stateReady.complete(central)
                    CBManagerStateUnsupported -> if (!stateReady.isCompleted) {
                        stateReady.completeExceptionally(BleProvisionException("Bluetooth is not supported on this device."))
                    }
                    CBManagerStateUnauthorized -> if (!stateReady.isCompleted) {
                        stateReady.completeExceptionally(BleProvisionException("Bluetooth permission is required to set up a node."))
                    }
                    CBManagerStatePoweredOff -> if (!stateReady.isCompleted) {
                        stateReady.completeExceptionally(BleProvisionException("Turn on Bluetooth to connect to the node."))
                    }
                }
            }

            @ObjCSignatureOverride
            override fun centralManager(
                central: CBCentralManager,
                didDiscoverPeripheral: CBPeripheral,
                advertisementData: Map<Any?, *>,
                RSSI: NSNumber,
            ) {
                val name = didDiscoverPeripheral.name
                    ?: (advertisementData[CBAdvertisementDataLocalNameKey] as? String)
                    ?: return
                val address = didDiscoverPeripheral.identifier.UUIDString
                if (address == device.address || name == device.name) {
                    if (!targetReady.isCompleted) {
                        targetReady.complete(didDiscoverPeripheral)
                    }
                }
            }

            @ObjCSignatureOverride
            override fun centralManager(central: CBCentralManager, didConnectPeripheral: CBPeripheral) {
                if (!connected.isCompleted) connected.complete(didConnectPeripheral)
                didConnectPeripheral.discoverServices(listOf(serviceUuid))
            }

            @ObjCSignatureOverride
            override fun centralManager(
                central: CBCentralManager,
                didFailToConnectPeripheral: CBPeripheral,
                error: NSError?,
            ) {
                val detail = error?.describe()
                fail(BleProvisionException(if (detail != null) "Bluetooth connection failed: $detail" else "Could not connect to the node over Bluetooth."))
            }

            @ObjCSignatureOverride
            override fun centralManager(
                central: CBCentralManager,
                didDisconnectPeripheral: CBPeripheral,
                error: NSError?,
            ) {
                if (finished) return
                fail(BleProvisionException("The node disconnected during setup."))
            }

            @ObjCSignatureOverride
            override fun peripheral(peripheral: CBPeripheral, didDiscoverServices: NSError?) {
                if (didDiscoverServices != null) {
                    fail(BleProvisionException("Could not read the node's Bluetooth service."))
                    return
                }
                val service = peripheral.services
                    ?.filterIsInstance<CBService>()
                    ?.firstOrNull { it.UUID.UUIDString.equals(BLE_PROVISION_SERVICE_UUID, ignoreCase = true) }
                if (service == null) {
                    fail(BleProvisionException("This device does not support AntiGasChamber setup."))
                    return
                }
                peripheral.discoverCharacteristics(null, forService = service)
            }

            @ObjCSignatureOverride
            override fun peripheral(
                peripheral: CBPeripheral,
                didDiscoverCharacteristicsForService: CBService,
                error: NSError?,
            ) {
                if (error != null) {
                    fail(BleProvisionException("Could not read the node's Bluetooth characteristics."))
                    return
                }
                val characteristics = didDiscoverCharacteristicsForService.characteristics
                    ?.filterIsInstance<CBCharacteristic>()
                    ?: emptyList()
                val writeCharacteristic = characteristics.firstOrNull { matchesCharacteristic(it, writeUuid) }
                val statusCharacteristic = characteristics.firstOrNull { matchesCharacteristic(it, statusUuid) }
                if (writeCharacteristic == null || statusCharacteristic == null) {
                    fail(BleProvisionException("The node is missing its provisioning characteristics."))
                    return
                }
                if (!characteristicsReady.isCompleted) {
                    characteristicsReady.complete(writeCharacteristic to statusCharacteristic)
                }
            }

            @ObjCSignatureOverride
            override fun peripheral(
                peripheral: CBPeripheral,
                didUpdateNotificationStateForCharacteristic: CBCharacteristic,
                error: NSError?,
            ) {
                if (error != null) {
                    fail(BleProvisionException("Could not receive status updates from the node."))
                    return
                }
                if (matchesCharacteristic(didUpdateNotificationStateForCharacteristic, statusUuid)) {
                    if (!notificationsReady.isCompleted) notificationsReady.complete(Unit)
                }
            }

            @ObjCSignatureOverride
            override fun peripheral(
                peripheral: CBPeripheral,
                didWriteValueForCharacteristic: CBCharacteristic,
                error: NSError?,
            ) {
                if (matchesCharacteristic(didWriteValueForCharacteristic, writeUuid)) {
                    writeResults.trySend(error == null)
                }
            }

            @ObjCSignatureOverride
            override fun peripheral(
                peripheral: CBPeripheral,
                didUpdateValueForCharacteristic: CBCharacteristic,
                error: NSError?,
            ) {
                if (!matchesCharacteristic(didUpdateValueForCharacteristic, statusUuid)) return
                if (error != null) {
                    fail(BleProvisionException("Could not read status updates from the node."))
                    return
                }
                val value = didUpdateValueForCharacteristic.value ?: return
                val lines = assembler.append(value.toByteArray())
                lines.forEach(::handleLine)
            }
        }

        retainedIosDelegate = delegate
        var manager: CBCentralManager? = null
        var peripheral: CBPeripheral? = null
        try {
            manager = CBCentralManager(delegate = delegate, queue = null, options = null)
            bleWithTimeout(30_000) { stateReady.await() }
            manager.scanForPeripheralsWithServices(listOf(serviceUuid), null)
            val target = bleWithTimeout(10_000) { targetReady.await() }
            manager.stopScan()
            peripheral = target
            target.delegate = delegate
            manager.connectPeripheral(target, null)
            val connectedPeripheral = bleWithTimeout(10_000) { connected.await() }
            val (writeCharacteristic, statusCharacteristic) =
                bleWithTimeout(10_000) { characteristicsReady.await() }
            connectedPeripheral.setNotifyValue(true, forCharacteristic = statusCharacteristic)
            bleWithTimeout(5_000) { notificationsReady.await() }

            val payload = encodeBleConfigureRequest(config).encodeToByteArray()
            var offset = 0
            while (offset < payload.size) {
                val end = minOf(offset + BLE_CHUNK_SIZE, payload.size)
                val chunk = payload.copyOfRange(offset, end)
                connectedPeripheral.writeValue(
                    chunk.toNSData(),
                    forCharacteristic = writeCharacteristic,
                    type = CBCharacteristicWriteWithResponse,
                )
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
            finished = true
        } finally {
            finished = true
            manager?.stopScan()
            peripheral?.let {
                it.delegate = null
                manager?.cancelPeripheralConnection(it)
            }
            writeResults.cancel()
            statusChannel.cancel()
            retainedIosDelegate = null
        }
    }
}

actual fun createBleProvisioner(): BleProvisioner = IosBleProvisioner()
