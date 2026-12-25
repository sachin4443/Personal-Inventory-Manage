package com.personalinventory.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SplashTest {
    @Test fun parsesTheLookColoursFromTheBridge() {
        val m = BridgeMessage.parse("""{"t":"splash","bg":"#0a3326","gold":"#d6b46a","ink":"#f8f4e8","look":"green"}""")
        assertTrue(m is BridgeMessage.Splash)
        val p = (m as BridgeMessage.Splash).palette
        assertEquals(0xFF0A3326.toInt(), p.bg)
        assertEquals(0xFFD6B46A.toInt(), p.gold)
        assertEquals("green", p.look)
        assertTrue(p.dark)
        assertEquals("green", p.nativeLook())
    }

    @Test fun rejectsMalformedColoursAndUnknownLooks() {
        assertNull(BridgeMessage.parse("""{"t":"splash","bg":"red","gold":"#d6b46a","ink":"#ffffff"}"""))
        assertNull(BridgeMessage.parse("""{"t":"splash","bg":"#0a3326","gold":"#d6b46a"}"""))
        assertNull(BridgeMessage.parse("""{"t":"splash","bg":"#0a3326","gold":"url(x)","ink":"#ffffff"}"""))
        val p = SplashPalette.parse(JSONObject("""{"bg":"#f6f3ea","gold":"#b8913f","ink":"#1c2621","look":"<script>"}"""))!!
        assertEquals("", p.look)
    }

    @Test fun picksTheNearestBuiltInSplashForOtherSkins() {
        assertEquals("pearl", SplashPalette(0xFFF8F6F0.toInt(), 0, 0, "").nativeLook())
        assertEquals("green", SplashPalette(0xFF0B3A2C.toInt(), 0, 0, "").nativeLook())
        assertEquals("black", SplashPalette(0xFF0B0B0C.toInt(), 0, 0, "").nativeLook())
        assertFalse(SplashPalette.DEFAULT.dark)
        assertEquals("pearl", SplashPalette.DEFAULT.nativeLook())
    }

    @Test fun neverWaitsForTheAnimation() {
        // ready at any time ends the splash at once
        assertEquals(SplashPolicy.Action.DISMISS, SplashPolicy.onReady(SplashPolicy.State.REVEAL))
        assertEquals(SplashPolicy.Action.DISMISS, SplashPolicy.onReady(SplashPolicy.State.SKELETON))
        assertEquals(SplashPolicy.Action.NONE, SplashPolicy.onReady(SplashPolicy.State.GONE))
        // hard cap: page painted → go; nothing yet → skeleton home, not more logo
        assertEquals(SplashPolicy.Action.DISMISS, SplashPolicy.onCap(SplashPolicy.State.REVEAL, ready = false, visible = true))
        assertEquals(SplashPolicy.Action.SKELETON, SplashPolicy.onCap(SplashPolicy.State.REVEAL, ready = false, visible = false))
        assertEquals(SplashPolicy.Action.NONE, SplashPolicy.onCap(SplashPolicy.State.GONE, ready = true, visible = true))
        // the skeleton goes as soon as the page paints
        assertEquals(SplashPolicy.Action.DISMISS, SplashPolicy.onVisible(SplashPolicy.State.SKELETON))
        assertEquals(SplashPolicy.Action.NONE, SplashPolicy.onVisible(SplashPolicy.State.REVEAL))
        assertTrue(SplashPolicy.CAP_MS in 1500..2000)
    }
}
