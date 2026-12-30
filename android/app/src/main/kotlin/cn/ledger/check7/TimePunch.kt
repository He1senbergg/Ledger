package cn.ledger.check7

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.widget.Toast

internal fun Context.punchWarning(text: String = "未确认打卡结果，请在工时账本核对") {
    Toast.makeText(applicationContext, text, Toast.LENGTH_LONG).show()
}

/** Non-exported, windowless launcher target. Never forward shortcut extras. */
class TimePunch : Activity() {
    override fun onCreate(saved: Bundle?) {
        val at = System.currentTimeMillis()
        super.onCreate(saved)
        try {
            if (saved != null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
            val field = when (intent.action) {
                "cn.ledger.check7.CLOCK_IN" -> "start"
                "cn.ledger.check7.CLOCK_OUT" -> "end"
                else -> return
            }
            val owner = getSharedPreferences(Ledger::class.java.simpleName, 0).getString("owner", "").orEmpty()
            if (owner.isEmpty()) return punchWarning("未打卡，请先在 Ledger 设置 GitHub 仓库所有者")
            val work = Intent(this, PunchService::class.java)
                .putExtra("field", field).putExtra("at", at).putExtra("owner", owner)
            if (startService(work) == null) punchWarning()
        } catch (_: IllegalStateException) {
            punchWarning("系统未允许后台打卡，请在工时账本补记")
        } catch (_: SecurityException) {
            punchWarning("系统未允许后台打卡，请在工时账本补记")
        } finally {
            finish()
        }
    }
}
