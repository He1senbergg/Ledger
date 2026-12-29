package cn.ledger.check7

import android.app.Activity
import android.content.Context
import android.content.SharedPreferences
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.view.Surface

/** App-local orientation; never writes Android's global rotation setting. */
object AppRotation {
    private const val PREFS: String = "ledger_display"
    private const val KEY: String = "screen_rotation"

    private fun prefs(context: Context): SharedPreferences {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    }

    private fun mode(context: Context): Int {
        val value: Int = prefs(context).getInt(KEY, ActivityInfo.SCREEN_ORIENTATION_PORTRAIT)
        when (value) {
            ActivityInfo.SCREEN_ORIENTATION_SENSOR, ActivityInfo.SCREEN_ORIENTATION_PORTRAIT, ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE, ActivityInfo.SCREEN_ORIENTATION_REVERSE_PORTRAIT, ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE -> {
                return value
            }
            else -> {
                return ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            }
        }
    }

    fun locked(context: Context): Boolean {
        return mode(context) != ActivityInfo.SCREEN_ORIENTATION_SENSOR
    }

    // Only the activity that hosts the ledger WebViews opts in. TimePunch also extends Ledger.
    fun restore(activity: Ledger) {
        if (activity is TimePunch) return
        val desired: Int = mode(activity)
        if (activity.getRequestedOrientation() != desired) activity.setRequestedOrientation(desired)
    }

    fun fixedDirection(orientation: Int, rotation: Int): Int {
        if (orientation == Configuration.ORIENTATION_LANDSCAPE) {
            if (rotation == Surface.ROTATION_270 || rotation == Surface.ROTATION_180) return ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE
            return ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
        }
        // A naturally landscape display normally reaches portrait at ROTATION_270.
        if (rotation == Surface.ROTATION_180 || rotation == Surface.ROTATION_90) return ActivityInfo.SCREEN_ORIENTATION_REVERSE_PORTRAIT
        return ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
    }

    @Suppress("DEPRECATION")
    fun toggle(activity: Activity) {
        var next: Int
        if (locked(activity)) {
            next = ActivityInfo.SCREEN_ORIENTATION_SENSOR
        } else {
            next = fixedDirection(activity.getResources().getConfiguration().orientation, activity.getWindowManager().getDefaultDisplay().getRotation())
        }
        prefs(activity).edit().putInt(KEY, next).apply()
        activity.setRequestedOrientation(next)
    }
}
