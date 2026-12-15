package org.unesa.agc

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.tooling.preview.Preview
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.jetbrains.compose.reload.DevelopmentEntryPoint
import org.unesa.agc.data.AgcApi
import org.unesa.agc.data.HttpClientFactory
import org.unesa.agc.data.TokenStore
import org.unesa.agc.data.platformTokenStore
import org.unesa.agc.data.remote.LiveSocket
import org.unesa.agc.push.AlertCenter
import org.unesa.agc.push.AlertPresenter
import org.unesa.agc.push.PushRegistrar
import org.unesa.agc.push.PushTokenProvider
import org.unesa.agc.ui.screens.auth.AuthGate
import org.unesa.agc.ui.screens.fleet.AppHomeScreen
import org.unesa.agc.ui.screens.fleet.FleetViewModel
import org.unesa.agc.ui.theme.AgcTheme

private object InMemoryTokenStore : TokenStore {
    private var token: String? = null
    private var emailValue: String? = null
    override suspend fun token(): String? = token
    override suspend fun save(token: String) { this.token = token }
    override suspend fun email(): String? = emailValue
    override suspend fun saveEmail(email: String) { emailValue = email }
    override suspend fun clear() {
        token = null
        emailValue = null
    }
}

private object SilentAlertPresenter : AlertPresenter {
    override fun present(alertId: String, title: String, body: String, severity: String) {}
}

private class MemoryPushTokenProvider : PushTokenProvider {
    private var token: String? = null
    override suspend fun currentToken(): String? = token
    fun update(token: String) {
        this.token = token
    }
}

class AppGraph(
    private val baseUrl: String,
    val tokenStore: TokenStore = platformTokenStore() ?: InMemoryTokenStore,
) {
    val session = SessionController(tokenStore)
    val api = AgcApi(baseUrl, tokenStore, HttpClientFactory())
    val alertCenter = AlertCenter(presenter = SilentAlertPresenter)

    var pushRegistrar: PushRegistrar? = null

    val fleetViewModel: FleetViewModel by lazy {
        FleetViewModel(api, LiveSocket(baseUrl, tokenStore), alertCenter)
    }

    suspend fun signIn(email: String, password: String) {
        api.login(email, password)
        session.signIn(email)
        registerPushIfNeeded()
    }

    suspend fun register(email: String, password: String, code: String) {
        api.register(email, password, code)
        session.signIn(email)
        registerPushIfNeeded()
    }

    suspend fun restoreSession() {
        session.restore()
        if (session.state.signedIn) registerPushIfNeeded()
    }

    suspend fun registerPushIfNeeded() {
        runCatching { pushRegistrar?.registerIfNeeded(PushPlatform) }
    }

    suspend fun signOut() {
        alertCenter.dismiss()
        session.signOut()
    }
}

object AppGraphHolder {
    val graph: AppGraph by lazy { AppGraph(BackendBaseUrl) }
    private val pushTokens = MemoryPushTokenProvider()

    fun configureBackendUrl(url: String) {
        BackendBaseUrl = url
    }

    fun restoreSession() {
        CoroutineScope(Dispatchers.Main).launch { graph.restoreSession() }
    }

    fun installPushRegistration() {
        graph.pushRegistrar = PushRegistrar(
            provider = pushTokens,
            register = { token, platform -> graph.api.registerPushToken(token, platform) },
        )
    }

    fun updatePushToken(token: String) {
        pushTokens.update(token)
        CoroutineScope(Dispatchers.Main).launch {
            if (graph.session.state.signedIn) {
                graph.registerPushIfNeeded()
            }
        }
    }
}

@Composable
@Preview
@DevelopmentEntryPoint
fun App() {
    AgcTheme {
        val graph = remember { AppGraphHolder.graph }
        val session = graph.session.state
        LaunchedEffect(Unit) { graph.restoreSession() }
        if (session.signedIn) {
            AppHomeScreen(graph)
        } else {
            AuthGate(graph)
        }
    }
}
