package cn.ledger.check7;

import android.Manifest;
import android.app.Activity;
import android.content.*;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.util.Size;
import android.view.*;
import android.widget.*;
import java.util.*;
import java.util.concurrent.*;

/** Only used after an explicit album request. No persistent photo index or thumbnail cache. */
public final class AlbumPicker extends Activity {
    private static final int ACCESS=41;
    private static final Uri IMAGES=MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
    private final ExecutorService worker=Executors.newFixedThreadPool(3);
    private GridView grid;
    private TextView status,more;
    private LinearLayout albums;
    private boolean requesting;
    private int generation;
    private String selected="";
    private CancellationSignal query;

    static void choose(Activity owner,int request){
        LedgerDialog d=new LedgerDialog(owner,"从手机选择",null);
        d.explain("在应用内浏览相册需要照片读取权限。也可以从文件选择，只授权单张图片。");
        d.option("从相册选择",false,()->owner.startActivityForResult(new Intent(owner,AlbumPicker.class),request));
        d.option("从文件选择",false,()->{
            Intent file=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("image/*").putExtra(Intent.EXTRA_LOCAL_ONLY,true);
            try{owner.startActivityForResult(file,request);}
            catch(ActivityNotFoundException e){Toast.makeText(owner,"未找到文件选择器",Toast.LENGTH_SHORT).show();}
        });
        d.acknowledge("取消",()->{});
        d.show();
    }
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private TextView action(String label,Runnable run){
        TextView t=new TextView(this);
        t.setText(label);t.setTextColor(0xff126457);t.setTextSize(15);
        t.setGravity(Gravity.CENTER);t.setPadding(dp(14),0,dp(14),0);t.setMinHeight(dp(48));
        if(run!=null){t.setFocusable(true);t.setOnClickListener(v->run.run());}
        return t;
    }
    private boolean granted(String permission){return checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED;}
    private String fullPermission(){
        return Build.VERSION.SDK_INT>=33?Manifest.permission.READ_MEDIA_IMAGES:Manifest.permission.READ_EXTERNAL_STORAGE;
    }
    private boolean readable(){
        return granted(fullPermission())||(Build.VERSION.SDK_INT>=34&&granted(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED));
    }
    private void request(){
        if(requesting)return;
        requesting=true;
        requestPermissions(Build.VERSION.SDK_INT>=34?new String[]{fullPermission(),Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED}
                :new String[]{fullPermission()},ACCESS);
    }
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        LinearLayout root=new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(0xfff3f7f5);
        root.setOnApplyWindowInsetsListener((v,i)->{
            v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),
                    i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());return i;
        });
        LinearLayout top=new LinearLayout(this);
        top.addView(action("‹ 返回",this::finish));
        TextView title=action("本机相册",null);title.setTextSize(19);title.setTypeface(Typeface.DEFAULT_BOLD);
        top.addView(title,new LinearLayout.LayoutParams(0,-2,1));
        more=action("选择更多",this::request);top.addView(more);
        root.addView(top);
        HorizontalScrollView strip=new HorizontalScrollView(this);
        albums=new LinearLayout(this);strip.addView(albums);root.addView(strip);
        status=action("正在读取相册…",null);root.addView(status);
        grid=new GridView(this);
        grid.setNumColumns(GridView.AUTO_FIT);grid.setColumnWidth(dp(100));
        grid.setHorizontalSpacing(dp(3));grid.setVerticalSpacing(dp(3));grid.setPadding(dp(8),dp(6),dp(8),dp(8));
        grid.setOnItemClickListener((parent,v,pos,id)->{
            setResult(RESULT_OK,new Intent().setData((Uri)parent.getItemAtPosition(pos)));finish();
        });
        root.addView(grid,new LinearLayout.LayoutParams(-1,0,1));
        setContentView(root);
        if(state==null&&!readable())request();
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
        super.onRequestPermissionsResult(code,permissions,results);
        if(code==ACCESS){requesting=false;refresh();}
    }
    @Override protected void onResume(){super.onResume();if(!requesting)refresh();}
    private void clear(){
        generation++;
        if(query!=null)query.cancel();
        retire();grid.setAdapter(null);albums.removeAllViews();
    }
    @Override protected void onStop(){clear();super.onStop();}
    @Override protected void onDestroy(){worker.shutdownNow();super.onDestroy();}
    private void refresh(){
        clear();
        more.setVisibility(granted(fullPermission())?View.INVISIBLE:View.VISIBLE);
        more.setText(readable()?"选择更多":"申请授权");
        status.setVisibility(View.VISIBLE);
        if(!readable()){
            status.setText("未获得照片权限。可在系统设置中授权，或返回后从文件选择。");return;
        }
        status.setText("正在读取相册…");
        int ticket=generation;
        CancellationSignal signal=new CancellationSignal();
        query=signal;
        worker.execute(()->{
            Map<String,List<Long>> groups=new LinkedHashMap<>();
            Map<String,String> titles=new LinkedHashMap<>();
            titles.put("","全部");groups.put("",new ArrayList<>());
            String[] cols={"_id","bucket_id","bucket_display_name"};
            try(Cursor c=getContentResolver().query(IMAGES,cols,null,null,"date_added DESC, _id DESC",signal)){
                if(c==null)throw new IllegalStateException();
                while(c.moveToNext()){
                    if(signal.isCanceled())return;
                    Long id=c.getLong(0);groups.get("").add(id);
                    if(c.isNull(1)||c.isNull(2))continue;
                    String key=c.getString(1);
                    titles.put(key,c.getString(2));
                    groups.computeIfAbsent(key,k->new ArrayList<>()).add(id);
                }
            }catch(RuntimeException e){
                runOnUiThread(()->{if(ticket==generation)status.setText("相册不可用，请返回后从文件选择");});
                return;
            }
            runOnUiThread(()->{
                if(ticket!=generation)return;
                if(groups.get("").isEmpty()){status.setText("没有可访问的图片");return;}
                status.setVisibility(View.GONE);
                if(!groups.containsKey(selected))selected="";
                for(String key:titles.keySet()){
                    TextView tab=action(titles.get(key),()->showGroup(groups,key));
                    tab.setTag(key);albums.addView(tab);
                }
                showGroup(groups,selected);
            });
        });
    }
    private void retire(){
        if(grid.getAdapter() instanceof Photos)((Photos)grid.getAdapter()).retired=true;
    }
    private void showGroup(Map<String,List<Long>> groups,String key){
        selected=key;
        for(int i=0;i<albums.getChildCount();i++){
            TextView tab=(TextView)albums.getChildAt(i);
            boolean on=key.equals(tab.getTag());tab.setSelected(on);
            tab.setTypeface(on?Typeface.DEFAULT_BOLD:Typeface.DEFAULT);
            tab.setBackgroundColor(on?0xffdcefe7:Color.TRANSPARENT);
        }
        retire();grid.setAdapter(new Photos(groups.get(key)));
    }
    private final class Photos extends BaseAdapter {
        private final List<Long> ids;
        private volatile boolean retired;
        Photos(List<Long> ids){this.ids=ids;}
        public int getCount(){return ids.size();}
        public long getItemId(int pos){return ids.get(pos);}
        public Uri getItem(int pos){return ContentUris.withAppendedId(IMAGES,getItemId(pos));}
        public View getView(int pos,View recycled,ViewGroup parent){
            ImageView image=recycled==null?new ImageView(AlbumPicker.this):(ImageView)recycled;
            int side=Math.max(1,grid.getColumnWidth());
            image.setLayoutParams(new AbsListView.LayoutParams(-1,side));
            image.setScaleType(ImageView.ScaleType.CENTER_CROP);image.setBackgroundColor(0xffe1ebe6);
            image.setContentDescription("照片 "+(pos+1));image.setImageDrawable(null);
            Uri uri=getItem(pos);
            if(image.getTag() instanceof CancellationSignal)((CancellationSignal)image.getTag()).cancel();
            CancellationSignal task=new CancellationSignal();image.setTag(task);
            worker.execute(()->{
                if(retired||task.isCanceled())return;
                try{
                    Bitmap b=getContentResolver().loadThumbnail(uri,new Size(side,side),task);
                    runOnUiThread(()->{if(image.getTag()==task&&grid.getAdapter()==this)image.setImageBitmap(b);});
                }catch(Exception ignored){/* A photo can disappear or lose its grant while scrolling. */}
            });
            return image;
        }
    }
}
