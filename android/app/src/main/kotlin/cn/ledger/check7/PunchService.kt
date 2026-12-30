package cn.ledger.check7

import android.app.Service
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.webkit.*
import java.io.IOException
import java.util.ArrayDeque

/** Serialize shortcuts even if a second tap clears the launcher's shortcut task. */
class PunchService : Service() {
    private data class Punch(val owner: String, val field: String, val at: Long)

    private val pending = ArrayDeque<Punch>()
    private val main = Handler(Looper.getMainLooper())
    private val github = GitHubPort()
    private var page: WebView? = null
    private var lastStart = 0

    override fun onBind(intent: Intent) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        lastStart = startId
        val owner = intent?.getStringExtra("owner").orEmpty()
        val field = intent?.getStringExtra("field").orEmpty()
        val at = intent?.getLongExtra("at", 0) ?: 0
        if (owner.isNotEmpty() && (field == "start" || field == "end") && at > 0) {
            pending.addLast(Punch(owner, field, at))
        }
        next()
        return START_NOT_STICKY
    }

    private fun next() {
        if (page != null) return
        val punch = pending.pollFirst()
        if (punch == null) {
            stopSelf(lastStart)
            return
        }
        val prefs = getSharedPreferences(Ledger::class.java.simpleName, 0)
        if (punch.owner != prefs.getString("owner", "")) {
            punchWarning("账户已切换，未打卡")
            main.post { next() }
            return
        }
        try {
            val origin = LedgerPages.origin(this, punch.owner, "time")
            val view = WebView(applicationContext)
            page = view
            active = true
            view.configureLedger()
            view.webViewClient = ClockPage(origin, punch, timeCache(punch.owner))
            // Allow one pull and one push (30 s each), plus local page startup.
            main.postDelayed({ complete(view, null) }, 75000)
            view.loadUrl("$origin/time/index.html")
        } catch (_: RuntimeException) {
            closePage()
            punchWarning()
            main.post { next() }
        }
    }

    private fun timeCache(owner: String): WebAssets? {
        val stored = cache(owner, "time")
        if (!stored.baseFile.isFile) return null
        return try {
            readCache(stored, "time")
        } catch (_: IOException) {
            null
        } catch (_: RuntimeException) {
            null
        }
    }

    private inner class ClockPage(origin: String, val punch: Punch, site: WebAssets?) :
        LedgerPages(this@PunchService, origin, "time", punch.owner, site, punch = true) {
        private var dispatched = false

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

        override fun onPageFinished(view: WebView, url: String) {
            if (view !== page || dispatched || url != "$base/time/index.html" || view.url != url) return
            dispatched = true
            github.connect(view, base, user, key, access)
            view.evaluateJavascript("window.ledgerPunch?.('${punch.field}',${punch.at})===true") { accepted ->
                if (accepted == "true") poll(view) else complete(view, null)
            }
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) main.post { complete(view, null) }
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            main.post { complete(view, null) }
            return true
        }
    }

    private fun poll(view: WebView) {
        if (view !== page) return
        view.evaluateJavascript("window.ledgerPunchResult") { result ->
            if (view !== page) return@evaluateJavascript
            if (result == "null") main.postDelayed({ poll(view) }, 250)
            else complete(view, result)
        }
    }

    private fun complete(view: WebView, result: String?) {
        if (view !== page) return
        when (result) {
            "\"synced\"", "\"local\"" -> Unit
            "\"attention\"" -> punchWarning("打卡已存本机，请在工时账本检查同步")
            else -> punchWarning()
        }
        closePage()
        next()
    }

    private fun closePage() {
        main.removeCallbacksAndMessages(null)
        github.close()
        active = false
        val view = page ?: return
        page = null
        if (Ledger.startedLedgers == 0) view.pauseTimers()
        view.destroy()
    }

    override fun onDestroy() {
        closePage()
        super.onDestroy()
    }

    companion object {
        internal var active = false
            private set
    }
}
