package cn.ledger.check7;

import android.content.Context;
import android.graphics.*;
import android.view.*;

/** Keep the entire square covered. Rounding is a preview of the launcher's mask. */
final class IconCrop extends View {
    private final Bitmap source;
    private final ScaleGestureDetector pinch;
    private float scale=1,dx,dy,x,y;
    IconCrop(Context context,Bitmap bitmap){
        super(context);
        source=bitmap;
        setContentDescription("拖动调整位置，双指缩放");
        pinch=new ScaleGestureDetector(context,new ScaleGestureDetector.SimpleOnScaleGestureListener(){
            @Override public boolean onScale(ScaleGestureDetector d){
                float old=scale;
                scale=Math.max(1,Math.min(6,scale*d.getScaleFactor()));
                float fx=d.getFocusX()-getWidth()/2f,fy=d.getFocusY()-getHeight()/2f;
                dx=fx+(dx-fx)*scale/old;
                dy=fy+(dy-fy)*scale/old;
                clamp();
                return true;
            }
        });
    }
    private float side(){return Math.max(1,Math.min(getWidth(),getHeight())*.92f);}
    private float zoom(){return side()*scale/Math.min(source.getWidth(),source.getHeight());}
    private void clamp(){
        float a=Math.max(0,(source.getWidth()*zoom()-side())/2);
        float b=Math.max(0,(source.getHeight()*zoom()-side())/2);
        dx=Math.max(-a,Math.min(a,dx));
        dy=Math.max(-b,Math.min(b,dy));
        invalidate();
    }
    @Override public boolean onTouchEvent(MotionEvent e){
        if(e.getActionMasked()==MotionEvent.ACTION_DOWN)getParent().requestDisallowInterceptTouchEvent(true);
        pinch.onTouchEvent(e);
        if(e.getActionMasked()==MotionEvent.ACTION_MOVE&&e.getPointerCount()==1){
            dx+=e.getX()-x;dy+=e.getY()-y;clamp();
        }
        int index=e.getActionMasked()==MotionEvent.ACTION_POINTER_UP&&e.getActionIndex()==0?1:0;
        x=e.getX(index);y=e.getY(index);
        return true;
    }
    @Override protected void onMeasure(int widthSpec,int heightSpec){
        android.util.DisplayMetrics metrics=getResources().getDisplayMetrics();
        int height=Math.min(Math.round(340*metrics.density),metrics.heightPixels/2);
        setMeasuredDimension(MeasureSpec.getSize(widthSpec),resolveSize(height,heightSpec));
    }
    @Override protected void onSizeChanged(int w,int h,int oldW,int oldH){
        if(oldW>0&&oldH>0){
            float ratio=side()/(Math.min(oldW,oldH)*.92f);
            dx*=ratio;dy*=ratio;
        }
        clamp();
    }
    @Override protected void onDraw(Canvas c){
        float s=side(),r=.23f*s;
        c.translate((getWidth()-s)/2,(getHeight()-s)/2);
        Path path=new Path();
        path.addRoundRect(0,0,s,s,r,r,Path.Direction.CW);
        c.clipPath(path);
        paintImage(c);
    }
    private void paintImage(Canvas c){
        c.drawColor(Color.WHITE);
        c.translate(side()/2+dx,side()/2+dy);
        c.scale(zoom(),zoom());
        c.drawBitmap(source,-source.getWidth()/2f,-source.getHeight()/2f,new Paint(Paint.FILTER_BITMAP_FLAG));
    }
    Bitmap result(){
        Bitmap out=Bitmap.createBitmap(384,384,Bitmap.Config.ARGB_8888);
        Canvas c=new Canvas(out);
        c.scale(384/side(),384/side());
        paintImage(c);
        return out;
    }
}
