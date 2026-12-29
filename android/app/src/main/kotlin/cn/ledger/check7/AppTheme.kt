package cn.ledger.check7

import android.app.Activity
import android.content.Context
import android.content.res.Configuration
import android.view.View
import android.view.Window

/** One app-local choice. Keep the system uiMode intact, even when overriding it. */
class AppTheme {
    enum class Mode {
        SYSTEM("随系统"),
        DAY("日间"),
        NIGHT("夜间");

        val label: String

        constructor(label: String) {
            this.label = label
        }

        fun next(): Mode {
            if (this == SYSTEM) return DAY
            if (this == DAY) return NIGHT
            return SYSTEM
        }

        fun dark(systemNight: Boolean): Boolean {
            if (this == SYSTEM) return systemNight
            return this == NIGHT
        }
    }

    val mode: Mode
    val night: Boolean
    val surface: Int
    val card: Int
    val ink: Int
    val muted: Int
    val green: Int
    val pale: Int
    val line: Int
    val danger: Int

    constructor(mode: Mode, systemNight: Boolean) {
        this.mode = mode
        night = mode.dark(systemNight)
        surface = pick(0xfff6f7f5.toInt(), 0xff101816.toInt())
        card = pick(0xffffffff.toInt(), 0xff1b2825.toInt())
        ink = pick(0xff172c29.toInt(), 0xffe9f4f0.toInt())
        muted = pick(0xff536260.toInt(), 0xffb0c5bf.toInt())
        green = pick(0xff126457.toInt(), 0xff8adabd.toInt())
        pale = pick(0xffe6f4ee.toInt(), 0xff29433c.toInt())
        line = pick(0xffe1e7e4.toInt(), 0xff344741.toInt())
        danger = pick(0xffa43d33.toInt(), 0xffffa994.toInt())
    }

    fun pick(light: Int, dark: Int): Int {
        return (if (night) dark else light)
    }

    fun accent(index: Int): Int {
        return ((if (night) NIGHT_COLORS else DAY_COLORS))[index]
    }

    fun apply(activity: Activity) {
        // WebView derives prefers-color-scheme from the Activity's isLightTheme.
        activity.setTheme((if (night) R.style.AppNight else R.style.App))
        val window: Window = activity.getWindow()
        window.setStatusBarColor(surface)
        window.setNavigationBarColor(surface)
        val decor: View = window.getDecorView()
        val flags: Int = decor.getSystemUiVisibility()
        val light: Int = (View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR)
        decor.setSystemUiVisibility((if (night) (flags and (light).inv()) else (flags or light)))
    }

    companion object {
        private const val PREF: String = "appearance"

        fun mode(context: Context): Mode {
            val value: String = context.getSharedPreferences(PREF, 0).getString("mode", "").orEmpty()
            for (mode in Mode.values()) {
                if (mode.name.equals(value)) return mode
            }
            return Mode.SYSTEM
        }

        fun cycle(context: Context) {
            val next: Mode = mode(context).next()
            context.getSharedPreferences(PREF, 0).edit().putString("mode", next.name).apply()
        }

        fun of(context: Context): AppTheme {
            return resolve(context, context.getResources().getConfiguration())
        }

        fun resolve(context: Context, config: Configuration): AppTheme {
            val systemNight: Boolean = ((config.uiMode and Configuration.UI_MODE_NIGHT_MASK)) == Configuration.UI_MODE_NIGHT_YES
            return AppTheme(mode(context), systemNight)
        }

        fun dialog(context: Context): Int {
            return (if (of(context).night) android.R.style.Theme_Material_Dialog_NoActionBar else android.R.style.Theme_Material_Light_Dialog_NoActionBar)
        }

        private val DAY_COLORS: IntArray = intArrayOf(0xff963e32.toInt(), 0xff126457.toInt(), 0xff265b89.toInt(), 0xff855492.toInt(), 0xff695528.toInt(), 0xff92e4dc.toInt())
        private val NIGHT_COLORS: IntArray = intArrayOf(0xffffaa97.toInt(), 0xff8adabd.toInt(), 0xffa5cbfa.toInt(), 0xffdbb0ef.toInt(), 0xffe6ca88.toInt(), 0xff92e4dc.toInt())
    }
}
