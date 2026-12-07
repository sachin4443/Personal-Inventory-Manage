package com.personalinventory.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MimeUtilTest {
    @Test fun acceptOfImageUploader() {
        val a = MimeUtil.parseAccept(arrayOf("image/*"))
        assertTrue(a.imagesOnly); assertTrue(a.allowsImages)
        assertEquals(listOf("image/*"), a.mimeTypes)
    }

    @Test fun acceptOfDocumentUploader() {
        val a = MimeUtil.parseAccept(arrayOf(".pdf,.txt,.csv,.doc,.docx,.xls,.xlsx,image/jpeg,image/png"))
        assertFalse(a.imagesOnly); assertTrue(a.allowsImages)
        assertTrue(a.mimeTypes.containsAll(listOf("application/pdf", "text/csv", "text/comma-separated-values",
            "application/msword", "image/jpeg", "image/png",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")))
    }

    @Test fun acceptOfImport() {
        // WebView may pass the accept attribute split or unsplit
        for (input in listOf(arrayOf(".xlsx,.xls,.csv"), arrayOf(".xlsx", ".xls", ".csv"))) {
            val a = MimeUtil.parseAccept(input)
            assertFalse(a.allowsImages)
            assertTrue(a.mimeTypes.contains("application/vnd.ms-excel"))
        }
    }

    @Test fun emptyAcceptAllowsAnything() {
        val a = MimeUtil.parseAccept(arrayOf(""))
        assertEquals(listOf("*/*"), a.mimeTypes); assertTrue(a.allowsImages)
    }

    @Test fun normalizeAndLookup() {
        assertEquals("text/csv", MimeUtil.normalize("text/comma-separated-values"))
        assertEquals("image/jpeg", MimeUtil.normalize("image/jpg"))
        assertEquals("application/pdf", MimeUtil.normalize("Application/PDF; charset=binary"))
        assertEquals("text/csv", MimeUtil.mimeForName("Report.CSV"))
        assertEquals("jpg", MimeUtil.extensionForMime("image/jpeg"))
    }

    @Test fun safeFileNames() {
        assertEquals("invoice.pdf", MimeUtil.safeFileName("invoice.pdf", "application/pdf"))
        assertEquals("invoice.pdf", MimeUtil.safeFileName("invoice", "application/pdf"))
        assertEquals("passwd.txt", MimeUtil.safeFileName("../../etc/passwd", "text/plain"))
        assertEquals("a_b.csv", MimeUtil.safeFileName("a:b.csv", "text/comma-separated-values"))
        assertEquals("photo.jpeg", MimeUtil.safeFileName("photo.jpeg", "image/jpeg"))
        assertEquals("download", MimeUtil.safeFileName("", null, "download"))
        assertEquals("data.bin", MimeUtil.safeFileName("data.bin", "application/octet-stream"))
        val long = MimeUtil.safeFileName("x".repeat(300) + ".pdf", "application/pdf")
        assertTrue(long.length <= 120); assertTrue(long.endsWith(".pdf"))
    }
}
