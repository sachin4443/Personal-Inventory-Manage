package com.personalinventory.app

import java.net.URI

/**
 * Decides which URLs may load inside the app. Pure Kotlin (unit-tested).
 *
 * Only pages of the Seetaram Hisab server (https://<appHost>) load inside the app.
 * WhatsApp, maps, help pages and every other site open in the phone's own apps.
 */
class UrlPolicy(private val appHost: String) {

    enum class Decision { LOAD_IN_APP, OPEN_EXTERNALLY, BLOCK }

    val home: String get() = "https://$appHost/"

    fun isAppUrl(url: String?): Boolean {
        val u = parse(url) ?: return false
        return u.scheme.equals("https", true) && u.host.equals(appHost, true) && (u.port == -1 || u.port == 443)
    }

    /** Decision for a top-level (main frame) navigation. */
    fun decideMainFrame(url: String?): Decision {
        val u = parse(url) ?: return Decision.BLOCK
        if (isAppUrl(url)) {
            // the APK download link is a file, not a page
            return if ((u.rawPath ?: "").startsWith("/download/")) Decision.OPEN_EXTERNALLY else Decision.LOAD_IN_APP
        }
        return when (u.scheme?.lowercase()) {
            "https", "mailto", "tel", "whatsapp", "upi" -> Decision.OPEN_EXTERNALLY
            else -> Decision.BLOCK // http, javascript, file, content, intent …
        }
    }

    /** Finds a link to this server in arbitrary text (deep link, shared text) and returns it, or null. */
    fun extractAppLink(text: String?): String? {
        if (text.isNullOrBlank()) return null
        val m = Regex("https://" + Regex.escape(appHost) + "(?![A-Za-z0-9-]|\\.[A-Za-z0-9]|:)([/?#][^\\s\"'<>]*)?", RegexOption.IGNORE_CASE).find(text) ?: return null
        val url = m.value.trimEnd('.', ',', ')', ';')
        return if (isAppUrl(url)) url else null
    }

    /** The URL to load for an incoming VIEW / SEND intent, or null. */
    fun urlForIntent(data: String?): String? = extractAppLink(data)

    /** "/reminders" → "https://host/reminders" (only paths of this app). */
    fun pathUrl(path: String?): String? {
        if (path.isNullOrBlank() || !path.startsWith("/") || path.startsWith("//")) return null
        return "https://$appHost$path"
    }

    private fun parse(url: String?): URI? = try {
        if (url.isNullOrBlank()) null else URI(url.trim())
    } catch (_: Exception) { null }
}
