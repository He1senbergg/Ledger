package cn.ledger.check7;

import android.content.Context;
import android.text.InputType;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.CheckBox;
import android.widget.EditText;
import static cn.ledger.check7.TokenStore.*;

final class TokenSettings {
    private final Context context;
    private final String owner;
    private final String[] keys,names;
    private final TokenStore store;
    private final Runnable changeOwner;
    TokenSettings(Context context,String owner,String[] keys,String[] names,Runnable changeOwner){
        this.context=context;this.owner=owner;this.keys=keys;this.names=names;this.changeOwner=changeOwner;
        store=new TokenStore(context,owner);
    }
    void show(){
        LedgerDialog d=new LedgerDialog(context,"GitHub · "+owner,null);
        d.explain("共享 Token 用于刷新网页和连接五个账本。默认优先沿用各账本已保存的 Token，未配置时才使用共享。");
        d.choice(store.has(SHARED)?"共享 Token · 已设置":"设置共享 Token",true,()->edit(SHARED,"共享"));
        d.choice("分账本设置",false,this::books);
        d.choice("切换仓库所有者",false,changeOwner);
        d.cancelButton();d.show();
    }
    private void books(){
        LedgerDialog d=new LedgerDialog(context,"分账本设置",null);
        d.explain("自动优先沿用网页配置。选择「仅网页」可关闭该账本的 App 授权。学习只读模式始终单独连接。");
        for(int i=0;i<keys.length;i++){
            String site=keys[i],name=names[i],mode=store.mode(site);
            String label=AUTO.equals(mode)?"自动":WEB.equals(mode)?"仅网页":OWN.equals(mode)?"独立":"共享";
            d.choice(name+" · "+label,false,()->book(site,name));
        }
        d.acknowledge("返回",this::show);d.show();
    }
    private void book(String site,String name){
        LedgerDialog d=new LedgerDialog(context,name,null);
        d.explain("切换不删除已保存的 Token。网页内断开后，可在这里重新选择连接方式。");
        d.choice("自动 · 网页优先",AUTO.equals(store.mode(site)),()->select(site,AUTO));
        if(store.has(SHARED))d.choice("使用共享 Token",SHARED.equals(store.mode(site)),()->select(site,SHARED));
        if(store.has(site))d.choice("使用已存独立 Token",OWN.equals(store.mode(site)),()->select(site,OWN));
        d.choice(store.has(site)?"管理独立 Token":"设置独立 Token",false,()->edit(site,name));
        d.choice("仅网页 · 不使用 App Token",WEB.equals(store.mode(site)),()->select(site,WEB));
        d.acknowledge("返回",this::books);d.show();
    }
    private void select(String site,String mode){store.select(site,mode);books();}
    private void edit(String slot,String label){
        boolean shared=slot.equals(SHARED);
        LedgerDialog d=new LedgerDialog(context,label+" Token",null);
        d.explain("仅在本机加密保存，不回显。请按需授权可信仓库，账本可能自动同步。"+(shared?"共享 Token 也用于检查网页版本。":"保存后仅此账本使用。"));
        EditText token=d.field("GitHub Token",store.has(slot)?"输入新 Token 以替换":"粘贴 Token",
            InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        token.setSaveEnabled(false);token.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        token.setImeOptions(token.getImeOptions()|EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        d.setOnDismissListener(ignored->token.getText().clear());
        CheckBox all=new CheckBox(d.getContext());
        if(shared){
            AppTheme theme=AppTheme.of(context);
            all.setText("一键应用到全部账本");
            all.setTextSize(16);all.setTextColor(theme.ink);
            all.setButtonTintList(android.content.res.ColorStateList.valueOf(theme.green));
            all.setMinHeight(Math.round(48*context.getResources().getDisplayMetrics().density));
            all.setFilterTouchesWhenObscured(true);
            d.content(all);
            d.explain((store.has(slot)?"留空并勾选可沿用已存共享 Token。":"")+"勾选并保存后，五个账本都改用共享 Token。保留独立配置和网页原有令牌。");
        }
        if(store.has(slot))d.danger("移除本机的"+label+" Token",()->{
            LedgerDialog confirm=new LedgerDialog(context,"移除"+label+" Token？",null);
            confirm.explain("保留网页原有 Token 和账本数据。"+(shared?"使用共享的账本将失去 App 授权，网页刷新将使用匿名请求。":"此账本改为仅网页。"));
            confirm.decision("取消","移除",true,()->{store.remove(slot);show();});
            confirm.show();
        });
        d.confirm("保存",()->{
            String value=token.getText().toString().trim();
            boolean applyAll=shared&&all.isChecked();
            boolean reuse=applyAll&&token.length()==0&&store.has(SHARED);
            if(!reuse&&!value.matches("[!-~]{1,1024}")){token.setError("请填写有效 Token，不能含空白");return;}
            if(!store.save(slot,value,applyAll?keys:new String[0])){
                token.setError(reuse?"无法使用已存共享 Token，请重新填写":"本机加密保存失败，请重试");return;
            }
            d.dismiss();
            if(shared&&!applyAll)show();else books();
        });
        d.show();
    }
}
