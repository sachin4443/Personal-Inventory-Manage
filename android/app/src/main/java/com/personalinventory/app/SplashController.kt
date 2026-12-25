package com.personalinventory.app

import android.animation.Animator
import android.animation.ValueAnimator
import android.content.Context
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.animation.DecelerateInterpolator
import android.view.animation.PathInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Stage 2 of the launch: the animated 369NUMIS coin reveal, drawn natively over the WebView while the web app,
 * its theme, language and first data load underneath.
 *
 * - The coin sits exactly where the system splash (stage 1) showed it, so the hand-over is seamless.
 * - About 1.5 s: a gold ring draws around the coin, a light band sweeps across it, the wordmark settles
 *   beneath, the tagline fades in, and the coin gives one gentle shine. Only transform, alpha and a small
 *   canvas arc are animated (cheap on low-end phones).
 * - Speed first: it never waits for the animation. It fades out the moment the web app reports its first
 *   screen ([ready]); at the hard cap ([SplashPolicy.CAP_MS]) it fades out if the page has painted, or turns into
 *   a skeleton of the home screen until it has, so a slow network never traps the shopper behind a logo.
 * - Reduced motion / battery saver: the same logo and colours, still, with no fade.
 */
class SplashController(
    private val overlay: FrameLayout,
    private val palette: SplashPalette,
    private val onColors: (bg: Int, dark: Boolean) -> Unit,
    private val onGone: () -> Unit = {}
) {
    private val ctx: Context = overlay.context
    private val handler = Handler(Looper.getMainLooper())
    private val animators = ArrayList<Animator>()
    private var startedAt = 0L

    var state = SplashPolicy.State.GONE; private set
    private var ready = false
    private var visible = false

    private lateinit var stage: FrameLayout
    private lateinit var coinBox: FrameLayout
    private lateinit var ring: SplashRing
    private lateinit var shine: SplashShine
    private lateinit var word: ImageView
    private lateinit var tag: TextView
    private var skeleton: View? = null

    private val cap = Runnable { onCap() }

    /** Shows the splash. animate = false: the still version (reduced motion, battery saver, or a recreated screen). */
    fun start(animate: Boolean) {
        build()
        state = SplashPolicy.State.REVEAL
        startedAt = System.currentTimeMillis()
        overlay.alpha = 1f
        overlay.visibility = View.VISIBLE
        onColors(palette.bg, palette.dark)
        if (animate) play() else showStill()
        handler.postDelayed(cap, SplashPolicy.CAP_MS)
    }

    /** The web app drew its first screen. */
    fun ready() { ready = true; act(SplashPolicy.onReady(state)) }

    /** The WebView painted the page (onPageCommitVisible). */
    fun pageVisible() { visible = true; act(SplashPolicy.onVisible(state)) }

    /** Remove at once (error screen, fallback timer). */
    fun dismissNow() = dismiss(fade = false)

    val showing: Boolean get() = state != SplashPolicy.State.GONE

    private fun onCap() = act(SplashPolicy.onCap(state, ready, visible))

    private fun act(a: SplashPolicy.Action) {
        when (a) {
            SplashPolicy.Action.DISMISS -> dismiss(fade = true)
            SplashPolicy.Action.SKELETON -> toSkeleton()
            SplashPolicy.Action.NONE -> Unit
        }
    }

    // ------------------------------------------------------------------ views

    private fun dp(v: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, ctx.resources.displayMetrics)

    private fun build() {
        overlay.removeAllViews()
        overlay.setBackgroundColor(palette.bg)
        stage = FrameLayout(ctx)
        overlay.addView(stage, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        // the coin: 188 dp, the same size and centre as the system splash icon (288 dp icon, logo drawn 500/768 of it)
        val ringSize = dp(208f).toInt(); val coinSize = dp(188f).toInt()
        coinBox = FrameLayout(ctx)
        stage.addView(coinBox, FrameLayout.LayoutParams(ringSize, ringSize, Gravity.CENTER))
        val coin = ImageView(ctx).apply {
            setImageResource(R.drawable.splash_coin)
            contentDescription = ctx.getString(R.string.app_name)
        }
        coinBox.addView(coin, FrameLayout.LayoutParams(coinSize, coinSize, Gravity.CENTER))
        shine = SplashShine(ctx)
        coinBox.addView(shine, FrameLayout.LayoutParams(coinSize, coinSize, Gravity.CENTER))
        ring = SplashRing(ctx, palette.gold)
        coinBox.addView(ring, FrameLayout.LayoutParams(ringSize, ringSize, Gravity.CENTER))

        // below the coin: the wordmark and the tagline
        word = ImageView(ctx).apply {
            setImageResource(if (palette.dark) R.drawable.splash_wordmark else R.drawable.splash_wordmark_light)
            scaleType = ImageView.ScaleType.FIT_CENTER
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            translationY = dp(104f + 14f + 32f)
        }
        stage.addView(word, FrameLayout.LayoutParams(dp(173f).toInt(), dp(65f).toInt(), Gravity.CENTER))
        tag = TextView(ctx).apply {
            text = ctx.getString(R.string.tagline)
            setTextColor(palette.gold)
            letterSpacing = 0.18f
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            gravity = Gravity.CENTER
            translationY = dp(104f + 14f + 65f + 22f)
        }
        stage.addView(tag, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER))

        // the root is padded for the status and navigation bars; the system splash centred the coin in the whole
        // window, so shift by half the difference to keep the coin exactly in place
        overlay.post {
            val root = overlay.parent as? View ?: return@post
            stage.translationY = (root.paddingBottom - root.paddingTop) / 2f
        }
    }

    private fun showStill() {
        ring.progress = 1f
        shine.progress = -1f
        word.alpha = 1f
        tag.alpha = 1f
    }

    private fun play() {
        ring.progress = 0f
        word.alpha = 0f; word.translationY += dp(10f)
        tag.alpha = 0f
        val ease = PathInterpolator(0.2f, 0f, 0f, 1f)

        animators += ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 700; interpolator = DecelerateInterpolator(1.4f)
            addUpdateListener { ring.progress = it.animatedValue as Float }
        }
        animators += ValueAnimator.ofFloat(0f, 1f).apply {
            startDelay = 350; duration = 750; interpolator = ease
            addUpdateListener { shine.progress = it.animatedValue as Float }
            addListener(end { shine.progress = -1f })
        }
        animators.forEach { it.start() }
        word.animate().alpha(1f).translationY(word.translationY - dp(10f)).setStartDelay(450).setDuration(450).setInterpolator(ease).start()
        tag.animate().alpha(1f).setStartDelay(750).setDuration(380).start()
        // a final, gentle shine of the coin
        coinBox.animate().scaleX(1.035f).scaleY(1.035f).setStartDelay(1100).setDuration(180).setInterpolator(ease)
            .withEndAction { coinBox.animate().scaleX(1f).scaleY(1f).setStartDelay(0).setDuration(220).start() }.start()
    }

    private fun toSkeleton() {
        state = SplashPolicy.State.SKELETON
        stopAnimations()
        overlay.removeAllViews()
        skeleton = buildSkeleton().also { sk ->
            overlay.addView(sk, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            if (!stillOnly(ctx)) {
                sk.alpha = 0.55f
                sk.animate().alpha(1f).setDuration(700).withEndAction { pulse(sk) }.start()
            }
        }
    }

    /** A slow breathing of the placeholders, at most 8 steps (about 6 s); then they stay still. */
    private fun pulse(v: View, step: Int = 0) {
        if (state != SplashPolicy.State.SKELETON || step >= 8) { v.alpha = 1f; return }
        v.animate().alpha(if (v.alpha > 0.8f) 0.55f else 1f).setDuration(700).withEndAction { pulse(v, step + 1) }.start()
    }

    /** Placeholder shapes of the home screen (header, search, banner, tiles), in the look's own colours. */
    private fun buildSkeleton(): View {
        val block = (palette.ink and 0x00FFFFFF) or (0x14 shl 24)
        fun box(h: Float, w: Int = ViewGroup.LayoutParams.MATCH_PARENT, top: Float = 12f, weight: Float = 0f) = View(ctx).apply {
            background = GradientDrawable().apply { cornerRadius = dp(14f); setColor(block) }
            layoutParams = LinearLayout.LayoutParams(w, dp(h).toInt(), weight).apply { topMargin = dp(top).toInt() }
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        fun row() = LinearLayout(ctx).apply {
            orientation = LinearLayout.HORIZONTAL
            addView(box(132f, 0, 0f, 1f))
            addView(View(ctx), LinearLayout.LayoutParams(dp(12f).toInt(), 1))
            addView(box(132f, 0, 0f, 1f))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(12f).toInt() }
        }
        return LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = dp(16f).toInt(); setPadding(p, dp(8f).toInt(), p, p)
            contentDescription = ctx.getString(R.string.loading)
            addView(box(48f, top = 0f)); addView(box(46f)); addView(box(150f)); addView(row()); addView(row())
        }
    }

    private fun dismiss(fade: Boolean) {
        if (state == SplashPolicy.State.GONE) return
        state = SplashPolicy.State.GONE
        handler.removeCallbacks(cap)
        stopAnimations()
        val done = Runnable {
            overlay.visibility = View.GONE
            overlay.alpha = 1f
            overlay.removeAllViews()
            skeleton = null
            onGone()
        }
        if (fade && !stillOnly(ctx)) overlay.animate().alpha(0f).setStartDelay(0).setDuration(220).withEndAction(done).start()
        else done.run()
    }

    private fun stopAnimations() {
        animators.forEach { it.cancel() }; animators.clear()
        if (::word.isInitialized) { word.animate().cancel(); tag.animate().cancel(); coinBox.animate().cancel() }
        skeleton?.animate()?.cancel()
    }

    private fun end(f: () -> Unit) = object : android.animation.AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: Animator) = f()
    }

    companion object {
        /** True when the phone asks for no motion (animations off) or saves battery: show the still splash. */
        fun stillOnly(ctx: Context): Boolean {
            val scale = try { Settings.Global.getFloat(ctx.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) } catch (_: Exception) { 1f }
            val saver = (ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager)?.isPowerSaveMode == true
            return scale == 0f || saver
        }
    }
}

/** What the splash does on each event; kept apart so it is unit-tested. */
object SplashPolicy {
    /** Hard cap: never more than this behind the logo (ms after the screen is created). */
    const val CAP_MS = 1900L

    enum class State { REVEAL, SKELETON, GONE }
    enum class Action { DISMISS, SKELETON, NONE }

    fun onReady(s: State) = if (s == State.GONE) Action.NONE else Action.DISMISS
    fun onVisible(s: State) = if (s == State.SKELETON) Action.DISMISS else Action.NONE
    fun onCap(s: State, ready: Boolean, visible: Boolean) = when {
        s != State.REVEAL -> Action.NONE
        ready || visible -> Action.DISMISS
        else -> Action.SKELETON
    }
}
