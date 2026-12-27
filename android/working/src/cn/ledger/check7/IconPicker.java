package cn.ledger.check7;

import android.app.Activity;
import android.content.*;
import android.provider.MediaStore;
import android.widget.Toast;

/** Ask the system for one image. No MediaStore enumeration or persistent grant. */
final class IconPicker {
    static final int PICK=10;
    private IconPicker(){}

    static void choose(Activity owner){
        LedgerDialog d=new LedgerDialog(owner,"从手机选择",null);
        d.explain("由系统选择单张图片，无需开放整个相册。");
        d.option("从相册选择",false,()->photos(owner));
        d.option("从文件选择",false,()->files(owner));
        d.acknowledge("取消",()->{});
        d.show();
    }
    private static boolean launch(Activity owner,Intent intent){
        try{
            owner.startActivityForResult(intent.setType("image/*"),PICK);
            return true;
        }catch(ActivityNotFoundException|SecurityException unavailable){return false;}
    }
    private static void photos(Activity owner){
        // Try the framework picker first, including its backport on older devices.
        if(launch(owner,new Intent(MediaStore.ACTION_PICK_IMAGES)))return;
        if(launch(owner,new Intent(Intent.ACTION_PICK)))return;
        files(owner);
    }
    private static void files(Activity owner){
        Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .putExtra(Intent.EXTRA_LOCAL_ONLY,true);
        if(!launch(owner,intent))Toast.makeText(owner,"未找到系统选图工具",Toast.LENGTH_SHORT).show();
    }
}
