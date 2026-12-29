package cn.ledger.check7

import android.app.Activity
import android.content.res.ColorStateList
import android.graphics.*
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button

/** A small Asia-Pacific globe, independent of the device's emoji font. */
class AtlasButton(owner: Activity, private val theme: AppTheme, open: Runnable) : View(owner) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val globe = Path().apply { addCircle(0f, 0f, 29f, Path.Direction.CW) }
    private val sea = RadialGradient(-11f, -14f, 45f,
        intArrayOf(0xff66d5f3.toInt(), 0xff268ad5.toInt(), 0xff174e99.toInt()), null, Shader.TileMode.CLAMP)
    private val land = Path().apply {
        moveTo(-30f, -31f)
        lineTo(22f, -31f); lineTo(22f, -20f); lineTo(17f, -21f)
        lineTo(13f, -15f); lineTo(12f, -20f); lineTo(6f, -18f)
        lineTo(9f, -15f); lineTo(6f, -10f); lineTo(3f, -13f)
        lineTo(0f, -11f); lineTo(3f, -8f); lineTo(1f, -4f)
        lineTo(-5f, -2f); lineTo(-4f, 2f); lineTo(-7f, 4f)
        lineTo(-10f, 1f); lineTo(-8f, 7f); lineTo(-11f, 5f)
        lineTo(-15f, -2f); lineTo(-17f, -3f); lineTo(-22f, 4f)
        lineTo(-26f, -4f); lineTo(-30f, -6f); close()
        // Japan, the Philippines and the Indonesian archipelago.
        moveTo(12f, -14f); quadTo(13f, -8f, 6f, -7f)
        lineTo(10f, -10f); close()
        addCircle(3f, 1f, 1.3f, Path.Direction.CW)
        addCircle(5f, 4f, 1.2f, Path.Direction.CW)
        moveTo(-3f, 6f); lineTo(1f, 4f); lineTo(2f, 9f); lineTo(-2f, 10f); close()
        moveTo(-11f, 7f); lineTo(-5f, 11f); lineTo(2f, 12f)
        lineTo(-5f, 13f); close()
        moveTo(8f, 8f); lineTo(15f, 9f); lineTo(19f, 13f); lineTo(12f, 12f); close()
        // Australia.
        moveTo(0f, 20f); lineTo(7f, 15f); lineTo(11f, 17f)
        lineTo(13f, 14f); lineTo(18f, 21f); lineTo(14f, 26f)
        lineTo(8f, 23f); lineTo(1f, 25f); close()
    }
    private val terrain = LinearGradient(-8f, -24f, 10f, 23f,
        intArrayOf(0xffd2ec9d.toInt(), 0xff5ac477.toInt(), 0xff93cf69.toInt()), null, Shader.TileMode.CLAMP)

    init {
        contentDescription = "AtlasLedger · 足迹"
        tooltipText = "打开 AtlasLedger 足迹"
        isFocusable = true
        val mask = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.WHITE)
        }
        background = RippleDrawable(ColorStateList.valueOf(theme.pick(0x20126457, 0x338adabd)), null, mask)
        setOnClickListener { open.run() }
    }

    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(info)
        info.className = Button::class.java.name
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val scale = minOf(width, height) / 96f
        canvas.save()
        canvas.translate(width / 2f, height / 2f)
        canvas.scale(scale, scale)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 1.7f
        paint.color = theme.green
        canvas.drawCircle(0f, 0f, 47f, paint)
        canvas.clipPath(globe)
        paint.style = Paint.Style.FILL
        paint.shader = sea
        canvas.drawPath(globe, paint)
        paint.shader = terrain
        canvas.drawPath(land, paint)
        paint.shader = null
        canvas.restore()
    }
}
