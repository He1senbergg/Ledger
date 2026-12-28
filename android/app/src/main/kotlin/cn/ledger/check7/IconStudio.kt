package cn.ledger.check7

import android.app.Activity
import android.content.*
import android.graphics.*
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.text.*
import android.view.*
import android.widget.*

class IconStudio : Activity() {
    private lateinit var theme: AppTheme
    private lateinit var body: LinearLayout
    private var busy: Boolean = false
    private lateinit var current: String

    private fun dp(n: Int): Int {
        return Math.round(n * getResources().getDisplayMetrics().density)
    }

    private fun row(vertical: Boolean): LinearLayout {
        val l = LinearLayout(this)
        l.setOrientation((if (vertical) LinearLayout.VERTICAL else LinearLayout.HORIZONTAL))
        l.setGravity(Gravity.CENTER_VERTICAL)
        return l
    }

    private fun label(s: String, sp: Int, color: Int, bold: Boolean): TextView {
        val t = TextView(this)
        t.setText(s)
        t.setTextColor(color)
        t.setTextSize((sp).toFloat())
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD)
        t.setPadding(dp(6), dp(6), dp(6), dp(6))
        return t
    }

    private fun background(v: View, color: Int) {
        val bg = GradientDrawable()
        bg.setColor(color)
        bg.setCornerRadius((dp(18)).toFloat())
        v.setBackground(bg)
    }

    private fun button(s: String, action: Runnable): TextView {
        val t: TextView = label(s, 15, theme.pick(0xff0a6052.toInt(), theme.green), true)
        t.setMinHeight(dp(48))
        t.setGravity(Gravity.CENTER)
        t.setFocusable(true)
        t.setOnClickListener({ v ->
            if (!busy) action.run()
        })
        return t
    }

    private fun expand(line: LinearLayout, view: View) {
        line.addView(view, LinearLayout.LayoutParams(0, -2, 1f))
    }

    private fun toast(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        theme = AppTheme.of(this)
        theme.apply(this)
        val root: LinearLayout = row(true)
        root.setBackgroundColor(theme.pick(0xfff3f7f5.toInt(), theme.surface))
        root.setOnApplyWindowInsetsListener(callback@ { v, i ->
            v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom())
            return@callback i
        })
        val top = FrameLayout(this)
        val title: TextView = label("应用图标", 19, theme.pick(0xff153e35.toInt(), theme.ink), true)
        title.setGravity(Gravity.CENTER)
        top.addView(title, -1, dp(54))
        top.addView(button("‹ 返回", ::finish), FrameLayout.LayoutParams(dp(72), -1, Gravity.START))
        root.addView(top)
        val scroll = ScrollView(this)
        root.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))
        body = row(true)
        body.setPadding(dp(14), 0, dp(14), dp(18))
        scroll.addView(body)
        setContentView(root)
    }

    override fun onResume() {
        super.onResume()
        render()
    }

    override fun onWindowFocusChanged(focused: Boolean) {
        super.onWindowFocusChanged(focused)
        if (focused && ::body.isInitialized && (!::current.isInitialized || LocalIcons.current(this) != current)) render()
    }

    private fun image(key: String, size: Int): ImageView {
        val art = ImageView(this)
        art.setLayoutParams(LinearLayout.LayoutParams(dp(size), dp(size)))
        LocalIcons.preview(art, key)
        return art
    }

    private fun render() {
        current = LocalIcons.current(this)
        body.removeAllViews()
        val card: LinearLayout = row(false)
        background(card, 0xff153e35.toInt())
        card.setPadding(dp(16), dp(16), dp(16), dp(16))
        card.addView(image(current, 66))
        val info: LinearLayout = row(true)
        val name: TextView = label(LocalIcons.label(this, current), 18, Color.WHITE, true)
        name.setSingleLine()
        name.setEllipsize(TextUtils.TruncateAt.END)
        info.addView(name)
        info.addView(label((if (current.isEmpty()) "安装包默认" else "当前桌面快捷方式"), 13, 0xffe1f3eb.toInt(), false))
        expand(card, info)
        if (!current.isEmpty()) {
            val reset: TextView = button("恢复默认", { use("") })
            background(reset, theme.pick(0xffe1f3eb.toInt(), theme.pale))
            card.addView(reset)
        }
        body.addView(card)
        val add: TextView = button((if (busy) "正在处理图片…" else "＋ 从手机选择"), { IconPicker.choose(this) })
        background(add, theme.pick(0xffe1f3eb.toInt(), theme.pale))
        val lp = LinearLayout.LayoutParams(-1, -2)
        lp.topMargin = dp(12)
        body.addView(add, lp)
        body.addView(label("图片仅保存在本机。首次使用会请求添加桌面快捷方式，之后可在原位置切换。长按打卡请用原生 Ledger 图标。", 14, theme.pick(0xff526860.toInt(), theme.muted), false))
        val keys: List<String> = LocalIcons.keys(this)
        if (keys.isEmpty()) return
        body.addView(label("本机图标", 15, theme.pick(0xff153e35.toInt(), theme.ink), true))
        val grid: LinearLayout = row(true)
        background(grid, theme.card)
        body.addView(grid)
        lateinit var line: LinearLayout
        for (i in 0 until keys.size) {
            if (i % 3 == 0) {
                line = row(false)
                line.setWeightSum(3f)
                grid.addView(line)
            }
            val key: String = keys.get(i)
            val tile: LinearLayout = row(true)
            tile.setGravity(Gravity.CENTER_HORIZONTAL)
            tile.setPadding(0, dp(12), 0, dp(6))
            tile.addView(image(key, 56))
            val caption: TextView = label(LocalIcons.label(this, key), 13, theme.pick(0xff153e35.toInt(), theme.ink), true)
            caption.setGravity(Gravity.CENTER)
            caption.setSingleLine()
            caption.setEllipsize(TextUtils.TruncateAt.END)
            tile.addView(caption, -1, -2)
            tile.setFocusable(true)
            tile.setOnClickListener({ v ->
                if (!busy) menu(key)
            })
            expand(line, tile)
        }
    }

    private fun menu(key: String) {
        val d = LedgerDialog(this, LocalIcons.label(this, key), image(key, 46))
        d.option("用作桌面快捷方式", false, { use(key) })
        d.option("修改桌面名称", false, { rename(key) })
        d.option("删除本机图标", true, { remove(key) })
        d.acknowledge("取消", {

        })
        d.show()
    }

    private fun use(key: String) {
        try {
            val updated: Boolean = LocalIcons.use(this, key, LocalIcons.label(this, key))
            render()
            toast((if (updated) "桌面快捷方式已更新" else "请在桌面确认添加，如未提示请检查快捷方式权限"))
        } catch (e: RuntimeException) {
            toast("桌面未允许添加或更新，请检查快捷方式权限后重试")
        }
    }

    private fun rename(key: String) {
        val d = LedgerDialog(this, "修改桌面名称", image(key, 46))
        val field: EditText = d.field("快捷方式名称", "Ledger", (InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS))
        field.setFilters(arrayOf(InputFilter.LengthFilter(32)))
        field.setText(LocalIcons.label(this, key))
        d.confirm("保存", callback@ {
            val name: String = field.getText().toString().trim { it <= ' ' }
            if (name.isEmpty() || name.matches(Regex("(?s).*[\\p{Cntrl}\\u2028-\\u202e\\u2066-\\u2069].*"))) {
                field.setError("请填写单行名称")
                return@callback
            }
            LocalIcons.prefs(this).edit().putString(key, name).apply()
            d.dismiss()
            if (key.equals(LocalIcons.current(this))) use(key) else render()
        })
        d.show()
    }

    private fun remove(key: String) {
        val d = LedgerDialog(this, "删除本机图标？", image(key, 46))
        d.explain("原始图片不受影响。若正在使用，桌面快捷方式会恢复默认图标和名称。")
        d.decision("取消", "删除", true, {
            try {
                LocalIcons.remove(this, key)
                render()
            } catch (e: Exception) {
                toast("未能删除，请稍后重试")
            }
        })
        d.show()
    }

    protected override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        super.onActivityResult(request, result, data)
        if (request != IconPicker.PICK || result != RESULT_OK) return
        val uri = data?.data ?: return
        if (!"content".equals(uri.getScheme())) {
            toast("请选择本机图片")
            return
        }
        work({
            val bitmap = IconPhoto(getContentResolver(), uri)
            Runnable { crop(bitmap) }
        })
    }

    private fun crop(bitmap: IconPhoto) {
        val view = IconCrop(this, bitmap)
        val dialog = LedgerDialog(this, "拖动定位 · 双指缩放", null)
        if (Math.min(bitmap.width, bitmap.height) < IconPhoto.OUTPUT) dialog.explain("所选图片仅 " + bitmap.width + " × " + bitmap.height + " 像素。建议从相册选择更清晰的原图。")
        dialog.content(view)
        dialog.confirm("保存到本机", {
            val area: Rect = view.area()
            dialog.dismiss()
            work({
                val key: String = LocalIcons.save(this, bitmap.result(area))
                Runnable { menu(key) }
            })
        })
        dialog.show()
    }

    private fun interface Job {
        fun run(): Runnable
    }

    private fun work(job: Job) {
        busy = true
        render()
        Thread({
            var next: Runnable
            try {
                next = job.run()
            } catch (e: Exception) {
                next = Runnable { toast("图片读取或保存失败，请换一张图片重试") }
            }
            val done: Runnable = next
            runOnUiThread({
                if (isDestroyed() || isFinishing()) return@runOnUiThread
                busy = false
                render()
                done.run()
            })
        }).start()
    }
}
