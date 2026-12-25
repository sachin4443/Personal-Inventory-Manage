package com.personalinventory.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BridgeMessageTest {
    private val secret = "0123456789abcdef".repeat(4)

    @Test fun parsesKnownMessages() {
        assertTrue(BridgeMessage.parse("""{"t":"app-ready"}""") is BridgeMessage.AppReady)
        assertEquals(BridgeMessage.Copy("x"), BridgeMessage.parse("""{"t":"copy","text":"x"}"""))
        assertEquals(BridgeMessage.Haptic("success"), BridgeMessage.parse("""{"t":"haptic","kind":"success"}"""))
        assertEquals(BridgeMessage.Haptic("tap"), BridgeMessage.parse("""{"t":"haptic","kind":"rumble"}"""))
        assertEquals(BridgeMessage.BackResult(3, true), BridgeMessage.parse("""{"t":"back-result","id":3,"handled":true}"""))
        val f = BridgeMessage.parse("""{"t":"file","id":"f1","kind":"view","name":"a.pdf","mime":"application/pdf","seq":0,"total":1,"data":"QUJD"}""")
        assertEquals("a.pdf", (f as BridgeMessage.File).chunk.name)
    }

    @Test fun rejectsBadInput() {
        assertNull(BridgeMessage.parse("not json"))
        assertNull(BridgeMessage.parse("""{"t":"hello"}"""))
        assertNull(BridgeMessage.parse("""{"t":"unknown"}"""))
        assertNull(BridgeMessage.parse("""{"t":"file","id":"f1"}"""))
        assertNull(BridgeMessage.parse(null))
    }

    @Test fun parsesShareMessages() {
        assertEquals(BridgeMessage.ShareText("hi", "whatsapp"), BridgeMessage.parse("""{"t":"shareText","text":"hi","target":"whatsapp"}"""))
        assertEquals(BridgeMessage.ShareText("hi", "any"), BridgeMessage.parse("""{"t":"shareText","text":"hi","target":"com.evil.app"}"""))
        assertNull(BridgeMessage.parse("""{"t":"shareText","text":"  "}"""))
        val f = BridgeMessage.parse("""{"t":"file","id":"f1","kind":"share","name":"INV-2026-0001.pdf","mime":"application/pdf","seq":0,"total":1,"data":"QUJD","text":"Invoice","target":"whatsapp"}""")
        val c = (f as BridgeMessage.File).chunk
        assertEquals(listOf("share", "Invoice", "whatsapp"), listOf(c.kind, c.text, c.target))
        val old = BridgeMessage.parse("""{"t":"file","id":"f1","kind":"download","name":"a.csv","mime":"text/csv","seq":0,"total":1,"data":"QUJD"}""")
        assertEquals("any", (old as BridgeMessage.File).chunk.target) // v1.0 messages still parse
    }

    @Test fun parsesThemeColours() {
        val blue = BridgeMessage.parse("""{"t":"theme","color":"#1E4FD8"}""") as BridgeMessage.Theme
        assertEquals(0xFF1E4FD8.toInt(), blue.color)
        assertEquals(true, blue.dark) // white status-bar icons on blue
        val white = BridgeMessage.parse("""{"t":"theme","color":"#FFFFFF"}""") as BridgeMessage.Theme
        assertEquals(false, white.dark) // dark icons on white
        listOf("red", "#FFF", "#12345678", "rgb(0,0,0)", "#GGGGGG", "").forEach {
            assertNull(it, BridgeMessage.parse("""{"t":"theme","color":"$it"}"""))
        }
    }

    @Test fun parsesFingerprintRequests() {
        assertEquals(BridgeMessage.Bio(1, "status"), BridgeMessage.parse("""{"t":"bio","op":"status","id":1}"""))
        assertEquals(BridgeMessage.Bio(2, "unlock"), BridgeMessage.parse("""{"t":"bio","op":"unlock","id":2}"""))
        assertEquals(BridgeMessage.Bio(3, "enroll", 7, secret, "a@b.in"),
            BridgeMessage.parse("""{"t":"bio","op":"enroll","id":3,"data":{"deviceId":7,"secret":"$secret","email":"a@b.in"}}"""))
        assertNull(BridgeMessage.parse("""{"t":"bio","op":"enroll","id":3,"data":{"deviceId":7,"secret":"short"}}"""))
        assertNull(BridgeMessage.parse("""{"t":"bio","op":"enroll","id":3,"data":{"deviceId":0,"secret":"$secret"}}"""))
        assertNull(BridgeMessage.parse("""{"t":"bio","op":"steal","id":1}"""))
        assertNull(BridgeMessage.parse("""{"t":"bio","op":"status"}"""))
    }

    @Test fun parsesReminders() {
        val r = BridgeMessage.parse("""{"t":"reminders","list":[{"id":5,"title":"Collect","body":"Mohan","at":1800000000000},{"id":0,"title":"bad","at":1},{"id":6,"title":"","at":5}]}""")
        assertEquals(BridgeMessage.Reminders(listOf(ReminderScheduler.Reminder(5, "Collect", "Mohan", 1800000000000))), r)
        assertEquals(BridgeMessage.Reminders(emptyList()), BridgeMessage.parse("""{"t":"reminders","list":[]}"""))
        assertNull(BridgeMessage.parse("""{"t":"reminders"}"""))
    }

    @Test fun parsesScanAndDrafts() {
        assertEquals(BridgeMessage.Scan(12), BridgeMessage.parse("""{"t":"scan","biz":12}"""))
        assertEquals(BridgeMessage.Scan(0), BridgeMessage.parse("""{"t":"scan","biz":-3}"""))
        assertEquals(BridgeMessage.Drafts(4), BridgeMessage.parse("""{"t":"drafts","op":"count","id":4}"""))
        assertNull(BridgeMessage.parse("""{"t":"drafts"}"""))
    }

    @Test fun parsesQr() {
        assertEquals(BridgeMessage.Qr(5, "find", 2, 0, ""), BridgeMessage.parse("""{"t":"qr","op":"find","id":5,"data":{"mode":"find","biz":2}}"""))
        assertEquals(BridgeMessage.Qr(6, "stocktake", 2, 9, "Vault A"), BridgeMessage.parse("""{"t":"qr","op":"stocktake","id":6,"data":{"mode":"stocktake","biz":2,"st":9,"label":"Vault A"}}"""))
        assertNull(BridgeMessage.parse("""{"t":"qr","id":7,"data":{"mode":"stocktake","biz":2}}"""))
        assertNull(BridgeMessage.parse("""{"t":"qr","id":7,"data":{"mode":"other"}}"""))
        assertNull(BridgeMessage.parse("""{"t":"qr","data":{"mode":"find"}}"""))
    }
}
