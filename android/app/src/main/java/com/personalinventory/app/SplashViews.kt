package com.personalinventory.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.view.View
import android.view.ViewOutlineProvider

/** A thin gold ring that draws itself around the coin: [progress] 0 = nothing, 1 = full circle. */
class SplashRing(context: Context, color: Int) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeWidth = 2f * resources.displayMetrics.density
        this.color = color
    }
    private val oval = RectF()

    var progress = 0f
        set(v) { field = v.coerceIn(0f, 1f); invalidate() }

    init { importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO }

    override fun onDraw(canvas: Canvas) {
        if (progress <= 0f) return
        val inset = paint.strokeWidth
        oval.set(inset, inset, width - inset, height - inset)
        canvas.drawArc(oval, -90f, 360f * progress, false, paint)
    }
}

/**
 * A soft light band that sweeps once across the coin, clipped to the coin's circle.
 * [progress] 0..1 moves the band from the top-left to the bottom-right; outside that range nothing is drawn.
 */
class SplashShine(context: Context) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val m = Matrix()
    private var shader: LinearGradient? = null

    var progress = -1f
        set(v) { field = v; invalidate() }

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(view: View, outline: Outline) { outline.setOval(0, 0, view.width, view.height) }
        }
        clipToOutline = true
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        val band = w * 0.28f
        shader = LinearGradient(0f, 0f, band, band,
            intArrayOf(0x00FFFFFF, 0x73FFF6DC, 0x00FFFFFF), floatArrayOf(0f, 0.5f, 1f), Shader.TileMode.CLAMP)
        paint.shader = shader
    }

    override fun onDraw(canvas: Canvas) {
        val s = shader ?: return
        if (progress < 0f || progress > 1f) return
        val travel = width * 1.6f
        val d = -width * 0.6f + travel * progress
        m.setTranslate(d, d)
        s.setLocalMatrix(m)
        canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), paint)
    }
}
