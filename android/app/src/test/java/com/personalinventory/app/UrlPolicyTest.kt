package com.personalinventory.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UrlPolicyTest {
    private val id = "AKfycbwiP4_LG_DdBbFy0MgK4JJ5HNY-EEMHgV_IvNAbvlhx9ZLWRTYwrFOGl-pywo6MmBnKxQ"
    private val base = "https://script.google.com/macros/s/$id/exec"
    private val p = UrlPolicy(id)
    private val tok = "a".repeat(32) + "0123456789abcdef0123456789abcdef"

    @Test fun appUrls() {
        assertTrue(p.isAppUrl(base))
        assertTrue(p.isAppUrl("$base?invite=$tok"))
        assertTrue(p.isAppUrl("https://script.google.com/macros/u/1/s/$id/exec"))
        assertFalse(p.isAppUrl("http://script.google.com/macros/s/$id/exec"))
        assertFalse(p.isAppUrl("https://script.google.com/macros/s/OTHERDEPLOYMENTIDxxxxxxxxxx/exec"))
        assertFalse(p.isAppUrl("https://script.google.com.evil.com/macros/s/$id/exec"))
        assertFalse(p.isAppUrl("https://evil.com/macros/s/$id/exec"))
        assertFalse(p.isAppUrl("https://script.google.com:8443/macros/s/$id/exec"))
        assertFalse(p.isAppUrl(null))
    }

    @Test fun mainFrameDecisions() {
        assertEquals(UrlPolicy.Decision.LOAD_IN_APP, p.decideMainFrame(base))
        assertEquals(UrlPolicy.Decision.GOOGLE_SIGN_IN, p.decideMainFrame("https://accounts.google.com/o/oauth2/auth?x=1"))
        assertEquals(UrlPolicy.Decision.OPEN_EXTERNALLY, p.decideMainFrame("https://docs.google.com/spreadsheets/d/abc"))
        assertEquals(UrlPolicy.Decision.OPEN_EXTERNALLY, p.decideMainFrame("mailto:a@b.c"))
        assertEquals(UrlPolicy.Decision.BLOCK, p.decideMainFrame("javascript:alert(1)"))
        assertEquals(UrlPolicy.Decision.BLOCK, p.decideMainFrame("file:///data/data/x"))
        assertEquals(UrlPolicy.Decision.BLOCK, p.decideMainFrame("http://example.com"))
        assertEquals(UrlPolicy.Decision.BLOCK, p.decideMainFrame("intent://x#Intent;end"))
    }

    @Test fun sandboxHost() {
        assertTrue(p.isSandboxContentHost("n-abc123-0lu-script.googleusercontent.com"))
        assertFalse(p.isSandboxContentHost("evil.googleusercontent.com"))
        assertFalse(p.isSandboxContentHost("script.googleusercontent.com.evil.com"))
        assertFalse(p.isSandboxContentHost(null))
    }

    @Test fun extractLinks() {
        assertEquals("$base?invite=$tok", p.extractAppLink("You're invited: $base?invite=$tok thanks"))
        assertEquals("$base?share=$tok", p.extractAppLink("$base?share=${tok.uppercase()}"))
        assertNull(p.extractAppLink("$base?invite=abc"))
        assertNull(p.extractAppLink("$base?invite=${tok}ff")) // 66 hex chars: not a valid token
        assertNull(p.extractAppLink("https://script.google.com/macros/s/OTHERDEPLOYMENTIDxxxxxxxxxx/exec?invite=$tok"))
        assertNull(p.extractAppLink(null))
        assertEquals(base, p.urlForIntent(base))
        assertEquals("$base?invite=$tok", p.urlForIntent("$base?invite=$tok"))
        assertNull(p.urlForIntent("https://example.com/"))
    }

    @Test fun publicCatalogueLinksOpenInApp() {
        assertEquals("$base?pub=$tok", p.extractAppLink("Catalogue: $base?pub=$tok"))
        assertEquals("$base?pub=$tok", p.urlForIntent("$base?pub=${tok.uppercase()}"))
        assertNull(p.extractAppLink("$base?pub=abc"))
        assertEquals(UrlPolicy.Decision.OPEN_EXTERNALLY, p.decideMainFrame("https://wa.me/919876543210?text=hi"))
    }
}
