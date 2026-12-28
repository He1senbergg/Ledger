package cn.ledger.check7;

import android.net.Uri;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import org.json.JSONObject;

/** One origin-bound channel per document. No JavascriptInterface and no API to return a token. */
final class GitHubPort {
    private static final ExecutorService IO=Executors.newFixedThreadPool(4);
    private static final ExecutorService CANCEL=Executors.newSingleThreadExecutor();
    private final Map<Integer,Call> calls=new HashMap<>();
    private WebMessagePort port;
    private static final String COMMIT="mutation($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{oid}}}";

    void close(){
        if(port!=null)port.close();
        port=null;
        for(Call c:calls.values())c.cancel();
        calls.clear();
    }
    void connect(WebView page,String origin,String owner,String site,TokenStore.Access access){
        if(port!=null||access==null||access.secret.isEmpty())return;
        GitHubScope scope=new GitHubScope(owner,site);
        WebMessagePort[] pair=page.createWebMessageChannel();
        port=pair[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback(){
            @Override public void onMessage(WebMessagePort sender,WebMessage msg){
                if(pair[0]!=port)return;
                try{
                    JSONObject data=new JSONObject(msg.getData());
                    int id=data.getInt("id");
                    if(data.optBoolean("cancel")){
                        Call c=calls.remove(id);
                        if(c!=null)c.cancel();
                        return;
                    }
                    if(calls.containsKey(id))return;
                    if(calls.size()>=24){sender.postMessage(new WebMessage("{\"id\":"+id+"}"));return;}
                    Call call=new Call();
                    calls.put(id,call);
                    IO.execute(()->{
                        JSONObject response=new JSONObject();
                        try{
                            response.put("id",id);
                            call.request(scope,access.secret,data,response);
                        }catch(Exception ignored){/* deliver network failure, never exception or credentials */}
                        String json=response.toString();
                        page.post(()->{
                            if(port==pair[0]&&calls.get(id)==call){
                                calls.remove(id);
                                sender.postMessage(new WebMessage(json));
                            }
                        });
                    });
                }catch(Exception ignored){/* malformed messages have no authority */}
            }
        });
        page.postWebMessage(new WebMessage("ledger-github:"+access.id,new WebMessagePort[]{pair[1]}),Uri.parse(origin));
    }

    private static final class Call {
        private volatile boolean cancelled;
        private volatile HttpURLConnection connection;
        void cancel(){
            cancelled=true;
            HttpURLConnection current=connection;
            if(current!=null)CANCEL.execute(current::disconnect);
        }
        private void send(HttpURLConnection c,byte[] bytes)throws IOException{
            try(OutputStream out=c.getOutputStream()){out.write(bytes);}
        }
        private void receive(HttpURLConnection c,int status,JSONObject response)throws Exception{
            try(InputStream input=status>=400?c.getErrorStream():c.getInputStream()){
                if(input!=null)response.put("text",new String(WebAssets.read(input,32000000),StandardCharsets.UTF_8));
            }
        }
        void request(GitHubScope scope,String token,JSONObject data,JSONObject response)throws Exception{
            String url=data.getString("url"),method=data.getString("method"),body=data.optString("body","");
            if(!scope.allows(method,url)){
                if(!"https://api.github.com/graphql".equals(url))return;
                JSONObject operation=new JSONObject(body);
                JSONObject input=operation.getJSONObject("variables").getJSONObject("input");
                JSONObject branch=input.getJSONObject("branch");
                if(!scope.commit(method,url,branch.getString("repositoryNameWithOwner"))||
                    !COMMIT.equals(operation.getString("query"))||!"main".equals(branch.getString("branchName")))return;
                body=new JSONObject().put("query",COMMIT).put("variables",new JSONObject().put("input",input)).toString();
            }
            if(cancelled||token.isEmpty())return;
            HttpURLConnection c=(HttpURLConnection)new URL(url).openConnection();
            connection=c;
            try{
                if(cancelled)return;
                c.setInstanceFollowRedirects(false);c.setUseCaches(false);
                c.setConnectTimeout(10000);c.setReadTimeout(30000);
                c.setRequestMethod(method);
                c.setRequestProperty("User-Agent","Ledger-Android");
                c.setRequestProperty("Authorization","Bearer "+token);
                c.setRequestProperty("Accept",data.optBoolean("raw")?"application/vnd.github.raw+json":"application/vnd.github+json");
                String version=data.optString("version");
                if(version.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}"))c.setRequestProperty("X-GitHub-Api-Version",version);
                if(!"GET".equals(method)){
                    byte[] bytes=body.getBytes(StandardCharsets.UTF_8);
                    c.setRequestProperty("Content-Type","application/json");
                    c.setDoOutput(true);c.setFixedLengthStreamingMode(bytes.length);
                    if(cancelled)return;
                    send(c,bytes);
                }
                int status=c.getResponseCode();
                if(status<200||status>=300&&status<400)return;
                receive(c,status,response);
                response.put("remaining",c.getHeaderField("X-RateLimit-Remaining"));
                response.put("status",status);
            }finally{connection=null;c.disconnect();}
        }
    }
}
