package com.personalinventory.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.util.AttributeSet
import android.view.View

/** The box on the camera screen: the item goes inside it. Same fractions as QualityCheck.centredFrame. */
class FrameOverlay @JvmOverloads constructor(ctx: Context, attrs: AttributeSet? = null) : View(ctx, attrs) {
    var fw = 0.84f; var fh = 0.6f
    private val dim = Paint().apply { color = 0x88000000.toInt() }
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; color = 0xFFD4AF62.toInt(); strokeWidth = 3f * resources.displayMetrics.density }
    private val path = Path()
    override fun onDraw(c: Canvas) {
        val w = width.toFloat(); val h = height.toFloat()
        val bw = w * fw; val bh = h * fh
        val r = RectF((w - bw) / 2, (h - bh) / 2, (w + bw) / 2, (h + bh) / 2)
        val rad = 12f * resources.displayMetrics.density
        path.reset(); path.fillType = Path.FillType.EVEN_ODD
        path.addRect(0f, 0f, w, h, Path.Direction.CW); path.addRoundRect(r, rad, rad, Path.Direction.CW)
        c.drawPath(path, dim)
        c.drawRoundRect(r, rad, rad, line)
    }
}
