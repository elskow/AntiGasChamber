package org.unesa.agc.data

import kotlinx.cinterop.ExperimentalForeignApi
import platform.Foundation.NSUserDefaults

@OptIn(ExperimentalForeignApi::class)
class DefaultsTokenStore : TokenStore {

    override suspend fun token(): String? =
        NSUserDefaults.standardUserDefaults.stringForKey(TOKEN_KEY)

    override suspend fun save(token: String) {
        NSUserDefaults.standardUserDefaults.setObject(token, TOKEN_KEY)
    }

    override suspend fun email(): String? =
        NSUserDefaults.standardUserDefaults.stringForKey(EMAIL_KEY)

    override suspend fun saveEmail(email: String) {
        NSUserDefaults.standardUserDefaults.setObject(email, EMAIL_KEY)
    }

    override suspend fun clear() {
        NSUserDefaults.standardUserDefaults.removeObjectForKey(TOKEN_KEY)
        NSUserDefaults.standardUserDefaults.removeObjectForKey(EMAIL_KEY)
    }

    private companion object {
        const val TOKEN_KEY = "agc.jwt"
        const val EMAIL_KEY = "agc.email"
    }
}
