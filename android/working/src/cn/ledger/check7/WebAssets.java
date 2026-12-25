package cn.ledger.check7;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.*;

/** A validated snapshot of the five sites. Never extract archive paths to disk. */
final class WebAssets {
    private static final String FILE="(?:finance|life|time|learn|weekly)/[a-zA-Z0-9-]+[.](?:m?js|html|css|svg|webmanifest)";
    final String revision;
    private final Map<String,String> pages;
    private final Map<String,byte[]> files;
    private WebAssets(String revision,Map<String,String> pages,Map<String,byte[]> files){
        this.files=Collections.unmodifiableMap(files);
        this.revision=revision;this.pages=Collections.unmodifiableMap(pages);
    }
    String page(String path){return pages.get(path);}
    static byte[] read(InputStream source,int limit)throws IOException{
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        byte[] buf=new byte[16384];
        for(int n;(n=source.read(buf))!=-1;){
            if(out.size()+n>limit)throw new IOException("size");
            out.write(buf,0,n);
        }
        return out.toByteArray();
    }
    static byte[] get(String url,int limit)throws IOException{
        HttpURLConnection conn=(HttpURLConnection)new URL(url).openConnection();
        conn.setConnectTimeout(6000);conn.setReadTimeout(12000);
        conn.setInstanceFollowRedirects(false);conn.setUseCaches(false);
        conn.setRequestProperty("User-Agent","Ledger-Android");
        conn.setRequestProperty("Accept-Encoding","identity");
        try{
            if(conn.getResponseCode()!=200)throw new IOException("status "+conn.getResponseCode());
            try(InputStream in=conn.getInputStream()){return read(in,limit);}
        }finally{conn.disconnect();}
    }
    static String once(String data,String needle,String replacement)throws IOException{
        int pos=data.indexOf(needle);
        if(pos<0||pos!=data.lastIndexOf(needle))throw new IOException("incompatible finance sync");
        return data.replace(needle,replacement);
    }
    private static String prepare(String name,String s,String adapter)throws IOException{
        s=s.replaceAll("<meta [^>]*property=\"og:image\"[^>]*>","")
            .replaceAll("(?i)[a-z0-9-]+/(?=(?:finance|time|work|life|weekly|learn)ledger(?:-data)?\\b)","@@OWNER@@/");
        if(name.endsWith("/index.html")&&!s.toLowerCase(Locale.ROOT).contains("</html>"))throw new IOException("incomplete page");
        if(name.equals("finance/index.html"))s=s.replace("if ('serviceWorker' in navigator)","if (false)");
        if(name.equals("finance/app.mjs")){
            s=once(s,"async function submitBatch(batch){","async function submitBatch(batch){\n await checkPrivate();");
            s+="\n"+adapter;
        }
        return s;
    }
    static boolean accepts(String key,String name){
        return name.startsWith(key+"/")&&name.matches(FILE)&&!name.endsWith(".test.mjs")
            &&!name.endsWith("/sw.js");
    }
    private static String hex(byte[] digest){
        StringBuilder text=new StringBuilder();
        for(byte b:digest)text.append(Integer.toHexString((b&255)+256).substring(1));
        return text.toString();
    }
    private static java.security.MessageDigest digest(String name){
        try{return java.security.MessageDigest.getInstance(name);}
        catch(java.security.NoSuchAlgorithmException impossible){throw new AssertionError(impossible);}
    }
    // GitHub Contents identifies each file by the Git blob object ID.
    static String blob(byte[] bytes){
        java.security.MessageDigest md=digest("SHA-1");
        md.update(("blob "+bytes.length+"\0").getBytes(StandardCharsets.US_ASCII));
        return hex(md.digest(bytes));
    }
    static String fingerprint(Map<String,String> ids){
        java.security.MessageDigest md=digest("SHA-256");
        for(Map.Entry<String,String> item:new TreeMap<>(ids).entrySet())
            md.update((item.getKey()+" "+item.getValue()+"\n").getBytes(StandardCharsets.US_ASCII));
        return hex(md.digest()).substring(0,40);
    }
    interface Download { byte[] read(String name,String id)throws IOException; }
    static WebAssets sync(String key,Map<String,String> ids,WebAssets old,String manifest,String adapter,Download fetch)throws IOException{
        if(ids.isEmpty()||ids.size()>200)throw new IOException("invalid file list");
        String revision=fingerprint(ids);
        Map<String,byte[]> result=new HashMap<>();
        int total=0;
        for(Map.Entry<String,String> item:ids.entrySet()){
            String name=item.getKey(),id=item.getValue();
            if(!accepts(key,name)||!id.matches("[0-9a-f]{40}"))throw new IOException("unexpected input");
            byte[] data=old==null?null:old.files.get(name);
            if(data==null||!blob(data).equals(id))data=fetch.read(name,id);
            if(data.length>3000000||(total+=data.length)>5500000||!blob(data).equals(id))throw new IOException("changed during refresh");
            result.put(name,data);
        }
        if(old!=null&&old.files.size()==result.size()&&old.files.equals(result))return old;
        return prepareSite(key,revision,result,manifest,adapter);
    }
    WebAssets site(String key,String manifest,String adapter)throws IOException{
        Map<String,byte[]> selected=new HashMap<>();
        for(String name:files.keySet())if(accepts(key,name))selected.put(name,files.get(name));
        return prepareSite(key,revision,selected,manifest,adapter);
    }
    byte[] archive()throws IOException{
        ByteArrayOutputStream data=new ByteArrayOutputStream();
        try(ZipOutputStream zip=new ZipOutputStream(data)){
            for(Map.Entry<String,byte[]> entry:files.entrySet()){
                zip.putNextEntry(new ZipEntry("Ledger-"+revision+"/"+entry.getKey()));
                zip.write(entry.getValue());zip.closeEntry();
            }
        }
        byte[] bytes=data.toByteArray();
        if(bytes.length>6000000)throw new IOException("cache too large");
        return bytes;
    }
    private static WebAssets prepareSite(String key,String sha,Map<String,byte[]> files,String manifest,String adapter)throws IOException{
        Map<String,String> result=new HashMap<>();
        for(Map.Entry<String,byte[]> file:files.entrySet()){
            String name=file.getKey();
            if(key!=null&&!accepts(key,name))throw new IOException("wrong site");
            String s=new String(file.getValue(),StandardCharsets.UTF_8);
            if(s.isEmpty()||s.indexOf('\0')>=0||s.indexOf('\ufffd')>=0)throw new IOException("invalid text");
            result.put(name,prepare(name,s,adapter));
        }
        if(key!=null&&!result.containsKey(key+"/index.html"))throw new IOException("missing entry");
        for(String path:manifest.split("\\s+"))
            if((key==null||path.startsWith(key+"/"))&&!result.containsKey(path))throw new IOException("missing "+path);
        return new WebAssets(sha,result,files);
    }
    static WebAssets load(byte[] archive,String sha,String manifest,String adapter)throws IOException{
        return load(archive,sha,manifest,adapter,null);
    }
    static WebAssets load(byte[] archive,String sha,String manifest,String adapter,String key)throws IOException{
        if(!sha.matches("[0-9a-f]{40}")||archive.length<22||archive.length>6000000)throw new IOException("archive");
        // GitHub archives have a central directory and an optional commit comment.
        int end=archive.length-22;
        while(end>=0&&archive.length-end<65558){
            if(archive[end]==80&&archive[end+1]==75&&archive[end+2]==5&&archive[end+3]==6&&
                end+22+(archive[end+20]&255)+256*(archive[end+21]&255)==archive.length)break;
            end--;
        }
        if(end<=0||archive.length-end>=65558)throw new IOException("truncated");
        String prefix="Ledger-"+sha+"/";
        Map<String,byte[]> result=new HashMap<>();
        int count=0,total=0;
        try(ZipInputStream zip=new ZipInputStream(new ByteArrayInputStream(archive))){
            for(ZipEntry e;(e=zip.getNextEntry())!=null;){
                if(++count>2500||!e.getName().startsWith(prefix))throw new IOException("unexpected tree");
                String name=e.getName().substring(prefix.length());
                byte[] data=read(zip,Math.min(3000000,12000000-total));total+=data.length;
                if(!name.matches(FILE)||name.endsWith(".test.mjs")||name.endsWith("/sw.js"))continue;
                if(result.containsKey(name)||data.length==0)throw new IOException("duplicate or empty file");
                result.put(name,data);
            }
        }
        return prepareSite(key,sha,result,manifest,adapter);
    }
}
