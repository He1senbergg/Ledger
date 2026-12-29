package cn.ledger.check7

import android.app.Activity
import android.text.InputType
import android.view.View
import android.view.WindowManager
import android.webkit.*
import android.widget.EditText

/** Resolve exactly one JS result, including on back, outside tap and WebView teardown. */
class LedgerWebDialogs : WebChromeClient {
    private val host: Activity
    private val origin: String
    private val book: String
    private var dialog: LedgerDialog? = null
    private var pending: JsResult? = null
    private var closed: Boolean = false

    constructor(host: Activity, origin: String, book: String) {
        this.host = host
        this.origin = origin
        this.book = book
    }

    override fun onJsAlert(view: WebView, url: String?, message: String, result: JsResult): Boolean {
        return show(url, "提示", message, result, null, true, false)
    }

    override fun onJsConfirm(view: WebView, url: String?, message: String, result: JsResult): Boolean {
        val destructive: Boolean = message.contains("删除") || message.contains("清空") || message.contains("丢弃") || message.contains("覆盖")
        return show(url, "确认操作", message, result, null, false, destructive)
    }

    override fun onJsPrompt(view: WebView, url: String?, message: String, initial: String?, result: JsPromptResult): Boolean {
        return show(url, "输入", message, result, (if (initial == null) "" else initial), false, false)
    }

    override fun onJsBeforeUnload(view: WebView, url: String?, message: String, result: JsResult): Boolean {
        return show(url, "离开页面？", message, result, null, false, true)
    }

    private fun show(url: String?, title: String, message: String, result: JsResult, initial: String?, alert: Boolean, danger: Boolean): Boolean {
        if (closed || pending != null || host.isFinishing() || host.isDestroyed() || url == null || !(url.equals(origin) || url.startsWith(origin + "/"))) {
            result.cancel()
            return true
        }
        val d = LedgerDialog(host, book + " · " + title, null)
        pending = result
        dialog = d
        d.explain(message)
        val input: EditText? = (if (initial == null) null else d.field("内容", "", InputType.TYPE_CLASS_TEXT))
        if (input != null) {
            input.setSaveEnabled(false)
            input.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO)
            input.setText(initial)
            input.selectAll()
        }
        val accept = Runnable { resolve(d, true, input) }
        if (alert) d.acknowledge("知道了", accept) else d.decision("取消", "确定", danger, accept)
        d.setOnDismissListener({ ignored -> resolve(d, false, null) })
        try {
            d.show()
        } catch (e: WindowManager.BadTokenException) {
            resolve(d, false, null)
        }
        return true
    }

    private fun resolve(d: LedgerDialog, accepted: Boolean, input: EditText?) {
        if (d !== dialog) return
        val result = pending ?: return
        pending = null
        dialog = null
        if (!accepted || closed || host.isFinishing() || host.isDestroyed()) result.cancel() else if (input != null) (result as JsPromptResult).confirm(input.getText().toString()) else result.confirm()
    }

    fun close() {
        closed = true
        val d = dialog ?: return
        resolve(d, false, null)
        d.dismiss()
    }
}
