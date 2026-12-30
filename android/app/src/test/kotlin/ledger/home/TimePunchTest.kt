package ledger.home

import android.app.Activity
import android.app.Application
import android.app.Service
import android.os.Looper
import android.webkit.WebView
import java.time.Duration
import org.robolectric.shadows.ShadowToast
import android.content.ComponentName
import android.content.Intent
import android.os.Bundle
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class TimePunchTest {
    private val app = RuntimeEnvironment.getApplication()
    private val punch = Class.forName(app.packageName + ".TimePunch").asSubclass(Activity::class.java)
    private val service = ComponentName(app, app.packageName + ".PunchService")
    private val clockIn = app.packageName + ".CLOCK_IN"
    private val clockOut = app.packageName + ".CLOCK_OUT"

    @Before fun configureLedger() {
        app.getSharedPreferences("Ledger", 0).edit().putString("owner", "example").commit()
    }

    @Test fun shortcutIsInvisibleAndBothComponentsArePrivate() {
        val info = app.packageManager.getActivityInfo(ComponentName(app, punch), 0)
        assertEquals(android.R.style.Theme_NoDisplay, info.theme)
        assertFalse(info.exported)
        assertFalse(app.packageManager.getServiceInfo(service, 0).exported)
    }

    private fun launch(intent: Intent, saved: Bundle? = null): Intent? {
        val activity = Robolectric.buildActivity(punch, intent).create(saved).get()
        assertTrue(activity.isFinishing)
        assertNull(shadowOf(app).nextStartedActivity)
        val request = shadowOf(app).nextStartedService
        assertNull(shadowOf(app).nextStartedService)
        return request
    }

    @Test fun eachShortcutSendsOnePunchUsingCurrentTimeAndOwner() {
        val spoofed = Intent(clockOut).putExtra("field", "start")
            .putExtra("at", -1L).putExtra("owner", "other")
        for ((shortcut, field) in listOf(Intent(clockIn) to "start", spoofed to "end")) {
            val before = System.currentTimeMillis()
            val request = requireNotNull(launch(shortcut)) { shortcut }
            assertEquals(service, request.component)
            assertEquals(field, request.getStringExtra("field"))
            assertEquals("example", request.getStringExtra("owner"))
            assertTrue(request.getLongExtra("at", -1L) in before..System.currentTimeMillis())
        }
    }

    @Test fun unknownAndReplayedShortcutsDoNothing() {
        assertNull(launch(Intent()))
        assertNull(launch(Intent(app.packageName + ".UNKNOWN")))
        assertNull(launch(Intent("other.CLOCK_IN").putExtra("field", "start")))
        assertNull(launch(Intent(clockIn), Bundle()))
        assertNull(launch(Intent(clockOut).addFlags(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)))
    }

    @Test fun shortcutCannotSupplyAMissingOwner() {
        app.getSharedPreferences("Ledger", 0).edit().putString("owner", "").commit()
        assertNull(launch(Intent(clockOut).putExtra("owner", "other")))
    }

    private fun Service.page() = javaClass.getDeclaredField("page").let {
        it.isAccessible = true
        it.get(this) as WebView
    }

    private fun worker() = Robolectric.buildService(
        Class.forName(service.className).asSubclass(Service::class.java)
    ).create()

    @Test fun queuedTapsWaitForCompletionAndIgnoreStaleCallbacks() {
        val controller = worker()
        val worker = controller.get()
        val main = shadowOf(Looper.getMainLooper())
        app.getSharedPreferences("Ledger", 0).edit().putString("space:example", "fixture").commit()
        val entry = "https://time.fixture.appassets.androidplatform.net/time/index.html"
        try {
            val arrival = requireNotNull(launch(Intent(clockIn)))
            worker.onStartCommand(arrival, 0, 1)
            val first = worker.page()
            assertFalse(first.isAttachedToWindow)
            assertEquals(entry, first.url)
            val departure = requireNotNull(launch(Intent(clockOut)))
            worker.onStartCommand(departure, 0, 2)
            assertSame(first, worker.page())
            first.webViewClient.onPageFinished(first, entry)
            val js = shadowOf(first)
            assertTrue(js.lastEvaluatedJavascript.contains("'start'," + arrival.getLongExtra("at", 0)))
            js.lastEvaluatedJavascriptCallback.onReceiveValue("true")
            first.webViewClient.onPageFinished(first, entry)
            assertEquals("window.ledgerPunchResult", js.lastEvaluatedJavascript)
            js.lastEvaluatedJavascriptCallback.onReceiveValue("null")
            main.idleFor(Duration.ofMillis(300))
            assertFalse(js.wasDestroyCalled())
            val callback = js.lastEvaluatedJavascriptCallback
            callback.onReceiveValue("\"synced\"")
            assertTrue(js.wasDestroyCalled())
            val second = worker.page()
            callback.onReceiveValue("\"failed\"")
            assertSame(second, worker.page())
            second.webViewClient.onPageFinished(second, entry)
            val next = shadowOf(second)
            assertTrue(next.lastEvaluatedJavascript.contains("'end'," + departure.getLongExtra("at", 0)))
            next.lastEvaluatedJavascriptCallback.onReceiveValue("true")
            next.lastEvaluatedJavascriptCallback.onReceiveValue("\"local\"")
            assertTrue(next.wasDestroyCalled())
            assertEquals(2, shadowOf(worker).stopSelfId)
            assertEquals(0, ShadowToast.shownToastCount())
            assertNull(shadowOf(app).nextStartedActivity)
        } finally {
            controller.destroy()
        }
    }

    @Test fun stalledClockClosesAndWarnsWithoutOpeningLedger() {
        val controller = worker()
        val worker = controller.get()
        try {
            worker.onStartCommand(launch(Intent(clockIn)), 0, 1)
            val view = worker.page()
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(76))
            assertTrue(shadowOf(view).wasDestroyCalled())
            assertEquals(1, shadowOf(worker).stopSelfId)
            assertEquals(1, ShadowToast.shownToastCount())
            assertNull(shadowOf(app).nextStartedActivity)
        } finally {
            controller.destroy()
        }
    }
}
