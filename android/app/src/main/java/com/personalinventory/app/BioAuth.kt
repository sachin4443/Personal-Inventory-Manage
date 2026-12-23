package com.personalinventory.app

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Fingerprint sign-in.
 *
 * When the user turns it on, the server gives this phone a device id + secret. The secret is encrypted
 * with an Android Keystore key that can only be used after a successful fingerprint (BiometricPrompt),
 * so it never leaves the phone in readable form. To sign in, the fingerprint unlocks the key, the secret is
 * decrypted and sent to the server. A new fingerprint added to the phone makes the key invalid (safe default).
 */
class BioAuth(private val activity: FragmentActivity) {

    data class Status(val available: Boolean, val enrolled: Boolean, val reason: String = "")
    data class Credential(val deviceId: Long, val secret: String, val email: String)
    class BioException(message: String) : Exception(message)

    private val prefs = activity.getSharedPreferences("sh_bio", Context.MODE_PRIVATE)
    private val authenticators = BiometricManager.Authenticators.BIOMETRIC_STRONG

    fun status(): Status {
        val code = BiometricManager.from(activity).canAuthenticate(authenticators)
        val available = code == BiometricManager.BIOMETRIC_SUCCESS
        val reason = when (code) {
            BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "No fingerprint is set up on this phone."
            BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE, BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE -> "This phone has no fingerprint sensor."
            else -> ""
        }
        return Status(available, available && prefs.contains(KEY_DATA) && hasKey(), reason)
    }

    fun clear() {
        prefs.edit().clear().apply()
        try { keyStore().deleteEntry(ALIAS) } catch (_: Exception) { /* ignore */ }
    }

    /** Asks for the fingerprint, then stores the credential encrypted. */
    fun enroll(c: Credential, onDone: (Result<Unit>) -> Unit) {
        try {
            clear()
            createKey()
            val cipher = Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, key()) }
            prompt("Confirm your fingerprint", "Touch the fingerprint sensor to turn on fingerprint sign-in", cipher) { r ->
                onDone(r.mapCatching { ok ->
                    val json = JSONObject().put("deviceId", c.deviceId).put("secret", c.secret).put("email", c.email).toString()
                    val enc = ok.doFinal(json.toByteArray(Charsets.UTF_8))
                    prefs.edit()
                        .putString(KEY_DATA, Base64.encodeToString(enc, Base64.NO_WRAP))
                        .putString(KEY_IV, Base64.encodeToString(ok.iv, Base64.NO_WRAP))
                        .apply()
                })
            }
        } catch (e: Exception) {
            clear()
            onDone(Result.failure(BioException("Fingerprint could not be set up: ${e.message}")))
        }
    }

    /** Asks for the fingerprint and returns the stored credential. */
    fun unlock(onDone: (Result<Credential>) -> Unit) {
        val data = prefs.getString(KEY_DATA, null)
        val iv = prefs.getString(KEY_IV, null)
        if (data == null || iv == null || !hasKey()) {
            onDone(Result.failure(BioException("Fingerprint sign-in is not set up on this phone. Sign in with the email code, then turn it on in Sign-in & security.")))
            return
        }
        val cipher = try {
            Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP))) }
        } catch (_: KeyPermanentlyInvalidatedException) {
            clear()
            onDone(Result.failure(BioException("The fingerprints on this phone changed. Sign in with the email code and turn fingerprint on again.")))
            return
        } catch (e: Exception) {
            onDone(Result.failure(BioException("Fingerprint is not available: ${e.message}")))
            return
        }
        prompt("Confirm your fingerprint", "Touch the fingerprint sensor to sign in to 369numis", cipher) { r ->
            onDone(r.mapCatching { ok ->
                val o = JSONObject(String(ok.doFinal(Base64.decode(data, Base64.NO_WRAP)), Charsets.UTF_8))
                Credential(o.getLong("deviceId"), o.getString("secret"), o.optString("email"))
            })
        }
    }

    private fun prompt(title: String, subtitle: String, cipher: Cipher, onDone: (Result<Cipher>) -> Unit) {
        var finished = false
        val callback = object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                if (finished) return
                finished = true
                val c = result.cryptoObject?.cipher
                onDone(if (c != null) Result.success(c) else Result.failure(BioException("Fingerprint check failed.")))
            }
            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                if (finished) return
                finished = true
                val cancelled = errorCode == BiometricPrompt.ERROR_USER_CANCELED || errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON || errorCode == BiometricPrompt.ERROR_CANCELED
                onDone(Result.failure(BioException(if (cancelled) "CANCELLED" else errString.toString())))
            }
        }
        val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle(title)
            .setSubtitle(subtitle)
            .setNegativeButtonText("Cancel")
            .setAllowedAuthenticators(authenticators)
            .build()
        BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), callback).authenticate(info, BiometricPrompt.CryptoObject(cipher))
    }

    private fun keyStore(): KeyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    private fun hasKey(): Boolean = try { keyStore().containsAlias(ALIAS) } catch (_: Exception) { false }
    private fun key(): SecretKey = keyStore().getKey(ALIAS, null) as SecretKey

    private fun createKey() {
        val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(true)
            .setInvalidatedByBiometricEnrollment(true)
            .apply {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
            }
            .build()
        KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply { init(spec) }.generateKey()
    }

    companion object {
        private const val ALIAS = "sh_fingerprint_key"
        private const val KEY_DATA = "data"
        private const val KEY_IV = "iv"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}
