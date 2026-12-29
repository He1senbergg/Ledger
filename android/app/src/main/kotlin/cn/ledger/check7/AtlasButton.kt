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
class AtlasButton(owner: Activity, theme: AppTheme, open: Runnable) : View(owner) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val globe = Path().apply { addCircle(0f, 0f, 47f, Path.Direction.CW) }
    private val sea = RadialGradient(-13f, -16f, 65f,
        intArrayOf(0xff5dcaf5.toInt(), 0xff2186d7.toInt(), 0xff0954af.toInt()), null, Shader.TileMode.CLAMP)
    private val land = Path().apply {
        moveTo(-54f, -49f)
        lineTo(34f, -49f)
        lineTo(33f, -37f)
        quadTo(26f, -36f, 26f, -34f)
        lineTo(21f, -34f)
        quadTo(24f, -31f, 22f, -26f)
        quadTo(18f, -27f, 18f, -32f)
        quadTo(16f, -32f, 15f, -30f)
        quadTo(10f, -31f, 8f, -27f)
        quadTo(13f, -25f, 9f, -21f)
        lineTo(6f, -18f)
        lineTo(7f, -15f)
        quadTo(4f, -14f, 3f, -18f)
        lineTo(-1f, -15f)
        quadTo(2f, -14f, -1f, -12f)
        quadTo(2f, -10f, -2f, -6f)
        lineTo(-9f, -3f)
        cubicTo(-12f, 0f, -6f, 0f, -11f, 5f)
        lineTo(-15f, 1f)
        quadTo(-18f, 4f, -15f, 11f)
        quadTo(-19f, 10f, -20f, 2f)
        lineTo(-23f, -5f)
        lineTo(-27f, -2f)
        quadTo(-29f, 2f, -30f, 2f)
        quadTo(-33f, 0f, -34f, -9f)
        lineTo(-36f, -8f)
        lineTo(-36f, -6f)
        lineTo(-41f, -1f)
        lineTo(-42f, 4f)
        lineTo(-54f, 2f)
        close()

        moveTo(13f, -24f)
        quadTo(17f, -23f, 15f, -20f)
        quadTo(19f, -17f, 15f, -16f)
        lineTo(14f, -13f)
        quadTo(12f, -11f, 8f, -11f)
        lineTo(6f, -10f)
        quadTo(6f, -13f, 10f, -14f)
        quadTo(16f, -17f, 13f, -24f)
        close()

        moveTo(-12f, 10f)
        quadTo(-10f, 7f, -5f, 8f)
        lineTo(-4f, 5f)
        quadTo(-2f, 11f, -5f, 13f)
        quadTo(-10f, 15f, -12f, 10f)
        close()

        moveTo(-19f, 8f)
        quadTo(-15f, 10f, -12f, 14f)
        lineTo(-4f, 17f)
        quadTo(-8f, 18f, -14f, 16f)
        quadTo(-18f, 14f, -19f, 8f)
        close()

        moveTo(6f, 14f)
        quadTo(11f, 12f, 12f, 15f)
        quadTo(18f, 14f, 21f, 21f)
        lineTo(13f, 19f)
        quadTo(12f, 16f, 6f, 17f)
        close()

        moveTo(-4f, 29f)
        cubicTo(-2f, 25f, 1f, 28f, 5f, 23f)
        quadTo(7f, 21f, 10f, 25f)
        lineTo(13f, 26f)
        lineTo(15f, 22f)
        cubicTo(18f, 27f, 24f, 29f, 20f, 34f)
        quadTo(17f, 39f, 12f, 37f)
        lineTo(8f, 34f)
        cubicTo(4f, 32f, -5f, 41f, -5f, 34f)
        close()

        moveTo(29f, 30f)
        quadTo(31f, 32f, 27f, 34f)
        lineTo(22f, 37f)
        quadTo(24f, 33f, 29f, 30f)
        close()

        addCircle(-28f, 3f, 1f, Path.Direction.CW)
        addCircle(0f, -3f, 1.1f, Path.Direction.CW)
        addCircle(2f, 1f, 1.8f, Path.Direction.CW)
        addCircle(4f, 4f, 1.4f, Path.Direction.CW)
        addCircle(2f, 6f, 1.2f, Path.Direction.CW)
        addCircle(0f, 12f, 1.5f, Path.Direction.CW)
        addCircle(0f, 17f, 1.1f, Path.Direction.CW)
        addCircle(14f, 40f, 1.1f, Path.Direction.CW)
        op(globe, Path.Op.INTERSECT)
    }
    private val terrain = LinearGradient(-13f, -36f, 17f, 35f,
        intArrayOf(0xffd9ed8b.toInt(), 0xff65ce6d.toInt(), 0xffbedc67.toInt()), null, Shader.TileMode.CLAMP)
    private val light = RadialGradient(-10f, -13f, 63f,
        intArrayOf(0x33ffffff, 0x00ffffff, 0x00124079, 0x760a2456),
        floatArrayOf(0f, .42f, .65f, 1f), Shader.TileMode.CLAMP)

    init {
        contentDescription = "AtlasLedger · 足迹"
        tooltipText = "打开 AtlasLedger 足迹"
        isFocusable = true
        val mask = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.WHITE)
        }
        foreground = RippleDrawable(ColorStateList.valueOf(theme.pick(0x20126457, 0x338adabd)), null, mask)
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
        paint.shader = sea
        canvas.drawPath(globe, paint)
        paint.shader = terrain
        canvas.drawPath(land, paint)
        paint.shader = light
        canvas.drawPath(globe, paint)
        paint.shader = null
        canvas.restore()
    }
}
