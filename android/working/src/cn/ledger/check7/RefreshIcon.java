package cn.ledger.check7;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.drawable.RotateDrawable;
import android.view.animation.LinearInterpolator;
import android.widget.ImageView;

/** PageHeader positions the button by translation. Rotate only the drawable inside it. */
final class RefreshIcon extends ImageView {
    private final ValueAnimator spin = ValueAnimator.ofInt(0, 10000);

    RefreshIcon(Context context, int color) {
        super(context);
        RotateDrawable arrow = new RotateDrawable();
        arrow.setDrawable(context.getDrawable(R.drawable.refresh).mutate());
        arrow.setPivotXRelative(true);
        arrow.setPivotYRelative(true);
        arrow.setPivotX(.5f);
        arrow.setPivotY(.5f);
        arrow.setToDegrees(360f);
        setImageDrawable(arrow);
        setColorFilter(color);
        setScaleType(ScaleType.CENTER);
        setFocusable(true);
        spin.setInterpolator(new LinearInterpolator());
        spin.setDuration(860);
        spin.setRepeatCount(ValueAnimator.INFINITE);
        spin.addUpdateListener(a -> arrow.setLevel((int) a.getAnimatedValue()));
    }

    void setRefreshing(boolean refreshing) {
        setContentDescription(refreshing ? "正在刷新网页" : "刷新网页");
        if (refreshing) {
            if (!spin.isStarted()) spin.start();
        } else {
            spin.cancel();
            getDrawable().setLevel(0);
        }
    }

    @Override protected void onDetachedFromWindow() {
        spin.cancel();
        super.onDetachedFromWindow();
    }
}
