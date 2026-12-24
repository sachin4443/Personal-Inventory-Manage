package com.personalinventory.app

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.io.File
import java.util.UUID

/**
 * Products photographed on the phone, kept until they reach the server (works with no internet).
 * A draft is never merged into an existing product: if the server refuses it, it stays here as a conflict with the
 * server's reason, and a person decides to retry or discard it.
 */
class DraftStore(private val context: Context, name: String? = "drafts.db") : SQLiteOpenHelper(context, name, null, 1) {

    enum class Status { WAITING, CONFLICT, DONE }

    data class Photo(val idx: Int, val kind: String, val path: String, val uploaded: Boolean)
    data class Draft(
        val id: String, val bizId: Long, val name: String, val itemType: String, val notes: String,
        val status: Status, val itemId: Long, val error: String, val tries: Int, val createdAt: Long, val photos: List<Photo>
    )
    data class Counts(val waiting: Int, val conflicts: Int)

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("""CREATE TABLE drafts (id TEXT PRIMARY KEY, biz_id INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL DEFAULT '',
            item_type TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'WAITING',
            item_id INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '', tries INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)""")
        db.execSQL("""CREATE TABLE draft_photos (draft_id TEXT NOT NULL, idx INTEGER NOT NULL, kind TEXT NOT NULL, path TEXT NOT NULL,
            uploaded INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (draft_id, idx))""")
    }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) { /* version 1 */ }

    /** Folder for a draft's photos (inside the app's private storage). */
    fun photoDir(id: String): File = File(context.filesDir, "drafts/$id").apply { mkdirs() }

    fun newId(): String = UUID.randomUUID().toString()

    fun save(id: String, bizId: Long, name: String, itemType: String, notes: String, photos: List<Pair<String, File>>): Draft {
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.insertOrThrow("drafts", null, ContentValues().apply {
                put("id", id); put("biz_id", bizId); put("name", name.trim().take(200)); put("item_type", itemType)
                put("notes", notes.trim().take(2000)); put("created_at", System.currentTimeMillis())
            })
            photos.forEachIndexed { i, (kind, f) ->
                db.insertOrThrow("draft_photos", null, ContentValues().apply { put("draft_id", id); put("idx", i); put("kind", kind); put("path", f.absolutePath) })
            }
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
        return get(id)!!
    }

    fun get(id: String): Draft? = list("id = ?", arrayOf(id)).firstOrNull()
    fun all(): List<Draft> = list(null, null)
    fun waiting(): List<Draft> = list("status = 'WAITING'", null)

    private fun list(where: String?, args: Array<String>?): List<Draft> {
        val out = ArrayList<Draft>()
        readableDatabase.query("drafts", null, where, args, null, null, "created_at").use { c ->
            while (c.moveToNext()) {
                val id = c.getString(c.getColumnIndexOrThrow("id"))
                out += Draft(id, c.getLong(c.getColumnIndexOrThrow("biz_id")), c.getString(c.getColumnIndexOrThrow("name")),
                    c.getString(c.getColumnIndexOrThrow("item_type")), c.getString(c.getColumnIndexOrThrow("notes")),
                    Status.valueOf(c.getString(c.getColumnIndexOrThrow("status"))), c.getLong(c.getColumnIndexOrThrow("item_id")),
                    c.getString(c.getColumnIndexOrThrow("error")), c.getInt(c.getColumnIndexOrThrow("tries")),
                    c.getLong(c.getColumnIndexOrThrow("created_at")), photos(id))
            }
        }
        return out
    }

    private fun photos(id: String): List<Photo> {
        val out = ArrayList<Photo>()
        readableDatabase.query("draft_photos", null, "draft_id = ?", arrayOf(id), null, null, "idx").use { c ->
            while (c.moveToNext()) out += Photo(c.getInt(1), c.getString(2), c.getString(3), c.getInt(4) == 1)
        }
        return out
    }

    fun counts(): Counts {
        var w = 0; var k = 0
        readableDatabase.rawQuery("SELECT status, count(*) FROM drafts GROUP BY status", null).use { c ->
            while (c.moveToNext()) when (c.getString(0)) { "WAITING" -> w = c.getInt(1); "CONFLICT" -> k = c.getInt(1) }
        }
        return Counts(w, k)
    }

    fun setItem(id: String, itemId: Long) = update(id, ContentValues().apply { put("item_id", itemId) })
    fun photoUploaded(id: String, idx: Int) {
        writableDatabase.update("draft_photos", ContentValues().apply { put("uploaded", 1) }, "draft_id = ? AND idx = ?", arrayOf(id, idx.toString()))
    }
    fun tried(id: String) { writableDatabase.execSQL("UPDATE drafts SET tries = tries + 1 WHERE id = ?", arrayOf(id)) }
    fun conflict(id: String, reason: String) = update(id, ContentValues().apply { put("status", "CONFLICT"); put("error", reason.take(300)) })
    /** A person chose Retry on a conflict. */
    fun retry(id: String) = update(id, ContentValues().apply { put("status", "WAITING"); put("error", "") })

    /** Uploaded: the photos are on the server now, so the phone copy is removed. */
    fun done(id: String) { delete(id) }

    fun delete(id: String) {
        get(id)?.photos?.forEach { File(it.path).delete() }
        File(context.filesDir, "drafts/$id").delete()
        writableDatabase.delete("draft_photos", "draft_id = ?", arrayOf(id))
        writableDatabase.delete("drafts", "id = ?", arrayOf(id))
    }

    private fun update(id: String, v: ContentValues) { writableDatabase.update("drafts", v, "id = ?", arrayOf(id)) }
}
