package cn.ledger.check7;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** No migration of WebView storage. One Android Keystore key, separate authenticated slots. */
final class TokenStore {
    static final String SHARED="shared", AUTO="auto", WEB="web", OWN="own";
    private static final String ALIAS="ledger.github.v1";
    private final SharedPreferences prefs;
    private final String prefix;
    TokenStore(Context context,String owner){
        prefs=context.getSharedPreferences(ALIAS,Context.MODE_PRIVATE);
        prefix=owner+":";
    }
    private static synchronized SecretKey key(boolean create)throws Exception{
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        SecretKey key=(SecretKey)store.getKey(ALIAS,null);
        if(key!=null||!create)return key;
        KeyGenerator generator=KeyGenerator.getInstance("AES","AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }
    String mode(String site){return prefs.getString(prefix+"mode:"+site,AUTO);}
    boolean has(String slot){return prefs.contains(prefix+slot);}
    private SharedPreferences.Editor choose(String site,String mode){
        return prefs.edit().putString(prefix+"mode:"+site,mode)
            .putString(prefix+"revision:"+site,UUID.randomUUID().toString());
    }
    void select(String site,String mode){choose(site,mode).apply();}
    void remove(String slot){
        SharedPreferences.Editor edit=slot.equals(SHARED)?prefs.edit():choose(slot,WEB);
        edit.remove(prefix+slot).apply();
    }
    private static String encode(byte[] bytes){return Base64.encodeToString(bytes,Base64.NO_WRAP);}
    boolean save(String slot,String value){
        try{
            String id=UUID.randomUUID().toString();
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,key(true));
            cipher.updateAAD((prefix+slot+":"+id).getBytes(StandardCharsets.UTF_8));
            String sealed=id+":"+encode(cipher.getIV())+":"+encode(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)));
            SharedPreferences.Editor edit=slot.equals(SHARED)?prefs.edit():choose(slot,OWN);
            return edit.putString(prefix+slot,sealed).commit();
        }catch(Exception ignored){return false;}
    }
    static final class Access {
        final String id,secret;
        final boolean automatic;
        Access(String id,String secret,boolean automatic){this.id=id;this.secret=secret;this.automatic=automatic;}
    }
    private Access read(String slot,String revision,boolean automatic){
        String sealed=prefs.getString(prefix+slot,null);
        if(sealed==null)return null;
        try{
            String[] parts=sealed.split(":");
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(128,Base64.decode(parts[1],Base64.NO_WRAP)));
            cipher.updateAAD((prefix+slot+":"+parts[0]).getBytes(StandardCharsets.UTF_8));
            String token=new String(cipher.doFinal(Base64.decode(parts[2],Base64.NO_WRAP)),StandardCharsets.UTF_8);
            return new Access(parts[0]+revision,token,automatic);
        }catch(Exception ignored){return null;}
    }
    Access resolve(String site){
        String mode=mode(site);
        if(WEB.equals(mode))return null;
        String slot=SHARED;
        if(OWN.equals(mode))slot=site;
        String revision=prefs.getString(prefix+"revision:"+site,"");
        Access selected=read(slot,revision,AUTO.equals(mode));
        if(selected==null&&!AUTO.equals(mode))return new Access("unavailable","",false);
        return selected;
    }
    String refresh(){
        Access access=read(SHARED,"",false);
        return access==null?"":access.secret;
    }
}
