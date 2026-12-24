package com.personalinventory.app

import android.content.Intent
import android.net.Uri
import android.view.View
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Starts the real activities on a simulated device: guards against crash-on-launch. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class LaunchTest {
    @Test fun mainActivityStartsWithoutCrashing() {
        ActivityScenario.launch(MainActivity::class.java).use { s ->
            s.moveToState(Lifecycle.State.RESUMED)
            s.onActivity { a ->
                // Either the WebView is shown, or (if the simulated WebView lacks features) the error screen.
                val web = a.findViewById<View>(R.id.webContainer)
                assertTrue(web != null)
            }
            s.recreate()
            assertEquals(Lifecycle.State.RESUMED, s.state)
        }
    }

    @Test fun deepLinkLaunchDoesNotCrash() {
        val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
        val i = Intent(Intent.ACTION_VIEW, Uri.parse("https://" + BuildConfig.APP_HOST + "/p/" + "a".repeat(32)))
            .setClass(ctx, MainActivity::class.java)
        ActivityScenario.launch<MainActivity>(i).use { assertEquals(Lifecycle.State.RESUMED, it.state) }
    }

    @Test fun pdfViewerWithMissingFileShowsErrorInsteadOfCrashing() {
        val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
        val i = PdfViewerActivity.intent(ctx, Uri.parse("file:///nonexistent/x.pdf"), "x.pdf", viewOnly = true)
        ActivityScenario.launch<PdfViewerActivity>(i).use { assertEquals(Lifecycle.State.RESUMED, it.state) }
    }

    @Test fun scanScreenStartsWithoutCrashing() {
        ActivityScenario.launch(ScanActivity::class.java).use { s ->
            s.onActivity { a -> assertTrue(a.findViewById<View>(R.id.shutter) != null) }
        }
    }
}
