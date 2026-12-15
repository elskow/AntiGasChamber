package org.unesa.agc.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class LoginRequest(val email: String, val password: String)

@Serializable
data class LoginResponse(
    val token: String,
    @SerialName("userId") val userId: Long,
)

@Serializable
data class PushTokenRequest(val token: String, val platform: String)

@Serializable
data class DeviceCalibrationDto(
    @SerialName("r0") val r0: Double,
    @SerialName("slope") val slope: Double,
    @SerialName("intercept") val intercept: Double,
)

@Serializable
data class DeviceDto(
    @SerialName("deviceId") val deviceId: String,
    @SerialName("status") val status: String,
    @SerialName("lastSeen") val lastSeen: String? = null,
    @SerialName("lastPpm") val lastPpm: Double? = null,
    @SerialName("r0") val r0: Double = 0.98,
    @SerialName("slope") val slope: Double = -0.473,
    @SerialName("intercept") val intercept: Double = 1.413,
)

@Serializable
data class ReadingDto(
    @SerialName("deviceId") val deviceId: String,
    @SerialName("ppm") val ppm: Double,
    @SerialName("temp") val temperature: Double? = null,
    @SerialName("rawRatio") val rawRatio: Double? = null,
    @SerialName("receivedAt") val receivedAt: String? = null,
)

@Serializable
data class AlertDto(
    @SerialName("alertId") val alertId: String,
    @SerialName("deviceId") val deviceId: String,
    @SerialName("severity") val severity: String,
    @SerialName("peakPpm") val peakPpm: Double,
    @SerialName("triggeredAt") val triggeredAt: String,
    @SerialName("readAt") val readAt: String? = null,
)

@Serializable
data class ProvisionDeviceRequest(
    @SerialName("deviceId") val deviceId: String,
)

@Serializable
data class MqttInfo(
    @SerialName("host") val host: String = "",
    @SerialName("port") val port: Int = 1883,
    @SerialName("username") val username: String,
    @SerialName("topic") val topic: String,
)

@Serializable
data class ProvisionDeviceResponse(
    @SerialName("deviceId") val deviceId: String,
    @SerialName("secret") val secret: String,
    @SerialName("mqtt") val mqtt: MqttInfo,
)

@Serializable
data class RegisterRequest(
    @SerialName("email") val email: String,
    @SerialName("password") val password: String,
)

@Serializable
data class SettingsDto(
    @SerialName("warningPpm") val warningPpm: Double = 200.0,
    @SerialName("alarmPpm") val alarmPpm: Double = 800.0,
    @SerialName("clearMarginPpm") val clearMarginPpm: Double = 100.0,
    @SerialName("confirmations") val confirmations: Int = 3,
    @SerialName("minAlertIntervalMinutes") val minAlertIntervalMinutes: Int = 10,
    @SerialName("readingRetentionDays") val readingRetentionDays: Int = 30,
    @SerialName("offlineTimeoutSeconds") val offlineTimeoutSeconds: Int = 90,
    @SerialName("apnsKeyPath") val apnsKeyPath: String = "",
    @SerialName("apnsKeyId") val apnsKeyId: String = "",
    @SerialName("apnsTeamId") val apnsTeamId: String = "",
    @SerialName("apnsBundleId") val apnsBundleId: String = "org.unesa.agc.AntiGasChamber",
    @SerialName("apnsProduction") val apnsProduction: Boolean = false,
    @SerialName("fcmProjectId") val fcmProjectId: String = "",
)

@Serializable
data class UserDto(
    @SerialName("id") val id: Long,
    @SerialName("email") val email: String,
    @SerialName("createdAt") val createdAt: String? = null,
)

@Serializable
data class UsersResponse(
    @SerialName("users") val users: List<UserDto>,
)

@Serializable
data class PasswordChangeRequest(
    @SerialName("password") val password: String,
)

@Serializable
data class StatusResponse(
    @SerialName("status") val status: String,
)

@Serializable
data class PagedAlerts(
    @SerialName("items") val items: List<AlertDto>,
    @SerialName("next") val next: String? = null,
)
