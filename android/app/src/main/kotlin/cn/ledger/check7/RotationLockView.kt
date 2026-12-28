package cn.ledger.check7

import android.app.Activity
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button

/** A quiet circular control, drawn as vectors to match the home page. */
class RotationLockView : View {
    private val pen: Paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val shackle: Path = Path()
    private val activity: Activity
    private var locked: Boolean = false
    private val tint: Int

    constructor(context: Activity) : super(context) {
        activity = context
        tint = AppTheme.of(context).green
        setFocusable(true)
        setClickable(true)
        val mask = GradientDrawable()
        mask.setShape(GradientDrawable.OVAL)
        mask.setColor(0xffffffff.toInt())
        setBackground(RippleDrawable(ColorStateList.valueOf(0x20126457), null, mask))
        setOnClickListener({ v ->
            AppRotation.toggle(activity)
            updateState()
        })
        updateState()
    }

    private fun updateState() {
        locked = AppRotation.locked(activity)
        val label: String = (if (locked) "已锁定屏幕方向，点击允许自动旋转" else "允许自动旋转，点击锁定当前方向")
        setContentDescription(label)
        setTooltipText(label)
        invalidate()
    }

    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(info)
        info.setClassName(Button::class.java.getName())
        info.setCheckable(true)
        info.setChecked(locked)
    }

    protected override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val size = minOf(width, height).toFloat()
        if (size <= 0) return
        canvas.save()
        canvas.translate(getWidth() / 2f, getHeight() / 2f)
        canvas.scale(size / 96f, size / 96f)
        pen.setColor(tint)
        pen.setStyle(Paint.Style.STROKE)
        pen.setStrokeWidth(1.7f)
        canvas.drawCircle(0f, 0f, 47f, pen)
        pen.setStrokeWidth(3.0f)
        pen.setStrokeCap(Paint.Cap.ROUND)
        pen.setStrokeJoin(Paint.Join.ROUND)
        canvas.drawRoundRect((-15).toFloat(), (-1).toFloat(), 15f, 22f, 4f, 4f, pen)
        shackle.reset()
        shackle.moveTo((-10).toFloat(), (-1).toFloat())
        shackle.lineTo((-10).toFloat(), (-11).toFloat())
        shackle.cubicTo((-10).toFloat(), (-24).toFloat(), 10f, (-24).toFloat(), 10f, (-11).toFloat())
        shackle.lineTo(10f, ((if (locked) -1 else -11)).toFloat())
        canvas.drawPath(shackle, pen)
        pen.setStyle(Paint.Style.FILL)
        canvas.drawCircle(0f, 8f, 2.4f, pen)
        pen.setStyle(Paint.Style.STROKE)
        canvas.drawLine(0f, 9f, 0f, 14f, pen)
        canvas.restore()
    }
}
