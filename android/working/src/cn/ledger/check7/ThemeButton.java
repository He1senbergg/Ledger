package cn.ledger.check7;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.*;
import android.view.*;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.*;

/** Draw in the same 96-unit circle as RotationLockView. */
final class ThemeButton extends View {
    private final Paint pen=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path gear=new Path();
    private final AppTheme theme;

    static View controls(Activity owner,AppTheme theme,Runnable update){
        LinearLayout row=new LinearLayout(owner);
        row.setGravity(Gravity.CENTER_VERTICAL);
        float density=owner.getResources().getDisplayMetrics().density;
        int size=Math.round(68*density);
        row.addView(new ThemeButton(owner,theme,update),size,size);
        LinearLayout.LayoutParams lock=new LinearLayout.LayoutParams(size,size);
        lock.setMarginStart(Math.round(8*density));
        row.addView(new RotationLockView(owner),lock);
        return row;
    }

    ThemeButton(Activity owner,AppTheme theme,Runnable update){
        super(owner);
        this.theme=theme;
        setFocusable(true);
        String current=theme.mode.label;
        if(theme.mode==AppTheme.Mode.SYSTEM)current+=theme.night?"（夜间）":"（日间）";
        String label="外观："+current+"，点击切换到"+theme.mode.next().label;
        setContentDescription(label);
        setTooltipText(label);
        GradientDrawable mask=new GradientDrawable();
        mask.setShape(GradientDrawable.OVAL);
        mask.setColor(Color.WHITE);
        setBackground(new RippleDrawable(ColorStateList.valueOf(theme.pick(0x20126457,0x338adabd)),null,mask));
        setOnClickListener(v->{AppTheme.cycle(owner);update.run();});
        pen.setStrokeCap(Paint.Cap.ROUND);
        pen.setStrokeJoin(Paint.Join.ROUND);
        // Eight teeth with rounded shoulders and an open hub.
        for(int i=0;i<8;i++){
            double angle=i*Math.PI/4;
            int[] radii={18,23,23,18};
            for(int j=0;j<4;j++){
                double a=angle+Math.toRadians(j*10-15);
                float x=(float)Math.cos(a)*radii[j],y=(float)Math.sin(a)*radii[j];
                if(i==0&&j==0)gear.moveTo(x,y);else gear.lineTo(x,y);
            }
        }
        gear.close();
        gear.addCircle(0,0,8,Path.Direction.CW);
    }
    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info){
        super.onInitializeAccessibilityNodeInfo(info);
        info.setClassName(Button.class.getName());
    }
    @Override protected void onDraw(Canvas canvas){
        super.onDraw(canvas);
        float size=Math.min(getWidth(),getHeight());
        if(size<=0)return;
        canvas.save();
        canvas.translate(getWidth()/2f,getHeight()/2f);
        canvas.scale(size/96f,size/96f);
        pen.setColor(theme.green);
        pen.setStyle(Paint.Style.STROKE);
        pen.setStrokeWidth(1.7f);
        canvas.drawCircle(0,0,47,pen);
        pen.setStrokeWidth(3.2f);
        if(theme.mode==AppTheme.Mode.SYSTEM){
            canvas.drawPath(gear,pen);
        }else if(theme.mode==AppTheme.Mode.DAY){
            pen.setColor(0xffbf7200);
            for(int i=0;i<8;i++){
                canvas.drawLine(0,-18,0,-24,pen);
                canvas.rotate(45);
            }
            pen.setStrokeWidth(2);
            canvas.drawCircle(0,0,12,pen);
            pen.setStyle(Paint.Style.FILL);
            pen.setColor(0xffffbf2f);
            canvas.drawCircle(0,0,11.5f,pen);
        }else{
            pen.setStyle(Paint.Style.FILL);
            pen.setColor(0xff404864);
            canvas.drawCircle(0,0,20,pen);
            pen.setColor(0xff646e91);
            canvas.drawCircle(-7,-6,5,pen);
            canvas.drawCircle(3,10,3.8f,pen);
            canvas.drawCircle(9,-3,2.7f,pen);
            pen.setStyle(Paint.Style.STROKE);
            pen.setColor(0xffbdc8ef);
            pen.setStrokeWidth(2.6f);
            canvas.drawCircle(0,0,20,pen);
        }
        canvas.restore();
    }
}
