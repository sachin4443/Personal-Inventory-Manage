package com.personalinventory.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UrlPolicyTest {
    private val host = "seetaramhisab.panditbazar.com"
    private val p = UrlPolicy(host)

    @Test fun appUrls() {
        assertTrue(p.isAppUrl("https://$host/"))
        assertTrue(p.isAppUrl("https://$host/items/5?x=1"))
        assertTrue(p.isAppUrl("https://SeetaramHisab.PanditBazar.com/"))
        assertFalse(p.isAppUrl("http://$host/"))
        assertFalse(p.isAppUrl("https://$host.evil.com/"))
        assertFalse(p.isAppUrl("https://evil.com/$host"))
        assertFalse(p.isAppUrl("https://$host:8443/"))
        assertFalse(p.isAppUrl(null))
    }

    @Test fun mainFrameDecisions() {
        assertEquals(UrlPolicy.Decision.LOAD_IN_APP, p.decideMainFrame("https://$host/reminders"))
        assertEquals(UrlPolicy.Decision.OPEN_EXTERNALLY, p.decideMainFrame("https://$host/download/android"))
        assertEquals(UrlPolicy.Decision.OPEN_EXTERNALLY, p.decideMainFrame("https://wa.me/919876543210?text=hi"))
        assertEquals(UrlPolicy.Decision.OPEN_EXTERNALLY, p.decideMainFrame("tel:+919876543210"))
        assertEquals(UrlPolicy.Decision.OPEN_EXTERNALLY, p.decideMainFrame("mailto:a@b.in"))
        assertEquals(UrlPolicy.Decision.BLOCK, p.decideMainFrame("http://$host/"))
        assertEquals(UrlPolicy.Decision.BLOCK, p.decideMainFrame("javascript:alert(1)"))
        assertEquals(UrlPolicy.Decision.BLOCK, p.decideMainFrame("intent://x#Intent;end"))
        assertEquals(UrlPolicy.Decision.BLOCK, p.decideMainFrame("file:///sdcard/x"))
    }

    @Test fun linksFromText() {
        assertEquals("https://$host/p/abc", p.extractAppLink("See our catalogue: https://$host/p/abc."))
        assertEquals("https://$host", p.extractAppLink("https://$host"))
        assertNull(p.extractAppLink("https://evil.com/p/abc"))
        assertNull(p.extractAppLink("https://$host.evil.com/p/abc"))
        assertNull(p.extractAppLink(""))
        assertEquals("https://$host/reminders", p.pathUrl("/reminders"))
        assertNull(p.pathUrl("//evil.com"))
        assertNull(p.pathUrl("https://evil.com"))
    }
}
