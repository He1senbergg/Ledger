package cn.ledger.check7

import android.content.SharedPreferences
import android.os.Bundle
import android.webkit.WebView
import android.widget.Toast

/** Non-exported shortcut target. No action, time or account is accepted from other apps. */
class TimePunch : Ledger() {
    private var at: Long = 0
    private var field: String? = null

    override fun getPreferences(mode: Int): SharedPreferences {
        // Use the same owner and per-owner WebView origin as Ledger.
        return getSharedPreferences(Ledger::class.java.simpleName, mode)
    }

    override fun onCreate(saved: Bundle?) {
        at = System.currentTimeMillis()
        val action: String? = getIntent().getAction()
        if (saved == null && ((getIntent().getFlags() and android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)) == 0) {
            if ("cn.ledger.check7.CLOCK_IN".equals(action)) field = "start"
            if ("cn.ledger.check7.CLOCK_OUT".equals(action)) field = "end"
        }
        super.onCreate(saved)
        if (!isFinishing() && field != null) Toast.makeText(this, (if ("start".equals(field)) "正在登记上班时间…" else "正在登记下班时间…"), Toast.LENGTH_SHORT).show()
    }

    fun dispatchOnce(page: WebView) {
        if (field == null || isFinishing()) return
        val js: String = "window.ledgerPunch?.('" + field + "'," + at + ")===true"
        field = null
        page.evaluateJavascript(js, { result ->
            if (!"true".equals(result) && !isFinishing()) Toast.makeText(this, "未能启动打卡，请在工时账本核对", Toast.LENGTH_LONG).show()
        })
    }
}
