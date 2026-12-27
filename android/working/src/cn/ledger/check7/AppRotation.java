package cn.ledger.check7;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.view.Surface;

/** App-local orientation; never writes Android's global rotation setting. */
final class AppRotation {
    private static final String PREFS="ledger_display";
    private static final String KEY="screen_rotation";

    private AppRotation(){}

    private static SharedPreferences prefs(Context context){
        return context.getSharedPreferences(PREFS,Context.MODE_PRIVATE);
    }

    private static int mode(Context context){
        int value=prefs(context).getInt(KEY,ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        switch(value){
            case ActivityInfo.SCREEN_ORIENTATION_SENSOR:
            case ActivityInfo.SCREEN_ORIENTATION_PORTRAIT:
            case ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE:
            case ActivityInfo.SCREEN_ORIENTATION_REVERSE_PORTRAIT:
            case ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE:
                return value;
            default:
                return ActivityInfo.SCREEN_ORIENTATION_PORTRAIT;
        }
    }

    static boolean locked(Context context){
        return mode(context)!=ActivityInfo.SCREEN_ORIENTATION_SENSOR;
    }

    // Only the activity that owns the five WebViews opts in. TimePunch also extends Ledger.
    static void restore(Ledger activity){
        if(activity instanceof TimePunch)return;
        int desired=mode(activity);
        if(activity.getRequestedOrientation()!=desired)activity.setRequestedOrientation(desired);
    }

    static int fixedDirection(int orientation,int rotation){
        if(orientation==Configuration.ORIENTATION_LANDSCAPE){
            if(rotation==Surface.ROTATION_270||rotation==Surface.ROTATION_180)
                return ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE;
            return ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE;
        }
        // A naturally landscape display normally reaches portrait at ROTATION_270.
        if(rotation==Surface.ROTATION_180||rotation==Surface.ROTATION_90)
            return ActivityInfo.SCREEN_ORIENTATION_REVERSE_PORTRAIT;
        return ActivityInfo.SCREEN_ORIENTATION_PORTRAIT;
    }

    @SuppressWarnings("deprecation")  // API 29 support.
    static void toggle(Activity activity){
        int next;
        if(locked(activity)){
            next=ActivityInfo.SCREEN_ORIENTATION_SENSOR;
        }else{
            next=fixedDirection(activity.getResources().getConfiguration().orientation,
                    activity.getWindowManager().getDefaultDisplay().getRotation());
        }
        prefs(activity).edit().putInt(KEY,next).apply();
        activity.setRequestedOrientation(next);
    }
}
