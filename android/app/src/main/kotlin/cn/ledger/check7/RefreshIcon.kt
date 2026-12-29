package cn.ledger.check7

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.drawable.RotateDrawable
import android.view.animation.LinearInterpolator
import android.widget.ImageView

/** PageHeader positions the button by translation. Rotate only the drawable inside it. */
class RefreshIcon : ImageView {
    private val spin: ValueAnimator = ValueAnimator.ofInt(0, 10000)

    constructor(context: Context, color: Int) : super(context) {
        val arrow = RotateDrawable()
        arrow.setDrawable(requireNotNull(context.getDrawable(R.drawable.refresh)).mutate())
        arrow.setPivotXRelative(true)
        arrow.setPivotYRelative(true)
        arrow.setPivotX(.5f)
        arrow.setPivotY(.5f)
        arrow.setToDegrees(360f)
        setImageDrawable(arrow)
        setColorFilter(color)
        setScaleType(ScaleType.CENTER)
        setFocusable(true)
        spin.setInterpolator(LinearInterpolator())
        spin.setDuration(860L)
        spin.setRepeatCount(ValueAnimator.INFINITE)
        spin.addUpdateListener({ a -> arrow.setLevel(a.animatedValue as Int) })
    }

    fun setRefreshing(refreshing: Boolean) {
        setContentDescription((if (refreshing) "正在刷新网页" else "刷新网页"))
        if (refreshing) {
            if (!spin.isStarted()) spin.start()
        } else {
            spin.cancel()
            getDrawable().setLevel(0)
        }
    }

    protected override fun onDetachedFromWindow() {
        spin.cancel()
        super.onDetachedFromWindow()
    }
}
