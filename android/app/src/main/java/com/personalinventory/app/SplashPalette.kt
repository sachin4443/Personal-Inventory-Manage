package com.personalinventory.app

import android.content.SharedPreferences
import org.json.JSONObject

/**
 * Colours of the launch screen, taken from the look the shopper last used (bridge.js reports the page's
 * background, gold and text colours and its look). Saved on the phone so the next cold start opens in the
 * same colours. Parsing and the look mapping are unit-tested (no Android classes needed).
 */
data class SplashPalette(val bg: Int, val gold: Int, val ink: Int, val look: String) {

    /** Dark background: light status-bar icons and the light wordmark picture. */
    val dark: Boolean get() = luma(bg) < 140

    /** Which of the three built-in system splash styles fits best (Android 13+ uses it for the next start). */
    fun nativeLook(): String = when (look) {
        "pearl", "green", "black" -> look
        else -> when {
            !dark -> "pearl"
            greenish(bg) -> "green"
            else -> "black"
        }
    }

    fun save(p: SharedPreferences) {
        p.edit().putInt(K_BG, bg).putInt(K_GOLD, gold).putInt(K_INK, ink).putString(K_LOOK, look).apply()
    }

    companion object {
        const val PREFS = "splash"
        private const val K_BG = "bg"; private const val K_GOLD = "gold"; private const val K_INK = "ink"; private const val K_LOOK = "look"
        private val HEX = Regex("^#[0-9a-fA-F]{6}$")
        private val LOOKS = setOf("pearl", "green", "black", "")

        /** First start (nothing saved yet): the shop's default look, Pearl White (colours from web/src/glass.css). */
        val DEFAULT = SplashPalette(0xFFF6F3EA.toInt(), 0xFFB8913F.toInt(), 0xFF0E4A38.toInt(), "pearl")

        fun color(hex: String?): Int? =
            if (hex == null || !HEX.matches(hex)) null else (0xFF shl 24) or hex.substring(1).toInt(16)

        /** {bg, gold, ink, look} from bridge.js; null when a colour is missing or malformed. */
        fun parse(o: JSONObject): SplashPalette? {
            val bg = color(o.optString("bg")) ?: return null
            val gold = color(o.optString("gold")) ?: return null
            val ink = color(o.optString("ink")) ?: return null
            val look = o.optString("look").takeIf { it in LOOKS } ?: ""
            return SplashPalette(bg, gold, ink, look)
        }

        fun load(p: SharedPreferences): SplashPalette {
            if (!p.contains(K_BG)) return DEFAULT
            return SplashPalette(p.getInt(K_BG, DEFAULT.bg), p.getInt(K_GOLD, DEFAULT.gold), p.getInt(K_INK, DEFAULT.ink),
                p.getString(K_LOOK, "") ?: "")
        }

        fun luma(c: Int): Int {
            val r = (c shr 16) and 0xFF; val g = (c shr 8) and 0xFF; val b = c and 0xFF
            return (299 * r + 587 * g + 114 * b) / 1000
        }

        private fun greenish(c: Int): Boolean {
            val r = (c shr 16) and 0xFF; val g = (c shr 8) and 0xFF; val b = c and 0xFF
            return g > r + 12 && g >= b
        }
    }
}
