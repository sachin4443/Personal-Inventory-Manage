package com.personalinventory.app

import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable

/**
 * Window background for the edge-to-edge layout: [base] everywhere, and [topColor] behind
 * the status bar (height [top]), so the status bar matches the web page's top bar (v1.2).
 */
class BarBackground(private val base: Int, topColor: Int) : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

    var top: Int = 0
        set(value) { if (field != value) { field = value; invalidateSelf() } }
    var topColor: Int = topColor
        set(value) { if (field != value) { field = value; invalidateSelf() } }
    /** Height of the navigation bar, and the colour behind it while the launch screen shows (null: [base]). */
    var bottom: Int = 0
        set(value) { if (field != value) { field = value; invalidateSelf() } }
    var bottomColor: Int? = null
        set(value) { if (field != value) { field = value; invalidateSelf() } }

    override fun draw(canvas: Canvas) {
        canvas.drawColor(base)
        if (top > 0) {
            paint.color = topColor
            canvas.drawRect(0f, 0f, bounds.width().toFloat(), top.toFloat(), paint)
        }
        val bc = bottomColor
        if (bottom > 0 && bc != null) {
            paint.color = bc
            canvas.drawRect(0f, (bounds.height() - bottom).toFloat(), bounds.width().toFloat(), bounds.height().toFloat(), paint)
        }
    }

    override fun setAlpha(alpha: Int) = Unit
    override fun setColorFilter(colorFilter: ColorFilter?) = Unit
    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.OPAQUE
}
