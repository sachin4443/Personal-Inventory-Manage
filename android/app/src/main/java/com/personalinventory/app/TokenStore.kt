package com.personalinventory.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Keeps the web app's session token (the same value the web app keeps in sessionStorage)
 * encrypted with an Android Keystore key, so the user stays signed in after the app
 * is closed. The server still enforces session expiry, idle timeout and revocation.
 * Tokens older than [MAX_AGE_MS] are discarded locally as well.
 */
class TokenStore(context: Context) {
    private val prefs = context.getSharedPreferences("secure_session", Context.MODE_PRIVATE)

    fun load(): String? {
        val blob = prefs.getString(KEY_BLOB, null) ?: return null
        val savedAt = prefs.getLong(KEY_TIME, 0L)
        if (System.currentTimeMillis() - savedAt > MAX_AGE_MS) { clear(); return null }
        return try {
            val raw = Base64.decode(blob, Base64.NO_WRAP)
            val iv = raw.copyOfRange(0, 12)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
            String(cipher.doFinal(raw, 12, raw.size - 12), Charsets.UTF_8)
        } catch (_: Exception) { clear(); null }
    }

    fun save(token: String) {
        try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, key())
            val ct = cipher.doFinal(token.toByteArray(Charsets.UTF_8))
            val out = cipher.iv + ct
            prefs.edit().putString(KEY_BLOB, Base64.encodeToString(out, Base64.NO_WRAP))
                .putLong(KEY_TIME, System.currentTimeMillis()).apply()
        } catch (_: Exception) { clear() }
    }

    fun clear() { prefs.edit().clear().apply() }

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build())
        return gen.generateKey()
    }

    companion object {
        private const val ALIAS = "pi_session_key"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val KEY_BLOB = "token"
        private const val KEY_TIME = "saved_at"
        const val MAX_AGE_MS = 12L * 60 * 60 * 1000
    }
}
