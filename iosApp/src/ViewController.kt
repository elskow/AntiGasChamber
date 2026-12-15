package org.unesa.agc

import androidx.compose.runtime.remember
import androidx.compose.ui.window.ComposeUIViewController
import org.unesa.agc.ui.screens.auth.AuthGate
import org.unesa.agc.ui.screens.fleet.AlertsScreen
import org.unesa.agc.ui.screens.fleet.FleetScreen
import org.unesa.agc.ui.screens.settings.SettingsScreen
import org.unesa.agc.ui.theme.AgcTheme

fun LoginViewController() = ComposeUIViewController {
    AgcTheme {
        AuthGate(remember { AppGraphHolder.graph })
    }
}

fun FleetViewController() = ComposeUIViewController {
    AgcTheme {
        FleetScreen(AppGraphHolder.graph.fleetViewModel)
    }
}

fun AlertsViewController() = ComposeUIViewController {
    AgcTheme {
        AlertsScreen(AppGraphHolder.graph.fleetViewModel)
    }
}

fun SettingsViewController() = ComposeUIViewController {
    AgcTheme {
        SettingsScreen(AppGraphHolder.graph)
    }
}

fun watchSessionSignedIn(callback: (Boolean) -> Unit) {
    AppGraphHolder.restoreSession()
    AppGraphHolder.graph.session.addListener { session ->
        callback(session.signedIn)
    }
}
