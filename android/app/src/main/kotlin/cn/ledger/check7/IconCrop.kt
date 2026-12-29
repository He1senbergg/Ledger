package cn.ledger.check7

import android.content.Context
import android.graphics.*
import android.view.*

/** Keep the entire square covered. Rounding is a preview of the launcher's mask. */
class IconCrop : View {
    private val source: IconPhoto
    private val paint: Paint = Paint(Paint.FILTER_BITMAP_FLAG)
    private val worker = java.util.concurrent.Executors.newSingleThreadExecutor()

    @Volatile
    private var generation: Int = 0

    private var detail: Bitmap? = null
    private val pinch: ScaleGestureDetector
    private var scale: Float = 1f
    private var dx: Float = 0f
    private var dy: Float = 0f
    private var x: Float = 0f
    private var y: Float = 0f

    constructor(context: Context, bitmap: IconPhoto) : super(context) {
        source = bitmap
        setContentDescription("拖动调整位置，双指缩放")
        pinch = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
            override fun onScale(d: ScaleGestureDetector): Boolean {
                val old: Float = scale
                scale = Math.max(1f, Math.min(6f, scale * d.getScaleFactor()))
                val fx: Float = d.getFocusX() - getWidth() / 2f
                val fy: Float = d.getFocusY() - getHeight() / 2f
                dx = fx + (dx - fx) * scale / old
                dy = fy + (dy - fy) * scale / old
                clamp()
                return true
            }
        })
    }

    private fun side(): Float {
        return Math.max(1f, Math.min(getWidth(), getHeight()) * .92f)
    }

    private fun zoom(): Float {
        return side() * scale / Math.min(source.width, source.height)
    }

    private fun clamp() {
        val a: Float = Math.max(0f, (source.width * zoom() - side()) / 2)
        val b: Float = Math.max(0f, (source.height * zoom() - side()) / 2)
        dx = Math.max(-a, Math.min(a, dx))
        dy = Math.max(-b, Math.min(b, dy))
        generation++
        detail = null
        removeCallbacks(sharpen)
        postDelayed(sharpen, 100L)
        invalidate()
    }

    override fun onTouchEvent(e: MotionEvent): Boolean {
        if (e.getActionMasked() == MotionEvent.ACTION_DOWN) getParent().requestDisallowInterceptTouchEvent(true)
        pinch.onTouchEvent(e)
        if (e.getActionMasked() == MotionEvent.ACTION_MOVE && e.getPointerCount() == 1) {
            dx += e.getX() - x
            dy += e.getY() - y
            clamp()
        }
        val index: Int = (if (e.getActionMasked() == MotionEvent.ACTION_POINTER_UP && e.getActionIndex() == 0) 1 else 0)
        x = e.getX(index)
        y = e.getY(index)
        return true
    }

    protected override fun onMeasure(widthSpec: Int, heightSpec: Int) {
        val metrics: android.util.DisplayMetrics = getResources().getDisplayMetrics()
        val height: Int = Math.min(Math.round(340 * metrics.density), metrics.heightPixels / 2)
        setMeasuredDimension(MeasureSpec.getSize(widthSpec), resolveSize(height, heightSpec))
    }

    protected override fun onSizeChanged(w: Int, h: Int, oldW: Int, oldH: Int) {
        if (oldW > 0 && oldH > 0) {
            val ratio: Float = side() / (Math.min(oldW, oldH) * .92f)
            dx *= ratio
            dy *= ratio
        }
        clamp()
    }

    protected override fun onDraw(c: Canvas) {
        val s: Float = side()
        val r: Float = .23f * s
        c.translate((getWidth() - s) / 2, (getHeight() - s) / 2)
        val path = Path()
        path.addRoundRect(0f, 0f, s, s, r, r, Path.Direction.CW)
        c.clipPath(path)
        paintImage(c)
    }

    private fun paintImage(c: Canvas) {
        c.drawColor(Color.WHITE)
        val bitmap = detail
        if (bitmap != null) {
            c.drawBitmap(bitmap, null, RectF(0f, 0f, side(), side()), paint)
            return
        }
        c.translate(side() / 2 + dx, side() / 2 + dy)
        c.scale(zoom(), zoom())
        c.drawBitmap(source.preview, null, RectF(-source.width / 2f, -source.height / 2f, source.width / 2f, source.height / 2f), paint)
    }

    fun area(): Rect {
        val size: Int = Math.max(1, Math.round(Math.min(source.width, source.height) / scale))
        var left: Int = Math.round((source.width - size) / 2f - dx / zoom())
        var top: Int = Math.round((source.height - size) / 2f - dy / zoom())
        left = Math.max(0, Math.min(left, source.width - size))
        top = Math.max(0, Math.min(top, source.height - size))
        return Rect(left, top, left + size, top + size)
    }

    private val sharpen: Runnable = Runnable(::sharpen)

    private fun sharpen() {
        val crop: Rect = area()
        val pixels: Int = Math.min(1600, Math.round(side()))
        val sample: Int = Math.min(source.preview.getWidth(), source.preview.getHeight())
        if (sample / scale >= Math.min(crop.width(), pixels)) return
        val ticket: Int = generation
        worker.execute(callback@ {
            if (ticket != generation) return@callback
            try {
                val full: Bitmap = source.region(crop, pixels)
                post({
                    if (ticket == generation) {
                        detail = full
                        invalidate()
                    }
                })
            } catch (unavailable: java.io.IOException) {} catch (unavailable: RuntimeException) {}
        })
    }

    protected override fun onDetachedFromWindow() {
        generation++
        removeCallbacks(sharpen)
        worker.shutdownNow()
        super.onDetachedFromWindow()
    }
}
