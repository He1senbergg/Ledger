package cn.ledger.check7

import android.app.Activity
import android.content.res.ColorStateList
import android.graphics.*
import android.graphics.drawable.*
import android.view.*
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.*

/** Single tap for appearance, double tap for this app’s orientation. */
class ThemeButton : View {
    private val pen: Paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val gear: Path = Path()
    private val theme: AppTheme

    private val gestures: GestureDetector
    private var locked = false
    private val toggleLabel get() = if (locked) "允许自动旋转" else "锁定当前方向"

    constructor(owner: Activity, theme: AppTheme, update: Runnable) : super(owner) {
        this.theme = theme
        isFocusable = true
        val mask = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.WHITE)
        }
        background = RippleDrawable(ColorStateList.valueOf(theme.pick(0x20126457, 0x338adabd)), null, mask)
        setOnClickListener {
            AppTheme.cycle(owner)
            update.run()
        }
        // Wait for Android's single-tap confirmation. Changing theme earlier rebuilds
        // the home screen and would deliver the second tap to a different View.
        gestures = GestureDetector(owner, object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: MotionEvent) = true

            override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
                if (!isAttachedToWindow || !hasWindowFocus()) return false
                return performClick()
            }

            override fun onDoubleTapEvent(e: MotionEvent): Boolean {
                if (e.actionMasked == MotionEvent.ACTION_UP && isPressed) toggleRotation()
                return true
            }
        })
        syncLock()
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

    override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
        super.onWindowFocusChanged(hasWindowFocus)
        if (hasWindowFocus) syncLock()
    }

    private fun syncLock() {
        locked = AppRotation.locked(context)
        val state = if (locked) "方向已锁定" else "自动旋转"
        val dayNight = if (theme.night) "夜间" else "日间"
        val current = if (theme.mode == AppTheme.Mode.SYSTEM) "随系统（$dayNight）" else theme.mode.label
        contentDescription = "外观：$current，$state"
        tooltipText = "单击切换到${theme.mode.next().label}，双击$toggleLabel"
        invalidate()
    }

    private fun toggleRotation() {
        AppRotation.toggle(context as Activity)
        syncLock()
        performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
        sendAccessibilityEvent(android.view.accessibility.AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED)
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (!isEnabled) return false
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                drawableHotspotChanged(event.x, event.y)
                isPressed = true
            }
            MotionEvent.ACTION_MOVE -> if (event.x !in 0f..width.toFloat() || event.y !in 0f..height.toFloat()) isPressed = false
            MotionEvent.ACTION_POINTER_DOWN, MotionEvent.ACTION_CANCEL -> isPressed = false
        }
        gestures.onTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_UP) isPressed = false
        return true
    }

    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(info)
        info.className = Button::class.java.name
        info.addAction(AccessibilityNodeInfo.AccessibilityAction(AccessibilityNodeInfo.ACTION_CLICK, "切换外观"))
        info.addAction(AccessibilityNodeInfo.AccessibilityAction(R.id.toggle_rotation, toggleLabel))
    }

    override fun performAccessibilityAction(action: Int, arguments: android.os.Bundle?): Boolean {
        if (action != R.id.toggle_rotation || !isEnabled) return super.performAccessibilityAction(action, arguments)
        toggleRotation()
        return true
    }

    private fun drawRing(canvas: Canvas) {
        val chainColor = theme.pick(0xff4f877b.toInt(), 0xfff2e7e1.toInt())
        if (locked) {
            pen.color = chainColor
            pen.strokeWidth = 2.2f
            canvas.drawPath(backLinks, pen)
            pen.color = theme.surface
            pen.strokeWidth = 4.1f
            canvas.drawCircle(0f, 0f, 47f, pen)
        }
        pen.color = theme.green
        pen.strokeWidth = 1.7f
        canvas.drawCircle(0f, 0f, 47f, pen)
        if (locked) {
            pen.color = chainColor
            pen.strokeWidth = 2.3f
            canvas.drawPath(frontLinks, pen)
            pen.color = theme.green
        }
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
        drawRing(canvas)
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
        private val backLinks = aroundRing(Path().apply {
            moveTo(0f, -40f)
            cubicTo(-9f, -40f, -10f, -49.44f, -18.94f, -45.73f)
            moveTo(-6f, -41.7f)
            quadTo(-9f, -44f, -4f, -44.6f)
            quadTo(0f, -45f, 4f, -44.6f)
            quadTo(9f, -44f, 6f, -41.7f)
        })
        private val frontLinks = aroundRing(Path().apply {
            moveTo(0f, -40f)
            cubicTo(9f, -40f, 10f, -49.44f, 18.94f, -45.73f)
        })

        private fun aroundRing(link: Path) = Path().apply {
            val rotation = Matrix()
            repeat(8) {
                rotation.setRotate(it * 45f)
                addPath(link, rotation)
            }
        }

        fun controls(owner: Activity, theme: AppTheme, update: Runnable, atlas: Runnable): View {
            val row = LinearLayout(owner)
            row.setGravity(Gravity.CENTER_VERTICAL)
            val density: Float = owner.getResources().getDisplayMetrics().density
            val size: Int = Math.round(68 * density)
            row.addView(AtlasButton(owner, theme, atlas), size, size)
            val lock = LinearLayout.LayoutParams(size, size)
            lock.setMarginStart(Math.round(8 * density))
            row.addView(ThemeButton(owner, theme, update), lock)
            return row
        }
    }
}
