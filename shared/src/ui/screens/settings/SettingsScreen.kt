package org.unesa.agc.ui.screens.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import org.unesa.agc.AppGraph
import org.unesa.agc.data.SettingsDto
import org.unesa.agc.data.UserDto
import org.unesa.agc.data.formatIso
import org.unesa.agc.data.friendlyError
import org.unesa.agc.ui.components.AgcGroupedSection
import org.unesa.agc.ui.components.AgcListRow
import org.unesa.agc.ui.components.AgcPrimaryButton
import org.unesa.agc.ui.components.AgcRowSeparator
import org.unesa.agc.ui.components.AgcScreenHeader
import org.unesa.agc.ui.components.AgcTextField
import org.unesa.agc.ui.components.clickableNoRipple
import org.unesa.agc.ui.theme.AgcSpacing
import org.unesa.agc.ui.theme.AgcThemeColors
import org.unesa.agc.ui.theme.AgcTypographyLight

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(graph: AppGraph) {
    val colors = AgcThemeColors.current
    val session = graph.session.state
    val scope = rememberCoroutineScope()
    var users by remember { mutableStateOf<List<UserDto>>(emptyList()) }
    var usersError by remember { mutableStateOf<String?>(null) }
    var userToDelete by remember { mutableStateOf<UserDto?>(null) }
    var showAddUser by remember { mutableStateOf(false) }
    var newEmail by remember { mutableStateOf("") }
    var newPassword by remember { mutableStateOf("") }
    var addUserError by remember { mutableStateOf<String?>(null) }
    var addingUser by remember { mutableStateOf(false) }
    var serverSettings by remember { mutableStateOf<SettingsDto?>(null) }
    var settingsError by remember { mutableStateOf<String?>(null) }
    var showSettings by remember { mutableStateOf(false) }
    var savingSettings by remember { mutableStateOf(false) }
    var settingsSaveError by remember { mutableStateOf<String?>(null) }

    suspend fun refreshUsers() {
        try {
            users = graph.api.users().users
        } catch (e: Exception) {
            usersError = friendlyError(e)
        }
    }

    suspend fun refreshSettings() {
        try {
            serverSettings = graph.api.settings()
            settingsError = null
        } catch (e: Exception) {
            settingsError = friendlyError(e)
        }
    }

    LaunchedEffect(Unit) {
        refreshUsers()
        refreshSettings()
    }

    Column(Modifier.fillMaxSize().background(colors.groupedBackground)) {
        AgcScreenHeader(title = "Settings", scrollState = null)
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(top = AgcSpacing.xs.dp, bottom = AgcSpacing.tabBarClearance.dp),
            verticalArrangement = Arrangement.spacedBy(AgcSpacing.sectionGap.dp),
        ) {
            item {
                AgcGroupedSection(
                    header = "SERVER SETTINGS",
                    footer = settingsError ?: "Alert thresholds sync to nodes; retention, timeouts, and push delivery apply across the deployment.",
                ) {
                    serverSettings?.let { current ->
                        AgcListRow(
                            title = "Alert thresholds",
                            subtitle = "${numberText(current.warningPpm)} ppm warning · ${numberText(current.alarmPpm)} ppm alarm · ${numberText(current.clearMarginPpm)} ppm clear margin",
                        )
                        AgcRowSeparator()
                        AgcListRow(
                            title = "Retention and timing",
                            subtitle = "Keep ${current.readingRetentionDays} days · ${current.confirmations} confirmations · ${current.minAlertIntervalMinutes} min cooldown",
                        )
                        AgcRowSeparator()
                        AgcListRow(
                            title = "Device timeout",
                            subtitle = "Mark offline after ${current.offlineTimeoutSeconds} seconds without telemetry",
                        )
                        AgcRowSeparator()
                        AgcListRow(
                            title = "Push delivery",
                            subtitle = pushSummary(current),
                        )
                        AgcRowSeparator()
                    }
                    AgcListRow(
                        title = if (serverSettings == null) "Retry loading settings…" else "Edit server settings…",
                        onClick = {
                            if (serverSettings == null) {
                                scope.launch { refreshSettings() }
                            } else {
                                settingsSaveError = null
                                showSettings = true
                            }
                        },
                    )
                }
            }
            item {
                AgcGroupedSection(
                    header = "USERS",
                    footer = if (usersError != null) usersError else "All accounts on this deployment.",
                ) {
                    users.forEachIndexed { index, user ->
                        AgcListRow(
                            title = user.email,
                            subtitle = formatIso(user.createdAt) ?: "",
                            trailing = {
                                Text(
                                    "Delete",
                                    style = AgcTypographyLight.footnote,
                                    color = AgcThemeColors.current.statusAlarm,
                                    modifier = Modifier.clickableNoRipple { userToDelete = user },
                                )
                            },
                        )
                        if (index < users.lastIndex) AgcRowSeparator()
                    }
                }
            }
            item {
                AgcGroupedSection(
                    header = "ADD USER",
                    footer = "New accounts can sign in immediately.",
                ) {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = AgcSpacing.listRowMinHeight.dp)
                            .clickableNoRipple(onClick = {
                                newEmail = ""; newPassword = ""; addUserError = null
                                showAddUser = true
                            })
                            .padding(horizontal = AgcSpacing.cardInset.dp, vertical = AgcSpacing.md.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Add user…", style = AgcTypographyLight.body, modifier = Modifier.weight(1f))
                    }
                }
            }
            item {
                AgcGroupedSection(
                    header = "ACCOUNT",
                    footer = "Signing out clears this device's session.",
                ) {
                    AgcListRow(
                        title = session.email ?: "Signed in",
                        subtitle = "Session on this device",
                    )
                    AgcRowSeparator()
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = AgcSpacing.listRowMinHeight.dp)
                            .clickableNoRipple(onClick = { scope.launch { graph.signOut() } })
                            .padding(horizontal = AgcSpacing.cardInset.dp, vertical = AgcSpacing.md.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            "Sign out",
                            style = AgcTypographyLight.body,
                            color = colors.statusAlarm,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }
            item {
                AgcGroupedSection(
                    header = "ABOUT",
                    footer = null,
                ) {
                    AgcListRow(
                        title = "Version",
                        subtitle = "1.0 (1)",
                    )
                }
            }
            item {
                Column(
                    Modifier.fillMaxWidth().padding(top = AgcSpacing.sm.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(
                        "AntiGasChamber",
                        style = AgcTypographyLight.footnote,
                        color = colors.secondaryLabel,
                    )
                    Spacer(Modifier.padding(top = AgcSpacing.xs.dp))
                    Text(
                        "LPG leak alerts",
                        style = AgcTypographyLight.caption1,
                        color = colors.secondaryLabel,
                    )
                }
            }
        }
    }
    if (showSettings) {
        serverSettings?.let { initial ->
            ServerSettingsSheet(
                initial = initial,
                saving = savingSettings,
                error = settingsSaveError,
                onDismiss = {
                    if (!savingSettings) {
                        showSettings = false
                        settingsSaveError = null
                    }
                },
                onSave = { next ->
                    savingSettings = true
                    settingsSaveError = null
                    scope.launch {
                        try {
                            serverSettings = graph.api.updateSettings(next)
                            showSettings = false
                        } catch (e: Exception) {
                            settingsSaveError = friendlyError(e)
                        } finally {
                            savingSettings = false
                        }
                    }
                },
            )
        }
    }
    if (showAddUser) {
        AlertDialog(
            onDismissRequest = { if (!addingUser) showAddUser = false },
            title = { Text("Add user") },
            text = {
                Column {
                    AgcTextField(newEmail, { newEmail = it }, "Email")
                    AgcTextField(newPassword, { newPassword = it }, "Password (min 8 characters)", secure = true)
                    addUserError?.let {
                        Text(it, style = AgcTypographyLight.footnote, color = AgcThemeColors.current.statusAlarm)
                    }
                }
            },
            confirmButton = {
                TextButton(
                    enabled = !addingUser && newEmail.contains("@") && newPassword.length >= 8,
                    onClick = {
                        addingUser = true
                        addUserError = null
                        scope.launch {
                            try {
                                graph.api.createUser(newEmail.trim(), newPassword)
                                showAddUser = false
                                refreshUsers()
                            } catch (e: Exception) {
                                addUserError = friendlyError(e)
                            } finally {
                                addingUser = false
                            }
                        }
                    },
                ) { Text(if (addingUser) "Adding…" else "Add") }
            },
            dismissButton = {
                TextButton(enabled = !addingUser, onClick = { showAddUser = false }) { Text("Cancel") }
            },
        )
    }
    userToDelete?.let { user ->
        AlertDialog(
            onDismissRequest = { userToDelete = null },
            title = { Text("Delete account?") },
            text = { Text("${user.email} will be permanently removed.") },
            confirmButton = {
                TextButton(onClick = {
                    val id = user.id
                    userToDelete = null
                    scope.launch {
                        try {
                            graph.api.deleteUser(id)
                            refreshUsers()
                        } catch (e: Exception) {
                            usersError = friendlyError(e)
                        }
                    }
                }) { Text("Delete", color = colors.statusAlarm) }
            },
            dismissButton = {
                TextButton(onClick = { userToDelete = null }) { Text("Cancel") }
            },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ServerSettingsSheet(
    initial: SettingsDto,
    saving: Boolean,
    error: String?,
    onDismiss: () -> Unit,
    onSave: (SettingsDto) -> Unit,
) {
    val colors = AgcThemeColors.current
    var fields by remember(initial) { mutableStateOf(SettingsFields.from(initial)) }
    val (parsed, validationError) = fields.toDto()

    ModalBottomSheet(
        onDismissRequest = { if (!saving) onDismiss() },
        containerColor = colors.cardBackground,
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = AgcSpacing.cardInset.dp)
                .padding(bottom = AgcSpacing.lg.dp),
        ) {
            Text("Server settings", style = AgcTypographyLight.title2, color = colors.label)
            Text(
                "Changes apply immediately to alerts, retention, device timeouts, push delivery, and node alarm thresholds.",
                style = AgcTypographyLight.footnote,
                color = colors.secondaryLabel,
                modifier = Modifier.padding(top = AgcSpacing.xs.dp, bottom = AgcSpacing.md.dp),
            )

            SettingsGroupLabel("ALERTING")
            AgcTextField(fields.warningPpm, { fields = fields.copy(warningPpm = it) }, "Warning threshold (ppm)")
            SettingsFieldGap()
            AgcTextField(fields.alarmPpm, { fields = fields.copy(alarmPpm = it) }, "Alarm threshold (ppm)")
            SettingsFieldGap()
            AgcTextField(fields.clearMarginPpm, { fields = fields.copy(clearMarginPpm = it) }, "Clear margin (ppm)")
            SettingsFieldGap()
            AgcTextField(fields.confirmations, { fields = fields.copy(confirmations = it) }, "Confirmations")
            SettingsFieldGap()
            AgcTextField(fields.minAlertIntervalMinutes, { fields = fields.copy(minAlertIntervalMinutes = it) }, "Alert cooldown (minutes)")

            SettingsGroupGap()
            SettingsGroupLabel("DATA AND DEVICES")
            AgcTextField(fields.readingRetentionDays, { fields = fields.copy(readingRetentionDays = it) }, "Reading retention (days)")
            SettingsFieldGap()
            AgcTextField(fields.offlineTimeoutSeconds, { fields = fields.copy(offlineTimeoutSeconds = it) }, "Offline timeout (seconds)")

            SettingsGroupGap()
            SettingsGroupLabel("PUSH NOTIFICATIONS")
            AgcTextField(fields.apnsKeyPath, { fields = fields.copy(apnsKeyPath = it) }, "APNs key path (.p8)")
            SettingsFieldGap()
            AgcTextField(fields.apnsKeyId, { fields = fields.copy(apnsKeyId = it) }, "APNs key ID")
            SettingsFieldGap()
            AgcTextField(fields.apnsTeamId, { fields = fields.copy(apnsTeamId = it) }, "APNs team ID")
            SettingsFieldGap()
            AgcTextField(fields.apnsBundleId, { fields = fields.copy(apnsBundleId = it) }, "APNs bundle ID")
            SettingsFieldGap()
            AgcTextField(fields.fcmProjectId, { fields = fields.copy(fcmProjectId = it) }, "FCM project ID")
            Row(
                Modifier.fillMaxWidth().padding(vertical = AgcSpacing.md.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text("APNs production", style = AgcTypographyLight.body, color = colors.label)
                    Text(
                        "Use the production APNs host for App Store builds.",
                        style = AgcTypographyLight.footnote,
                        color = colors.secondaryLabel,
                    )
                }
                Switch(
                    checked = fields.apnsProduction,
                    onCheckedChange = { fields = fields.copy(apnsProduction = it) },
                )
            }

            val message = validationError ?: error
            if (message != null) {
                Spacer(Modifier.height(AgcSpacing.sm.dp))
                Text(message, style = AgcTypographyLight.footnote, color = colors.statusAlarm)
            }
            Spacer(Modifier.height(AgcSpacing.md.dp))
            AgcPrimaryButton(
                label = if (saving) "Saving…" else "Save settings",
                onClick = { parsed?.let(onSave) },
                enabled = parsed != null && !saving,
                loading = saving,
            )
            Spacer(Modifier.height(AgcSpacing.md.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
                Text(
                    "Cancel",
                    style = AgcTypographyLight.body,
                    color = colors.tint,
                    modifier = Modifier
                        .clickableNoRipple { if (!saving) onDismiss() }
                        .padding(horizontal = AgcSpacing.lg.dp, vertical = AgcSpacing.sm.dp),
                )
            }
        }
    }
}

@Composable
private fun SettingsGroupLabel(text: String) {
    Text(
        text,
        style = AgcTypographyLight.caption1,
        color = AgcThemeColors.current.secondaryLabel,
        modifier = Modifier.padding(bottom = AgcSpacing.sm.dp),
    )
}

@Composable
private fun SettingsFieldGap() {
    Spacer(Modifier.height(AgcSpacing.sm.dp))
}

@Composable
private fun SettingsGroupGap() {
    Spacer(Modifier.height(AgcSpacing.lg.dp))
}

private fun numberText(value: Double): String {
    return if (value % 1.0 == 0.0) value.toLong().toString() else value.toString()
}

private fun pushSummary(settings: SettingsDto): String {
    val apns = when {
        settings.apnsKeyPath.isBlank() -> "APNs dry-run"
        settings.apnsProduction -> "APNs production"
        else -> "APNs development"
    }
    val fcm = if (settings.fcmProjectId.isBlank()) "FCM dry-run" else "FCM ${settings.fcmProjectId}"
    return "$apns · $fcm"
}

private data class SettingsFields(
    val warningPpm: String,
    val alarmPpm: String,
    val clearMarginPpm: String,
    val confirmations: String,
    val minAlertIntervalMinutes: String,
    val readingRetentionDays: String,
    val offlineTimeoutSeconds: String,
    val apnsKeyPath: String,
    val apnsKeyId: String,
    val apnsTeamId: String,
    val apnsBundleId: String,
    val apnsProduction: Boolean,
    val fcmProjectId: String,
) {
    fun toDto(): Pair<SettingsDto?, String?> {
        val warning = warningPpm.trim().toDoubleOrNull()
        if (warning == null || warning <= 0.0) return null to "Warning threshold must be greater than 0."
        val alarm = alarmPpm.trim().toDoubleOrNull()
        if (alarm == null || alarm <= warning) return null to "Alarm threshold must be greater than the warning threshold."
        val clear = clearMarginPpm.trim().toDoubleOrNull()
        if (clear == null || clear < 0.0 || clear >= warning) return null to "Clear margin must be at least 0 and less than the warning threshold."
        val confirmationCount = confirmations.trim().toIntOrNull()
        if (confirmationCount == null || confirmationCount !in 1..100) return null to "Confirmations must be a whole number between 1 and 100."
        val cooldown = minAlertIntervalMinutes.trim().toIntOrNull()
        if (cooldown == null || cooldown !in 0..43200) return null to "Alert cooldown must be a whole number between 0 and 43200."
        val retention = readingRetentionDays.trim().toIntOrNull()
        if (retention == null || retention !in 1..3650) return null to "Reading retention must be a whole number between 1 and 3650."
        val offline = offlineTimeoutSeconds.trim().toIntOrNull()
        if (offline == null || offline !in 10..86400) return null to "Offline timeout must be a whole number between 10 and 86400."
        val keyPath = apnsKeyPath.trim()
        val keyId = apnsKeyId.trim()
        val teamId = apnsTeamId.trim()
        val bundleId = apnsBundleId.trim()
        if (keyPath.isNotEmpty()) {
            if (keyId.isEmpty()) return null to "APNs key ID is required when a key path is set."
            if (teamId.isEmpty()) return null to "APNs team ID is required when a key path is set."
            if (bundleId.isEmpty()) return null to "APNs bundle ID is required when a key path is set."
        }
        return SettingsDto(
            warningPpm = warning,
            alarmPpm = alarm,
            clearMarginPpm = clear,
            confirmations = confirmationCount,
            minAlertIntervalMinutes = cooldown,
            readingRetentionDays = retention,
            offlineTimeoutSeconds = offline,
            apnsKeyPath = keyPath,
            apnsKeyId = keyId,
            apnsTeamId = teamId,
            apnsBundleId = bundleId,
            apnsProduction = apnsProduction,
            fcmProjectId = fcmProjectId.trim(),
        ) to null
    }

    companion object {
        fun from(dto: SettingsDto) = SettingsFields(
            warningPpm = numberText(dto.warningPpm),
            alarmPpm = numberText(dto.alarmPpm),
            clearMarginPpm = numberText(dto.clearMarginPpm),
            confirmations = dto.confirmations.toString(),
            minAlertIntervalMinutes = dto.minAlertIntervalMinutes.toString(),
            readingRetentionDays = dto.readingRetentionDays.toString(),
            offlineTimeoutSeconds = dto.offlineTimeoutSeconds.toString(),
            apnsKeyPath = dto.apnsKeyPath,
            apnsKeyId = dto.apnsKeyId,
            apnsTeamId = dto.apnsTeamId,
            apnsBundleId = dto.apnsBundleId,
            apnsProduction = dto.apnsProduction,
            fcmProjectId = dto.fcmProjectId,
        )
    }
}
