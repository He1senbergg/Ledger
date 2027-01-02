package cn.ledger.check7

import android.content.Context
import android.net.Uri
import android.webkit.*
import java.io.*
import java.nio.charset.StandardCharsets
import java.util.*

internal fun Context.bundled(filename: String): String {
    getAssets().open(filename).use { input ->
        return String(WebAssets.read(input, 3000000), StandardCharsets.UTF_8)
    }
}

internal fun Context.cache(user: String, key: String): android.util.AtomicFile {
    return android.util.AtomicFile(File(getNoBackupFilesDir(), "web/" + user + "/" + key + ".zip"))
}

internal fun Context.readCache(file: android.util.AtomicFile, key: String?): WebAssets {
    DataInputStream(file.openRead()).use { input ->
        val sha: String = input.readUTF()
        return WebAssets.load(WebAssets.read(input, if (key == "atlas") WebAssets.ARCHIVE_LIMIT else 6000000), sha, bundled("mobile/assets.txt"), bundled("mobile/adapter.js"), key)
    }
}

internal fun WebView.configureLedger() {
    // WebView timers are process-wide. The main task may already be stopped.
    resumeTimers()
    settings.setJavaScriptEnabled(true)
    settings.setDomStorageEnabled(true)
    settings.setAllowFileAccess(false)
    settings.setAllowContentAccess(false)
    settings.setSaveFormData(false)
    settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW)
}

/** The UI and the off-screen clock must share the same owner origin and request policy. */
internal open class LedgerPages(
    private val context: Context,
    val base: String,
    val key: String,
    val user: String,
    val version: WebAssets?,
    private val punch: Boolean = false
) : WebViewClient() {
    @Volatile
    var access: TokenStore.Access? = null
        private set

    companion object {
        fun origin(context: Context, owner: String, key: String): String {
            val prefs = context.getSharedPreferences(Ledger::class.java.simpleName, 0)
            var space: String? = prefs.getString("space:" + owner, null)
            if (space == null) {
                space = UUID.randomUUID().toString()
                prefs.edit().putString("space:" + owner, space).apply()
            }
            return "https://" + key + "." + space + ".appassets.androidplatform.net"
        }
    }

    protected open fun openStream(name: String): InputStream? = null

    private fun deny(): WebResourceResponse {
        return WebResourceResponse("text/plain", "utf-8", 403, "Blocked", Collections.emptyMap(), ByteArrayInputStream(ByteArray(0)))
    }

    override fun shouldInterceptRequest(w: WebView, r: WebResourceRequest): WebResourceResponse? {
        val u: Uri = r.getUrl()
        val host = u.getAuthority() ?: return deny()
        if (!"https".equals(u.getScheme())) return deny()
        if (!r.isForMainFrame() && !user.isEmpty() && "api.github.com".equals(host)) {
            if (key == "atlas") return deny()
            if ("finance".equals(key)) {
                val url: String = u.getPath()?.lowercase(Locale.ROOT) ?: return deny()
                val repo: String = "/repos/" + user + "/financeledger-data"
                if (!url.equals(repo) && !url.startsWith(repo + "/") && !url.equals("/graphql")) return deny()
            }
            return null
        }
        if (!r.isForMainFrame() && "finance".equals(key) && "api.frankfurter.dev".equals(host) && "GET".equals(r.getMethod())) return null
        if (key == "atlas" && !r.isForMainFrame() && r.method == "GET" && u.fragment == null) {
            if (host in setOf("tiles.maps.eox.at", "a.tiles.maps.eox.at", "b.tiles.maps.eox.at",
                    "c.tiles.maps.eox.at", "d.tiles.maps.eox.at") && u.encodedPath == "/wms/" &&
                u.encodedQuery?.matches(Regex("""service=WMS&request=GetMap&version=1\.1\.1&layers=s2cloudless&styles=&format=image/jpeg&srs=EPSG:4326&bbox=(-?[0-9]{1,3}\.[0-9]{3},){3}-?[0-9]{1,3}\.[0-9]{3}&width=(1024|2048)&height=(1024|2048)""")) == true) return null
            if (host == "elevation-tiles-prod.s3.amazonaws.com" && u.query == null &&
                u.encodedPath?.matches(Regex("""/terrarium/([89]|1[012])/[0-9]{1,4}/[0-9]{1,4}\.png""")) == true) return null
        }
        val path: String? = u.getPath()
        val layoutFile: Boolean = "/mobile/header.js".equals(path) || "/mobile/header.css".equals(path)
        if (!base.equals("https://" + host) || path == null) return deny()
        val name = path.removePrefix("/")
        if (!layoutFile && !WebAssets.accepts(key, name)) return deny()
        try {
            if (WebAssets.streamed(name)) {
                val binary = name.endsWith(".bin")
                val data = if (version == null) (openStream(name) ?: return deny()) else version.stream(name) ?: return deny()
                return WebResourceResponse(if (binary) "application/octet-stream" else "text/javascript",
                    if (binary) null else "UTF-8", 200, "OK", mapOf("Cache-Control" to "no-store"), data)
            }
            var s: String? = (if (layoutFile || version == null) context.bundled(name) else version.page(name))
            if (s == null) return deny()
            if (name.equals(key + "/index.html")) {
                val layout = "<link rel='stylesheet' href='/mobile/header.css'><script defer src='/mobile/header.js'></script>"
                if (r.isForMainFrame()) {
                    access = (if (user.isEmpty() || ("learn".equals(key) && "1".equals(u.getQueryParameter("readonly")))) null else TokenStore(context, user).resolve(key))
                    val resolved = access
                    if (resolved != null) {
                        val script: String = context.bundled("mobile/credentials.js").replace("@@SITE@@", "'" + key + "'").replace("@@REVISION@@", "'" + resolved.id + "'").replace("@@AUTO@@", resolved.automatic.toString())
                        s = WebAssets.once(s, "<head>", "<head><script>" + script + "</script>")
                    }
                }
                val end: Int = s.lastIndexOf("</head>")
                s = (if (end < 0) s + layout else s.substring(0, end) + layout + s.substring(end))
            }
            if (punch && "time/app.mjs".equals(name)) s += "\n" + context.bundled("mobile/punch.js")
            s = s.replace("@@OWNER@@", (if (user.isEmpty()) "local-only" else user))
            val type: String = (if (path.endsWith(".html")) "text/html" else (if (path.endsWith(".css")) "text/css" else (if (path.endsWith(".svg")) "image/svg+xml" else (if (path.endsWith(".webmanifest")) "application/manifest+json" else "text/javascript"))))
            val headers: MutableMap<String,String> = HashMap()
            headers.put("Cache-Control", "no-store")
            headers.put("Referrer-Policy", "no-referrer")
            headers.put("Content-Security-Policy", if (key == "atlas")
                "default-src 'none'; script-src 'self' 'unsafe-inline'; worker-src 'self'; connect-src 'self' https://tiles.maps.eox.at https://a.tiles.maps.eox.at https://b.tiles.maps.eox.at https://c.tiles.maps.eox.at https://d.tiles.maps.eox.at https://elevation-tiles-prod.s3.amazonaws.com; img-src 'self' data:; media-src blob:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'"
            else "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src https://api.github.com https://api.frankfurter.dev; img-src 'self' blob: data:; frame-src blob:; object-src 'none'; base-uri 'none'; form-action 'none'")
            return WebResourceResponse(type, "UTF-8", 200, "OK", headers, ByteArrayInputStream(s.toByteArray(StandardCharsets.UTF_8)))
        } catch (e: IOException) {
            return deny()
        }
    }
}
