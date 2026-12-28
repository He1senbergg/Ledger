package cn.ledger.check7;

import android.app.Dialog;
import android.content.Context;
import android.content.res.*;
import android.graphics.*;
import android.graphics.drawable.*;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.widget.*;

/** Compact Ledger form. Content can scroll in landscape or above the keyboard. */
final class LedgerDialog extends Dialog {
    private final AppTheme theme;
    private final int INK,GREEN,MUTED;
    private final LinearLayout body;
    private final ScrollView scroll;

    LedgerDialog(Context context,String title,ImageView preview){
        super(context,AppTheme.dialog(context));
        theme=AppTheme.of(context);
        INK=theme.pick(0xff153e35,theme.ink);
        GREEN=theme.green;
        MUTED=theme.pick(0xff526860,theme.muted);
        Context ctx=getContext();
        setTitle(title);
        body=new LinearLayout(ctx);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(22),dp(22),dp(22),dp(20));
        LinearLayout header=new LinearLayout(ctx);
        header.setGravity(Gravity.CENTER_VERTICAL);
        if(preview!=null){
            preview.setBackground(round(theme.pick(0xfff1f5f3,theme.pale),12));
            preview.setClipToOutline(true);
            header.addView(preview,dp(46),dp(46));
        }
        TextView heading=text(title,21,INK,true);
        heading.setPaddingRelative(preview==null?0:dp(12),0,0,0);
        heading.setAccessibilityHeading(true);
        header.addView(heading,new LinearLayout.LayoutParams(0,-2,1));
        body.addView(header);
        scroll=new ScrollView(ctx){
            @Override protected void onConfigurationChanged(Configuration config){
                super.onConfigurationChanged(config);
                post(LedgerDialog.this::resize);
            }
        };
        scroll.setVerticalScrollBarEnabled(false);
        scroll.addView(body);
        setContentView(scroll);
        setCanceledOnTouchOutside(true);
        Window w=getWindow();
        w.setBackgroundDrawable(round(theme.card,24));
        w.getDecorView().setForceDarkAllowed(false);
        w.setDimAmount(.34f);
        w.setElevation(dp(12));
        w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
                |WindowManager.LayoutParams.SOFT_INPUT_STATE_HIDDEN);
        resize();
    }
    private void resize(){
        int width=getContext().getResources().getDisplayMetrics().widthPixels;
        getWindow().setLayout(Math.min(dp(420),width-dp(32)),WindowManager.LayoutParams.WRAP_CONTENT);
    }
    private int dp(int n){return Math.round(n*getContext().getResources().getDisplayMetrics().density);}
    private GradientDrawable round(int color,int radius){
        GradientDrawable d=new GradientDrawable();
        d.setColor(color);d.setCornerRadius(dp(radius));return d;
    }
    private TextView text(String value,int sp,int color,boolean bold){
        TextView t=new TextView(getContext());
        t.setText(value);t.setTextColor(color);t.setTextSize(sp);
        if(bold)t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setLineSpacing(dp(3),1);
        return t;
    }
    private void add(View v,int top){
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);
        p.topMargin=dp(top);
        body.addView(v,p);
    }
    void explain(String value){add(text(value,14,MUTED,false),10);}
    void content(View view){add(view,14);}
    void option(String title,boolean danger,Runnable action){
        add(button(title,danger?theme.pick(0xfffcefeb,0xff4c2b2a):theme.pick(0xffedf4f0,theme.pale),danger?theme.danger:INK,
                ()->{dismiss();action.run();}),10);
    }
    EditText field(String label,String hint,int inputType){
        TextView caption=text(label,14,INK,true);
        add(caption,18);
        EditText edit=new EditText(getContext());
        edit.setId(View.generateViewId());
        caption.setLabelFor(edit.getId());
        edit.setSingleLine();edit.setInputType(inputType);
        edit.setHint(hint);edit.setHintTextColor(theme.pick(0xff697e77,theme.muted));
        edit.setTextColor(INK);edit.setTextSize(16);
        edit.setMinHeight(dp(50));edit.setPadding(dp(14),dp(10),dp(14),dp(10));
        edit.setBackgroundTintList(null);
        StateListDrawable outline=new StateListDrawable();
        for(boolean focus:new boolean[]{true,false}){
            GradientDrawable fill=round(focus?theme.card:theme.pick(0xfff5f8f6,theme.surface),13);
            fill.setStroke(dp(1),focus?GREEN:theme.pick(0xffdce6e1,theme.line));
            outline.addState(focus?new int[]{android.R.attr.state_focused}:new int[0],fill);
        }
        edit.setBackground(outline);
        edit.setImeOptions(EditorInfo.IME_ACTION_DONE|EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        add(edit,6);
        return edit;
    }
    private Button button(String title,int bg,int color,Runnable onClick){
        Button b=new Button(getContext());
        b.setText(title);b.setTextSize(15);b.setTextColor(color==Color.WHITE?theme.pick(Color.WHITE,0xff102b24):color);
        b.setTypeface(Typeface.DEFAULT_BOLD);b.setAllCaps(false);
        b.setStateListAnimator(null);b.setBackgroundTintList(null);
        b.setMinWidth(0);b.setMinimumWidth(0);b.setMinHeight(dp(48));
        b.setPadding(dp(8),dp(10),dp(8),dp(10));
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(bg==GREEN?0x30ffffff:0x15126457),
                round(bg,14),round(Color.WHITE,14)));
        b.setFilterTouchesWhenObscured(true);
        b.setOnClickListener(v->{if(isShowing())onClick.run();});
        return b;
    }
    void confirm(String title,Runnable submit){
        buttons("取消",this::cancel,title,false,submit);
    }
    void decision(String back,String yes,boolean danger,Runnable action){
        buttons(back,this::cancel,yes,danger,()->{dismiss();action.run();});
    }
    void acknowledge(String label,Runnable action){
        add(button(label,GREEN,Color.WHITE,()->{dismiss();action.run();}),20);
    }
    void buttons(String back,Runnable decline,String yes,boolean danger,Runnable accept){
        LinearLayout row=new LinearLayout(getContext());
        row.setBaselineAligned(false);
        row.addView(button(back,theme.pick(0xffedf4f0,theme.pale),INK,decline),new LinearLayout.LayoutParams(0,-1,1));
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-1,1.42f);
        p.setMarginStart(dp(10));
        row.addView(button(yes,danger?theme.danger:GREEN,Color.WHITE,accept),p);
        add(row,20);
    }
    void choice(String title,boolean primary,Runnable action){
        Button item=button(title,primary?GREEN:theme.pick(0xffedf4f0,theme.pale),primary?Color.WHITE:INK,()->{
            dismiss();action.run();
        });
        add(item,primary?18:10);
    }
    void danger(String title,Runnable action){
        add(button(title,Color.TRANSPARENT,theme.danger,()->{dismiss();action.run();}),6);
    }
    void cancelButton(){
        add(button("取消",Color.TRANSPARENT,MUTED,this::cancel),0);
    }
}
