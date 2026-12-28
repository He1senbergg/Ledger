package cn.ledger.check7;

import java.io.*;
import java.util.*;
import java.nio.file.*;
import java.util.zip.*;

public class WebTest {
    static String manifest,adapter;
    static String sha="a".repeat(40);
    static byte[] fixture(Path root,String skip,boolean breakHooks)throws IOException{
        return fixture(root,skip,breakHooks,sha);
    }
    static byte[] fixture(Path root,String skip,boolean breakHooks,String ref)throws IOException{
        ByteArrayOutputStream buf=new ByteArrayOutputStream();
        try(ZipOutputStream out=new ZipOutputStream(buf)){
            if(ref.equals("main"))out.setComment(sha);
            for(String name:manifest.split("\\s+")){
                if(name.equals(skip))continue;
                out.putNextEntry(new ZipEntry("Ledger-"+ref+"/"+name));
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
    static void credentials()throws Exception{
        String index="https://api.github.com/repos/example/Ledger/git/trees/main?recursive=1";
        List<String> trail=new ArrayList<>();
        WebAssets.Http plain=(url,n)->{trail.add("anonymous");return new byte[0];};
        WebAssets.Http auth=(url,n)->{trail.add("authorized");return new byte[1];};
        assert WebAssets.fetchIndex("example",index,1,auth,plain).length==1;
        for(String url:List.of(index+"x",index.replace("example","elsewhere"),"https://raw.githubusercontent.com/x","https://codeload.github.com/x")){
            assert WebAssets.fetchIndex("example",url,1,auth,plain).length==0;
        }
        assert trail.equals(List.of("authorized","anonymous","anonymous","anonymous","anonymous"));
        for(int code:List.of(401,403,429,503)){
            trail.clear();
            WebAssets.fetchIndex("example",index,1,(url,n)->{trail.add("authorized");throw new IOException("status "+code);},plain);
            assert trail.equals(List.of("authorized","anonymous"));
        }
        String base="https://api.github.com/repos/example/";
        for(String pair:List.of("finance:FinanceLedger-Data","learn:LearnLedger-Data","life:LifeLedger","time:TimeLedger-Data","weekly:WeeklyLedger-data")){
            String[] parts=pair.split(":");
            GitHubScope scope=new GitHubScope("example",parts[0]);
            String repo=base+parts[1];
            assert scope.allows("GET",repo);
            assert scope.allows("GET",repo+"/contents/test?ref=main");
            assert scope.allows("PUT",repo+"/contents/test")==!List.of("life","weekly").contains(parts[0]);
            assert !scope.allows("POST",repo+"/hooks");
            assert !scope.allows("DELETE",repo+"/contents/1");
            assert !scope.allows("GET",repo+"-other");
            assert !scope.allows("GET",repo.replace("example","other"));
            assert !scope.allows("GET",repo.replace(".com",".com.evil.test"));
            assert !scope.allows("GET",repo.replace(".com",".com@evil.test"));
            assert !scope.allows("GET",repo+"/../other");
            assert !scope.allows("GET",repo+"/%2E%2e/other");
            assert !scope.commit("POST","https://api.github.com/graphql","example/Other");
            assert scope.commit("POST","https://api.github.com/graphql","example/FinanceLedger-Data")==parts[0].equals("finance");
        }
        System.out.println("GitHub per-repo boundaries and signed -> anonymous index fallback OK");
    }
    static void remoteChecks(Path root)throws Exception{
        credentials();
        byte[] zip=fixture(root,"",false,"main");
        List<String> calls=new ArrayList<>();
        WebAssets.Tree noIndex=data->{throw new AssertionError("no response");};
        WebAssets.Remote limited=new WebAssets.Remote("example",(url,limit)->{
            calls.add(url);
            if(url.startsWith("https://api.github.com/"))throw new IOException("status 403");
            assert url.equals("https://codeload.github.com/example/Ledger/zip/refs/heads/main");
            return zip;
        },noIndex);
        Map<String,String> tree=new HashMap<>();
        for(String key:List.of("finance","life","time","learn","weekly")){
            Map<String,String> ids=limited.ids(key);
            tree.putAll(ids);
            WebAssets item=WebAssets.sync(key,ids,null,manifest,adapter,limited.downloads(true));
            assert item.page(key+"/index.html")!=null;
            assert WebAssets.sync(key,ids,item,manifest,adapter,limited.downloads(false))==item;
        }
        assert calls.size()==2:calls;
        calls.clear();
        WebAssets.Remote mixed=new WebAssets.Remote("example",(url,limit)->{
            calls.add(url);
            if(url.contains("api.github.com"))return new byte[0];
            if(url.contains("raw.githubusercontent.com"))return new byte[]{1};
            return zip;
        },raw->tree);
        Map<String,String> ids=mixed.ids("life");
        assert ids.keySet().stream().allMatch(n->n.startsWith("life/"));
        WebAssets item=WebAssets.sync("life",ids,null,manifest,adapter,mixed.downloads(false));
        assert calls.size()==3&&item.page("finance/index.html")==null;
        assert mixed.ids("time").containsKey("time/index.html")&&calls.size()==3;
        ids.put("life/index.html","0".repeat(40));
        try{
            WebAssets.sync("life",ids,null,manifest,adapter,mixed.downloads(true));
            throw new AssertionError("archive bypassed the original blob ID");
        }catch(IOException expected){}
        byte[] partial=fixture(root,"life/index.html",false,"main");
        WebAssets.Remote missing=new WebAssets.Remote("example",(url,limit)->{
            if(url.contains("api.github.com"))throw new java.net.SocketTimeoutException();
            return partial;
        },noIndex);
        try{
            WebAssets.sync("life",missing.ids("life"),null,manifest,adapter,missing.downloads(true));
            throw new AssertionError("incomplete site accepted");
        }catch(IOException expected){}
        assert WebAssets.sync("time",missing.ids("time"),null,manifest,adapter,missing.downloads(true)).page("time/index.html")!=null;
        calls.clear();
        WebAssets.Remote broken=new WebAssets.Remote("example",(url,limit)->{
            calls.add(url);
            if(url.contains("api.github.com"))throw new IOException("status 429");
            return Arrays.copyOf(zip,zip.length-40);
        },noIndex);
        for(String key:List.of("finance","life","time","learn","weekly")){
            try{broken.ids(key);throw new AssertionError("truncation");}
            catch(IOException expected){assert WebAssets.reason(expected).contains("限流");}
        }
        assert calls.size()==2:calls;
        assert !WebAssets.reason(new IOException("sensitive")).contains("sensitive");
        System.out.println("Shared index, limited API, archive fallback, isolation, partial failure and stale files passed.");
    }
    public static void main(String[] args)throws Exception{
        Path root=Path.of(".");
        manifest=Files.readString(root.resolve("android/assets.txt"));
        adapter=Files.readString(root.resolve("android/web/adapter.js"));
        remoteChecks(root);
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
