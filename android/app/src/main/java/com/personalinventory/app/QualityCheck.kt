package com.personalinventory.app

import kotlin.math.abs

/**
 * On-phone photo checks after a capture, so a bad photo is retaken at once (not found days later).
 * Works on a small grayscale copy (about 320-640 px wide); the saved original photo is never changed.
 * Thresholds are first guesses and must be tuned on real phones with real notes and coins.
 */
object QualityCheck {
    enum class Problem(val message: String) {
        DARK("Too dark – move to better light."),
        BLURRY("Blurry – hold the phone still and tap the item to focus."),
        GLARE("Glare – tilt the item or the light so there is no bright reflection."),
        NOT_IN_FRAME("Item not in the frame – place it inside the box.")
    }

    data class Frame(val left: Int, val top: Int, val right: Int, val bottom: Int)
    data class Result(val problems: List<Problem>, val sharpness: Double, val glare: Double, val inside: Double, val mean: Double) {
        val ok get() = problems.isEmpty()
    }

    const val DARK_MEAN = 45.0
    const val BLUR_VAR = 60.0
    const val GLARE_SHARE = 0.04
    const val INSIDE_SHARE = 0.5

    /** Frame as fractions of the photo, matching the box drawn on the camera screen. */
    fun centredFrame(w: Int, h: Int, fw: Double = 0.84, fh: Double = 0.6): Frame {
        val bw = (w * fw).toInt(); val bh = (h * fh).toInt()
        val l = (w - bw) / 2; val t = (h - bh) / 2
        return Frame(l, t, l + bw, t + bh)
    }

    /** [luma]: w*h values 0..255, row by row. */
    fun check(luma: IntArray, w: Int, h: Int, f: Frame): Result {
        require(luma.size == w * h && w >= 3 && h >= 3)
        var sum = 0.0; var n = 0; var bright = 0
        var lapSum = 0.0; var lapSq = 0.0; var lapN = 0
        var edgesIn = 0; var edgesOut = 0; var pixIn = 0; var pixOut = 0
        for (y in 1 until h - 1) {
            for (x in 1 until w - 1) {
                val i = y * w + x
                val c = luma[i]
                val lap = 4 * c - luma[i - 1] - luma[i + 1] - luma[i - w] - luma[i + w]
                val inside = x >= f.left && x < f.right && y >= f.top && y < f.bottom
                val edge = abs(lap) > 24
                if (inside) {
                    pixIn++; sum += c; n++
                    if (c >= 250) bright++
                    lapSum += lap; lapSq += lap.toDouble() * lap; lapN++
                    if (edge) edgesIn++
                } else {
                    pixOut++
                    if (edge) edgesOut++
                }
            }
        }
        val mean = if (n > 0) sum / n else 0.0
        val lapMean = if (lapN > 0) lapSum / lapN else 0.0
        val variance = if (lapN > 0) lapSq / lapN - lapMean * lapMean else 0.0
        val glare = if (n > 0) bright.toDouble() / n else 0.0
        val densIn = if (pixIn > 0) edgesIn.toDouble() / pixIn else 0.0
        val densOut = if (pixOut > 0) edgesOut.toDouble() / pixOut else 0.0
        val inside = if (edgesIn + edgesOut > 0) edgesIn.toDouble() / (edgesIn + edgesOut) else 0.0
        val out = ArrayList<Problem>()
        if (mean < DARK_MEAN) out += Problem.DARK
        if (glare > GLARE_SHARE) out += Problem.GLARE
        val noDetail = edgesIn + edgesOut < (w * h) / 400
        if (!noDetail && inside < INSIDE_SHARE && densOut > densIn) out += Problem.NOT_IN_FRAME
        else if (variance < BLUR_VAR) out += Problem.BLURRY
        return Result(out, variance, glare, inside, mean)
    }
}
