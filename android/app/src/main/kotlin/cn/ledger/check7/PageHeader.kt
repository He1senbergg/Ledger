package cn.ledger.check7

import android.net.Uri
import android.view.View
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

    constructor(page: WebView, refresh: View, pinned: Boolean) : super(page.getContext()) {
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

    fun reset() {
        port?.close()
        port = null
        visible(false)
    }

    fun connect(origin: String) {
        reset()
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
