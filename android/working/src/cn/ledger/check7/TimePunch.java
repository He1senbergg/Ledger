package cn.ledger.check7;

import android.content.SharedPreferences;
import android.os.Bundle;
import android.webkit.WebView;
import android.widget.Toast;

/** Non-exported shortcut target. No action, time or account is accepted from other apps. */
public final class TimePunch extends Ledger {
    private long at;
    private String field;

    @Override public SharedPreferences getPreferences(int mode){
        // Use the same owner and per-owner WebView origin as Ledger.
        return getSharedPreferences(Ledger.class.getSimpleName(),mode);
    }

    @Override public void onCreate(Bundle saved){
        at=System.currentTimeMillis();
        String action=getIntent().getAction();
        if(saved==null && (getIntent().getFlags() & android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)==0){
            if("cn.ledger.check7.CLOCK_IN".equals(action))field="start";
            if("cn.ledger.check7.CLOCK_OUT".equals(action))field="end";
        }
        super.onCreate(saved);
        if(!isFinishing()&&field!=null)
            Toast.makeText(this,"start".equals(field)?"正在登记上班时间…":"正在登记下班时间…",Toast.LENGTH_SHORT).show();
    }

    void dispatchOnce(WebView page){
        if(field==null||isFinishing())return;
        String js="window.ledgerPunch?.('"+field+"',"+at+")===true";
        field=null; // Never replay on reload, history navigation or activity recreation.
        page.evaluateJavascript(js,result->{
            if(!"true".equals(result)&&!isFinishing())
                Toast.makeText(this,"未能启动打卡，请在工时账本核对",Toast.LENGTH_LONG).show();
        });
    }
}
