package ledger.home

import android.app.Activity
import android.app.Application
import android.graphics.Insets
import android.os.Build
import android.view.WindowInsets
import android.net.Uri
import android.webkit.WebMessage
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.content.pm.ActivityInfo
import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.Duration

/** Exercise real View dispatch, including the Android double-tap timeout. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, qualifiers = "w360dp-h800dp")
class HomeControlsTest {
    private val main = shadowOf(Looper.getMainLooper())
    private val timeout = ViewConfiguration.getDoubleTapTimeout().toLong() + 80L

    private fun home(owner: String = "example"): Activity {
        val app = RuntimeEnvironment.getApplication()
        app.getSharedPreferences("environment", 0).edit().putBoolean("complete", true).commit()
        val ledger = Class.forName(app.packageName + ".Ledger").asSubclass(Activity::class.java)
        val controller = Robolectric.buildActivity(ledger)
        val activity = controller.get()
        activity.getPreferences(0).edit().putString("owner", owner).commit()
        controller.setup().windowFocusChanged(true)
        main.idle()
        return activity
    }

    private fun find(view: View, name: String): View? {
        if (view.javaClass.simpleName == name) return view
        if (view is ViewGroup) {
            for (i in 0 until view.childCount) find(view.getChildAt(i), name)?.let { return it }
        }
        return null
    }

    private fun Activity.button(name: String = "ThemeButton") =
        requireNotNull(find(window.decorView, name)) { name }

    private fun waitMs(ms: Long) = main.idleFor(Duration.ofMillis(ms))

    private fun tap(button: View, cancel: Boolean = false) {
        val down = SystemClock.uptimeMillis()
        fun send(action: Int) {
            val event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action,
                button.width / 2f, button.height / 2f, 0)
            try { assertTrue(button.dispatchTouchEvent(event)) } finally { event.recycle() }
        }
        send(MotionEvent.ACTION_DOWN)
        waitMs(48)
        send(if (cancel) MotionEvent.ACTION_CANCEL else MotionEvent.ACTION_UP)
    }

    @Test fun existingHomeRefreshesLockWhenFocusReturns() {
        val activity = home()
        val key = activity.button()
        assertTrue(key.contentDescription.contains("方向已锁定"))
        key.onWindowFocusChanged(false)
        activity.getSharedPreferences("ledger_display", 0).edit()
            .putInt("screen_rotation", ActivityInfo.SCREEN_ORIENTATION_SENSOR).commit()
        key.onWindowFocusChanged(true)
        assertTrue(key.contentDescription.contains("自动旋转"))
    }

    @Test fun doubleTapOnlyChangesRotationAndSingleTapKeepsLock() {
        val activity = home()
        val key = activity.button()
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT, activity.requestedOrientation)
        tap(key)
        waitMs(60)
        tap(key)
        waitMs(timeout)
        assertSame(key, activity.button())
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_SENSOR, activity.requestedOrientation)
        assertTrue(key.contentDescription.contains("自动旋转"))
        assertTrue(key.contentDescription.contains("随系统"))
        tap(key)
        waitMs(60)
        tap(key)
        waitMs(timeout)
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT, activity.requestedOrientation)
        assertTrue(key.contentDescription.contains("方向已锁定"))
        for (label in listOf("日间", "夜间", "随系统")) {
            tap(activity.button())
            waitMs(timeout)
            assertTrue(activity.button().contentDescription.toString().startsWith("外观：" + label))
            assertEquals(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT, activity.requestedOrientation)
        }
    }

    @Test fun cancelAndLeavingHomeDiscardTheGesture() {
        val activity = home()
        val key = activity.button()
        tap(key, cancel = true)
        waitMs(timeout)
        assertSame(key, activity.button())
        tap(key)
        (key.parent as ViewGroup).removeView(key)
        waitMs(timeout)
        assertFalse(activity.getSharedPreferences("appearance", 0).contains("mode"))
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT, activity.requestedOrientation)
    }

    @Test fun gapAndCancelledSecondTapDoNothing() {
        val activity = home()
        val key = activity.button()
        val globe = activity.button("AtlasButton")
        val row = key.parent as ViewGroup
        val start = SystemClock.uptimeMillis()
        for (action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP)) {
            val event = MotionEvent.obtain(start, SystemClock.uptimeMillis(), action,
                (key.left + globe.right) / 2f, row.height / 2f, 0)
            try { assertFalse(row.dispatchTouchEvent(event)) } finally { event.recycle() }
        }
        tap(key)
        waitMs(60)
        tap(key, cancel = true)
        waitMs(timeout)
        assertSame(key, activity.button())
        assertNull(shadowOf(activity).nextStartedActivity)
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT, activity.requestedOrientation)
        assertFalse(activity.getSharedPreferences("appearance", 0).contains("mode"))
    }

    @Test fun lockingRespectsBothLandscapeDirections() {
        val app = RuntimeEnvironment.getApplication()
        val rotation = Class.forName(app.packageName + ".AppRotation")
        val fixed = rotation.getMethod("fixedDirection", Int::class.javaPrimitiveType, Int::class.javaPrimitiveType)
        val instance = rotation.getField("INSTANCE").get(null)
        val landscape = android.content.res.Configuration.ORIENTATION_LANDSCAPE
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE,
            fixed.invoke(instance, landscape, android.view.Surface.ROTATION_90))
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE,
            fixed.invoke(instance, landscape, android.view.Surface.ROTATION_270))
    }

    @Test fun accessibleRotationIsIndependentOfAppearance() {
        val activity = home()
        val key = activity.button()
        val action = key.createAccessibilityNodeInfo().actionList.single { it.label == "允许自动旋转" }
        assertTrue(key.performAccessibilityAction(action.id, null))
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_SENSOR, activity.requestedOrientation)
        assertTrue(key.contentDescription.contains("随系统"))
        val reopened = home()
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_SENSOR, reopened.requestedOrientation)
        assertTrue(reopened.button().contentDescription.contains("自动旋转"))
    }

    @Test fun globeOpensOnlyTheOwnersAtlasAndDoesNotChangePreferences() {
        val activity = home()
        val globe = activity.button("AtlasButton")
        val key = activity.button()
        assertSame(globe.parent, key.parent)
        assertTrue(globe.width > 0 && globe.width == key.width && globe.right < key.left)
        assertEquals(Math.round(68 * activity.resources.displayMetrics.density), globe.width)
        val invalid = activity.noBackupFilesDir.resolve("web/example/atlas.zip")
        invalid.parentFile!!.mkdirs()
        invalid.writeBytes(byteArrayOf(1, 2, 3))
        installMap(activity)
        assertTrue(globe.performClick())
        verifyAtlas(activity)
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT, activity.requestedOrientation)
        assertFalse(activity.getSharedPreferences("appearance", 0).contains("mode"))
        activity.onBackPressed()
        main.idle()
        assertNotNull(activity.button("AtlasButton"))
    }

    private fun installMap(activity: Activity) {
        val dir = activity.noBackupFilesDir.resolve("atlas-map")
        assertFalse(dir.exists())
        val fixture = ProcessBuilder(System.getenv("LEDGER_PYTHON") ?: "python", "-B",
            "../working/tests/map_fixture.py", dir.absolutePath, "--cache").redirectErrorStream(true).start()
        fixture.outputStream.use { out -> activity.assets.open("mobile/map.txt").use { it.copyTo(out) } }
        assertEquals(fixture.inputStream.bufferedReader().readText(), 0, fixture.waitFor())
    }

    private fun verifyAtlas(activity: Activity) {
        val deadline = System.nanoTime() + 10_000_000_000L
        while (find(activity.window.decorView, "WebView") == null && System.nanoTime() < deadline) {
            main.idle()
            Thread.sleep(10)
        }
        assertNull(shadowOf(activity).nextStartedActivity)
        val web = activity.button("WebView") as WebView
        val url = Uri.parse(shadowOf(web).lastLoadedUrl)
        val space = activity.getPreferences(0).getString("space:" + activity.getPreferences(0).getString("owner", ""), null)
        val base = "https://atlas.$space.appassets.androidplatform.net"
        assertEquals("$base/atlas/index.html", url.toString())
        fun request(path: String) = object : WebResourceRequest {
            override fun getUrl() = Uri.parse(base + path)
            override fun isForMainFrame() = path == "/atlas/index.html"
            override fun isRedirect() = false
            override fun hasGesture() = true
            override fun getMethod() = "GET"
            override fun getRequestHeaders() = mutableMapOf<String, String>()
        }
        for (path in listOf("/atlas/index.html", "/atlas/boundary-worker.mjs?v=6",
                "/annual/globe.js", "/annual/terrain-hires/index.js", "/atlas/countries.bin")) {
            val result = web.webViewClient.shouldInterceptRequest(web, request(path))!!
            assertEquals(path, 200, result.statusCode)
            result.data.use { assertNotEquals(-1, it.read()) }
        }
        for (path in listOf("/finance/index.html", "/annual/index.html", "/atlas/../life/index.html", "/atlas/terrain/r999-1.js")) {
            assertEquals(403, web.webViewClient.shouldInterceptRequest(web, request(path))!!.statusCode)
        }
    }

    @Suppress("DEPRECATION")
    @Config(sdk = [29, 35])
    @Test fun onlyAtlasFullscreenHidesSystemBarsAndReleasesInsets() {
        val activity = home()
        installMap(activity)
        activity.button("AtlasButton").performClick()
        verifyAtlas(activity)
        main.idle()
        val web = activity.button("WebView") as WebView
        val frame = web.parent as View
        val root = frame.parent as View
        val window = activity.window
        val decor = window.decorView
        val cutout = window.attributes.layoutInDisplayCutoutMode
        val url = shadowOf(web).lastLoadedUrl
        fun connect(): android.webkit.WebMessagePort {
            val first = shadowOf(web).createdPorts.size
            web.webViewClient.onPageFinished(web, url)
            return shadowOf(web).createdPorts[first][1]
        }
        val port = connect()
        val insets = WindowInsets.Builder().setSystemWindowInsets(Insets.of(6, 25, 4, 48)).build()
        fun checkBars(hidden: Boolean) {
            root.dispatchApplyWindowInsets(insets)
            assertEquals(if (hidden) listOf(0, 0, 0, 0) else listOf(6, 25, 4, 48),
                listOf(root.paddingLeft, root.paddingTop, root.paddingRight, root.paddingBottom))
            if (Build.VERSION.SDK_INT >= 30) {
                val controller = requireNotNull(window.insetsController)
                // Inspect the platform request without relying on simulated bar animation.
                val requested = controller.javaClass.getMethod("getRequestedVisibleTypes").invoke(controller) as Int
                val bars = WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars()
                assertEquals(if (hidden) 0 else bars, requested and bars)
            } else {
                val flags = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                assertEquals(if (hidden) flags else 0, decor.systemUiVisibility and flags)
            }
        }
        port.postMessage(WebMessage("hide"))
        checkBars(false)
        port.postMessage(WebMessage("atlas-fullscreen"))
        checkBars(true)
        frame.dispatchWindowFocusChanged(false)
        frame.dispatchWindowFocusChanged(true)
        frame.dispatchConfigurationChanged(activity.resources.configuration)
        checkBars(true)
        port.postMessage(WebMessage("360,120,18"))
        checkBars(false)
        assertEquals(cutout, window.attributes.layoutInDisplayCutoutMode)
        port.postMessage(WebMessage("atlas-fullscreen"))
        web.webViewClient.onPageStarted(web, url, null)
        checkBars(false)
        connect().postMessage(WebMessage("atlas-fullscreen"))
        checkBars(true)
        activity.onBackPressed()
        checkBars(false)
        assertNotNull(activity.button("AtlasButton"))
    }

    @Test fun atlasReportsTheWindowGapAfterEachLayout() {
        val activity = home()
        installMap(activity)
        activity.button("AtlasButton").performClick()
        verifyAtlas(activity)
        main.idle()
        val web = activity.button("WebView") as WebView
        val window = activity.window.decorView
        val parentPosition = IntArray(2)
        val frame = web.parent as View
        (frame.parent as View).getLocationInWindow(parentPosition)
        val density = activity.resources.displayMetrics.density
        // Start with a distinct height even on devices with a 48 dp navigation bar.
        frame.layout(0, 0, window.width, window.height / 2)
        for (dp in listOf(48, 24, 0)) {
            val bottom = window.height - parentPosition[1] - Math.round(dp * density)
            frame.layout(0, 0, window.width, bottom)
            val script = requireNotNull(shadowOf(web).lastEvaluatedJavascript) { "No inset sent for $dp dp at height ${frame.height} of ${window.height}" }
            assertTrue(script.contains("--ledger-bottom-gap"))
            assertTrue(script.contains("'${dp.toFloat()}px'"))
        }
    }

    @Test fun missingOwnerOpensLocalAtlasWithoutAnExternalIntent() {
        val activity = home("")
        installMap(activity)
        activity.button("AtlasButton").performClick()
        verifyAtlas(activity)
    }
}
