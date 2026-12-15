package org.unesa.agc.ui.screens.auth

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import kotlinx.coroutines.launch
import org.unesa.agc.AppGraph
import org.unesa.agc.data.ApiException
import org.unesa.agc.data.friendlyError

@Composable
fun AuthGate(graph: AppGraph) {
    var mode by remember { mutableStateOf("login") }
    var submitting by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    if (mode == "register") {
        RegisterScreen(
            error = error,
            submitting = submitting,
            onRegister = { email, password, code ->
                submitting = true
                error = null
                scope.launch {
                    try {
                        graph.register(email, password, code)
                    } catch (e: ApiException) {
                        error = "${e.status}:${e.message ?: "registration failed"}"
                    } catch (e: Exception) {
                        error = friendlyError(e)
                    } finally {
                        submitting = false
                    }
                }
            },
            onBackToLogin = {
                mode = "login"
                error = null
            },
        )
        return
    }

    LoginScreen(
        error = error,
        submitting = submitting,
        onLogin = { email, password ->
            submitting = true
            error = null
            scope.launch {
                try {
                    graph.signIn(email, password)
                } catch (e: Exception) {
                    error = friendlyError(e)
                } finally {
                    submitting = false
                }
            }
        },
        onGoToRegister = {
            mode = "register"
            error = null
        },
    )
}
