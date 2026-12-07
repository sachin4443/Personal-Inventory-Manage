package com.personalinventory.app

import org.json.JSONObject

/** Messages that bridge.js sends to native code. Parsing is unit-tested. */
sealed class BridgeMessage {
    object Hello : BridgeMessage()
    object AppReady : BridgeMessage()
    data class Session(val token: String?) : BridgeMessage()
    data class Copy(val text: String) : BridgeMessage()
    data class BackResult(val id: Int, val handled: Boolean) : BridgeMessage()
    data class Error(val message: String) : BridgeMessage()
    data class File(val chunk: ChunkAssembler.FileChunk) : BridgeMessage()
    /** v1.1: share text (no file) to WhatsApp or any app. */
    data class ShareText(val text: String, val target: String) : BridgeMessage()
    /** v1.2: colour of the web page's top bar, so the status bar matches (#RRGGBB only). */
    data class Theme(val color: Int, val dark: Boolean) : BridgeMessage()

    companion object {
        private val TOKEN = Regex("^[a-f0-9]{40,128}$")
        private val COLOR = Regex("^#[0-9a-fA-F]{6}$")

        /** Parses #RRGGBB to an opaque ARGB int; dark = white status-bar icons are needed. */
        fun theme(hex: String): Theme? {
            if (!COLOR.matches(hex)) return null
            val rgb = hex.substring(1).toInt(16)
            val r = (rgb shr 16) and 0xFF; val g = (rgb shr 8) and 0xFF; val b = rgb and 0xFF
            val luma = (299 * r + 587 * g + 114 * b) / 1000
            return Theme((0xFF shl 24) or rgb, luma < 160)
        }

        fun parse(raw: String?): BridgeMessage? {
            if (raw == null || raw.length > 1_000_000) return null
            val o = try { JSONObject(raw) } catch (_: Exception) { return null }
            return when (o.optString("t")) {
                "hello" -> Hello
                "app-ready" -> AppReady
                "session" -> {
                    val tok = if (o.isNull("token")) null else o.optString("token")
                    if (tok != null && !TOKEN.matches(tok)) null else Session(tok)
                }
                "copy" -> Copy(o.optString("text").take(5000))
                "back-result" -> BackResult(o.optInt("id", -1), o.optBoolean("handled", false))
                "theme" -> theme(o.optString("color"))
                "error" -> Error(o.optString("message").take(300))
                "shareText" -> o.optString("text").take(5000).let { if (it.isBlank()) null else ShareText(it, ShareTargets.clean(o.optString("target"))) }
                "file" -> try {
                    File(ChunkAssembler.FileChunk(
                        id = o.getString("id"), kind = o.getString("kind"),
                        name = o.optString("name", "download"), mime = o.optString("mime", "application/octet-stream"),
                        seq = o.getInt("seq"), total = o.getInt("total"), data = o.getString("data"),
                        text = o.optString("text").take(5000), target = ShareTargets.clean(o.optString("target"))))
                } catch (_: Exception) { null }
                else -> null
            }
        }
    }
}
