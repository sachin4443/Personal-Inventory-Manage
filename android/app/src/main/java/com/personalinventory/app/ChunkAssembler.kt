package com.personalinventory.app

import java.util.Base64

/**
 * Re-assembles files that bridge.js sends in base64 chunks. Pure Kotlin (unit-tested).
 * Limits total size and the number of files in flight.
 */
class ChunkAssembler(
    private val maxBytes: Int = 25 * 1024 * 1024,
    private val maxPending: Int = 4,
) {
    data class FileChunk(val id: String, val kind: String, val name: String, val mime: String,
                         val seq: Int, val total: Int, val data: String,
                         val text: String = "", val target: String = "")

    /** kind = download | view | share; text/target are used only for "share". */
    data class CompleteFile(val kind: String, val name: String, val mime: String, val bytes: ByteArray,
                            val text: String = "", val target: String = "")

    class TooLargeException : Exception("File is too large")

    private class Pending(val chunk: FileChunk) {
        val parts = arrayOfNulls<String>(chunk.total)
        var received = 0
        var chars = 0L
    }

    private val pending = LinkedHashMap<String, Pending>()

    /** Returns the complete file once the last chunk arrives, otherwise null. */
    @Synchronized
    fun add(c: FileChunk): CompleteFile? {
        require(c.id.isNotBlank() && c.id.length <= 64) { "bad id" }
        require(c.total in 1..200 && c.seq in 0 until c.total) { "bad chunk index" }
        require(c.kind in KINDS) { "bad kind" }
        val p = pending.getOrPut(c.id) {
            while (pending.size >= maxPending) pending.remove(pending.keys.first())
            Pending(c)
        }
        require(p.chunk.total == c.total) { "inconsistent total" }
        if (p.parts[c.seq] == null) {
            p.parts[c.seq] = c.data
            p.received++
            p.chars += c.data.length
            if (p.chars / 4 * 3 > maxBytes) { pending.remove(c.id); throw TooLargeException() }
        }
        if (p.received < c.total) return null
        pending.remove(c.id)
        val b64 = StringBuilder(p.chars.toInt()).apply { p.parts.forEach { append(it) } }.toString()
        val bytes = Base64.getDecoder().decode(b64)
        if (bytes.size > maxBytes) throw TooLargeException()
        return CompleteFile(p.chunk.kind, p.chunk.name, p.chunk.mime, bytes, p.chunk.text, p.chunk.target)
    }

    @Synchronized fun clear() = pending.clear()

    companion object { val KINDS = setOf("download", "view", "share") }
}
