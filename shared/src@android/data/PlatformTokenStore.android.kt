package org.unesa.agc.data

import android.content.Context
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine

object AndroidContextHolder {
    var appContext: Context? = null
    var blePermissionRequester: ((Array<String>, (Boolean) -> Unit) -> Unit)? = null

    suspend fun requestBlePermissions(permissions: Array<String>): Boolean =
        suspendCancellableCoroutine { continuation ->
            val requester = blePermissionRequester
            if (requester == null) {
                continuation.resume(false)
                return@suspendCancellableCoroutine
            }
            requester(permissions) { granted ->
                if (continuation.isActive) continuation.resume(granted)
            }
        }
}

actual fun platformTokenStore(): TokenStore? =
    AndroidContextHolder.appContext?.let { SharedPreferencesTokenStore(it) }
