package ledger.home

import android.app.Activity
import android.app.Application
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class RotationScopeTest {
    private val app = RuntimeEnvironment.getApplication()
    private val screens = app.packageManager
        .getPackageInfo(app.packageName, PackageManager.GET_ACTIVITIES).activities.orEmpty()
        .filter { it.targetActivity == null && it.theme != android.R.style.Theme_NoDisplay }

    private fun checkScreens(expected: Int) {
        assertTrue(screens.any { it.name.endsWith(".Ledger") })
        val actual = screens.associate { info ->
            val type = Class.forName(info.name).asSubclass(Activity::class.java)
            val controller = Robolectric.buildActivity(type).create()
            try {
                type.simpleName to controller.get().requestedOrientation
            } finally {
                controller.destroy()
            }
        }
        assertEquals(actual.mapValues { expected }, actual)
    }

    @Test fun defaultPortrait() = checkScreens(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT)

    @Test fun resumedScreenRereadsHomePreference() {
        val prefs = app.getSharedPreferences("ledger_display", 0)
        for (info in screens) {
            prefs.edit().putInt("screen_rotation", ActivityInfo.SCREEN_ORIENTATION_PORTRAIT).commit()
            val type = Class.forName(info.name).asSubclass(Activity::class.java)
            val controller = Robolectric.buildActivity(type).create().start().resume().pause()
            try {
                prefs.edit().putInt("screen_rotation", ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE).commit()
                controller.resume()
                assertEquals(info.name, ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE,
                    controller.get().requestedOrientation)
            } finally {
                controller.pause().stop().destroy()
            }
        }
    }

    @Test fun savedDirection() {
        for (direction in listOf(ActivityInfo.SCREEN_ORIENTATION_SENSOR, ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE,
            ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE, ActivityInfo.SCREEN_ORIENTATION_REVERSE_PORTRAIT)) {
            app.getSharedPreferences("ledger_display", 0).edit().putInt("screen_rotation", direction).commit()
            checkScreens(direction)
        }
    }
}
