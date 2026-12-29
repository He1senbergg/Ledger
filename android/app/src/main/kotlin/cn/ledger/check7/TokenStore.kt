package cn.ledger.check7

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** No migration of WebView storage. One Android Keystore key, separate authenticated slots. */
class TokenStore {
    private val prefs: SharedPreferences
    private val prefix: String

    constructor(context: Context, owner: String) {
        prefs = context.getSharedPreferences(ALIAS, Context.MODE_PRIVATE)
        prefix = owner + ":"
    }

    fun mode(site: String): String {
        return prefs.getString(prefix + "mode:" + site, AUTO) ?: AUTO
    }

    fun has(slot: String): Boolean {
        return prefs.contains(prefix + slot)
    }

    private fun choose(edit: SharedPreferences.Editor, site: String, mode: String): SharedPreferences.Editor {
        return edit.putString(prefix + "mode:" + site, mode).putString(prefix + "revision:" + site, UUID.randomUUID().toString())
    }

    fun select(site: String, mode: String) {
        choose(prefs.edit(), site, mode).apply()
    }

    fun remove(slot: String) {
        val edit: SharedPreferences.Editor = (if (slot.equals(SHARED)) prefs.edit() else choose(prefs.edit(), slot, WEB))
        edit.remove(prefix + slot).apply()
    }

    fun save(slot: String, value: String, vararg shareWith: String): Boolean {
        if (shareWith.size > 0 && !SHARED.equals(slot)) return false
        try {
            val edit: SharedPreferences.Editor = prefs.edit()
            if (value.isEmpty()) {
                // Reuse an existing shared credential only after confirming it still decrypts.
                if (shareWith.size == 0 || refresh().isEmpty()) return false
            } else {
                val id: String = UUID.randomUUID().toString()
                val cipher: Cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.ENCRYPT_MODE, key(true) ?: return false)
                cipher.updateAAD((prefix + slot + ":" + id).toByteArray(StandardCharsets.UTF_8))
                val sealed: String = id + ":" + encode(cipher.getIV()) + ":" + encode(cipher.doFinal(value.toByteArray(StandardCharsets.UTF_8)))
                edit.putString(prefix + slot, sealed)
                if (!SHARED.equals(slot)) choose(edit, slot, OWN)
            }
            // One preferences transaction. Only the bindings change, never the individual secrets.
            for (site in shareWith) choose(edit, site, SHARED)
            return edit.commit()
        } catch (ignored: Exception) {
            return false
        }
    }

    class Access {
        val id: String
        val secret: String
        val automatic: Boolean

        constructor(id: String, secret: String, automatic: Boolean) {
            this.id = id
            this.secret = secret
            this.automatic = automatic
        }
    }

    private fun read(slot: String, revision: String, automatic: Boolean): Access? {
        val sealed: String? = prefs.getString(prefix + slot, null)
        if (sealed == null) return null
        try {
            val parts = sealed.split(':')
            val cipher: Cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(false) ?: return null, GCMParameterSpec(128, Base64.decode(parts[1], Base64.NO_WRAP)))
            cipher.updateAAD((prefix + slot + ":" + parts[0]).toByteArray(StandardCharsets.UTF_8))
            val token = String(cipher.doFinal(Base64.decode(parts[2], Base64.NO_WRAP)), StandardCharsets.UTF_8)
            return Access(parts[0] + revision, token, automatic)
        } catch (ignored: Exception) {
            return null
        }
    }

    fun resolve(site: String): Access? {
        val mode: String = mode(site)
        if (WEB.equals(mode)) return null
        var slot: String = SHARED
        if (OWN.equals(mode)) slot = site
        val revision: String = prefs.getString(prefix + "revision:" + site, "").orEmpty()
        val selected: Access? = read(slot, revision, AUTO.equals(mode))
        if (selected == null && !AUTO.equals(mode)) return Access("unavailable", "", false)
        return selected
    }

    fun refresh(): String {
        val access: Access? = read(SHARED, "", false)
        return (if (access == null) "" else access.secret)
    }

    companion object {
        const val SHARED: String = "shared"
        const val AUTO: String = "auto"
        const val WEB: String = "web"
        const val OWN: String = "own"
        private const val ALIAS: String = "ledger.github.v1"

        @Synchronized
        private fun key(create: Boolean): SecretKey? {
            val store: KeyStore = KeyStore.getInstance("AndroidKeyStore")
            store.load(null)
            val key: SecretKey? = (store.getKey(ALIAS, null) as SecretKey?)
            if (key != null || !create) return key
            val generator: KeyGenerator = KeyGenerator.getInstance("AES", "AndroidKeyStore")
            generator.init(KeyGenParameterSpec.Builder(ALIAS, (KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
            return generator.generateKey()
        }

        private fun encode(bytes: ByteArray): String {
            return Base64.encodeToString(bytes, Base64.NO_WRAP)
        }
    }
}
