package cn.ledger.check7

import android.content.Context
import android.text.InputType
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.CheckBox
import android.widget.EditText
import cn.ledger.check7.TokenStore.Companion.AUTO
import cn.ledger.check7.TokenStore.Companion.OWN
import cn.ledger.check7.TokenStore.Companion.SHARED
import cn.ledger.check7.TokenStore.Companion.WEB

class TokenSettings {
    private val context: Context
    private val owner: String
    private val keys: Array<String>
    private val names: Array<String>
    private val store: TokenStore
    private val changeOwner: Runnable

    constructor(context: Context, owner: String, keys: Array<String>, names: Array<String>, changeOwner: Runnable) {
        this.context = context
        this.owner = owner
        this.keys = keys
        this.names = names
        this.changeOwner = changeOwner
        store = TokenStore(context, owner)
    }

    fun show() {
        val d = LedgerDialog(context, "GitHub · " + owner, null)
        d.explain("共享 Token 用于刷新网页和连接六个账本。默认优先沿用各账本已保存的 Token，未配置时才使用共享。")
        d.choice((if (store.has(SHARED)) "共享 Token · 已设置" else "设置共享 Token"), true, { edit(SHARED, "共享") })
        d.choice("分账本设置", false, ::books)
        d.choice("切换仓库所有者", false, changeOwner)
        d.cancelButton()
        d.show()
    }

    private fun books() {
        val d = LedgerDialog(context, "分账本设置", null)
        d.explain("自动优先沿用网页配置。选择「仅网页」可关闭该账本的 App 授权。学习只读模式始终单独连接。")
        for (i in 0 until keys.size) {
            val site: String = keys[i]
            val name: String = names[i]
            val mode: String = store.mode(site)
            val label: String = (if (AUTO.equals(mode)) "自动" else (if (WEB.equals(mode)) "仅网页" else (if (OWN.equals(mode)) "独立" else "共享")))
            d.choice(name + " · " + label, false, { book(site, name) })
        }
        d.acknowledge("返回", ::show)
        d.show()
    }

    private fun book(site: String, name: String) {
        val d = LedgerDialog(context, name, null)
        if (site == "atlas") d.explain("足迹使用 AnnualReview-Data 私仓。读写足迹需内容读写权限。选「仅网页」可仅用本机存储。修改后请重新进入足迹。")
        d.explain("切换不删除已保存的 Token。网页内断开后，可在这里重新选择连接方式。")
        d.choice("自动 · 网页优先", AUTO.equals(store.mode(site)), { select(site, AUTO) })
        if (store.has(SHARED)) d.choice("使用共享 Token", SHARED.equals(store.mode(site)), { select(site, SHARED) })
        if (store.has(site)) d.choice("使用已存独立 Token", OWN.equals(store.mode(site)), { select(site, OWN) })
        d.choice((if (store.has(site)) "管理独立 Token" else "设置独立 Token"), false, { edit(site, name) })
        d.choice("仅网页 · 不使用 App Token", WEB.equals(store.mode(site)), { select(site, WEB) })
        d.acknowledge("返回", ::books)
        d.show()
    }

    private fun select(site: String, mode: String) {
        store.select(site, mode)
        books()
    }

    private fun edit(slot: String, label: String) {
        val shared: Boolean = slot.equals(SHARED)
        val d = LedgerDialog(context, label + " Token", null)
        d.explain("仅在本机加密保存，不回显。请按需授权可信仓库，账本可能自动同步。" + ((if (shared) "共享 Token 也用于检查网页版本。" else "保存后仅此账本使用。")))
        val token: EditText = d.field("GitHub Token", (if (store.has(slot)) "输入新 Token 以替换" else "粘贴 Token"), ((InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD) or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS))
        token.setSaveEnabled(false)
        token.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS)
        token.setImeOptions((token.getImeOptions() or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING))
        d.setOnDismissListener({ ignored -> token.getText().clear() })
        val all = CheckBox(d.getContext())
        if (shared) {
            val theme: AppTheme = AppTheme.of(context)
            all.setText("一键应用到全部账本")
            all.setTextSize(16f)
            all.setTextColor(theme.ink)
            all.setButtonTintList(android.content.res.ColorStateList.valueOf(theme.green))
            all.setMinHeight(Math.round(48 * context.getResources().getDisplayMetrics().density))
            all.setFilterTouchesWhenObscured(true)
            d.content(all)
            d.explain(((if (store.has(slot)) "留空并勾选可沿用已存共享 Token。" else "")) + "勾选并保存后，六个账本都改用共享 Token。保留独立配置和网页原有令牌。")
        }
        if (store.has(slot)) {
            d.danger("移除本机的" + label + " Token", {
                val confirm = LedgerDialog(context, "移除" + label + " Token？", null)
                confirm.explain("保留网页原有 Token 和账本数据。" + ((if (shared) "使用共享的账本将失去 App 授权，网页刷新将使用匿名请求。" else "此账本改为仅网页。")))
                confirm.decision("取消", "移除", true, {
                    store.remove(slot)
                    show()
                })
                confirm.show()
            })
        }
        d.confirm("保存", callback@ {
            val value: String = token.getText().toString().trim { it <= ' ' }
            val applyAll: Boolean = shared && all.isChecked()
            val reuse: Boolean = applyAll && token.length() == 0 && store.has(SHARED)
            if (!reuse && !value.matches(Regex("[!-~]{1,1024}"))) {
                token.setError("请填写有效 Token，不能含空白")
                return@callback
            }
            if (!store.save(slot, value, *(if (applyAll) keys else emptyArray()))) {
                token.setError((if (reuse) "无法使用已存共享 Token，请重新填写" else "本机加密保存失败，请重试"))
                return@callback
            }
            d.dismiss()
            if (shared && !applyAll) show() else books()
        })
        d.show()
    }
}
