package org.unesa.agc.ui.screens.fleet

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import org.unesa.agc.ble.BleProvisionDevice
import org.unesa.agc.data.DeviceDto
import org.unesa.agc.data.ProvisionDeviceResponse
import org.unesa.agc.data.formatIso
import org.unesa.agc.ui.components.AgcGlassPanel
import org.unesa.agc.ui.components.AgcGroupedSection
import org.unesa.agc.ui.components.AgcPlusButton
import org.unesa.agc.ui.components.AgcScreenHeader
import org.unesa.agc.ui.components.AgcListRow
import org.unesa.agc.ui.components.AgcPrimaryButton
import org.unesa.agc.ui.components.AgcRowSeparator
import org.unesa.agc.ui.components.AgcStatus
import org.unesa.agc.ui.components.AgcStatusChip
import org.unesa.agc.ui.components.AgcTextField
import org.unesa.agc.ui.components.GlassStateCard
import org.unesa.agc.ui.components.clickableNoRipple
import org.unesa.agc.ui.theme.AgcRadius
import org.unesa.agc.ui.theme.AgcSpacing
import org.unesa.agc.ui.theme.AgcThemeColors
import org.unesa.agc.ui.theme.AgcTypographyLight

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FleetScreen(viewModel: FleetViewModel) {
    val colors = AgcThemeColors.current
    var showProvision by remember { mutableStateOf(false) }
    var calibrationTarget by remember { mutableStateOf<DeviceDto?>(null) }
    val listState = rememberLazyListState()

    LaunchedEffect(Unit) { viewModel.refresh() }

    Column(Modifier.fillMaxSize().background(colors.groupedBackground)) {
        AgcScreenHeader(
            title = "Fleet",
            scrollState = listState,
            trailing = {
                AgcPlusButton(onClick = {
                    viewModel.resetBleState()
                    showProvision = true
                })
            },
        )
        when {
            viewModel.error != null -> GlassStateCard(
                modifier = Modifier.weight(1f).fillMaxWidth(),
                title = "Couldn't load fleet",
                body = viewModel.error ?: "Something went wrong.",
                actionLabel = "Try again",
                onAction = { viewModel.refresh() },
            )
            viewModel.loading && viewModel.fleet.isEmpty() -> CenteredLoading(
                modifier = Modifier.weight(1f).fillMaxWidth(),
            )
            else -> LazyColumn(
                Modifier.weight(1f).fillMaxSize(),
                state = listState,
                contentPadding = PaddingValues(top = AgcSpacing.sm.dp, bottom = AgcSpacing.tabBarClearance.dp),
                verticalArrangement = Arrangement.spacedBy(AgcSpacing.sectionGap.dp),
            ) {
                item {
                    FleetSection(
                        fleet = viewModel.fleet,
                        onCalibrate = {
                            viewModel.clearActionError()
                            calibrationTarget = it
                        },
                        onRotate = { viewModel.rotateDevice(it) },
                        onDelete = { viewModel.deleteDevice(it) },
                    )
                }
                viewModel.actionError?.let { message ->
                    item {
                        Text(
                            message,
                            style = AgcTypographyLight.footnote,
                            color = colors.statusAlarm,
                            modifier = Modifier.padding(horizontal = AgcSpacing.screenEdge.dp),
                        )
                    }
                }
            }
        }
    }

    calibrationTarget?.let { target ->
        ModalBottomSheet(
            onDismissRequest = {
                if (!viewModel.calibrating) {
                    calibrationTarget = null
                }
            },
            containerColor = colors.cardBackground,
        ) {
            CalibrationForm(
                device = target,
                viewModel = viewModel,
                onDone = { calibrationTarget = null },
            )
        }
    }

    if (showProvision) {
        ModalBottomSheet(
            onDismissRequest = {
                if (!viewModel.bleProvisioning) {
                    viewModel.cancelBleScan()
                    showProvision = false
                }
            },
            containerColor = colors.cardBackground,
        ) {
            ProvisionForm(
                viewModel = viewModel,
                onDone = {
                    showProvision = false
                    viewModel.refresh()
                },
            )
        }
    }

    viewModel.provisioned?.let { response ->
        SecretDialog(response) { viewModel.dismissSecret() }
    }
}

@Composable
private fun FleetSection(
    fleet: List<DeviceDto>,
    onCalibrate: (DeviceDto) -> Unit,
    onRotate: (String) -> Unit,
    onDelete: (String) -> Unit,
) {
    val colors = AgcThemeColors.current
    var selected by remember { mutableStateOf<DeviceDto?>(null) }
    AgcGroupedSection(
        header = "FLEET",
        footer = "Every LPG sensor node in the system. Tap a node to manage it.",
    ) {
        if (fleet.isEmpty()) {
            Text(
                "No nodes provisioned yet. Add one with + Node.",
                style = AgcTypographyLight.footnote,
                color = colors.secondaryLabel,
                modifier = Modifier.padding(AgcSpacing.cardInset.dp),
            )
        }
        fleet.forEachIndexed { index, node ->
            AgcListRow(
                title = node.deviceId,
                subtitle = buildString {
                    node.lastSeen?.let { append("last seen ${formatIso(it) ?: it}") } ?: append("last seen never")
                    node.lastPpm?.let { append(" · ${it.toInt()} ppm") }
                },
                trailing = {
                    AgcStatusChip(
                        when (node.status) {
                            "online" -> AgcStatus.OK
                            "alarm" -> AgcStatus.ALARM
                            else -> AgcStatus.OFFLINE
                        }
                    )
                },
                onClick = { selected = node },
            )
            if (index < fleet.lastIndex) AgcRowSeparator()
        }
    }
    selected?.let { node ->
        AlertDialog(
            onDismissRequest = { selected = null },
            title = { Text(node.deviceId) },
            text = {
                Column {
                    Text(
                        "Manage this sensor node. Updating calibration keeps the current MQTT secret; rotating it invalidates the current one on the device.",
                        style = AgcTypographyLight.footnote,
                        color = colors.secondaryLabel,
                    )
                    Spacer(Modifier.height(AgcSpacing.md.dp))
                    ManageNodeAction(
                        label = "Calibrate",
                        onClick = {
                            onCalibrate(node)
                            selected = null
                        },
                    )
                    AgcRowSeparator()
                    ManageNodeAction(
                        label = "Rotate secret",
                        onClick = {
                            onRotate(node.deviceId)
                            selected = null
                        },
                    )
                    AgcRowSeparator()
                    ManageNodeAction(
                        label = "Delete device",
                        destructive = true,
                        onClick = {
                            onDelete(node.deviceId)
                            selected = null
                        },
                    )
                }
            },
            confirmButton = {
                TextButton(onClick = { selected = null }) { Text("Cancel") }
            },
            containerColor = colors.cardBackground,
        )
    }
}

@Composable
private fun ManageNodeAction(
    label: String,
    destructive: Boolean = false,
    onClick: () -> Unit,
) {
    val colors = AgcThemeColors.current
    Text(
        label,
        style = AgcTypographyLight.headline,
        color = if (destructive) colors.statusAlarm else colors.tint,
        modifier = Modifier
            .fillMaxWidth()
            .clickableNoRipple(onClick = onClick)
            .padding(vertical = AgcSpacing.sm.dp),
    )
}

@Composable
private fun CalibrationForm(
    device: DeviceDto,
    viewModel: FleetViewModel,
    onDone: () -> Unit,
) {
    val colors = AgcThemeColors.current
    var r0 by remember(device.deviceId) { mutableStateOf(device.r0.toString()) }
    var slope by remember(device.deviceId) { mutableStateOf(device.slope.toString()) }
    var intercept by remember(device.deviceId) { mutableStateOf(device.intercept.toString()) }
    var localError by remember { mutableStateOf<String?>(null) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = AgcSpacing.lg.dp)
            .padding(bottom = AgcSpacing.xl.dp),
    ) {
        Text(
            "Calibrate ${device.deviceId}",
            style = AgcTypographyLight.title2,
            color = colors.label,
        )
        Spacer(Modifier.height(AgcSpacing.md.dp))
        Text(
            "Saved per node and pushed as retained MQTT config. R0 and the LPG curve convert the MQ-2 voltage into ppm; the node stores them in NVS.",
            style = AgcTypographyLight.footnote,
            color = colors.secondaryLabel,
        )
        Spacer(Modifier.height(AgcSpacing.md.dp))
        AgcTextField(
            value = r0,
            onValueChange = { value ->
                r0 = value
                localError = null
            },
            label = "R0 calibration (kΩ, greater than 0)",
        )
        Spacer(Modifier.height(AgcSpacing.sm.dp))
        AgcTextField(
            value = slope,
            onValueChange = { value ->
                slope = value
                localError = null
            },
            label = "LPG slope (m, negative)",
        )
        Spacer(Modifier.height(AgcSpacing.sm.dp))
        AgcTextField(
            value = intercept,
            onValueChange = { value ->
                intercept = value
                localError = null
            },
            label = "LPG intercept (b)",
        )
        (localError ?: viewModel.actionError)?.let { message ->
            Spacer(Modifier.height(AgcSpacing.sm.dp))
            Text(
                message,
                style = AgcTypographyLight.footnote,
                color = colors.statusAlarm,
            )
        }
        Spacer(Modifier.height(AgcSpacing.lg.dp))
        AgcPrimaryButton(
            label = if (viewModel.calibrating) "Saving…" else "Save calibration",
            onClick = {
                val r = r0.trim().toDoubleOrNull()
                val m = slope.trim().toDoubleOrNull()
                val b = intercept.trim().toDoubleOrNull()
                if (
                    r == null || m == null || b == null ||
                    !r.isFinite() || !m.isFinite() || !b.isFinite() ||
                    r <= 0.0 || m >= 0.0
                ) {
                    localError = "Enter R0 greater than 0, a negative slope, and a valid intercept."
                    return@AgcPrimaryButton
                }
                localError = null
                viewModel.updateCalibration(device.deviceId, r, m, b) { success ->
                    if (success) onDone()
                }
            },
            loading = viewModel.calibrating,
        )
    }
}

private enum class ProvisionMode { Nearby, Manual }

@Composable
private fun ProvisionForm(viewModel: FleetViewModel, onDone: () -> Unit) {
    val colors = AgcThemeColors.current
    var mode by remember { mutableStateOf(ProvisionMode.Nearby) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = AgcSpacing.lg.dp)
            .padding(bottom = AgcSpacing.xl.dp),
    ) {
        Text(
            "Provision node",
            style = AgcTypographyLight.title2,
            color = colors.label,
        )
        Spacer(Modifier.height(AgcSpacing.md.dp))
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(AgcSpacing.sm.dp),
        ) {
            ProvisionModeButton(
                label = "Nearby Bluetooth",
                selected = mode == ProvisionMode.Nearby,
                modifier = Modifier.weight(1f),
                onClick = { mode = ProvisionMode.Nearby },
            )
            ProvisionModeButton(
                label = "Manual credentials",
                selected = mode == ProvisionMode.Manual,
                modifier = Modifier.weight(1f),
                onClick = { mode = ProvisionMode.Manual },
            )
        }
        Spacer(Modifier.height(AgcSpacing.lg.dp))
        if (mode == ProvisionMode.Nearby) {
            NearbyProvisionForm(viewModel, onDone)
        } else {
            ManualProvisionForm(viewModel, onDone)
        }
    }
}

@Composable
private fun ProvisionModeButton(
    label: String,
    selected: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    val colors = AgcThemeColors.current
    Box(
        modifier = modifier
            .heightIn(min = 44.dp)
            .background(
                if (selected) colors.tint else colors.elevatedBackground,
                RoundedCornerShape(14.dp),
            )
            .clickableNoRipple(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            label,
            style = AgcTypographyLight.footnote,
            color = if (selected) Color.White else colors.label,
            modifier = Modifier.padding(horizontal = AgcSpacing.sm.dp, vertical = AgcSpacing.sm.dp),
        )
    }
}

@Composable
private fun NearbyProvisionForm(viewModel: FleetViewModel, onDone: () -> Unit) {
    val colors = AgcThemeColors.current
    var selected by remember { mutableStateOf<BleProvisionDevice?>(null) }
    var ssid by remember { mutableStateOf("") }
    var wifiPassword by remember { mutableStateOf("") }
    var setupCode by remember { mutableStateOf("") }

    Column(Modifier.fillMaxWidth()) {
        Text(
            "Power on the node in setup mode: first boot, or hold its button while powering on. Then enter the six-digit code shown on the node OLED.",
            style = AgcTypographyLight.footnote,
            color = colors.secondaryLabel,
        )
        Spacer(Modifier.height(AgcSpacing.md.dp))
        AgcPrimaryButton(
            label = if (viewModel.bleScanning) "Scanning…" else "Scan nearby nodes",
            onClick = {
                selected = null
                viewModel.scanBleDevices()
            },
            loading = viewModel.bleScanning,
            enabled = !viewModel.bleProvisioning,
        )
        if (viewModel.bleDevices.isNotEmpty()) {
            Spacer(Modifier.height(AgcSpacing.md.dp))
            viewModel.bleDevices.forEach { device ->
                val active = selected?.address == device.address
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = AgcSpacing.xs.dp)
                        .background(
                            if (active) colors.tint.copy(alpha = 0.16f) else colors.elevatedBackground,
                            RoundedCornerShape(12.dp),
                        )
                        .clickableNoRipple(enabled = !viewModel.bleProvisioning) {
                            selected = device
                        }
                        .padding(horizontal = AgcSpacing.md.dp, vertical = AgcSpacing.sm.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(device.name, style = AgcTypographyLight.headline, color = colors.label)
                        Text(
                            "Signal ${device.rssi} dBm",
                            style = AgcTypographyLight.footnote,
                            color = colors.secondaryLabel,
                        )
                    }
                    if (active) {
                        AgcStatusChip(AgcStatus.OK, labelOverride = "SELECTED")
                    }
                }
            }
        } else if (!viewModel.bleScanning) {
            Spacer(Modifier.height(AgcSpacing.sm.dp))
            Text(
                "Scan to find a node advertising AntiGasChamber setup.",
                style = AgcTypographyLight.footnote,
                color = colors.secondaryLabel,
            )
        }
        Spacer(Modifier.height(AgcSpacing.md.dp))
        AgcTextField(
            value = ssid,
            onValueChange = { ssid = it },
            label = "Wi-Fi name",
        )
        Spacer(Modifier.height(AgcSpacing.sm.dp))
        AgcTextField(
            value = wifiPassword,
            onValueChange = { wifiPassword = it },
            label = "Wi-Fi password",
            secure = true,
        )
        Spacer(Modifier.height(AgcSpacing.sm.dp))
        AgcTextField(
            value = setupCode,
            onValueChange = { setupCode = it.filter { ch -> ch.isDigit() }.take(6) },
            label = "Six-digit setup code",
        )
        viewModel.bleStatus?.let { status ->
            Spacer(Modifier.height(AgcSpacing.sm.dp))
            Text(status, style = AgcTypographyLight.footnote, color = colors.tint)
        }
        viewModel.bleError?.let { message ->
            Spacer(Modifier.height(AgcSpacing.sm.dp))
            Text(message, style = AgcTypographyLight.footnote, color = colors.statusAlarm)
        }
        Spacer(Modifier.height(AgcSpacing.lg.dp))
        AgcPrimaryButton(
            label = if (viewModel.bleProvisioning) "Provisioning…" else "Provision over Bluetooth",
            onClick = {
                selected?.let { target ->
                    viewModel.provisionNearby(target, ssid, wifiPassword, setupCode, onDone)
                }
            },
            enabled = selected != null && ssid.isNotBlank() && setupCode.length == 6,
            loading = viewModel.bleProvisioning,
        )
    }
}

@Composable
private fun ManualProvisionForm(viewModel: FleetViewModel, onDone: () -> Unit) {
    val colors = AgcThemeColors.current
    var deviceId by remember { mutableStateOf("") }

    Column(Modifier.fillMaxWidth()) {
        Text(
            "Create MQTT credentials for a node. Use the node's setup hotspot to enter them, or copy them to the IoT team.",
            style = AgcTypographyLight.footnote,
            color = colors.secondaryLabel,
        )
        Spacer(Modifier.height(AgcSpacing.md.dp))
        AgcTextField(
            value = deviceId,
            onValueChange = { deviceId = it },
            label = "Device ID (e.g. AGC-003)",
        )
        Spacer(Modifier.height(AgcSpacing.lg.dp))
        AgcPrimaryButton(
            label = "Provision",
            onClick = {
                viewModel.provisionDevice(deviceId, onDone)
            },
            enabled = deviceId.isNotBlank(),
            loading = viewModel.provisioning,
        )
    }
}

@Composable
private fun SecretDialog(response: ProvisionDeviceResponse, onDismiss: () -> Unit) {
    val colors = AgcThemeColors.current
    androidx.compose.material3.AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            Text(
                "Done",
                style = AgcTypographyLight.headline,
                color = colors.tint,
                modifier = Modifier.clickableNoRipple(onClick = onDismiss),
            )
        },
        title = {
            Text(
                "${response.deviceId} provisioned",
                style = AgcTypographyLight.headline,
                color = colors.label,
            )
        },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text(
                    "Use these values on the node. To configure it over the setup hotspot, join ${response.deviceId}-Setup and open http://192.168.4.1, then enter the code shown on the node OLED.",
                    style = AgcTypographyLight.footnote,
                    color = colors.secondaryLabel,
                )
                Spacer(Modifier.height(AgcSpacing.md.dp))
                SecretRow("MQTT host", response.mqtt.host)
                SecretRow("MQTT port", response.mqtt.port.toString())
                SecretRow("MQTT username", response.mqtt.username)
                SecretRow("MQTT password", response.secret)
                SecretRow("Topic", response.mqtt.topic)
            }
        },
        containerColor = colors.cardBackground,
    )
}

@Composable
private fun SecretRow(label: String, value: String) {
    val colors = AgcThemeColors.current
    Column(Modifier.fillMaxWidth().padding(vertical = AgcSpacing.xs.dp)) {
        Text(
            label,
            style = AgcTypographyLight.caption1,
            color = colors.secondaryLabel,
        )
        Text(
            value,
            style = AgcTypographyLight.monoValue.copy(fontWeight = FontWeight.SemiBold, fontSize = AgcTypographyLight.footnote.fontSize),
            color = colors.label,
        )
    }
}

@Composable
private fun CenteredLoading(modifier: Modifier = Modifier) {
    val colors = AgcThemeColors.current
    Column(
        modifier = modifier,
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        androidx.compose.material3.CircularProgressIndicator(color = colors.tint)
        Spacer(Modifier.height(AgcSpacing.lg.dp))
        Text(
            "Loading fleet…",
            style = AgcTypographyLight.subheadline,
            color = colors.secondaryLabel,
        )
    }
}
