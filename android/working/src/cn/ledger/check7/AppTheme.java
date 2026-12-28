package cn.ledger.check7;

import android.app.Activity;
import android.content.Context;
import android.content.res.Configuration;
import android.view.View;
import android.view.Window;

/** One app-local choice. Keep the system uiMode intact, even when overriding it. */
final class AppTheme {
    enum Mode {
        SYSTEM("随系统"), DAY("日间"), NIGHT("夜间");
        final String label;
        Mode(String label){this.label=label;}
        Mode next(){
            if(this==SYSTEM)return DAY;
            if(this==DAY)return NIGHT;
            return SYSTEM;
        }
        boolean dark(boolean systemNight){
            if(this==SYSTEM)return systemNight;
            return this==NIGHT;
        }
    }

    private static final String PREF="appearance";
    static Mode mode(Context context){
        String value=context.getSharedPreferences(PREF,0).getString("mode","");
        for(Mode mode:Mode.values())if(mode.name().equals(value))return mode;
        return Mode.SYSTEM;
    }
    static void cycle(Context context){
        Mode next=mode(context).next();
        context.getSharedPreferences(PREF,0).edit().putString("mode",next.name()).apply();
    }
    static AppTheme of(Context context){
        return resolve(context,context.getResources().getConfiguration());
    }
    static AppTheme resolve(Context context,Configuration config){
        boolean systemNight=(config.uiMode&Configuration.UI_MODE_NIGHT_MASK)==Configuration.UI_MODE_NIGHT_YES;
        return new AppTheme(mode(context),systemNight);
    }
    static int dialog(Context context){
        return of(context).night?android.R.style.Theme_Material_Dialog_NoActionBar
                :android.R.style.Theme_Material_Light_Dialog_NoActionBar;
    }

    final Mode mode;
    final boolean night;
    final int surface,card,ink,muted,green,pale,line,danger;
    private static final int[] DAY_COLORS={0xff963e32,0xff126457,0xff265b89,0xff855492,0xff695528};
    private static final int[] NIGHT_COLORS={0xffffaa97,0xff8adabd,0xffa5cbfa,0xffdbb0ef,0xffe6ca88};

    AppTheme(Mode mode,boolean systemNight){
        this.mode=mode;
        night=mode.dark(systemNight);
        surface=pick(0xfff6f7f5,0xff101816);
        card=pick(0xffffffff,0xff1b2825);
        ink=pick(0xff172c29,0xffe9f4f0);
        muted=pick(0xff536260,0xffb0c5bf);
        green=pick(0xff126457,0xff8adabd);
        pale=pick(0xffe6f4ee,0xff29433c);
        line=pick(0xffe1e7e4,0xff344741);
        danger=pick(0xffa43d33,0xffffa994);
    }
    int pick(int light,int dark){return night?dark:light;}
    int accent(int index){return (night?NIGHT_COLORS:DAY_COLORS)[index];}

    void apply(Activity activity){
        // WebView derives prefers-color-scheme from the Activity's isLightTheme.
        activity.setTheme(night?R.style.AppNight:R.style.App);
        Window window=activity.getWindow();
        window.setStatusBarColor(surface);
        window.setNavigationBarColor(surface);
        View decor=window.getDecorView();
        int flags=decor.getSystemUiVisibility();
        int light=View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        decor.setSystemUiVisibility(night?flags&~light:flags|light);
    }
}
