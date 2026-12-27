package cn.ledger.check7;

import android.content.ContentResolver;
import android.graphics.*;
import android.net.Uri;
import java.io.IOException;

/** Decode only the chosen image. Preview sampling never sets the saved icon's resolution. */
final class IconPhoto {
    static final int OUTPUT=384;
    private final ImageDecoder.Source source;
    final int width,height;
    final Bitmap preview;

    IconPhoto(ContentResolver resolver,Uri uri)throws IOException{
        source=ImageDecoder.createSource(()->resolver.openAssetFileDescriptor(uri,"r"));
        int[] dimensions=new int[2];
        preview=ImageDecoder.decodeBitmap(source,(decoder,info,s)->{
            int w=dimensions[0]=info.getSize().getWidth(),h=dimensions[1]=info.getSize().getHeight();
            decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            // Bound the movable preview by area; a very tall photo should not lose its short edge.
            double ratio=Math.min(1,Math.sqrt(4_000_000.0/w/h));
            ratio=Math.min(ratio,8192.0/Math.max(w,h));
            decoder.setTargetSize(Math.max(1,(int)Math.round(w*ratio)),Math.max(1,(int)Math.round(h*ratio)));
        });
        width=dimensions[0];height=dimensions[1];
    }
    Bitmap region(Rect area,int pixels)throws IOException{
        return ImageDecoder.decodeBitmap(source,(decoder,info,s)->{
            if(info.getSize().getWidth()!=width||info.getSize().getHeight()!=height)
                throw new IllegalStateException("Image changed");
            decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            double ratio=Math.min(1,(double)pixels/area.width());
            int w=(int)Math.round(width*ratio),h=(int)Math.round(height*ratio);
            int size=Math.min(area.width(),pixels);
            int x=Math.min(w-size,(int)Math.round(area.left*ratio));
            int y=Math.min(h-size,(int)Math.round(area.top*ratio));
            decoder.setTargetSize(w,h);
            decoder.setCrop(new Rect(x,y,x+size,y+size));
        });
    }
    Bitmap result(Rect area)throws IOException{
        Bitmap part=region(area,OUTPUT*2);
        Bitmap out=Bitmap.createBitmap(OUTPUT,OUTPUT,Bitmap.Config.ARGB_8888);
        Canvas c=new Canvas(out);
        c.drawColor(Color.WHITE);
        c.drawBitmap(part,null,new Rect(0,0,OUTPUT,OUTPUT),new Paint(Paint.FILTER_BITMAP_FLAG));
        return out;
    }
}
