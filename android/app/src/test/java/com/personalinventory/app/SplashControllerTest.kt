package com.personalinventory.app

import android.app.Activity
import android.graphics.drawable.ColorDrawable
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

/** The launch screen on a simulated phone: colours, coin, dismiss on ready, the 1.9 s cap and the skeleton. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SplashControllerTest {
    private val black = SplashPalette(0xFF070707.toInt(), 0xFFD4AF62.toInt(), 0xFFF7F3EA.toInt(), "black")

    private fun setup(p: SplashPalette = black): Triple<FrameLayout, SplashController, IntArray> {
        val a = Robolectric.buildActivity(Activity::class.java).setup().get()
        val o = FrameLayout(a); a.setContentView(o)
        val bars = intArrayOf(0, 0)
        val s = SplashController(o, p, onColors = { bg, dark -> bars[0] = bg; bars[1] = if (dark) 1 else 0 }, onGone = { bars[1] = -1 })
        return Triple(o, s, bars)
    }

    private fun hasCoin(v: View): Boolean = (v is ImageView && v.contentDescription == "369numis") ||
        (v is ViewGroup && (0 until v.childCount).any { hasCoin(v.getChildAt(it)) })

    @Test fun showsTheCoinInTheLooksColoursAndGoesWhenReady() {
        val (o, s, bars) = setup()
        s.start(animate = true)
        assertEquals(View.VISIBLE, o.visibility)
        assertEquals(black.bg, (o.background as ColorDrawable).color)
        assertEquals(black.bg, bars[0]); assertEquals(1, bars[1]) // status bar: same colour, light icons
        assertTrue(hasCoin(o))
        ShadowLooper.idleMainLooper(300, java.util.concurrent.TimeUnit.MILLISECONDS)
        s.ready()                                                     // ready early: no waiting for the animation
        assertFalse(s.showing)
        ShadowLooper.idleMainLooper(400, java.util.concurrent.TimeUnit.MILLISECONDS)
        assertEquals(View.GONE, o.visibility)
        assertEquals(-1, bars[1])
    }

    @Test fun capTurnsIntoTheHomeSkeletonThenGoesWhenThePagePaints() {
        val (o, s, _) = setup()
        s.start(animate = true)
        ShadowLooper.idleMainLooper(SplashPolicy.CAP_MS + 50, java.util.concurrent.TimeUnit.MILLISECONDS)
        assertEquals(SplashPolicy.State.SKELETON, s.state)
        assertFalse("no logo in the skeleton", hasCoin(o))
        s.pageVisible()
        ShadowLooper.idleMainLooper(400, java.util.concurrent.TimeUnit.MILLISECONDS)
        assertEquals(View.GONE, o.visibility)
    }

    @Test fun capWithAPaintedPageJustGoes() {
        val (o, s, _) = setup(SplashPalette.DEFAULT)
        s.start(animate = false)
        s.pageVisible()                                               // painted, web app not ready yet: keep the logo
        assertTrue(s.showing)
        ShadowLooper.idleMainLooper(SplashPolicy.CAP_MS + 400, java.util.concurrent.TimeUnit.MILLISECONDS)
        assertFalse(s.showing)
        assertEquals(View.GONE, o.visibility)
    }

    @Test fun stillVersionShowsEverythingAtOnce() {
        val (o, s, bars) = setup(SplashPalette.DEFAULT)
        s.start(animate = false)
        assertEquals(0, bars[1]) // light look: dark status-bar icons
        assertTrue(hasCoin(o))
        s.dismissNow()
        assertEquals(View.GONE, o.visibility)
    }
}
