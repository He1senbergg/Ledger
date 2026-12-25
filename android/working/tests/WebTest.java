package cn.ledger.check7;

import java.io.*;
import java.util.*;
import java.nio.file.*;
import java.util.zip.*;

public class WebTest {
    static String manifest,adapter;
    static String sha="a".repeat(40);
    static byte[] fixture(Path root,String skip,boolean breakHooks)throws IOException{
        ByteArrayOutputStream buf=new ByteArrayOutputStream();
        try(ZipOutputStream out=new ZipOutputStream(buf)){
            for(String name:manifest.split("\\s+")){
                if(name.equals(skip))continue;
                out.putNextEntry(new ZipEntry("Ledger-"+sha+"/"+name));
                String data=Files.readString(root.resolve(name));
                if(breakHooks)data=data.replace("submitBatch(batch)","other(batch)");
                out.write(data.getBytes(java.nio.charset.StandardCharsets.UTF_8));out.closeEntry();
            }
        }
        return buf.toByteArray();
    }
    static void reject(byte[] data)throws IOException{
        try{WebAssets.load(data,sha,manifest,adapter);throw new AssertionError();}
        catch(IOException expected){}
    }
    public static void main(String[] args)throws Exception{
        Path root=Path.of(".");
        manifest=Files.readString(root.resolve("android/assets.txt"));
        adapter=Files.readString(root.resolve("android/web/adapter.js"));
        byte[] source=fixture(root,"",false);
        reject(Arrays.copyOf(source,source.length-16));
        reject(fixture(root,"finance/app.mjs",false));
        reject(fixture(root,"",true));
        WebAssets test=WebAssets.load(source,sha,manifest,adapter);
        if(args.length==2)test=WebAssets.load(Files.readAllBytes(Path.of(args[0])),args[1],manifest,adapter);
        try(ZipFile apk=new ZipFile(System.getenv().getOrDefault("LEDGER_TEST_APK","android/local/Ledger-local.apk"))){
            for(String name:manifest.split("\\s+")){
                String local=new String(apk.getInputStream(apk.getEntry("assets/"+name)).readAllBytes(),java.nio.charset.StandardCharsets.UTF_8);
                assert test.page(name).replace("\r\n","\n").equals(local.replace("\r\n","\n")):name;
            }
        }
        Map<String,WebAssets> cache=new HashMap<>();
        Map<String,Map<String,String>> index=new HashMap<>();
        for(String key:List.of("finance","life","time","learn","weekly")){
            WebAssets subset=test.site(key,manifest,adapter);
            WebAssets saved=WebAssets.load(subset.archive(),subset.revision,manifest,adapter,key);
            assert saved.page(key+"/index.html").equals(test.page(key+"/index.html"));
            for(String other:List.of("finance","life","time","learn","weekly"))
                if(!key.equals(other))assert saved.page(other+"/index.html")==null;
            cache.put(key,saved);
            Map<String,String> ids=new HashMap<>();
            for(String name:manifest.split("\\s+"))if(name.startsWith(key+"/")){
                byte[] raw=Files.readString(root.resolve(name)).replace("\r\n","\n").getBytes(java.nio.charset.StandardCharsets.UTF_8);
                ids.put(name,WebAssets.blob(raw));
            }
            index.put(key,ids);
            if(args.length==2)assert WebAssets.sync(key,ids,saved,manifest,adapter,(n,id)->{
                throw new AssertionError("unnecessary download "+n);
            })==saved;
        }
        try{
            WebAssets.load(cache.get("weekly").archive(),sha,manifest,adapter,"finance");
            throw new AssertionError("cross-site archive");
        }catch(IOException expected){}
        Map<String,WebAssets> before=new HashMap<>(cache);
        Map<String,String> edits=new HashMap<>(index.get("finance"));
        String css="finance/ledger-layout.css";
        byte[] replacement="body{color:navy}".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        edits.put(css,WebAssets.blob(replacement));
        List<String> downloaded=new ArrayList<>();
        WebAssets revision=WebAssets.sync("finance",edits,cache.get("finance"),manifest,adapter,(n,id)->{
            downloaded.add(n);
            return n.equals(css)?replacement:Files.readString(root.resolve(n)).replace("\r\n","\n").getBytes(java.nio.charset.StandardCharsets.UTF_8);
        });
        if(args.length==2)assert downloaded.equals(List.of(css)):downloaded;
        cache.put("finance",revision);
        for(String key:before.keySet())assert (before.get(key)!=cache.get(key))==key.equals("finance");
        assert WebAssets.load(revision.archive(),revision.revision,manifest,adapter,"finance").page(css).contains("navy");
        try{
            WebAssets.sync("finance",edits,before.get("finance"),manifest,adapter,(n,id)->new byte[]{1});
            throw new AssertionError("changed response");
        }catch(IOException expected){}
        edits.put("time/index.html",sha);
        try{
            WebAssets.sync("finance",edits,revision,manifest,adapter,(n,id)->{throw new AssertionError("unexpected "+n);});
            throw new AssertionError("cross-site fetch");
        }catch(IOException expected){}
        System.out.println("Split migration, scoped updates, no-op refresh, cache reload, mixed and stale responses passed.");
        assert test.page("finance/app.mjs").contains("await checkPrivate()");
        System.out.println("Five sites match the packaged UI. Incomplete and incompatible snapshots rejected.");
    }
}
