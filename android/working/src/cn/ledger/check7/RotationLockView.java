package cn.ledger.check7;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.View;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.Button;

/** A quiet circular control, drawn as vectors to match the home page. */
final class RotationLockView extends View {
    private final Paint pen=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path shackle=new Path();
    private final Activity activity;
    private boolean locked;
    private final int tint;

    RotationLockView(Activity context){
        super(context);
        activity=context;
        tint=AppTheme.of(context).green;
        setFocusable(true);
        setClickable(true);
        GradientDrawable mask=new GradientDrawable();
        mask.setShape(GradientDrawable.OVAL);
        mask.setColor(0xffffffff);
        setBackground(new RippleDrawable(ColorStateList.valueOf(0x20126457),null,mask));
        setOnClickListener(v->{
            AppRotation.toggle(activity);
            updateState();
        });
        updateState();
    }

    private void updateState(){
        locked=AppRotation.locked(activity);
        String label=locked
                ?"已锁定屏幕方向，点击允许自动旋转"
                :"允许自动旋转，点击锁定当前方向";
        setContentDescription(label);
        setTooltipText(label);
        invalidate();
    }

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info){
        super.onInitializeAccessibilityNodeInfo(info);
        info.setClassName(Button.class.getName());
        info.setCheckable(true);
        info.setChecked(locked);
    }

    @Override protected void onDraw(Canvas canvas){
        super.onDraw(canvas);
        float size=Math.min(getWidth(),getHeight());
        if(size<=0)return;
        canvas.save();
        canvas.translate(getWidth()/2f,getHeight()/2f);
        canvas.scale(size/96f,size/96f);
        pen.setColor(tint);
        pen.setStyle(Paint.Style.STROKE);
        pen.setStrokeWidth(1.7f);
        canvas.drawCircle(0,0,47f,pen);

        pen.setStrokeWidth(3.0f);
        pen.setStrokeCap(Paint.Cap.ROUND);
        pen.setStrokeJoin(Paint.Join.ROUND);
        canvas.drawRoundRect(-15,-1,15,22,4,4,pen);
        shackle.reset();
        shackle.moveTo(-10,-1);
        shackle.lineTo(-10,-11);
        shackle.cubicTo(-10,-24,10,-24,10,-11);
        shackle.lineTo(10,locked?-1:-11);
        canvas.drawPath(shackle,pen);
        pen.setStyle(Paint.Style.FILL);
        canvas.drawCircle(0,8,2.4f,pen);
        pen.setStyle(Paint.Style.STROKE);
        canvas.drawLine(0,9,0,14,pen);
        canvas.restore();
    }
}
