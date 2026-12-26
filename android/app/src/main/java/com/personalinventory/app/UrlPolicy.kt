package com.personalinventory.app

import java.net.URI

/**
 * Decides which URLs may load inside the app. Pure Kotlin (unit-tested).
 *
 * Only pages of the 369numis server (https://<appHost>) load inside the app.
 * Links to an old address of the same server (legacyHosts) are moved to appHost.
 * WhatsApp, maps, help pages and every other site open in the phone's own apps.
 */
class UrlPolicy(private val appHost: String, legacyHosts: Collection<String> = emptyList()) {

    private val legacy = legacyHosts.map { it.trim().lowercase() }.filter { it.isNotEmpty() && !it.equals(appHost, true) }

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

    /** A link to an old address of this server, rewritten to appHost; null for anything else. */
    fun legacyToApp(url: String?): String? {
        val u = parse(url) ?: return null
        if (!u.scheme.equals("https", true) || u.host == null || legacy.none { it.equals(u.host, true) } || (u.port != -1 && u.port != 443)) return null
        return "https://$appHost" + (u.rawPath ?: "").ifEmpty { "/" } + (u.rawQuery?.let { "?$it" } ?: "") + (u.rawFragment?.let { "#$it" } ?: "")
    }

    /** Finds a link to this server in arbitrary text (deep link, shared text) and returns it, or null. */
    fun extractAppLink(text: String?): String? {
        if (text.isNullOrBlank()) return null
        for (h in listOf(appHost) + legacy) {
            val m = Regex("https://" + Regex.escape(h) + "(?![A-Za-z0-9-]|\\.[A-Za-z0-9]|:)([/?#][^\\s\"'<>]*)?", RegexOption.IGNORE_CASE).find(text) ?: continue
            val url = m.value.trimEnd('.', ',', ')', ';')
            if (isAppUrl(url)) return url
            legacyToApp(url)?.let { return it }
        }
        return null
    }

    /** The URL to load for an incoming VIEW / SEND intent, or null. */
    fun urlForIntent(data: String?): String? = googleReturn(data) ?: extractAppLink(data)

    /** numis369://login?gt=<ticket> (back from Google sign-in in the phone's browser) → https://host/login?gt=<ticket>.
        Only a well-formed ticket is passed on; anything else is ignored. */
    fun googleReturn(data: String?): String? {
        val u = parse(data) ?: return null
        if (!u.scheme.equals("numis369", true) || !u.host.equals("login", true)) return null
        val gt = Regex("(?:^|&)gt=([A-Za-z0-9_-]{16,128})(?:&|$)").find(u.rawQuery ?: "")?.groupValues?.get(1) ?: return null
        return "https://$appHost/login?gt=$gt"
    }

    /** "/reminders" → "https://host/reminders" (only paths of this app). */
    fun pathUrl(path: String?): String? {
        if (path.isNullOrBlank() || !path.startsWith("/") || path.startsWith("//")) return null
        return "https://$appHost$path"
    }

    private fun parse(url: String?): URI? = try {
        if (url.isNullOrBlank()) null else URI(url.trim())
    } catch (_: Exception) { null }
}
