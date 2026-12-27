package cn.ledger.check7;

import android.content.*;
import android.content.pm.*;
import android.graphics.*;
import android.graphics.drawable.*;
import android.os.PersistableBundle;
import android.widget.ImageView;
import java.io.*;
import java.util.*;

/** One launcher shortcut. The original launcher and clock shortcuts are never changed. */
final class LocalIcons {
    private static final String ID="ledger.custom";
    private static final String PHOTO="photo";
    private LocalIcons(){}
    static SharedPreferences prefs(Context c){return c.getSharedPreferences("local_icons",0);}
    static File file(Context c,String key){
        if(!key.matches("[0-9a-f]{32}"))throw new IllegalArgumentException();
        return new File(c.getNoBackupFilesDir(),key+".png");
    }
    static String label(Context c,String key){return prefs(c).getString(key,"Ledger");}
    static List<String> keys(Context c){
        List<String> result=new ArrayList<>();
        for(String k:prefs(c).getString("order","").split(",")){
            if(!k.isEmpty()&&file(c,k).isFile())result.add(k);
        }
        return result;
    }
    static String save(Context c,Bitmap image)throws IOException{
        String key=UUID.randomUUID().toString().replace("-","");
        File target=file(c,key);
        try(FileOutputStream stream=new FileOutputStream(target)){
            if(!image.compress(Bitmap.CompressFormat.PNG,100,stream))throw new IOException();
        }catch(IOException e){target.delete();throw e;}
        List<String> order=keys(c);
        order.add(key);
        prefs(c).edit().putString("order",String.join(",",order)).apply();
        return key;
    }
    private static ShortcutInfo pinned(Context c){
        for(ShortcutInfo item:c.getSystemService(ShortcutManager.class).getPinnedShortcuts()){
            if(ID.equals(item.getId()))return item;
        }
        return null;
    }
    // Read the launcher's accepted choice, not a pending or cancelled pin request.
    static String current(Context c){
        try{
            ShortcutInfo item=pinned(c);
            if(item!=null&&item.getExtras()!=null){
                String key=item.getExtras().getString(PHOTO,"");
                if(!key.isEmpty()&&file(c,key).isFile())return key;
            }
        }catch(RuntimeException unavailable){/* Launcher may be locked. */}
        return "";
    }
    static void preview(ImageView view,String key){
        Context c=view.getContext();
        int size=view.getLayoutParams().width;
        GradientDrawable mask=new GradientDrawable();
        mask.setColor(Color.WHITE);
        mask.setCornerRadius(size*.23f);
        view.setBackground(mask);
        view.setClipToOutline(true);
        view.setScaleType(ImageView.ScaleType.FIT_XY);
        if(!key.isEmpty()){
            BitmapFactory.Options opts=new BitmapFactory.Options();
            opts.inSampleSize=Math.max(1,Integer.highestOneBit(384/Math.max(1,size)));
            Bitmap bitmap=BitmapFactory.decodeFile(file(c,key).getPath(),opts);
            if(bitmap!=null){view.setImageBitmap(bitmap);return;}
        }
        Drawable art=c.getDrawable(R.drawable.icon);
        if(art instanceof AdaptiveIconDrawable){
            AdaptiveIconDrawable icon=(AdaptiveIconDrawable)art;
            int extra=Math.round(size*AdaptiveIconDrawable.getExtraInsetFraction());
            art=new InsetDrawable(new LayerDrawable(new Drawable[]{icon.getBackground(),icon.getForeground()}),-extra);
        }
        view.setImageDrawable(art);
    }
    private static Icon artwork(Context c,String key,int size){
        if(key.isEmpty())return Icon.createWithResource(c,R.drawable.icon);
        Bitmap source=BitmapFactory.decodeFile(file(c,key).getPath());
        if(source==null)throw new IllegalStateException();
        Bitmap out=Bitmap.createBitmap(size,size,Bitmap.Config.ARGB_8888);
        Canvas canvas=new Canvas(out);
        Path path=new Path();
        path.addRoundRect(0,0,size,size,size*.23f,size*.23f,Path.Direction.CW);
        canvas.clipPath(path);
        canvas.drawBitmap(source,null,new Rect(0,0,size,size),new Paint(Paint.FILTER_BITMAP_FLAG));
        return Icon.createWithBitmap(out);
    }
    static boolean use(Context c,String key,String name){
        ShortcutManager sm=c.getSystemService(ShortcutManager.class);
        ShortcutInfo existing=pinned(c);
        if(existing==null&&key.isEmpty())return true;
        PersistableBundle extras=new PersistableBundle();
        extras.putString(PHOTO,key);
        ShortcutInfo info=new ShortcutInfo.Builder(c,ID).setShortLabel(name).setExtras(extras)
                .setIcon(artwork(c,key,Math.min(384,Math.max(96,sm.getIconMaxWidth()))))
                .setActivity(new ComponentName(c,Ledger.class))
                .setIntent(new Intent(c,Ledger.class).setAction(Intent.ACTION_MAIN)
                        .addCategory(Intent.CATEGORY_LAUNCHER)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED))
                .build();
        if(existing==null){
            if(!sm.isRequestPinShortcutSupported()||!sm.requestPinShortcut(info,null))
                throw new UnsupportedOperationException();
            return false;
        }
        if(!sm.updateShortcuts(Collections.singletonList(info)))throw new IllegalStateException();
        return true;
    }
    static void remove(Context c,String key)throws IOException{
        ShortcutInfo item=pinned(c);
        if(item!=null&&item.getExtras()!=null&&key.equals(item.getExtras().getString(PHOTO)))
            use(c,"","Ledger");
        List<String> order=keys(c);
        order.remove(key);
        if(!file(c,key).delete())throw new IOException();
        prefs(c).edit().remove(key).putString("order",String.join(",",order)).apply();
    }
}
