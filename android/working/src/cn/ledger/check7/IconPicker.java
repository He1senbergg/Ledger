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
        d.explain("只读取你选中的图片。找不到相册时，可试试其他相册应用。");
        d.option("系统照片选择器",false,()->photos(owner));
        d.option("使用其他相册应用",false,()->albums(owner));
        d.option("从文件选择",false,()->files(owner));
        d.acknowledge("取消",()->{});
        d.show();
    }
    private static boolean launch(Activity owner,Intent intent){
        try{
            owner.startActivityForResult(intent,PICK);
            return true;
        }catch(ActivityNotFoundException|SecurityException unavailable){return false;}
    }
    private static void photos(Activity owner){
        // Try the framework picker first, including its backport on older devices.
        if(!launch(owner,new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*")))albums(owner);
    }
    private static void albums(Activity owner){
        // Put the MIME type on the selection request, not the chooser wrapper.
        Intent pick=new Intent(Intent.ACTION_PICK).setType("image/*");
        if(!launch(owner,Intent.createChooser(pick,"选择相册应用")))files(owner);
    }
    private static void files(Activity owner){
        Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE)
                .putExtra(Intent.EXTRA_LOCAL_ONLY,true);
        if(!launch(owner,intent))Toast.makeText(owner,"未找到系统选图工具",Toast.LENGTH_SHORT).show();
    }
}
