package com.personalinventory.app

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.util.UUID

/**
 * Stock-take scans made with the phone camera, kept until the server has them (works with no signal, e.g. in a vault).
 * Each scan has its own id, sent as clientKey, so a scan sent twice (a retry after a dropped connection) is kept once.
 * A scan the server refuses (e.g. the stock-take was finished meanwhile) stays here with the server's reason.
 */
class ScanQueue(context: Context, name: String? = "scans.db") : SQLiteOpenHelper(context, name, null, 1) {
    enum class Status { WAITING, CONFLICT, DONE }
    data class Scan(
        val id: String, val bizId: Long, val stocktakeId: Long, val raw: String, val counted: Double?,
        val status: Status, val result: String, val message: String, val needsCount: Boolean, val createdAt: Long
    )
    data class Counts(val waiting: Int, val conflicts: Int)

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("""CREATE TABLE scans (id TEXT PRIMARY KEY, biz_id INTEGER NOT NULL, stocktake_id INTEGER NOT NULL, raw TEXT NOT NULL,
            counted REAL, status TEXT NOT NULL DEFAULT 'WAITING', result TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '',
            needs_count INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)""")
        db.execSQL("CREATE INDEX scans_st ON scans (stocktake_id, status)")
    }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) { /* version 1 */ }

    fun add(bizId: Long, stocktakeId: Long, raw: String, counted: Double? = null, now: Long = System.currentTimeMillis()): Scan {
        val id = UUID.randomUUID().toString()
        writableDatabase.insertOrThrow("scans", null, ContentValues().apply {
            put("id", id); put("biz_id", bizId); put("stocktake_id", stocktakeId); put("raw", raw.trim().take(300))
            if (counted != null) put("counted", counted) else putNull("counted"); put("created_at", now)
        })
        return get(id)!!
    }

    /** Was this label already scanned in this stock-take on this phone (not a count)? */
    fun seen(stocktakeId: Long, raw: String): Boolean =
        readableDatabase.rawQuery("SELECT 1 FROM scans WHERE stocktake_id = ? AND raw = ? AND counted IS NULL AND status <> 'CONFLICT' LIMIT 1",
            arrayOf(stocktakeId.toString(), raw.trim().take(300))).use { it.moveToFirst() }

    fun get(id: String): Scan? = list("id = ?", arrayOf(id)).firstOrNull()
    fun waiting(): List<Scan> = list("status = 'WAITING'", null)
    fun ofStocktake(stocktakeId: Long): List<Scan> = list("stocktake_id = ?", arrayOf(stocktakeId.toString()))

    private fun list(where: String?, args: Array<String>?): List<Scan> {
        val out = ArrayList<Scan>()
        readableDatabase.query("scans", null, where, args, null, null, "created_at, rowid").use { c ->
            val ci = c.getColumnIndexOrThrow("counted")
            while (c.moveToNext()) out += Scan(
                c.getString(c.getColumnIndexOrThrow("id")), c.getLong(c.getColumnIndexOrThrow("biz_id")), c.getLong(c.getColumnIndexOrThrow("stocktake_id")),
                c.getString(c.getColumnIndexOrThrow("raw")), if (c.isNull(ci)) null else c.getDouble(ci),
                Status.valueOf(c.getString(c.getColumnIndexOrThrow("status"))), c.getString(c.getColumnIndexOrThrow("result")),
                c.getString(c.getColumnIndexOrThrow("message")), c.getInt(c.getColumnIndexOrThrow("needs_count")) == 1, c.getLong(c.getColumnIndexOrThrow("created_at")))
        }
        return out
    }

    fun counts(stocktakeId: Long = 0): Counts {
        var w = 0; var k = 0
        val (where, args) = if (stocktakeId > 0) " WHERE stocktake_id = ?" to arrayOf(stocktakeId.toString()) else "" to null
        readableDatabase.rawQuery("SELECT status, count(*) FROM scans$where GROUP BY status", args).use { c ->
            while (c.moveToNext()) when (c.getString(0)) { "WAITING" -> w = c.getInt(1); "CONFLICT" -> k = c.getInt(1) }
        }
        return Counts(w, k)
    }

    fun done(id: String, result: String, message: String, needsCount: Boolean) = update(id, ContentValues().apply {
        put("status", "DONE"); put("result", result.take(20)); put("message", message.take(300)); put("needs_count", if (needsCount) 1 else 0)
    })
    fun conflict(id: String, reason: String) = update(id, ContentValues().apply { put("status", "CONFLICT"); put("message", reason.take(300)) })
    fun retry(id: String) = update(id, ContentValues().apply { put("status", "WAITING"); put("message", "") })
    fun discard(id: String) { writableDatabase.delete("scans", "id = ?", arrayOf(id)) }

    /** Sent scans are only kept a day, for the "scanned" list on screen. */
    fun prune(now: Long = System.currentTimeMillis()) {
        writableDatabase.delete("scans", "status = 'DONE' AND created_at < ?", arrayOf((now - 24L * 3600_000).toString()))
    }

    private fun update(id: String, v: ContentValues) { writableDatabase.update("scans", v, "id = ?", arrayOf(id)) }
}
