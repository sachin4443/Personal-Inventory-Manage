package com.personalinventory.app

import org.json.JSONArray
import org.json.JSONObject

/** Messages that bridge.js sends to native code. Parsing is unit-tested. */
sealed class BridgeMessage {
    object AppReady : BridgeMessage()
    data class Copy(val text: String) : BridgeMessage()
    /** A light vibration after an action: success, error or tap (no permission needed). */
    data class Haptic(val kind: String) : BridgeMessage()
    data class BackResult(val id: Int, val handled: Boolean) : BridgeMessage()
    data class Error(val message: String) : BridgeMessage()
    data class File(val chunk: ChunkAssembler.FileChunk) : BridgeMessage()
    /** Share text (no file) to WhatsApp or any app. */
    data class ShareText(val text: String, val target: String) : BridgeMessage()
    /** Colour of the web page's top bar, so the status bar matches (#RRGGBB only). */
    data class Theme(val color: Int, val dark: Boolean) : BridgeMessage()
    /** Colours of the current look (background, gold, text, look name), for the next launch screen. */
    data class Splash(val palette: SplashPalette) : BridgeMessage()
    /** Fingerprint sign-in: op = status | enroll | unlock | clear; replied to with the same id. */
    data class Bio(val id: Int, val op: String, val deviceId: Long = 0, val secret: String = "", val email: String = "") : BridgeMessage()
    /** Open the native camera screen; bizId = the business the drafts belong to. */
    data class Scan(val bizId: Long) : BridgeMessage()
    /** Native QR scanning: mode find (reply = the label read) or stocktake (scans queued; reply when closed). */
    data class Qr(val id: Int, val mode: String, val bizId: Long, val stocktakeId: Long, val label: String) : BridgeMessage()
    /** How many offline drafts wait to sync / need attention; replied to with the same id. */
    data class Drafts(val id: Int) : BridgeMessage()
    /** Upcoming reminders to show as phone notifications. */
    data class Reminders(val list: List<ReminderScheduler.Reminder>) : BridgeMessage()

    companion object {
        private val COLOR = Regex("^#[0-9a-fA-F]{6}$")
        private val SECRET = Regex("^[a-f0-9]{64}$")
        private val BIO_OPS = setOf("status", "enroll", "unlock", "clear")

        /** Parses #RRGGBB to an opaque ARGB int; dark = white status-bar icons are needed. */
        fun theme(hex: String): Theme? {
            if (!COLOR.matches(hex)) return null
            val rgb = hex.substring(1).toInt(16)
            val r = (rgb shr 16) and 0xFF; val g = (rgb shr 8) and 0xFF; val b = rgb and 0xFF
            val luma = (299 * r + 587 * g + 114 * b) / 1000
            return Theme((0xFF shl 24) or rgb, luma < 160)
        }

        private fun bio(o: JSONObject): Bio? {
            val op = o.optString("op")
            val id = o.optInt("id", -1)
            if (op !in BIO_OPS || id < 0) return null
            if (op != "enroll") return Bio(id, op)
            val d = o.optJSONObject("data") ?: return null
            val deviceId = d.optLong("deviceId", 0)
            val secret = d.optString("secret")
            if (deviceId <= 0 || !SECRET.matches(secret)) return null
            return Bio(id, op, deviceId, secret, d.optString("email").take(200))
        }

        private fun reminders(a: JSONArray?): Reminders? {
            a ?: return null
            val out = ArrayList<ReminderScheduler.Reminder>()
            for (i in 0 until minOf(a.length(), 50)) {
                val o = a.optJSONObject(i) ?: continue
                val id = o.optLong("id", 0); val at = o.optLong("at", 0)
                val title = o.optString("title").take(150)
                if (id <= 0 || at <= 0 || title.isBlank()) continue
                out += ReminderScheduler.Reminder(id, title, o.optString("body").take(200), at)
            }
            return Reminders(out)
        }

        private fun qr(o: JSONObject): Qr? {
            val id = o.optInt("id", -1)
            val d = o.optJSONObject("data") ?: JSONObject()
            val mode = d.optString("mode")
            if (id < 0 || mode !in setOf("find", "stocktake")) return null
            val st = d.optLong("st", 0)
            if (mode == "stocktake" && st <= 0) return null
            return Qr(id, mode, d.optLong("biz", 0).coerceAtLeast(0), st.coerceAtLeast(0), d.optString("label").take(80))
        }

        fun parse(raw: String?): BridgeMessage? {
            if (raw == null || raw.length > 1_000_000) return null
            val o = try { JSONObject(raw) } catch (_: Exception) { return null }
            return when (o.optString("t")) {
                "app-ready" -> AppReady
                "copy" -> Copy(o.optString("text").take(5000))
                "haptic" -> Haptic(o.optString("kind").let { if (it == "error" || it == "success") it else "tap" })
                "back-result" -> BackResult(o.optInt("id", -1), o.optBoolean("handled", false))
                "theme" -> theme(o.optString("color"))
                "splash" -> SplashPalette.parse(o)?.let { Splash(it) }
                "error" -> Error(o.optString("message").take(300))
                "bio" -> bio(o)
                "reminders" -> reminders(o.optJSONArray("list"))
                "scan" -> Scan(o.optLong("biz", 0).coerceAtLeast(0))
                "qr" -> qr(o)
                "drafts" -> o.optInt("id", -1).let { if (it < 0) null else Drafts(it) }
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
