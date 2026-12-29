package cn.ledger.check7

import android.net.Uri
import android.content.res.Configuration
import android.os.Build
import android.view.View
import android.view.Window
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager.LayoutParams as WindowParams
import android.webkit.WebMessage
import android.webkit.WebMessagePort
import android.webkit.WebView
import android.widget.FrameLayout

/** Align native buttons to reserved spaces in the page. The port accepts layout only. */
class PageHeader : FrameLayout {
    private val page: WebView
    private val refresh: View
    private val pinned: Boolean
    private var port: WebMessagePort? = null
    private var top: Int = 0
    private val fullscreen: AtlasFullscreen?
    val immersive get() = fullscreen?.active == true

    constructor(page: WebView, refresh: View, pinned: Boolean, atlasWindow: Window?) : super(page.getContext()) {
        fullscreen = atlasWindow?.let { AtlasFullscreen(it) }
        this.page = page
        this.refresh = refresh
        this.pinned = pinned
        addView(page, LayoutParams(-1, -1))
        refresh.setVisibility(INVISIBLE)
        addView(refresh, LayoutParams(dp(44), dp(44)))
        if (!pinned) page.setOnScrollChangeListener({ v, x, y, oldX, oldY -> refresh.setY((top - y).toFloat()) })
    }

    private fun dp(value: Int): Int {
        return Math.round(value * getResources().getDisplayMetrics().density)
    }

    override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
        super.onWindowFocusChanged(hasWindowFocus)
        if (hasWindowFocus) fullscreen?.hideIfActive()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        fullscreen?.hideIfActive()
    }

    fun reset() {
        fullscreen?.set(false)
        closePort()
    }

    private fun closePort() {
        port?.close()
        port = null
        visible(false)
    }

    fun connect(origin: String) {
        closePort()
        val pair: Array<WebMessagePort> = page.createWebMessageChannel()
        port = pair[0]
        pair[0].setWebMessageCallback(object : WebMessagePort.WebMessageCallback() {
            override fun onMessage(sender: WebMessagePort, message: WebMessage) {
                if (pair[0] === port) place(message.getData())
            }
        })
        page.postWebMessage(WebMessage("ledger-header", arrayOf(pair[1])), Uri.parse(origin))
    }

    private fun visible(show: Boolean) {
        refresh.setVisibility((if (show) VISIBLE else INVISIBLE))
    }

    private fun place(data: String?) {
        fullscreen?.set(data == "atlas-fullscreen")
        if (data == null || !data.matches(Regex("[0-9]{1,5},[0-9]{1,5},[0-9]{1,3}"))) {
            visible(false)
            return
        }
        val parts: Array<String> = data.split(Regex(",")).toTypedArray()
        val width: Int = Integer.parseInt(parts[0])
        val x: Int = Integer.parseInt(parts[1])
        val y: Int = Integer.parseInt(parts[2])
        // Ignore stale frames while the screen rotates. Keep controls in the header.
        if (width == 0 || Math.abs(dp(width) - getWidth()) > dp(2) || x + 44 > width + 1 || y > 120) {
            visible(false)
            return
        }
        val scale: Float = (getWidth()).toFloat() / width
        top = Math.round(y * scale)
        refresh.setX((Math.round(x * scale)).toFloat())
        refresh.setY(((if (pinned) top else top - page.getScrollY())).toFloat())
        visible(true)
    }
}

/** Only Atlas may put its activity window into immersive mode. */
@Suppress("DEPRECATION")
private class AtlasFullscreen(private val window: Window) {
    var active = false
        private set
    private var cutout = 0
    private var behavior = 0
    private var oldFlags = 0

    fun set(enabled: Boolean) {
        if (enabled == active) return
        active = enabled
        val attrs = window.attributes
        if (enabled) cutout = attrs.layoutInDisplayCutoutMode
        attrs.layoutInDisplayCutoutMode = when {
            !enabled -> cutout
            Build.VERSION.SDK_INT >= 30 -> WindowParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
            else -> WindowParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        window.attributes = attrs
        if (Build.VERSION.SDK_INT >= 30) {
            val controller = window.insetsController
            if (enabled) behavior = controller?.systemBarsBehavior ?: 0
            if (Build.VERSION.SDK_INT < 35) window.setDecorFitsSystemWindows(!enabled)
            if (!enabled) {
                controller?.systemBarsBehavior = behavior
                controller?.show(WindowInsets.Type.systemBars())
            }
        } else {
            val decor = window.decorView
            if (enabled) oldFlags = decor.systemUiVisibility and IMMERSIVE_FLAGS
            else decor.systemUiVisibility = (decor.systemUiVisibility and IMMERSIVE_FLAGS.inv()) or oldFlags
        }
        hideIfActive()
        window.decorView.requestApplyInsets()
    }

    fun hideIfActive() {
        if (!active) return
        if (Build.VERSION.SDK_INT >= 30) {
            window.insetsController?.run {
                systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                hide(WindowInsets.Type.systemBars())
            }
        } else {
            val decor = window.decorView
            decor.systemUiVisibility = decor.systemUiVisibility or IMMERSIVE_FLAGS
        }
    }

    companion object {
        private const val IMMERSIVE_FLAGS = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
            View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
            View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
    }
}
