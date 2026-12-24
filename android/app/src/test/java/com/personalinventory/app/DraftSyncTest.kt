package com.personalinventory.app

import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.io.IOException

/** Offline drafts: kept on the phone, uploaded once, retried safely, refused ones shown as conflicts. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class DraftSyncTest {
    private lateinit var store: DraftStore

    /** A pretend server: remembers products by clientKey and photos by uploadKey, like the real one. */
    private class FakeServer : DraftSync.Api {
        var online = true
        var itemReply: ((JSONObject) -> DraftSync.Resp)? = null
        var photoCode = 200
        var dropAfterCreate = false
        val items = LinkedHashMap<String, Long>()   // clientKey -> id
        val photos = LinkedHashSet<String>()        // uploadKeys
        var itemCalls = 0; var photoCalls = 0
        override fun createItem(bizId: Long, json: JSONObject): DraftSync.Resp {
            itemCalls++
            if (!online) throw IOException("offline")
            itemReply?.let { return it(json) }
            val id = items.getOrPut(json.getString("clientKey")) { 100L + items.size }
            if (dropAfterCreate) { dropAfterCreate = false; throw IOException("connection lost after the server saved it") }
            return DraftSync.Resp(200, JSONObject().put("ok", true).put("data", JSONObject().put("id", id)).toString())
        }
        override fun uploadPhoto(bizId: Long, itemId: Long, kind: String, file: File, uploadKey: String): DraftSync.Resp {
            photoCalls++
            if (!online) throw IOException("offline")
            if (photoCode != 200) return DraftSync.Resp(photoCode, """{"ok":false,"error":{"message":"Not found."}}""")
            photos += uploadKey
            return DraftSync.Resp(200, """{"ok":true,"data":{"id":1}}""")
        }
    }

    @Before fun setUp() { store = DraftStore(ApplicationProvider.getApplicationContext(), null) }
    @After fun tearDown() { store.close() }

    private fun draft(name: String = "One Rupee 1943", n: Int = 2): DraftStore.Draft {
        val id = store.newId()
        val files = (0 until n).map { i -> (if (i == 0) "front" else "back") to File(store.photoDir(id), "$i.jpg").apply { writeBytes(byteArrayOf(1, 2, 3)) } }
        return store.save(id, 7, name, "banknote", "", files)
    }

    @Test fun storeKeepsDraftsAndCounts() {
        val d = draft()
        assertEquals(2, d.photos.size)
        assertEquals(DraftStore.Counts(1, 0), store.counts())
        store.conflict(d.id, "Item code is already used.")
        assertEquals(DraftStore.Counts(0, 1), store.counts())
        assertEquals("Item code is already used.", store.get(d.id)!!.error)
        store.retry(d.id)
        assertEquals(DraftStore.Counts(1, 0), store.counts())
        store.delete(d.id)
        assertEquals(0, store.all().size)
        assertFalse(File(d.photos[0].path).exists())
    }

    @Test fun offlineThenOnlineUploadsOnce() {
        val s = FakeServer().apply { online = false }
        val d = draft()
        val r1 = DraftSync(store, s).run()
        assertTrue(r1.retryLater); assertEquals(1, store.counts().waiting)
        s.online = true
        val r2 = DraftSync(store, s).run()
        assertEquals(1, r2.sent); assertFalse(r2.retryLater)
        assertEquals(1, s.items.size); assertEquals(setOf("${d.id}-0", "${d.id}-1"), s.photos)
        assertEquals(0, store.all().size)
        assertFalse("phone copy removed once uploaded", File(d.photos[0].path).exists())
    }

    @Test fun connectionLostAfterSaveNeverMakesASecondProduct() {
        val s = FakeServer().apply { dropAfterCreate = true }
        draft()
        assertTrue(DraftSync(store, s).run().retryLater)
        DraftSync(store, s).run()
        assertEquals("same clientKey → same product", 1, s.items.size)
        assertEquals(0, store.all().size)
    }

    @Test fun refusedDraftBecomesAConflictNotAMerge() {
        val s = FakeServer().apply { itemReply = { DraftSync.Resp(409, """{"ok":false,"error":{"code":"CONFLICT","message":"Item code \"INB-1\" is already used."}}""") } }
        val d = draft()
        val r = DraftSync(store, s).run()
        assertEquals(1, r.conflicts)
        assertEquals(DraftStore.Status.CONFLICT, store.get(d.id)!!.status)
        assertEquals("Item code \"INB-1\" is already used.", store.get(d.id)!!.error)
        assertEquals(0, s.photoCalls)
        DraftSync(store, s).run()
        assertEquals("a conflict is not retried by itself", 1, s.itemCalls)
    }

    @Test fun productDeletedBeforePhotosIsAConflict() {
        val s = FakeServer().apply { photoCode = 404 }
        val d = draft()
        assertEquals(1, DraftSync(store, s).run().conflicts)
        assertTrue(store.get(d.id)!!.error.contains("deleted on the server"))
    }

    @Test fun signedOutWaitsWithoutConflict() {
        val s = FakeServer().apply { itemReply = { DraftSync.Resp(401, """{"ok":false,"error":{"message":"Please sign in."}}""") } }
        draft(); draft("Second")
        val r = DraftSync(store, s).run()
        assertTrue(r.needsSignIn); assertEquals(0, r.conflicts)
        assertEquals(2, store.counts().waiting)
        assertEquals("stops at the first sign-in problem", 1, s.itemCalls)
    }

    @Test fun serverErrorWaitsForNextRun() {
        var n = 0
        val s = FakeServer()
        s.itemReply = { n++; if (n == 1) DraftSync.Resp(503, "") else { s.itemReply = null; s.createItem(7, it) } }
        draft()
        assertTrue(DraftSync(store, s).run().retryLater)
        assertEquals(1, DraftSync(store, s).run().sent)
    }
}
