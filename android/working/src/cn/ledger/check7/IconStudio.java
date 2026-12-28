package cn.ledger.check7;

import android.app.Activity;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.*;
import android.view.*;
import android.widget.*;
import java.util.List;

public final class IconStudio extends Activity {
    private AppTheme theme;
    private LinearLayout body;
    private boolean busy;
    private String current;
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private LinearLayout row(boolean vertical){
        LinearLayout l=new LinearLayout(this);
        l.setOrientation(vertical?LinearLayout.VERTICAL:LinearLayout.HORIZONTAL);
        l.setGravity(Gravity.CENTER_VERTICAL);
        return l;
    }
    private TextView label(String s,int sp,int color,boolean bold){
        TextView t=new TextView(this);
        t.setText(s);t.setTextColor(color);t.setTextSize(sp);
        if(bold)t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setPadding(dp(6),dp(6),dp(6),dp(6));
        return t;
    }
    private void background(View v,int color){
        GradientDrawable bg=new GradientDrawable();
        bg.setColor(color);bg.setCornerRadius(dp(18));v.setBackground(bg);
    }
    private TextView button(String s,Runnable action){
        TextView t=label(s,15,theme.pick(0xff0a6052,theme.green),true);
        t.setMinHeight(dp(48));t.setGravity(Gravity.CENTER);
        t.setFocusable(true);t.setOnClickListener(v->{if(!busy)action.run();});
        return t;
    }
    private void expand(LinearLayout line,View view){
        line.addView(view,new LinearLayout.LayoutParams(0,-2,1));
    }
    private void toast(String message){Toast.makeText(this,message,Toast.LENGTH_LONG).show();}
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        theme=AppTheme.of(this);
        theme.apply(this);
        LinearLayout root=row(true);root.setBackgroundColor(theme.pick(0xfff3f7f5,theme.surface));
        root.setOnApplyWindowInsetsListener((v,i)->{
            v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),
                i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());return i;
        });
        FrameLayout top=new FrameLayout(this);
        TextView title=label("应用图标",19,theme.pick(0xff153e35,theme.ink),true);title.setGravity(Gravity.CENTER);
        top.addView(title,-1,dp(54));
        top.addView(button("‹ 返回",this::finish),new FrameLayout.LayoutParams(dp(72),-1,Gravity.START));
        root.addView(top);
        ScrollView scroll=new ScrollView(this);root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        body=row(true);body.setPadding(dp(14),0,dp(14),dp(18));scroll.addView(body);
        setContentView(root);
    }
    @Override public void onResume(){super.onResume();render();}
    @Override public void onWindowFocusChanged(boolean focused){
        super.onWindowFocusChanged(focused);
        if(focused&&body!=null&&!LocalIcons.current(this).equals(current))render();
    }
    private ImageView image(String key,int size){
        ImageView art=new ImageView(this);
        art.setLayoutParams(new LinearLayout.LayoutParams(dp(size),dp(size)));
        LocalIcons.preview(art,key);
        return art;
    }
    private void render(){
        current=LocalIcons.current(this);
        body.removeAllViews();
        LinearLayout card=row(false);background(card,0xff153e35);
        card.setPadding(dp(16),dp(16),dp(16),dp(16));
        card.addView(image(current,66));
        LinearLayout info=row(true);
        TextView name=label(LocalIcons.label(this,current),18,Color.WHITE,true);
        name.setSingleLine();name.setEllipsize(TextUtils.TruncateAt.END);
        info.addView(name);
        info.addView(label(current.isEmpty()?"安装包默认":"当前桌面快捷方式",13,0xffe1f3eb,false));
        expand(card,info);
        if(!current.isEmpty()){
            TextView reset=button("恢复默认",()->use(""));
            background(reset,theme.pick(0xffe1f3eb,theme.pale));card.addView(reset);
        }
        body.addView(card);
        TextView add=button(busy?"正在处理图片…":"＋ 从手机选择",()->IconPicker.choose(this));
        background(add,theme.pick(0xffe1f3eb,theme.pale));
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.topMargin=dp(12);
        body.addView(add,lp);
        body.addView(label("图片仅保存在本机。首次使用会请求添加桌面快捷方式，之后可在原位置切换。长按打卡请用原生 Ledger 图标。",14,theme.pick(0xff526860,theme.muted),false));
        List<String> keys=LocalIcons.keys(this);
        if(keys.isEmpty())return;
        body.addView(label("本机图标",15,theme.pick(0xff153e35,theme.ink),true));
        LinearLayout grid=row(true);background(grid,theme.card);
        body.addView(grid);
        LinearLayout line=null;
        for(int i=0;i<keys.size();i++){
            if(i%3==0){line=row(false);line.setWeightSum(3);grid.addView(line);}
            String key=keys.get(i);
            LinearLayout tile=row(true);tile.setGravity(Gravity.CENTER_HORIZONTAL);
            tile.setPadding(0,dp(12),0,dp(6));
            tile.addView(image(key,56));
            TextView caption=label(LocalIcons.label(this,key),13,theme.pick(0xff153e35,theme.ink),true);
            caption.setGravity(Gravity.CENTER);caption.setSingleLine();
            caption.setEllipsize(TextUtils.TruncateAt.END);
            tile.addView(caption,-1,-2);
            tile.setFocusable(true);tile.setOnClickListener(v->{if(!busy)menu(key);});
            expand(line,tile);
        }
    }
    private void menu(String key){
        LedgerDialog d=new LedgerDialog(this,LocalIcons.label(this,key),image(key,46));
        d.option("用作桌面快捷方式",false,()->use(key));
        d.option("修改桌面名称",false,()->rename(key));
        d.option("删除本机图标",true,()->remove(key));
        d.acknowledge("取消",()->{});
        d.show();
    }
    private void use(String key){
        try{
            boolean updated=LocalIcons.use(this,key,LocalIcons.label(this,key));
            render();
            toast(updated?"桌面快捷方式已更新":"请在桌面确认添加，如未提示请检查快捷方式权限");
        }catch(RuntimeException e){toast("桌面未允许添加或更新，请检查快捷方式权限后重试");}
    }
    private void rename(String key){
        LedgerDialog d=new LedgerDialog(this,"修改桌面名称",image(key,46));
        EditText field=d.field("快捷方式名称","Ledger",InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(32)});
        field.setText(LocalIcons.label(this,key));
        d.confirm("保存",()->{
            String name=field.getText().toString().trim();
            if(name.isEmpty()||name.matches("(?s).*[\\p{Cntrl}\\u2028-\\u202e\\u2066-\\u2069].*")){
                field.setError("请填写单行名称");return;
            }
            LocalIcons.prefs(this).edit().putString(key,name).apply();
            d.dismiss();
            if(key.equals(LocalIcons.current(this)))use(key);
            else render();
        });
        d.show();
    }
    private void remove(String key){
        LedgerDialog d=new LedgerDialog(this,"删除本机图标？",image(key,46));
        d.explain("原始图片不受影响。若正在使用，桌面快捷方式会恢复默认图标和名称。");
        d.decision("取消","删除",true,()->{
            try{LocalIcons.remove(this,key);render();}
            catch(Exception e){toast("未能删除，请稍后重试");}
        });
        d.show();
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request!=IconPicker.PICK||result!=RESULT_OK||data==null||data.getData()==null)return;
        Uri uri=data.getData();
        if(!"content".equals(uri.getScheme())){toast("请选择本机图片");return;}
        work(()->{
            IconPhoto bitmap=new IconPhoto(getContentResolver(),uri);
            return ()->crop(bitmap);
        });
    }
    private void crop(IconPhoto bitmap){
        IconCrop view=new IconCrop(this,bitmap);
        LedgerDialog dialog=new LedgerDialog(this,"拖动定位 · 双指缩放",null);
        if(Math.min(bitmap.width,bitmap.height)<IconPhoto.OUTPUT)
            dialog.explain("所选图片仅 "+bitmap.width+" × "+bitmap.height+" 像素。建议从相册选择更清晰的原图。");
        dialog.content(view);
        dialog.confirm("保存到本机",()->{
            Rect area=view.area();
            dialog.dismiss();
            work(()->{
                String key=LocalIcons.save(this,bitmap.result(area));
                return ()->menu(key);
            });
        });
        dialog.show();
    }
    private interface Job{Runnable run()throws Exception;}
    private void work(Job job){
        busy=true;render();
        new Thread(()->{
            Runnable next;
            try{next=job.run();}
            catch(Exception e){next=()->toast("图片读取或保存失败，请换一张图片重试");}
            Runnable done=next;
            runOnUiThread(()->{
                if(isDestroyed()||isFinishing())return;
                busy=false;render();done.run();
            });
        }).start();
    }
}
