package com.personalinventory.app

import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException

/** Stock-take scans: kept on the phone without signal, sent once (clientKey), refusals kept with the reason. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ScanSyncTest {
    private lateinit var q: ScanQueue

    /** A pretend server that, like the real one, keeps a scan once per clientKey. */
    private class FakeServer : ScanSync.Api {
        var online = true
        var code = 200
        var dropAfterSave = false
        var body: String? = null
        val keys = LinkedHashMap<String, JSONObject>()
        var calls = 0
        override fun scan(bizId: Long, stocktakeId: Long, json: JSONObject): DraftSync.Resp {
            calls++
            if (!online) throw IOException("no signal")
            if (code != 200) return DraftSync.Resp(code, body ?: """{"ok":false,"error":{"code":"VALIDATION","message":"This stock-take is finished. Start a new one to scan again."}}""")
            val first = !keys.containsKey(json.getString("clientKey"))
            keys.getOrPut(json.getString("clientKey")) { json }
            if (dropAfterSave) { dropAfterSave = false; throw IOException("lost after the server saved it") }
            val needs = json.optString("raw") == "COIN" && !json.has("counted")
            return DraftSync.Resp(200, JSONObject().put("ok", true).put("data", JSONObject()
                .put("result", if (json.has("counted")) "count" else "ok").put("message", if (first) "Found" else "Found (again)").put("needsCount", needs)).toString())
        }
    }

    @Before fun setUp() { q = ScanQueue(ApplicationProvider.getApplicationContext(), null) }
    @After fun tearDown() { q.close() }

    @Test fun offlineScansWaitThenGoUpOnceInOrder() {
        val srv = FakeServer().apply { online = false }
        val a = q.add(7, 3, "https://369numis.shop/q/AAAAAAAAAAAA", now = 1000)
        val b = q.add(7, 3, "INB-000002", now = 2000)
        val o1 = ScanSync(q, srv).run()
        assertTrue(o1.retryLater); assertEquals(0, o1.sent)
        assertEquals(2, q.counts(3).waiting)
        srv.online = true
        val o2 = ScanSync(q, srv).run()
        assertEquals(2, o2.sent); assertFalse(o2.retryLater)
        assertEquals(listOf(a.id, b.id), srv.keys.keys.toList())
        assertEquals(ScanQueue.Status.DONE, q.get(a.id)!!.status)
        assertEquals("Found", q.get(a.id)!!.message)
        assertEquals(0, q.counts(3).waiting)
        // nothing waiting: nothing is sent again
        ScanSync(q, srv).run()
        assertEquals(4, srv.calls)
    }

    @Test fun aRetryAfterADroppedConnectionIsKeptOnce() {
        val srv = FakeServer().apply { dropAfterSave = true }
        val a = q.add(7, 3, "INB-000009")
        assertTrue(ScanSync(q, srv).run().retryLater)
        assertEquals(ScanQueue.Status.WAITING, q.get(a.id)!!.status)
        ScanSync(q, srv).run()
        assertEquals(1, srv.keys.size)
        assertEquals(ScanQueue.Status.DONE, q.get(a.id)!!.status)
    }

    @Test fun refusedScansStayWithTheReasonAndCanBeRetriedOrDiscarded() {
        val srv = FakeServer().apply { code = 400 }
        val a = q.add(7, 3, "INB-000010")
        val o = ScanSync(q, srv).run()
        assertEquals(1, o.conflicts)
        assertEquals("This stock-take is finished. Start a new one to scan again.", q.get(a.id)!!.message)
        assertEquals(1, q.counts(3).conflicts)
        srv.code = 200
        q.retry(a.id); ScanSync(q, srv).run()
        assertEquals(ScanQueue.Status.DONE, q.get(a.id)!!.status)
        val b = q.add(7, 3, "X"); srv.code = 403; ScanSync(q, srv).run()
        q.discard(b.id); assertNull(q.get(b.id))
    }

    @Test fun signInAndServerErrorsWait() {
        val srv = FakeServer().apply { code = 401 }
        q.add(7, 3, "A"); q.add(7, 3, "B")
        val o = ScanSync(q, srv).run()
        assertTrue(o.needsSignIn); assertEquals(1, srv.calls)
        srv.code = 503
        assertTrue(ScanSync(q, srv).run().retryLater)
        srv.code = 409; srv.body = """{"ok":false,"error":{"code":"RETRY","message":"This scan was just saved. Please try again."}}"""
        val o3 = ScanSync(q, srv).run()
        assertTrue(o3.retryLater); assertEquals(0, o3.conflicts)
        assertEquals(2, q.counts(3).waiting)
    }

    @Test fun seenWarnsOnlyForTheSameStocktakeAndCountsAreSeparate() {
        q.add(7, 3, "INB-000001")
        assertTrue(q.seen(3, "INB-000001"))
        assertFalse(q.seen(4, "INB-000001"))
        q.add(7, 3, "COIN", counted = 12.0)
        assertFalse(q.seen(3, "COIN"))
        val srv = FakeServer()
        val c = q.add(7, 3, "COIN")
        ScanSync(q, srv).run(only = c.id)
        assertTrue(q.get(c.id)!!.needsCount)
        assertEquals(1, srv.calls)
        val counted = srv.keys.values.firstOrNull { it.has("counted") }
        assertNull(counted)
    }

    @Test fun sentScansAreForgottenAfterADay() {
        val srv = FakeServer()
        val a = q.add(7, 3, "OLD", now = 1000)
        ScanSync(q, srv).run()
        q.add(7, 3, "NEW")
        q.prune(now = 1000 + 25L * 3600_000)
        assertNull(q.get(a.id))
        assertEquals(1, q.counts(3).waiting)
    }
}
