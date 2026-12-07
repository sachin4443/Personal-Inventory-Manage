package com.personalinventory.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.util.AttributeSet
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import androidx.recyclerview.widget.RecyclerView

/** RecyclerView with pinch-to-zoom (1×–4×), pan while zoomed and double-tap to toggle zoom. */
class ZoomRecyclerView @JvmOverloads constructor(
    context: Context, attrs: AttributeSet? = null, defStyle: Int = 0,
) : RecyclerView(context, attrs, defStyle) {

    private var scale = 1f
    private var tx = 0f
    private var ty = 0f

    private val scaleDetector = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
        override fun onScale(d: ScaleGestureDetector): Boolean {
            val newScale = (scale * d.scaleFactor).coerceIn(1f, 4f)
            val f = newScale / scale
            tx = d.focusX - f * (d.focusX - tx)
            ty = d.focusY - f * (d.focusY - ty)
            scale = newScale
            clamp(); invalidate(); return true
        }
    })

    private val gestureDetector = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
        override fun onDoubleTap(e: MotionEvent): Boolean {
            if (scale > 1f) { scale = 1f; tx = 0f; ty = 0f }
            else { scale = 2f; tx = -e.x; ty = -e.y }
            clamp(); invalidate(); return true
        }
        override fun onScroll(e1: MotionEvent?, e2: MotionEvent, dx: Float, dy: Float): Boolean {
            if (scale <= 1f) return false
            tx -= dx
            clamp(); invalidate(); return false // vertical scrolling stays with the list
        }
    })

    private fun clamp() {
        val maxX = width * (scale - 1f)
        val maxY = height * (scale - 1f)
        tx = tx.coerceIn(-maxX, 0f)
        ty = ty.coerceIn(-maxY, 0f)
    }

    @SuppressLint("ClickableViewAccessibility") // taps are passed on to the list unchanged
    override fun onTouchEvent(e: MotionEvent): Boolean {
        scaleDetector.onTouchEvent(e)
        gestureDetector.onTouchEvent(e)
        if (scaleDetector.isInProgress || e.pointerCount > 1) return true
        return super.onTouchEvent(e)
    }

    override fun onInterceptTouchEvent(e: MotionEvent): Boolean {
        if (e.pointerCount > 1) return true
        return super.onInterceptTouchEvent(e)
    }

    override fun dispatchDraw(canvas: Canvas) {
        canvas.save()
        canvas.translate(tx, ty)
        canvas.scale(scale, scale)
        super.dispatchDraw(canvas)
        canvas.restore()
    }
}
