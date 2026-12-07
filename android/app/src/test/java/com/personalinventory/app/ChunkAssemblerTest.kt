package com.personalinventory.app

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.util.Base64
import kotlin.random.Random

class ChunkAssemblerTest {
    private fun chunks(id: String, bytes: ByteArray, size: Int, kind: String = "download"): List<ChunkAssembler.FileChunk> {
        val b64 = Base64.getEncoder().encodeToString(bytes)
        val parts = b64.chunked(size).ifEmpty { listOf("") }
        return parts.mapIndexed { i, d -> ChunkAssembler.FileChunk(id, kind, "f.pdf", "application/pdf", i, parts.size, d) }
    }

    @Test fun reassemblesInAnyOrder() {
        val bytes = Random(1).nextBytes(100_003)
        val a = ChunkAssembler()
        val list = chunks("x1", bytes, 4096).shuffled(Random(2))
        list.dropLast(1).forEach { assertNull(a.add(it)) }
        val f = a.add(list.last())!!
        assertArrayEquals(bytes, f.bytes)
        assertEquals("f.pdf", f.name); assertEquals("download", f.kind)
    }

    @Test fun duplicateChunksAreIgnored() {
        val bytes = Random(3).nextBytes(10_000)
        val a = ChunkAssembler()
        val list = chunks("x2", bytes, 3000)
        assertNull(a.add(list[0])); assertNull(a.add(list[0]))
        list.drop(1).dropLast(1).forEach { assertNull(a.add(it)) }
        assertArrayEquals(bytes, a.add(list.last())!!.bytes)
    }

    @Test fun interleavedFiles() {
        val b1 = Random(4).nextBytes(5000); val b2 = Random(5).nextBytes(7000)
        val a = ChunkAssembler()
        val c1 = chunks("a", b1, 1000); val c2 = chunks("b", b2, 1000, "view")
        var r1: ChunkAssembler.CompleteFile? = null; var r2: ChunkAssembler.CompleteFile? = null
        for (i in 0 until maxOf(c1.size, c2.size)) {
            if (i < c1.size) a.add(c1[i])?.let { r1 = it }
            if (i < c2.size) a.add(c2[i])?.let { r2 = it }
        }
        assertArrayEquals(b1, r1!!.bytes); assertArrayEquals(b2, r2!!.bytes); assertEquals("view", r2!!.kind)
    }

    @Test(expected = ChunkAssembler.TooLargeException::class)
    fun rejectsTooLarge() {
        val a = ChunkAssembler(maxBytes = 1000)
        chunks("big", ByteArray(5000), 500).forEach { a.add(it) }
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsBadIndex() {
        ChunkAssembler().add(ChunkAssembler.FileChunk("i", "download", "n", "m", 5, 2, ""))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsUnknownKind() {
        ChunkAssembler().add(ChunkAssembler.FileChunk("i", "exec", "n", "m", 0, 1, ""))
    }

    @Test fun shareKeepsTextAndTarget() {
        val r = ChunkAssembler().add(ChunkAssembler.FileChunk("s1", "share", "INV.pdf", "application/pdf", 0, 1, "QUJD", "Total 2,250", "whatsapp"))
        assertEquals(listOf("share", "Total 2,250", "whatsapp"), listOf(r!!.kind, r.text, r.target))
        assertArrayEquals("ABC".toByteArray(), r.bytes)
    }

    @Test fun shareTargets() {
        assertEquals(listOf("com.whatsapp", "com.whatsapp.w4b"), ShareTargets.packagesFor("whatsapp"))
        assertEquals(emptyList<String>(), ShareTargets.packagesFor("any"))
        assertEquals(emptyList<String>(), ShareTargets.packagesFor("com.evil"))
        assertEquals("any", ShareTargets.clean(null))
    }
}
