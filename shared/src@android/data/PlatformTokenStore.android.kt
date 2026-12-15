package org.unesa.agc.data

import android.content.Context

object AndroidContextHolder {
    var appContext: Context? = null
}

actual fun platformTokenStore(): TokenStore? =
    AndroidContextHolder.appContext?.let { SharedPreferencesTokenStore(it) }
