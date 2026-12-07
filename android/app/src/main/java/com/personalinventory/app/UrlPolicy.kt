package com.personalinventory.app

import java.net.URI

/**
 * Decides which URLs may load inside the app. Pure Kotlin (unit-tested).
 *
 * Only the existing Apps Script deployment may be the top-level page. Its sandboxed
 * content frames (*-script.googleusercontent.com) are sub-frames and are always allowed.
 * Everything else (Google Sheets export, help links …) opens in the user's browser.
 */
class UrlPolicy(private val deploymentId: String) {

    enum class Decision { LOAD_IN_APP, OPEN_EXTERNALLY, GOOGLE_SIGN_IN, BLOCK }

    private val appPath = Regex("^/macros(/u/\\d+)?/s/" + Regex.escape(deploymentId) + "/(exec|dev)(/.*)?$")
    private val tokenLink = Regex("https://script\\.google\\.com/macros(?:/u/\\d+)?/s/" + Regex.escape(deploymentId) +
        "/exec\\?(?:[^\\s#]*&)?(invite|share|pub)=([0-9a-fA-F]{64})(?![0-9a-fA-F])")

    fun isAppUrl(url: String?): Boolean {
        val u = parse(url) ?: return false
        return u.scheme == "https" && u.host.equals("script.google.com", ignoreCase = true) &&
            (u.port == -1 || u.port == 443) && appPath.matches(u.rawPath ?: "")
    }

    fun isSandboxContentHost(host: String?): Boolean =
        host != null && host.lowercase().endsWith("-script.googleusercontent.com")

    /** Decision for a top-level (main frame) navigation. */
    fun decideMainFrame(url: String?): Decision {
        val u = parse(url) ?: return Decision.BLOCK
        val scheme = u.scheme?.lowercase()
        if (isAppUrl(url)) return Decision.LOAD_IN_APP
        if (scheme == "https" && u.host?.lowercase() == "accounts.google.com") return Decision.GOOGLE_SIGN_IN
        return when (scheme) {
            "https", "mailto", "tel" -> Decision.OPEN_EXTERNALLY
            else -> Decision.BLOCK // http, javascript, file, content, intent …
        }
    }

    /**
     * Finds an invite/share/public-catalogue link of THIS deployment in arbitrary text (deep link, shared text)
     * and returns a clean URL to load, or null.
     */
    fun extractAppLink(text: String?): String? {
        if (text.isNullOrBlank()) return null
        val m = tokenLink.find(text) ?: return null
        return "https://script.google.com/macros/s/$deploymentId/exec?${m.groupValues[1]}=${m.groupValues[2].lowercase()}"
    }

    /** The URL to load for an incoming VIEW intent: invite/share link, plain app URL, or null. */
    fun urlForIntent(data: String?): String? {
        if (data == null) return null
        extractAppLink(data)?.let { return it }
        return if (isAppUrl(data)) "https://script.google.com/macros/s/$deploymentId/exec" else null
    }

    private fun parse(url: String?): URI? = try {
        if (url.isNullOrBlank()) null else URI(url.trim())
    } catch (_: Exception) { null }
}
