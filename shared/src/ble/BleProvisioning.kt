package org.unesa.agc.ble

import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

const val BLE_PROVISION_SERVICE_UUID = "5f1b0001-7a4e-4d2b-9b1a-2f0c3c4d5e6f"
const val BLE_PROVISION_WRITE_UUID = "5f1b0002-7a4e-4d2b-9b1a-2f0c3c4d5e6f"
const val BLE_PROVISION_STATUS_UUID = "5f1b0003-7a4e-4d2b-9b1a-2f0c3c4d5e6f"
const val BLE_CHUNK_SIZE = 18

class BleProvisionException(message: String) : Exception(message)

data class BleProvisionDevice(
    val address: String,
    val name: String,
    val rssi: Int,
)

data class BleProvisionConfig(
    val deviceId: String,
    val setupCode: String,
    val ssid: String,
    val wifiPassword: String,
    val mqttHost: String,
    val mqttPort: Int,
    val mqttPassword: String,
)

interface BleProvisioner {
    suspend fun scan(timeoutMs: Long, onDevice: (BleProvisionDevice) -> Unit)
    suspend fun provision(
        device: BleProvisionDevice,
        config: BleProvisionConfig,
        onStatus: (String) -> Unit,
    )
}

expect fun createBleProvisioner(): BleProvisioner

@Serializable
private data class BleConfigureRequest(
    @SerialName("type") val type: String = "configure",
    @SerialName("deviceId") val deviceId: String,
    @SerialName("code") val code: String,
    @SerialName("ssid") val ssid: String,
    @SerialName("password") val password: String,
    @SerialName("mqttHost") val mqttHost: String,
    @SerialName("mqttPort") val mqttPort: Int,
    @SerialName("mqttPassword") val mqttPassword: String,
)

fun encodeBleConfigureRequest(config: BleProvisionConfig): String {
    val request = BleConfigureRequest(
        deviceId = config.deviceId,
        code = config.setupCode,
        ssid = config.ssid,
        password = config.wifiPassword,
        mqttHost = config.mqttHost,
        mqttPort = config.mqttPort,
        mqttPassword = config.mqttPassword,
    )
    return Json.encodeToString(request) + "\n"
}

suspend fun <T> bleWithTimeout(millis: Long, block: suspend () -> T): T {
    return try {
        withTimeout(millis) { block() }
    } catch (e: TimeoutCancellationException) {
        throw BleProvisionException("The node took too long to respond.")
    }
}

class BleLineAssembler {
    private var pending = ByteArray(0)

    fun append(chunk: ByteArray): List<String> {
        val combined = ByteArray(pending.size + chunk.size)
        pending.copyInto(combined)
        chunk.copyInto(combined, pending.size)
        val lines = mutableListOf<String>()
        var start = 0
        for (index in combined.indices) {
            if (combined[index] == '\n'.code.toByte()) {
                lines.add(combined.copyOfRange(start, index).decodeToString())
                start = index + 1
            }
        }
        pending = combined.copyOfRange(start, combined.size)
        return lines
    }

    fun reset() {
        pending = ByteArray(0)
    }
}

data class BleStatusMessage(val state: String, val message: String?)

fun parseBleStatusLine(line: String): BleStatusMessage? {
    return try {
        val obj = Json.parseToJsonElement(line).jsonObject
        val state = obj["state"]?.jsonPrimitive?.contentOrNull ?: return null
        BleStatusMessage(state, obj["message"]?.jsonPrimitive?.contentOrNull)
    } catch (_: Exception) {
        null
    }
}

fun bleStatusErrorText(reason: String?): String = when (reason) {
    "invalid_code" -> "The setup code is wrong. Check the six-digit code on the node OLED."
    "wrong_device" -> "The node reported a different device ID."
    "wifi_failed" -> "The node could not join that Wi-Fi network. Check the network name and password."
    "mqtt_failed" -> "The node joined Wi-Fi but could not connect to MQTT. Check the broker host and password."
    "invalid_config" -> "The node rejected the provisioning settings."
    else -> "The node could not complete provisioning."
}

fun bleStatusLabel(state: String): String = when (state) {
    "connecting_wifi" -> "Connecting to Wi-Fi…"
    "connecting_mqtt" -> "Connecting to MQTT…"
    "online" -> "Node online"
    else -> state
}
