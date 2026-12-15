package org.unesa.agc.ui.screens.fleet

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import org.unesa.agc.ble.BleProvisionConfig
import org.unesa.agc.ble.BleProvisionDevice
import org.unesa.agc.ble.BleProvisionException
import org.unesa.agc.ble.bleStatusLabel
import org.unesa.agc.ble.createBleProvisioner
import org.unesa.agc.push.AlertCenter
import org.unesa.agc.data.AgcApi
import org.unesa.agc.data.ApiException
import org.unesa.agc.data.friendlyError
import org.unesa.agc.data.AlertDto
import org.unesa.agc.data.DeviceCalibrationDto
import org.unesa.agc.data.DeviceDto
import org.unesa.agc.data.ProvisionDeviceResponse
import org.unesa.agc.data.remote.LiveSocket
import org.unesa.agc.push.AlertSeverity
import org.unesa.agc.push.LiveAlert

class FleetViewModel(
    private val api: AgcApi,
    private val live: LiveSocket,
    private val alertCenter: AlertCenter? = null,
) : ViewModel() {

    var fleet by mutableStateOf<List<DeviceDto>>(emptyList())
        private set
    var loading by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var provisioning by mutableStateOf(false)
        private set
    var provisioned by mutableStateOf<ProvisionDeviceResponse?>(null)
        private set
    var actionError by mutableStateOf<String?>(null)
        private set
    var calibrating by mutableStateOf(false)
        private set
    var alerts by mutableStateOf<List<AlertDto>>(emptyList())
        private set
    var bleDevices by mutableStateOf<List<BleProvisionDevice>>(emptyList())
        private set
    var bleScanning by mutableStateOf(false)
        private set
    var bleProvisioning by mutableStateOf(false)
        private set
    var bleStatus by mutableStateOf<String?>(null)
        private set
    var bleError by mutableStateOf<String?>(null)
        private set

    private val bleProvisioner by lazy { createBleProvisioner() }
    private var bleScanJob: Job? = null

    init {
        live.onAlert = { alertId, deviceId, severity, peakPpm, cleared ->
            updateDevice(deviceId) { it.copy(status = if (cleared) "online" else severity) }
            alertCenter?.deliver(
                LiveAlert(
                    id = alertId,
                    deviceId = deviceId,
                    severity = AlertSeverity.from(severity),
                    peakPpm = peakPpm,
                    cleared = cleared,
                ),
            )
            refreshAlerts()
        }
        live.onReading = { deviceId, ppm ->
            updateDevice(deviceId) { it.copy(lastPpm = ppm) }
        }
        live.start(viewModelScope)
    }

    override fun onCleared() {
        live.stop()
    }

    private fun updateDevice(deviceId: String, transform: (DeviceDto) -> DeviceDto) {
        fleet = fleet.map { if (it.deviceId == deviceId) transform(it) else it }
    }

    fun refresh() {
        viewModelScope.launch {
            loading = true
            error = null
            try {
                fleet = api.devices()
            } catch (e: Exception) {
                error = friendlyError(e)
            } finally {
                loading = false
            }
        }
    }

    fun refreshAlerts() {
        viewModelScope.launch {
            try {
                alerts = api.alerts(limit = 50).items
            } catch (_: Exception) {
            }
        }
    }

    fun markAlertRead(alertId: String) {
        viewModelScope.launch {
            try {
                api.markAlertRead(alertId)
                alerts = alerts.map {
                    if (it.alertId == alertId) it.copy(readAt = "read") else it
                }
            } catch (_: Exception) {
            }
        }
    }

    fun provisionDevice(deviceId: String, onDone: () -> Unit = {}) {
        if (deviceId.isBlank()) return
        viewModelScope.launch {
            provisioning = true
            actionError = null
            try {
                provisioned = api.provisionDevice(deviceId.trim())
                fleet = api.devices()
                onDone()
            } catch (e: Exception) {
                actionError = friendlyError(e)
            } finally {
                provisioning = false
            }
        }
    }

    fun deleteDevice(deviceId: String) {
        viewModelScope.launch {
            actionError = null
            try {
                api.deleteDevice(deviceId)
                fleet = api.devices()
            } catch (e: Exception) {
                actionError = friendlyError(e)
            }
        }
    }

    fun rotateDevice(deviceId: String) {
        viewModelScope.launch {
            actionError = null
            try {
                provisioned = api.rotateDevice(deviceId)
            } catch (e: Exception) {
                actionError = friendlyError(e)
            }
        }
    }

    fun clearActionError() {
        actionError = null
    }

    fun updateCalibration(
        deviceId: String,
        r0: Double,
        slope: Double,
        intercept: Double,
        onDone: (Boolean) -> Unit = {},
    ) {
        viewModelScope.launch {
            calibrating = true
            actionError = null
            try {
                api.updateDeviceCalibration(deviceId, DeviceCalibrationDto(r0, slope, intercept))
                fleet = api.devices()
                onDone(true)
            } catch (e: Exception) {
                actionError = friendlyError(e)
                onDone(false)
            } finally {
                calibrating = false
            }
        }
    }

    fun dismissSecret() {
        provisioned = null
    }

    fun resetBleState() {
        if (bleProvisioning) return
        bleScanJob?.cancel()
        bleScanJob = null
        bleDevices = emptyList()
        bleScanning = false
        bleError = null
        bleStatus = null
    }

    fun cancelBleScan() {
        bleScanJob?.cancel()
        bleScanJob = null
        bleScanning = false
    }

    fun scanBleDevices() {
        if (bleScanning || bleProvisioning) return
        bleError = null
        bleDevices = emptyList()
        bleScanJob?.cancel()
        bleScanJob = viewModelScope.launch {
            bleScanning = true
            try {
                bleProvisioner.scan(10_000) { found ->
                    if (found.name.isNotBlank()) {
                        bleDevices = (bleDevices.filterNot { it.address == found.address } + found)
                            .sortedByDescending { it.rssi }
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                bleError = bleErrorText(e)
            } finally {
                bleScanning = false
            }
        }
    }

    fun provisionNearby(
        device: BleProvisionDevice,
        ssid: String,
        wifiPassword: String,
        setupCode: String,
        onDone: () -> Unit = {},
    ) {
        if (ssid.isBlank() || setupCode.length != 6 || bleProvisioning) return
        val deviceId = device.name.trim()
        if (!deviceIdPattern.matches(deviceId)) {
            bleError = "The node name is not a valid device ID."
            return
        }
        cancelBleScan()
        viewModelScope.launch {
            bleProvisioning = true
            bleError = null
            bleStatus = "Preparing credentials…"
            try {
                val response = try {
                    api.provisionDevice(deviceId)
                } catch (e: ApiException) {
                    if (e.status == 409) api.rotateDevice(deviceId) else throw e
                }
                if (response.mqtt.host.isBlank()) {
                    throw BleProvisionException("The server did not return an MQTT broker address.")
                }
                bleStatus = "Connecting over Bluetooth…"
                bleProvisioner.provision(
                    device = device,
                    config = BleProvisionConfig(
                        deviceId = response.deviceId,
                        setupCode = setupCode,
                        ssid = ssid.trim(),
                        wifiPassword = wifiPassword,
                        mqttHost = response.mqtt.host,
                        mqttPort = response.mqtt.port,
                        mqttPassword = response.secret,
                    ),
                ) { state ->
                    bleStatus = bleStatusLabel(state)
                }
                bleStatus = "Node online"
                fleet = api.devices()
                onDone()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                bleError = bleErrorText(e)
                bleStatus = null
            } finally {
                bleProvisioning = false
            }
        }
    }

    private fun bleErrorText(e: Exception): String = when (e) {
        is BleProvisionException -> e.message ?: "Bluetooth setup failed."
        else -> friendlyError(e)
    }

    private companion object {
        val deviceIdPattern = Regex("^[A-Za-z0-9._-]+$")
    }
}
