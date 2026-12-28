package cn.ledger.check7

import android.app.Activity
import android.content.res.ColorStateList
import android.graphics.*
import android.graphics.drawable.*
import android.view.*
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.*

/** Draw in the same 96-unit circle as RotationLockView. */
class ThemeButton : View {
    private val pen: Paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val gear: Path = Path()
    private val theme: AppTheme

    constructor(owner: Activity, theme: AppTheme, update: Runnable) : super(owner) {
        this.theme = theme
        setFocusable(true)
        var current: String = theme.mode.label
        if (theme.mode == AppTheme.Mode.SYSTEM) current += (if (theme.night) "（夜间）" else "（日间）")
        val label: String = "外观：" + current + "，点击切换到" + theme.mode.next().label
        setContentDescription(label)
        setTooltipText(label)
        val mask = GradientDrawable()
        mask.setShape(GradientDrawable.OVAL)
        mask.setColor(Color.WHITE)
        setBackground(RippleDrawable(ColorStateList.valueOf(theme.pick(0x20126457, 0x338adabd)), null, mask))
        setOnClickListener({ v ->
            AppTheme.cycle(owner)
            update.run()
        })
        pen.setStrokeCap(Paint.Cap.ROUND)
        pen.setStrokeJoin(Paint.Join.ROUND)
        // Eight teeth with rounded shoulders and an open hub.
        for (i in 0 until 8) {
            val angle: Double = i * Math.PI / 4
            val radii: IntArray = intArrayOf(18, 23, 23, 18)
            for (j in 0 until 4) {
                val a: Double = angle + Math.toRadians((j * 10 - 15).toDouble())
                val x: Float = (Math.cos(a)).toFloat() * radii[j]
                val y: Float = (Math.sin(a)).toFloat() * radii[j]
                if (i == 0 && j == 0) gear.moveTo(x, y) else gear.lineTo(x, y)
            }
        }
        gear.close()
        gear.addCircle(0f, 0f, 8f, Path.Direction.CW)
    }

    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(info)
        info.setClassName(Button::class.java.getName())
    }

    protected override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val size = minOf(width, height).toFloat()
        if (size <= 0) return
        canvas.save()
        canvas.translate(getWidth() / 2f, getHeight() / 2f)
        canvas.scale(size / 96f, size / 96f)
        pen.setColor(theme.green)
        pen.setStyle(Paint.Style.STROKE)
        pen.setStrokeWidth(1.7f)
        canvas.drawCircle(0f, 0f, 47f, pen)
        pen.setStrokeWidth(3.2f)
        if (theme.mode == AppTheme.Mode.SYSTEM) {
            canvas.drawPath(gear, pen)
        } else if (theme.mode == AppTheme.Mode.DAY) {
            pen.setColor(0xffbf7200.toInt())
            for (i in 0 until 8) {
                canvas.drawLine(0f, (-18).toFloat(), 0f, (-24).toFloat(), pen)
                canvas.rotate(45f)
            }
            pen.setStrokeWidth(2f)
            canvas.drawCircle(0f, 0f, 12f, pen)
            pen.setStyle(Paint.Style.FILL)
            pen.setColor(0xffffbf2f.toInt())
            canvas.drawCircle(0f, 0f, 11.5f, pen)
        } else {
            pen.setStyle(Paint.Style.FILL)
            pen.setColor(0xff404864.toInt())
            canvas.drawCircle(0f, 0f, 20f, pen)
            pen.setColor(0xff646e91.toInt())
            canvas.drawCircle((-7).toFloat(), (-6).toFloat(), 5f, pen)
            canvas.drawCircle(3f, 10f, 3.8f, pen)
            canvas.drawCircle(9f, (-3).toFloat(), 2.7f, pen)
            pen.setStyle(Paint.Style.STROKE)
            pen.setColor(0xffbdc8ef.toInt())
            pen.setStrokeWidth(2.6f)
            canvas.drawCircle(0f, 0f, 20f, pen)
        }
        canvas.restore()
    }

    companion object {
        fun controls(owner: Activity, theme: AppTheme, update: Runnable): View {
            val row = LinearLayout(owner)
            row.setGravity(Gravity.CENTER_VERTICAL)
            val density: Float = owner.getResources().getDisplayMetrics().density
            val size: Int = Math.round(68 * density)
            row.addView(ThemeButton(owner, theme, update), size, size)
            val lock = LinearLayout.LayoutParams(size, size)
            lock.setMarginStart(Math.round(8 * density))
            row.addView(RotationLockView(owner), lock)
            return row
        }
    }
}
