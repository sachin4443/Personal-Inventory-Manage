package com.personalinventory.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class QualityCheckTest {
    private val w = 320; private val h = 240
    private val f = QualityCheck.centredFrame(w, h)

    /** A sharp checkerboard (an "item") drawn only where [where] says, on a mid-grey background. */
    private fun image(bg: Int = 128, where: (Int, Int) -> Boolean = { x, y -> x >= f.left && x < f.right && y >= f.top && y < f.bottom }, sq: Int = 6): IntArray =
        IntArray(w * h) { i -> val x = i % w; val y = i / w; if (where(x, y)) (if (((x / sq) + (y / sq)) % 2 == 0) 40 else 220) else bg }

    private fun blur(a: IntArray, r: Int): IntArray = IntArray(a.size) { i ->
        val x = i % w; val y = i / w; var s = 0; var n = 0
        for (dy in -r..r) for (dx in -r..r) { val xx = x + dx; val yy = y + dy; if (xx in 0 until w && yy in 0 until h) { s += a[yy * w + xx]; n++ } }
        s / n
    }

    @Test fun sharpItemInsideTheFramePasses() {
        val r = QualityCheck.check(image(), w, h, f)
        assertTrue(r.problems.toString(), r.ok)
    }

    @Test fun blurredItemIsBlurry() {
        val r = QualityCheck.check(blur(image(), 6), w, h, f)
        assertEquals(listOf(QualityCheck.Problem.BLURRY), r.problems)
    }

    @Test fun darkPhotoIsTooDark() {
        val r = QualityCheck.check(IntArray(w * h) { i -> if ((i / 7) % 2 == 0) 10 else 30 }, w, h, f)
        assertTrue(r.problems.contains(QualityCheck.Problem.DARK))
    }

    @Test fun brightReflectionIsGlare() {
        val img = image()
        for (y in f.top + 10 until f.top + 60) for (x in f.left + 10 until f.left + 90) img[y * w + x] = 255
        val r = QualityCheck.check(img, w, h, f)
        assertTrue(r.problems.toString(), r.problems.contains(QualityCheck.Problem.GLARE))
    }

    @Test fun itemOutsideTheFrameIsReported() {
        val img = image(where = { x, y -> x < f.left || y < f.top || y >= f.bottom })
        val r = QualityCheck.check(img, w, h, f)
        assertTrue(r.problems.toString(), r.problems.contains(QualityCheck.Problem.NOT_IN_FRAME))
    }
}
