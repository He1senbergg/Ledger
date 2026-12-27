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
    private static final String ALL="",ALBUMS="albums";
    private TextView status,more,title,photos,albums;
    private Map<String,List<Long>> groups=Collections.emptyMap();
    private Map<String,String> titles=Collections.emptyMap();
    private final List<String> folders=new ArrayList<>();
    private final Map<String,int[]> positions=new HashMap<>();
    private boolean requesting;
    private int generation;
    private String selected=ALL;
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
        top.setGravity(Gravity.CENTER_VERTICAL);
        top.addView(action("‹ 返回",this::back),dp(90),-2);
        title=action("本机相册",null);title.setTextSize(18);title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setSingleLine();title.setEllipsize(android.text.TextUtils.TruncateAt.END);
        title.setPadding(0,0,0,0);
        top.addView(title,new LinearLayout.LayoutParams(0,-2,1));
        more=action("选择更多",this::request);more.setPadding(0,0,0,0);top.addView(more,dp(90),-2);
        root.addView(top);
        status=action("正在读取相册…",null);root.addView(status);
        grid=new GridView(this);
        grid.setNumColumns(GridView.AUTO_FIT);
        grid.setOnItemClickListener((parent,v,pos,id)->{
            if(ALBUMS.equals(selected)){
                showGroup(folders.get(pos));
                return;
            }
            setResult(RESULT_OK,new Intent().setData((Uri)parent.getItemAtPosition(pos)));finish();
        });
        root.addView(grid,new LinearLayout.LayoutParams(-1,0,1));
        LinearLayout bar=new LinearLayout(this);
        bar.setBackgroundColor(0xfffafcfb);bar.setElevation(dp(5));
        bar.setPadding(0,dp(8),0,dp(8));
        photos=tab("照片",R.drawable.tab_photos,ALL);
        albums=tab("相册",R.drawable.tab_albums,ALBUMS);
        bar.addView(photos,new LinearLayout.LayoutParams(0,-2,1));
        bar.addView(albums,new LinearLayout.LayoutParams(0,-2,1));
        root.addView(bar);
        updateTabs();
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
        remember();retire();grid.setAdapter(null);
        folders.clear();groups=Collections.emptyMap();titles=Collections.emptyMap();
        title.setText("本机相册");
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
            groups.put(ALL,new ArrayList<>());
            String[] cols={"_id","bucket_id","bucket_display_name"};
            try(Cursor c=getContentResolver().query(IMAGES,cols,null,null,"date_added DESC, _id DESC",signal)){
                if(c==null)throw new IllegalStateException();
                while(c.moveToNext()){
                    if(signal.isCanceled())return;
                    Long id=c.getLong(0);groups.get(ALL).add(id);
                    String key=c.isNull(1)?"other":"bucket:"+c.getString(1);
                    titles.put(key,c.isNull(2)||c.getString(2).trim().isEmpty()?"其他":c.getString(2));
                    groups.computeIfAbsent(key,k->new ArrayList<>()).add(id);
                }
            }catch(RuntimeException e){
                runOnUiThread(()->{if(ticket==generation)status.setText("相册不可用，请返回后从文件选择");});
                return;
            }
            runOnUiThread(()->{
                if(ticket!=generation)return;
                if(groups.get(ALL).isEmpty()){status.setText("没有可访问的图片");return;}
                status.setVisibility(View.GONE);
                AlbumPicker.this.groups=groups;
                AlbumPicker.this.titles=titles;
                folders.addAll(titles.keySet());
                showGroup(groups.containsKey(selected)?selected:ALBUMS);
            });
        });
    }
    private TextView tab(String name,int icon,String key){
        TextView t=action(name,()->showGroup(key));
        t.setTextSize(13);t.setCompoundDrawablesWithIntrinsicBounds(0,icon,0,0);
        t.setCompoundDrawablePadding(dp(3));
        t.setBackgroundResource(android.R.drawable.list_selector_background);
        return t;
    }
    private void updateTabs(){
        boolean all=ALL.equals(selected);
        for(TextView t:new TextView[]{photos,albums}){
            boolean on=(t==photos)==all;
            int color=on?0xff104f42:0xff77837f;
            t.setSelected(on);t.setTextColor(color);
            t.getCompoundDrawables()[1].mutate().setTint(color);
            t.setTypeface(on?Typeface.DEFAULT_BOLD:Typeface.DEFAULT);
        }
        title.setText(all?"本机相册":ALBUMS.equals(selected)?"我的相册":titles.get(selected));
    }
    private void back(){
        if(!ALL.equals(selected)&&!ALBUMS.equals(selected))showGroup(ALBUMS);
        else finish();
    }
    @Override public void onBackPressed(){back();}
    private void remember(){
        if(grid.getChildCount()>0)positions.put(selected,new int[]{
            grid.getFirstVisiblePosition(),grid.getChildAt(0).getTop()-grid.getPaddingTop()});
    }
    private void showGroup(String key){
        if(key.equals(selected)&&grid.getAdapter()!=null)return;
        remember();
        selected=key;
        updateTabs();
        if(groups.isEmpty())return;
        boolean covers=ALBUMS.equals(key);
        retire();
        grid.setAdapter(null);
        int margin=dp(covers?16:2);
        grid.setPadding(margin,dp(covers?10:2),margin,dp(10));
        grid.setColumnWidth(dp(covers?88:100));
        grid.setHorizontalSpacing(dp(covers?12:2));
        grid.setVerticalSpacing(dp(covers?18:2));
        grid.setAdapter(new Tiles(covers?null:groups.get(key)));
        int[] previous=positions.get(key);
        if(previous!=null&&previous[0]<grid.getCount()){
            // GridView ignores AbsListView's list-specific top offset on some devices.
            ListAdapter adapter=grid.getAdapter();
            grid.post(()->{
                if(grid.getAdapter()!=adapter)return;
                grid.setSelection(previous[0]);
                if(previous[1]!=0)grid.postOnAnimation(()->{
                    if(grid.getAdapter()==adapter&&grid.getFirstVisiblePosition()==previous[0])
                        grid.scrollListBy(-previous[1]);
                });
            });
        }
    }
    private void retire(){
        if(grid.getAdapter() instanceof Tiles)((Tiles)grid.getAdapter()).retired=true;
    }
    private final class AlbumCard extends LinearLayout {
        final ImageView cover=new ImageView(AlbumPicker.this);
        final TextView name=new TextView(AlbumPicker.this),count=new TextView(AlbumPicker.this);
        AlbumCard(){
            super(AlbumPicker.this);
            setOrientation(VERTICAL);
            android.graphics.drawable.GradientDrawable mask=new android.graphics.drawable.GradientDrawable();
            mask.setColor(0xffe1ebe6);mask.setCornerRadius(dp(14));
            cover.setBackground(mask);cover.setClipToOutline(true);
            addView(cover,-1,0);
            name.setTextSize(15);name.setTypeface(Typeface.DEFAULT_BOLD);name.setTextColor(0xff153e35);
            name.setMaxLines(2);name.setEllipsize(android.text.TextUtils.TruncateAt.END);
            name.setPadding(dp(3),dp(7),dp(3),0);
            count.setTextSize(13);count.setTextColor(0xff62746e);count.setPadding(dp(3),0,dp(3),0);
            addView(name,-1,-2);addView(count,-1,-2);
        }
    }
    private final class Tiles extends BaseAdapter {
        private final List<Long> ids;
        private volatile boolean retired;
        Tiles(List<Long> ids){this.ids=ids;}
        public int getCount(){return ids==null?folders.size():ids.size();}
        public long getItemId(int pos){return ids==null?groups.get(folders.get(pos)).get(0):ids.get(pos);}
        public Uri getItem(int pos){return ContentUris.withAppendedId(IMAGES,getItemId(pos));}
        public View getView(int pos,View recycled,ViewGroup parent){
            int side=Math.max(1,grid.getColumnWidth());
            ImageView image;
            View tile;
            if(ids==null){
                AlbumCard card=recycled instanceof AlbumCard?(AlbumCard)recycled:new AlbumCard();
                String key=folders.get(pos);
                card.name.setText(titles.get(key));
                card.count.setText(String.valueOf(groups.get(key).size()));
                card.setMinimumHeight(side+card.name.getLineHeight()*2+card.count.getLineHeight()+dp(14));
                image=card.cover;
                image.setLayoutParams(new LinearLayout.LayoutParams(-1,side));
                tile=card;
            }else{
                image=recycled instanceof ImageView?(ImageView)recycled:new ImageView(AlbumPicker.this);
                image.setLayoutParams(new AbsListView.LayoutParams(-1,side));
                image.setBackgroundColor(0xffe1ebe6);
                image.setContentDescription("照片 "+(pos+1));
                tile=image;
            }
            image.setScaleType(ImageView.ScaleType.CENTER_CROP);image.setImageDrawable(null);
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
            return tile;
        }
    }
}
