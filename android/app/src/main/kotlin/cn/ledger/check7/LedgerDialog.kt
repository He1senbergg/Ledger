package cn.ledger.check7

import android.app.Dialog
import android.content.Context
import android.content.res.*
import android.graphics.*
import android.graphics.drawable.*
import android.view.*
import android.view.inputmethod.EditorInfo
import android.widget.*

/** Compact Ledger form. Content can scroll in landscape or above the keyboard. */
class LedgerDialog : Dialog {
    private val theme: AppTheme
    private val INK: Int
    private val GREEN: Int
    private val MUTED: Int
    private val body: LinearLayout
    private val scroll: ScrollView

    constructor(context: Context, title: String, preview: ImageView?) : super(context, AppTheme.dialog(context)) {
        theme = AppTheme.of(context)
        INK = theme.pick(0xff153e35.toInt(), theme.ink)
        GREEN = theme.green
        MUTED = theme.pick(0xff526860.toInt(), theme.muted)
        val ctx: Context = getContext()
        setTitle(title)
        body = LinearLayout(ctx)
        body.setOrientation(LinearLayout.VERTICAL)
        body.setPadding(dp(22), dp(22), dp(22), dp(20))
        val header = LinearLayout(ctx)
        header.setGravity(Gravity.CENTER_VERTICAL)
        if (preview != null) {
            preview.setBackground(round(theme.pick(0xfff1f5f3.toInt(), theme.pale), 12))
            preview.setClipToOutline(true)
            header.addView(preview, dp(46), dp(46))
        }
        val heading: TextView = text(title, 21, INK, true)
        heading.setPaddingRelative((if (preview == null) 0 else dp(12)), 0, 0, 0)
        heading.setAccessibilityHeading(true)
        header.addView(heading, LinearLayout.LayoutParams(0, -2, 1f))
        body.addView(header)
        scroll = object : ScrollView(ctx) {
            protected override fun onConfigurationChanged(config: Configuration) {
                super.onConfigurationChanged(config)
                post(this@LedgerDialog::resize)
            }
        }
        scroll.setVerticalScrollBarEnabled(false)
        scroll.addView(body)
        setContentView(scroll)
        setCanceledOnTouchOutside(true)
        val w = requireNotNull(window)
        w.setBackgroundDrawable(round(theme.card, 24))
        w.getDecorView().setForceDarkAllowed(false)
        w.setDimAmount(.34f)
        w.setElevation((dp(12)).toFloat())
        w.setSoftInputMode((WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE or WindowManager.LayoutParams.SOFT_INPUT_STATE_HIDDEN))
        resize()
    }

    private fun resize() {
        val width: Int = getContext().getResources().getDisplayMetrics().widthPixels
        window?.setLayout(Math.min(dp(420), width - dp(32)), WindowManager.LayoutParams.WRAP_CONTENT)
    }

    private fun dp(n: Int): Int {
        return Math.round(n * getContext().getResources().getDisplayMetrics().density)
    }

    private fun round(color: Int, radius: Int): GradientDrawable {
        val d = GradientDrawable()
        d.setColor(color)
        d.setCornerRadius((dp(radius)).toFloat())
        return d
    }

    private fun text(value: String, sp: Int, color: Int, bold: Boolean): TextView {
        val t = TextView(getContext())
        t.setText(value)
        t.setTextColor(color)
        t.setTextSize((sp).toFloat())
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD)
        t.setLineSpacing((dp(3)).toFloat(), 1f)
        return t
    }

    private fun add(v: View, top: Int) {
        val p = LinearLayout.LayoutParams(-1, -2)
        p.topMargin = dp(top)
        body.addView(v, p)
    }

    fun explain(value: String) {
        add(text(value, 14, MUTED, false), 10)
    }

    fun content(view: View) {
        add(view, 14)
    }

    fun option(title: String, danger: Boolean, action: Runnable) {
        add(button(title, (if (danger) theme.pick(0xfffcefeb.toInt(), 0xff4c2b2a.toInt()) else theme.pick(0xffedf4f0.toInt(), theme.pale)), (if (danger) theme.danger else INK), {
            dismiss()
            action.run()
        }), 10)
    }

    fun field(label: String, hint: String, inputType: Int): EditText {
        val caption: TextView = text(label, 14, INK, true)
        add(caption, 18)
        val edit = EditText(getContext())
        edit.setId(View.generateViewId())
        caption.setLabelFor(edit.getId())
        edit.setSingleLine()
        edit.setInputType(inputType)
        edit.setHint(hint)
        edit.setHintTextColor(theme.pick(0xff697e77.toInt(), theme.muted))
        edit.setTextColor(INK)
        edit.setTextSize(16f)
        edit.setMinHeight(dp(50))
        edit.setPadding(dp(14), dp(10), dp(14), dp(10))
        edit.setBackgroundTintList(null)
        val outline = StateListDrawable()
        for (focus in booleanArrayOf(true, false)) {
            val fill: GradientDrawable = round((if (focus) theme.card else theme.pick(0xfff5f8f6.toInt(), theme.surface)), 13)
            fill.setStroke(dp(1), (if (focus) GREEN else theme.pick(0xffdce6e1.toInt(), 0xff748f86.toInt())))
            outline.addState((if (focus) intArrayOf(android.R.attr.state_focused) else IntArray(0)), fill)
        }
        edit.setBackground(outline)
        edit.setImeOptions((EditorInfo.IME_ACTION_DONE or EditorInfo.IME_FLAG_NO_EXTRACT_UI))
        add(edit, 6)
        return edit
    }

    private fun button(title: String, bg: Int, color: Int, onClick: Runnable): Button {
        val b = Button(getContext())
        b.setText(title)
        b.setTextSize(15f)
        b.setTextColor((if (color == Color.WHITE) theme.pick(Color.WHITE, 0xff102b24.toInt()) else color))
        b.setTypeface(Typeface.DEFAULT_BOLD)
        b.setAllCaps(false)
        b.setStateListAnimator(null)
        b.setBackgroundTintList(null)
        b.setMinWidth(0)
        b.setMinimumWidth(0)
        b.setMinHeight(dp(48))
        b.setPadding(dp(8), dp(10), dp(8), dp(10))
        b.setBackground(RippleDrawable(ColorStateList.valueOf((if (bg == GREEN) 0x30ffffff else 0x15126457)), round(bg, 14), round(Color.WHITE, 14)))
        b.setFilterTouchesWhenObscured(true)
        b.setOnClickListener({ v ->
            if (isShowing()) onClick.run()
        })
        return b
    }

    fun confirm(title: String, submit: Runnable) {
        buttons("取消", ::cancel, title, false, submit)
    }

    fun decision(back: String, yes: String, danger: Boolean, action: Runnable) {
        buttons(back, ::cancel, yes, danger, {
            dismiss()
            action.run()
        })
    }

    fun acknowledge(label: String, action: Runnable) {
        add(button(label, GREEN, Color.WHITE, {
            dismiss()
            action.run()
        }), 20)
    }

    fun buttons(back: String, decline: Runnable, yes: String, danger: Boolean, accept: Runnable) {
        val row = LinearLayout(getContext())
        row.setBaselineAligned(false)
        row.addView(button(back, theme.pick(0xffedf4f0.toInt(), theme.pale), INK, decline), LinearLayout.LayoutParams(0, -1, 1f))
        val p = LinearLayout.LayoutParams(0, -1, 1.42f)
        p.setMarginStart(dp(10))
        row.addView(button(yes, (if (danger) theme.danger else GREEN), Color.WHITE, accept), p)
        add(row, 20)
    }

    fun choice(title: String, primary: Boolean, action: Runnable) {
        val item: Button = button(title, (if (primary) GREEN else theme.pick(0xffedf4f0.toInt(), theme.pale)), (if (primary) Color.WHITE else INK), {
            dismiss()
            action.run()
        })
        add(item, (if (primary) 18 else 10))
    }

    fun danger(title: String, action: Runnable) {
        add(button(title, Color.TRANSPARENT, theme.danger, {
            dismiss()
            action.run()
        }), 6)
    }

    fun cancelButton() {
        add(button("取消", Color.TRANSPARENT, MUTED, ::cancel), 0)
    }
}
