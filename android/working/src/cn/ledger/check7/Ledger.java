package cn.ledger.check7;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.util.*;
import java.io.*;
import java.nio.charset.StandardCharsets;

public class Ledger extends Activity {
    private static final String[] KEYS={"finance","life","time","learn","weekly"};
    private static final String[] NAMES={"财务账本","生活账本","工时账本","学习账本","每周简报"};
    private static final String[] NOTES={"收支、余额与投资收益","日常记录与复盘","上下班与工时","计划、课程与进度","阅读每周报告"};
    private AppTheme theme;
    private WebView web;
    private LedgerWebDialogs webDialogs;
    private PageHeader header;
    private final GitHubPort github=new GitHubPort();
    private LinearLayout root;
    private int page=-1;
    private String origin,owner;

    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private TextView text(String s,int size,int color,boolean bold){
        TextView t=new TextView(this);t.setText(s);t.setTextSize(size);t.setTextColor(color);
        if(bold)t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setGravity(Gravity.CENTER_VERTICAL);return t;
    }
    private LinearLayout column(){
        LinearLayout l=new LinearLayout(this);l.setOrientation(LinearLayout.VERTICAL);return l;
    }
    private TextView action(String label,int color,View.OnClickListener handler){
        TextView t=text(label,15,color,true);t.setPadding(dp(14),0,dp(14),0);
        t.setMinHeight(dp(48));t.setOnClickListener(handler);t.setFocusable(true);
        t.setBackgroundResource(android.R.drawable.list_selector_background);return t;
    }
    @Override public void onCreate(Bundle b){
        super.onCreate(b);
        theme=AppTheme.of(this);
        theme.apply(this);
        AppRotation.restore(this);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        root=column(); root.setBackgroundColor(theme.surface);
        root.setOnApplyWindowInsetsListener((v,i)->{
            v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),
                i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());return i;
        });
        setContentView(root);
        owner=getPreferences(0).getString("owner","");
        if(this instanceof TimePunch){
            if(owner.isEmpty()){
                message("未打卡，请先在 Ledger 首页设置 GitHub 仓库所有者");
                finish();return;
            }
            open(Arrays.asList(KEYS).indexOf("time"));return;
        }
        int last=b==null?-1:b.getInt("page",-1);
        if(last>=0&&last<KEYS.length)open(last);else home();
    }
    @Override protected void onSaveInstanceState(Bundle b){super.onSaveInstanceState(b);b.putInt("page",page);}
    @Override public void onConfigurationChanged(android.content.res.Configuration config){
        super.onConfigurationChanged(config);
        if(theme!=null&&theme.mode==AppTheme.Mode.SYSTEM)updateAppearance(AppTheme.resolve(this,config));
    }
    private void switchAppearance(){
        updateAppearance(AppTheme.of(this));
    }
    private void updateAppearance(AppTheme next){
        if(theme.mode==next.mode&&theme.night==next.night)return;
        theme=next;
        theme.apply(this);
        if(root==null)return;
        root.setBackgroundColor(theme.surface);
        if(page<0){
            int offset=root.getChildCount()==0?0:root.getChildAt(0).getScrollY();
            root.removeAllViews();
            renderHome(offset);
        }else if(web!=null){
            // Preserve form input and any in-flight refresh or sync.
            web.setBackgroundColor(theme.surface);
            refresh.setColorFilter(theme.accent(page));
        }
    }
    private void home(){
        if(this instanceof TimePunch){finish();return;}
        release();page=-1;root.removeAllViews();
        renderHome(0);
    }
    private void renderHome(int offset){
        ScrollView scroll=new ScrollView(this);
        if(offset>0)scroll.post(()->scroll.scrollTo(0,offset));
        LinearLayout list=column();list.setPadding(dp(22),dp(32),dp(22),dp(18));scroll.addView(list);
        root.addView(scroll);
        refresh=null;selectSource();
        LinearLayout heading=new LinearLayout(this);
        heading.setGravity(Gravity.CENTER_VERTICAL);
        heading.addView(text("Ledger",34,theme.ink,true),new LinearLayout.LayoutParams(0,-2,1));
        refreshAll=action("刷新全部",theme.green,v->refreshPages(true));
        refreshAll.setBackground(null);
        android.graphics.drawable.Drawable icon=getDrawable(R.drawable.refresh).mutate();
        icon.setTint(theme.green);
        refreshAll.setCompoundDrawablesWithIntrinsicBounds(icon,null,null,null);
        refreshAll.setCompoundDrawablePadding(dp(6));
        heading.addView(refreshAll);
        list.addView(heading);updateIcon();
        refreshStatus=text("",14,theme.pick(0xff516965,theme.muted),false);
        refreshStatus.setPadding(0,dp(4),0,dp(22));list.addView(refreshStatus);updateIcon();
        for(int i=0;i<KEYS.length;i++){
            int n=i;
            LinearLayout tile=column();tile.setPadding(dp(20),dp(15),dp(16),dp(15));
            GradientDrawable bg=new GradientDrawable();bg.setCornerRadius(dp(16));bg.setColor(theme.card);
            bg.setStroke(dp(1),theme.line);tile.setBackground(bg);
            tile.addView(text(NAMES[i]+"  ›",19,theme.accent(i),true));
            TextView detail=text(NOTES[i],14,theme.muted,false);detail.setPadding(0,dp(4),0,0);tile.addView(detail);
            tile.setOnClickListener(v->open(n));tile.setFocusable(true);
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.bottomMargin=dp(10);list.addView(tile,lp);
        }
        // Keep the lock and account footer aligned across editions without invisible touch targets.
        LinearLayout settings=new LinearLayout(this);
        settings.setGravity(Gravity.END|Gravity.CENTER_VERTICAL);
        settings.addView(ThemeButton.controls(this,theme,this::switchAppearance));
        list.addView(settings,new LinearLayout.LayoutParams(-1,dp(96)));
        TextView configureOwner=action(owner.isEmpty()?"设置 GitHub 仓库所有者":"GitHub · "+owner,theme.green,v->configure());
        configureOwner.setBackground(null);
        LinearLayout footer=new LinearLayout(this);
        footer.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout account=column();
        account.setPadding(0,dp(48),0,0);
        account.addView(configureOwner,new LinearLayout.LayoutParams(-2,-2));
        footer.addView(account,new LinearLayout.LayoutParams(0,-2,1));
        ImageButton icons=new ImageButton(this){
            @Override public void onWindowFocusChanged(boolean focused){
                super.onWindowFocusChanged(focused);
                if(focused)LocalIcons.preview(this,LocalIcons.current(getContext()));
            }
        };
        icons.setPadding(0,0,0,0);
        icons.setContentDescription("应用图标");
        icons.setTooltipText("自定义桌面图标");
        icons.setOnClickListener(v->startActivity(new Intent(this,IconStudio.class)));
        footer.addView(icons,dp(68),dp(68));
        list.addView(footer);
        icons.setBackground(null);
        LocalIcons.preview(icons,LocalIcons.current(this));
    }
    private String source="";
    private int generation;
    private boolean checking;
    private RefreshIcon refresh;
    private static final java.util.concurrent.ExecutorService FETCH=java.util.concurrent.Executors.newSingleThreadExecutor();
    private String bundled(String filename)throws IOException{
        try(InputStream in=getAssets().open(filename)){
            return new String(WebAssets.read(in,3000000),StandardCharsets.UTF_8);
        }
    }
    private final Map<String,WebAssets> sites=new HashMap<>();
    private TextView refreshAll,refreshStatus;
    private String lastResult="";
    private int refreshScope=-1;
    private WebAssets currentSite(){return page<0?null:sites.get(KEYS[page]);}
    private android.util.AtomicFile cache(String user,String key){
        return new android.util.AtomicFile(new File(getNoBackupFilesDir(),"web/"+user+"/"+key+".zip"));
    }
    private WebAssets readCache(android.util.AtomicFile file,String key)throws IOException{
        try(DataInputStream in=new DataInputStream(file.openRead())){
            String sha=in.readUTF();
            return WebAssets.load(WebAssets.read(in,6000000),sha,bundled("mobile/assets.txt"),bundled("mobile/adapter.js"),key);
        }
    }
    private void saveCache(String user,String key,WebAssets value)throws IOException{
        byte[] archive=value.archive();
        android.util.AtomicFile file=cache(user,key);
        FileOutputStream out=file.startWrite();
        try{
            DataOutputStream stored=new DataOutputStream(out);
            stored.writeUTF(value.revision);stored.write(archive);stored.flush();file.finishWrite(out);
        }catch(IOException err){file.failWrite(out);throw err;}
    }
    private void selectSource(){
        if(source.equals(owner))return;
        source=owner;generation++;checking=false;sites.clear();lastResult="";
        if(owner.isEmpty())return;
        // A 0.12 archive remains recoverable until every site has its own file.
        android.util.AtomicFile legacy=new android.util.AtomicFile(new File(getNoBackupFilesDir(),"web-"+owner+".zip"));
        if(legacy.getBaseFile().isFile()){
            try{
                WebAssets all=readCache(legacy,null);
                for(String key:KEYS)if(!cache(owner,key).getBaseFile().isFile()){
                    WebAssets site=all.site(key,bundled("mobile/assets.txt"),bundled("mobile/adapter.js"));
                    saveCache(owner,key,site);
                }
                legacy.delete();
            }catch(IOException|RuntimeException invalid){message("旧网页缓存未完全迁移，已保留原文件");}
        }
        for(String key:KEYS){
            android.util.AtomicFile stored=cache(owner,key);
            if(!stored.getBaseFile().isFile())continue;
            try{sites.put(key,readCache(stored,key));}
            catch(IOException|RuntimeException invalid){message("网页缓存不可用，已使用内置页面");}
        }
    }
    private Map<String,String> packagedIds(String key)throws IOException{
        Map<String,String> ids=new HashMap<>();
        for(String line:bundled("mobile/blobs.txt").split("\\s*\\r?\\n")){
            String[] parts=line.split(" ");
            if(parts.length==2&&WebAssets.accepts(key,parts[0]))ids.put(parts[0],parts[1]);
        }
        return ids;
    }
    private static Map<String,String> parseTree(byte[] data)throws IOException{
        try{
            org.json.JSONObject response=new org.json.JSONObject(new String(data,StandardCharsets.UTF_8));
            if(response.getBoolean("truncated"))throw new IOException("incomplete tree");
            org.json.JSONArray list=response.getJSONArray("tree");
            Map<String,String> ids=new HashMap<>();
            for(int i=0;i<list.length();i++){
                org.json.JSONObject entry=list.getJSONObject(i);
                String name=entry.getString("path");
                int slash=name.indexOf('/');
                if(slash<1||!WebAssets.accepts(name.substring(0,slash),name))continue;
                String id=entry.getString("sha");
                if(!"blob".equals(entry.getString("type"))||!entry.getString("mode").matches("100(644|755)")||
                    !id.matches("[0-9a-f]{40}")||ids.put(name,id)!=null)throw new IOException("unexpected file");
            }
            return ids;
        }catch(org.json.JSONException e){throw new IOException("invalid tree",e);}
    }
    private WebAssets checkSite(WebAssets.Remote remote,String user,String key,WebAssets previous)throws IOException{
        Map<String,String> ids=remote.ids(key);
        if(previous==null&&ids.equals(packagedIds(key)))return null;
        if(previous!=null&&previous.revision.equals(WebAssets.fingerprint(ids)))return previous;
        WebAssets value=WebAssets.sync(key,ids,previous,bundled("mobile/assets.txt"),bundled("mobile/adapter.js"),
            remote.downloads(previous==null&&ids.size()>3));
        try{saveCache(user,key,value);}
        catch(IOException e){throw new IOException("cache",e);}
        return value;
    }
    private void updateIcon(){
        if(refreshAll!=null){
            refreshAll.setText(checking?"刷新中…":"刷新全部");
            refreshAll.setEnabled(!checking);
        }
        if(refreshStatus!=null){
            refreshStatus.setText(checking?(refreshScope<0?"正在检查五个账本的网页…":"正在检查"+NAMES[refreshScope]+"…"):
                lastResult.isEmpty()?"我的账本":lastResult);
        }
        if(refresh!=null)refresh.setRefreshing(checking);
    }
    private void versionInfo(){
        if(checking||web==null)return;
        WebAssets latest=currentSite();
        LedgerDialog info=new LedgerDialog(this,NAMES[page]+" · 网页版本",null);
        info.explain((latest==null?"APK 内置网页":"缓存版本 "+latest.revision.substring(0,7))+
              (owner.isEmpty()?"":"\n来源 "+owner+"/Ledger · main")+
              "\n\n刷新和恢复仅影响当前账本。仅使用可信仓库，网页代码可访问对应账本的本地数据。");
        if(latest==null)info.acknowledge("关闭",()->{});
        else info.decision("关闭","恢复内置网页",false,()->{
            cache(owner,KEYS[page]).delete();sites.remove(KEYS[page]);
            reloadPages(web,"已恢复内置网页");
        });
        info.show();
    }
    private void reloadPages(WebView target,String result){
        if(target!=web||page<0||isDestroyed()){message(result+"，下次进入生效");return;}
        target.evaluateJavascript("!!(document.querySelector('dialog[open]')||window.__ledgerEdited||window.ledgerSaving?.())",value->{
            if(target!=web||isDestroyed())return;
            Runnable reload=()->{
                if(target!=web||isDestroyed())return;
                target.setWebViewClient(new LocalPages(origin,KEYS[page],owner,currentSite()));
                target.reload();
                message(result);
            };
            if("true".equals(value)){
                LedgerDialog dialog=new LedgerDialog(this,"重新加载当前账本？",null);
                dialog.explain("页面有编辑或同步活动。重新加载可能丢失未保存的输入。也可以稍后重新进入。");
                dialog.decision("稍后","重新加载",false,reload);
                dialog.show();
            }else reload.run();
        });
    }
    private void refreshPages(boolean all){
        if(checking||(!all&&web==null))return;
        selectSource();
        if(owner.isEmpty()){
            if(all)message("请先设置 GitHub 仓库所有者");
            else reloadPages(web,"已重新加载内置网页。设置 GitHub 所有者后可联网刷新");
            return;
        }
        final int request=++generation,selected=page;
        final String user=owner;
        final WebView target=web;
        final Map<String,WebAssets> before=new HashMap<>(sites);
        refreshScope=selected;checking=true;updateIcon();
        FETCH.execute(()->{
            Map<String,WebAssets> changed=new HashMap<>();
            WebAssets.Remote remote=new WebAssets.Remote(user,WebAssets.requests(user,new TokenStore(this,user).refresh()),Ledger::parseTree);
            List<String> failed=new ArrayList<>();
            Set<String> reasons=new LinkedHashSet<>();
            for(int i=0;i<KEYS.length;i++){
                if(!all&&i!=selected)continue;
                String key=KEYS[i];
                try{
                    WebAssets old=before.get(key);
                    WebAssets next=checkSite(remote,user,key,old);
                    if(next!=old)changed.put(key,next);
                }catch(Exception err){failed.add(NAMES[i]);reasons.add(WebAssets.reason(err));}
            }
            runOnUiThread(()->{
                if(request!=generation||isDestroyed())return;
                sites.putAll(changed);checking=false;
                if(all){
                    String result=failed.isEmpty()&&changed.isEmpty()?"五个账本均已是最新":
                        "已更新 "+changed.size()+" 个账本，"+(KEYS.length-changed.size()-failed.size())+" 个已是最新";
                    if(!failed.isEmpty())result+="\n"+String.join("、",failed)+"检查失败，保留原版（"+String.join("、",reasons)+"）";
                    if(page>=0&&changed.containsKey(KEYS[page]))result+="\n当前账本重新进入后生效";
                    lastResult=result;
                    updateIcon();
                    if(page>=0)message(result);
                }else{
                    lastResult="";
                    updateIcon();
                    if(!failed.isEmpty()){
                        message(NAMES[selected]+"网页检查失败（"+String.join("、",reasons)+"），当前页面已保留");
                        return;
                    }
                    reloadPages(target,NAMES[selected]+(changed.isEmpty()?"已是最新，已重新加载":"网页已更新"));
                }
            });
        });
    }
    private void configure(){
        if(checking){message("请等待网页刷新完成");return;}
        if(owner.isEmpty())configureOwner();
        else new TokenSettings(this,owner,KEYS,NAMES,this::configureOwner).show();
    }
    private void configureOwner(){
        LedgerDialog dialog=new LedgerDialog(this,"连接 GitHub 仓库",null);
        dialog.explain("保存后可设置共享或独立 Token。更换所有者会切换本地数据空间，请先同步当前修改。");
        EditText name=dialog.field("仓库所有者","GitHub 用户名或组织名",
                android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        name.setText(owner);
        dialog.confirm("保存",()->{
            String s=name.getText().toString().trim().toLowerCase(Locale.ROOT);
            if(!s.matches("[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?")||s.contains("--")){
                name.setError("请填写有效的 GitHub 用户名或组织名");return;
            }
            owner=s;getPreferences(0).edit().putString("owner",s).apply();dialog.dismiss();home();configure();
        });
        dialog.show();
    }
    private void open(int index){
        selectSource();page=index;refreshAll=refreshStatus=null;root.removeAllViews();
        refresh=new RefreshIcon(this,theme.accent(index));
        refresh.setOnClickListener(v->refreshPages(false));
        refresh.setOnLongClickListener(v->{versionInfo();return true;});
        web=new WebView(this);
        web.setBackgroundColor(theme.surface);
        header=new PageHeader(web,refresh,index==0||index==3);
        root.addView(header,new LinearLayout.LayoutParams(-1,0,1));
        updateIcon();
        // WebView timers are process-wide. The main task may already be stopped.
        web.resumeTimers();
        WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);settings.setSaveFormData(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        String key=KEYS[index];
        String space=getPreferences(0).getString("space:"+owner,null);
        if(space==null){
            space=UUID.randomUUID().toString();
            getPreferences(0).edit().putString("space:"+owner,space).apply();
        }
        origin="https://"+key+"."+space+".appassets.androidplatform.net";
        webDialogs=new LedgerWebDialogs(this,origin,NAMES[index]);
        web.setWebChromeClient(webDialogs);
        web.setWebViewClient(new LocalPages(origin,key,owner,currentSite()));
        web.loadUrl(origin+"/"+key+"/index.html");
    }
    private final class LocalPages extends WebViewClient {
        final String base,key,user;
        final WebAssets version;
        volatile TokenStore.Access access;
        LocalPages(String base,String key,String user,WebAssets version){
            this.base=base;this.key=key;this.user=user;this.version=version;
        }
        @Override public void onPageStarted(WebView view,String url,Bitmap favicon){
            if(view==web){header.reset();github.close();}
        }
        @Override public void onPageFinished(WebView view,String url){
            if(view==web&&(base+"/"+key+"/index.html").equals(url.split("[?#]",2)[0])){
                header.connect(base);
                github.connect(view,base,user,key,access);
            }
            if(view==web&&Ledger.this instanceof TimePunch&&(base+"/time/index.html").equals(url)){
                ((TimePunch)Ledger.this).dispatchOnce(view);
            }
            if(view==web&&url.startsWith(base+"/"))view.evaluateJavascript(
                "if(!window.__ledgerEditWatch){window.__ledgerEditWatch=true;document.addEventListener('input',()=>window.__ledgerEdited=true,true)}",null);
        }
        private WebResourceResponse deny(){
            return new WebResourceResponse("text/plain","utf-8",403,"Blocked",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
        }
        @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){
            Uri u=r.getUrl();
            if(w==web&&r.isForMainFrame()&&r.hasGesture()&&(base+"/").equals(u.toString())){
                w.post(()->{if(w==web)home();});
                return true;
            }
            return !("https".equals(u.getScheme())&&base.equals("https://"+u.getAuthority())
                &&("/"+key+"/index.html").equals(u.getPath()));
        }
        @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r){
            Uri u=r.getUrl();String host=u.getAuthority();
            if(!"https".equals(u.getScheme()))return deny();
            if(!r.isForMainFrame()&&!user.isEmpty()&&"api.github.com".equals(host)){
                if("finance".equals(key)){
                    String url=u.getPath().toLowerCase(Locale.ROOT);
                    String repo="/repos/"+user+"/financeledger-data";
                    if(!url.equals(repo)&&!url.startsWith(repo+"/")&&!url.equals("/graphql"))return deny();
                }
                return null;
            }
            if(!r.isForMainFrame()&&"finance".equals(key)&&"api.frankfurter.dev".equals(host)&&"GET".equals(r.getMethod()))return null;
            String path=u.getPath();
            boolean layoutFile="/mobile/header.js".equals(path)||"/mobile/header.css".equals(path);
            if(!base.equals("https://"+host)||path==null)return deny();
            if(!layoutFile&&!path.matches("/"+key+"/[a-zA-Z0-9-]+[.](html|css|m?js|svg|webmanifest)"))return deny();
            try{
                String name=path.substring(1);
                String s=layoutFile||version==null?bundled(name):version.page(name);
                if(s==null)return deny();
                if(name.equals(key+"/index.html")){
                    String layout="<link rel='stylesheet' href='/mobile/header.css'><script defer src='/mobile/header.js'></script>";
                    if(r.isForMainFrame()){
                        access=user.isEmpty()||("learn".equals(key)&&"1".equals(u.getQueryParameter("readonly")))
                            ?null:new TokenStore(Ledger.this,user).resolve(key);
                        if(access!=null){
                            String script=bundled("mobile/credentials.js").replace("@@SITE@@","'"+key+"'")
                                .replace("@@REVISION@@","'"+access.id+"'").replace("@@AUTO@@",Boolean.toString(access.automatic));
                            s=WebAssets.once(s,"<head>","<head><script>"+script+"</script>");
                        }
                    }
                    int end=s.lastIndexOf("</head>");
                    s=end<0?s+layout:s.substring(0,end)+layout+s.substring(end);
                }
                if(Ledger.this instanceof TimePunch&&"time/app.mjs".equals(name))
                    s+="\n"+bundled("mobile/punch.js");
                s=s.replace("@@OWNER@@",user.isEmpty()?"local-only":user);
                String type=path.endsWith(".html")?"text/html":path.endsWith(".css")?"text/css":path.endsWith(".svg")?"image/svg+xml":path.endsWith(".webmanifest")?"application/manifest+json":"text/javascript";
                Map<String,String> headers=new HashMap<>();headers.put("Cache-Control","no-store");headers.put("Referrer-Policy","no-referrer");
                headers.put("Content-Security-Policy","default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src https://api.github.com https://api.frankfurter.dev; img-src 'self' blob: data:; frame-src blob:; object-src 'none'; base-uri 'none'; form-action 'none'");
                return new WebResourceResponse(type,"UTF-8",200,"OK",headers,new ByteArrayInputStream(s.getBytes(StandardCharsets.UTF_8)));
            }catch(IOException e){return deny();}
        }
    }
    private void message(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
    @Override public void dump(String prefix,FileDescriptor fd,PrintWriter out,String[] args){
        if(args!=null&&args.length==1&&"ledger-status".equals(args[0])){
            WebAssets latest=currentSite();
            out.println("ledger-flow: version="+(latest==null?"builtin":latest.revision.substring(0,7))+
                " checking="+checking+" scope="+(refreshScope<0?"all":KEYS[refreshScope])+" paused="+timersPaused);
            return;
        }
        super.dump(prefix,fd,out,args);
    }
    private boolean timersPaused;
    private static int startedLedgers;
    @Override protected void onStop(){
        super.onStop();
        startedLedgers--;
        if(web!=null&&!timersPaused){
            web.onPause();timersPaused=true;
            if(startedLedgers==0)web.pauseTimers();
        }
    }
    private void resumeLedger(){
        if(web!=null&&timersPaused){
            web.resumeTimers();web.onResume();timersPaused=false;
        }
    }
    @Override protected void onStart(){super.onStart();startedLedgers++;resumeLedger();}
    private void release(){
        if(web==null)return;
        resumeLedger();
        github.close();
        header.reset();
        root.removeView(header);
        header.removeAllViews();
        webDialogs.close();
        web.stopLoading();
        web.destroy();
        web=null;header=null;
    }
    @Override public void onBackPressed(){
        if(web==null){super.onBackPressed();return;}
        // These read-only sites add a history entry for every section and article.
        String key=KEYS[page];
        if("life".equals(key)||"weekly".equals(key)||!web.canGoBack())home();
        else web.goBack();
    }
    @Override protected void onDestroy(){release();super.onDestroy();}
}
