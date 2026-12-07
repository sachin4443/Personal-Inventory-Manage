package com.personalinventory.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BridgeMessageTest {
    private val tok = "0123456789abcdef".repeat(4)

    @Test fun parsesKnownMessages() {
        assertTrue(BridgeMessage.parse("""{"t":"hello"}""") is BridgeMessage.Hello)
        assertTrue(BridgeMessage.parse("""{"t":"app-ready"}""") is BridgeMessage.AppReady)
        assertEquals(BridgeMessage.Session(tok), BridgeMessage.parse("""{"t":"session","token":"$tok"}"""))
        assertEquals(BridgeMessage.Session(null), BridgeMessage.parse("""{"t":"session","token":null}"""))
        assertEquals(BridgeMessage.Copy("x"), BridgeMessage.parse("""{"t":"copy","text":"x"}"""))
        assertEquals(BridgeMessage.BackResult(3, true), BridgeMessage.parse("""{"t":"back-result","id":3,"handled":true}"""))
        val f = BridgeMessage.parse("""{"t":"file","id":"f1","kind":"view","name":"a.pdf","mime":"application/pdf","seq":0,"total":1,"data":"QUJD"}""")
        assertEquals("a.pdf", (f as BridgeMessage.File).chunk.name)
    }

    @Test fun rejectsBadInput() {
        assertNull(BridgeMessage.parse("not json"))
        assertNull(BridgeMessage.parse("""{"t":"session","token":"<script>"}"""))
        assertNull(BridgeMessage.parse("""{"t":"unknown"}"""))
        assertNull(BridgeMessage.parse("""{"t":"file","id":"f1"}"""))
        assertNull(BridgeMessage.parse(null))
    }
}
