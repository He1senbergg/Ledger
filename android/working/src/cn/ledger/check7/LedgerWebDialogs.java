package cn.ledger.check7;

import android.app.Activity;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.EditText;

/** Resolve exactly one JS result, including on back, outside tap and WebView teardown. */
final class LedgerWebDialogs extends WebChromeClient {
    private final Activity host;
    private final String origin,book;
    private LedgerDialog dialog;
    private JsResult pending;
    private boolean closed;

    LedgerWebDialogs(Activity host,String origin,String book){
        this.host=host;this.origin=origin;this.book=book;
    }
    @Override public boolean onJsAlert(WebView view,String url,String message,JsResult result){
        return show(url,"提示",message,result,null,true,false);
    }
    @Override public boolean onJsConfirm(WebView view,String url,String message,JsResult result){
        boolean destructive=message.contains("删除")||message.contains("清空")||message.contains("丢弃")||message.contains("覆盖");
        return show(url,"确认操作",message,result,null,false,destructive);
    }
    @Override public boolean onJsPrompt(WebView view,String url,String message,String initial,JsPromptResult result){
        return show(url,"输入",message,result,initial==null?"":initial,false,false);
    }
    @Override public boolean onJsBeforeUnload(WebView view,String url,String message,JsResult result){
        return show(url,"离开页面？",message,result,null,false,true);
    }
    private boolean show(String url,String title,String message,JsResult result,String initial,
                         boolean alert,boolean danger){
        if(closed||pending!=null||host.isFinishing()||host.isDestroyed()||url==null||
                !(url.equals(origin)||url.startsWith(origin+"/"))){
            result.cancel();
            return true;
        }
        LedgerDialog d=new LedgerDialog(host,book+" · "+title,null);
        pending=result;dialog=d;
        d.explain(message);
        EditText input=initial==null?null:d.field("内容","",InputType.TYPE_CLASS_TEXT);
        if(input!=null){
            input.setSaveEnabled(false);
            input.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
            input.setText(initial);input.selectAll();
        }
        Runnable accept=()->resolve(d,true,input);
        if(alert)d.acknowledge("知道了",accept);
        else d.decision("取消","确定",danger,accept);
        d.setOnDismissListener(ignored->resolve(d,false,null));
        try{d.show();}
        catch(WindowManager.BadTokenException e){resolve(d,false,null);}
        return true;
    }
    private void resolve(LedgerDialog d,boolean accepted,EditText input){
        if(d!=dialog||pending==null)return;
        JsResult result=pending;
        pending=null;dialog=null;
        if(!accepted||closed||host.isFinishing()||host.isDestroyed())result.cancel();
        else if(input!=null)((JsPromptResult)result).confirm(input.getText().toString());
        else result.confirm();
    }
    void close(){
        closed=true;
        if(dialog!=null){
            LedgerDialog d=dialog;
            resolve(d,false,null);
            d.dismiss();
        }
    }
}
