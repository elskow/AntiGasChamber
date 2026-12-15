package org.unesa.agc.data

interface TokenStore {
    suspend fun token(): String?
    suspend fun save(token: String)
    suspend fun email(): String?
    suspend fun saveEmail(email: String)
    suspend fun clear()
}

expect fun platformTokenStore(): TokenStore?
