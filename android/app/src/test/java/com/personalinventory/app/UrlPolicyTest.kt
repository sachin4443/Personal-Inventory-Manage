package com.personalinventory.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UrlPolicyTest {
    private val host = "369numis.shop"
    private val old = "seetaramhisab.panditbazar.com"
    private val p = UrlPolicy(host, listOf(old))

    @Test fun appUrls() {
        assertTrue(p.isAppUrl("https://$host/"))
        assertTrue(p.isAppUrl("https://$host/items/5?x=1"))
        assertTrue(p.isAppUrl("https://369NUMIS.Shop/"))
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

    @Test fun oldAddressMovesToNewDomain() {
        assertFalse(p.isAppUrl("https://$old/"))
        assertEquals("https://$host/shop/s/p/12?ref=wa#top", p.legacyToApp("https://$old/shop/s/p/12?ref=wa#top"))
        assertEquals("https://$host/", p.legacyToApp("https://$old"))
        assertNull(p.legacyToApp("http://$old/"))
        assertNull(p.legacyToApp("https://$old.evil.com/"))
        assertNull(p.legacyToApp("https://$host/"))
        assertEquals("https://$host/p/abc", p.extractAppLink("See https://$old/p/abc."))
        assertEquals("https://$host/x", p.extractAppLink("new https://$host/x old https://$old/y"))
        assertNull(UrlPolicy(host).extractAppLink("https://$old/p/abc"))
    }

    @Test fun googleReturnTicketOpensLoginInTheApp() {
        val t = "a".repeat(32)
        assertEquals("https://$host/login?gt=$t", p.urlForIntent("numis369://login?gt=$t"))
        assertNull(p.googleReturn("numis369://login?gt=short"))
        assertNull(p.googleReturn("numis369://evil?gt=$t"))
        assertNull(p.googleReturn("numis369://login?gt=$t%22onload"))
        assertNull(p.googleReturn("https://$host/login?gt=$t"))
    }
}
