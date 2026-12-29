package cn.ledger.check7

import android.app.*
import android.content.*
import android.graphics.*
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.*
import android.view.*
import android.webkit.*
import android.widget.*
import java.util.*
import java.io.*
import java.nio.charset.StandardCharsets

open class Ledger : Activity() {
    private lateinit var theme: AppTheme
    private var web: WebView? = null
    private lateinit var webDialogs: LedgerWebDialogs
    private var header: PageHeader? = null
    private val github: GitHubPort = GitHubPort()
    private lateinit var root: LinearLayout
    private var page: Int = -1
    private lateinit var origin: String
    private lateinit var owner: String

    private fun dp(n: Int): Int {
        return Math.round(n * getResources().getDisplayMetrics().density)
    }

    private fun text(s: String, size: Int, color: Int, bold: Boolean): TextView {
        val t = TextView(this)
        t.setText(s)
        t.setTextSize((size).toFloat())
        t.setTextColor(color)
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD)
        t.setGravity(Gravity.CENTER_VERTICAL)
        return t
    }

    private fun column(): LinearLayout {
        val l = LinearLayout(this)
        l.setOrientation(LinearLayout.VERTICAL)
        return l
    }

    private fun action(label: String, color: Int, handler: View.OnClickListener?): TextView {
        val t: TextView = text(label, 15, color, true)
        t.setPadding(dp(14), 0, dp(14), 0)
        t.setMinHeight(dp(48))
        t.setOnClickListener(handler)
        t.setFocusable(true)
        t.setBackgroundResource(android.R.drawable.list_selector_background)
        return t
    }

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        theme = AppTheme.of(this)
        theme.apply(this)
        AppRotation.restore(this)
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        root = column()
        root.setBackgroundColor(theme.surface)
        root.setOnApplyWindowInsetsListener(callback@ { v, i ->
            if (header?.immersive == true) v.setPadding(0, 0, 0, 0)
            else v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom())
            return@callback i
        })
        setContentView(root)
        owner = getPreferences(0).getString("owner", "").orEmpty()
        if (this is TimePunch) {
            if (owner.isEmpty()) {
                message("未打卡，请先在 Ledger 首页设置 GitHub 仓库所有者")
                finish()
                return
            }
            open(KEYS.asList().indexOf("time"))
            return
        }
        val last: Int = (if (b == null) -1 else b.getInt("page", -1))
        when (last) {
            ATLAS -> { home(); openAtlas() }
            in NOTES.indices -> open(last)
            else -> home()
        }
    }

    override protected fun onSaveInstanceState(b: Bundle) {
        super.onSaveInstanceState(b)
        b.putInt("page", page)
    }

    override fun onConfigurationChanged(config: android.content.res.Configuration) {
        super.onConfigurationChanged(config)
        if (::theme.isInitialized && theme.mode == AppTheme.Mode.SYSTEM) updateAppearance(AppTheme.resolve(this, config))
    }

    private val atlasMap by lazy { AtlasMap(File(noBackupFilesDir, "atlas-map"), bundled("mobile/map.txt")) }
    @Volatile private var mapDialog: LedgerDialog? = null
    private var mapVerified = false

    private fun openAtlas() {
        if (checking) {
            message("请等待网页刷新完成")
            return
        }
        if (sites.containsKey("atlas") || mapVerified) open(ATLAS)
        else prepareAtlas(false)
    }

    private fun readAtlasCache(user: String): WebAssets? {
        if (user.isEmpty()) return null
        val stored = cache(user, "atlas")
        if (!stored.baseFile.isFile) return null
        return try {
            readCache(stored, "atlas")
        } catch (_: IOException) {
            null
        } catch (_: RuntimeException) {
            null
        }
    }

    private fun prepareAtlas(restore: Boolean) {
        if (mapDialog != null) return
        val user = owner
        val dialog = LedgerDialog(this, "AtlasLedger · 足迹", null)
        val label = text("正在检查离线地图…", 15, theme.ink, false)
        dialog.content(label)
        dialog.cancelButton()
        dialog.setOnDismissListener { if (mapDialog === dialog) mapDialog = null }
        mapDialog = dialog
        dialog.show()
        FETCH.execute {
            var last = -1
            fun progress(bytes: Int) {
                if (mapDialog !== dialog) throw InterruptedIOException()
                val step = if (bytes < 0) -1 else bytes / 250000
                if (step == last) return
                last = step
                val status = when {
                    bytes < 0 -> "正在校验并保存地图…"
                    bytes == 0 -> "首次使用需下载约 20 MB 地图，完成后可离线打开。"
                    else -> String.format(Locale.ROOT, "正在下载地图 · %.1f MB", bytes / 1000000.0)
                }
                runOnUiThread { if (mapDialog === dialog) label.text = status }
            }
            val previous = if (restore) null else readAtlasCache(user)
            val result = try {
                if (previous == null) atlasMap.prepare(::progress)
                true
            } catch (_: Exception) {
                false
            }
            runOnUiThread {
                if (mapDialog !== dialog || !dialog.isShowing || isDestroyed || isFinishing || owner != user) return@runOnUiThread
                dialog.dismiss()
                mapDialog = null
                if (!result) {
                    val retry = LedgerDialog(this, "离线地图尚未就绪", null)
                    retry.explain("请检查网络连接和可用空间后重试。已保存的足迹和原有页面不会被删除。")
                    retry.decision("稍后", "重试", false) { prepareAtlas(restore) }
                    retry.show()
                    return@runOnUiThread
                }
                if (previous == null) mapVerified = true else sites["atlas"] = previous
                if (restore) restorePage() else open(ATLAS)
            }
        }
    }

    private fun switchAppearance() {
        updateAppearance(AppTheme.of(this))
    }

    private fun updateAppearance(next: AppTheme) {
        if (theme.mode === next.mode && theme.night == next.night) return
        theme = next
        theme.apply(this)
        if (!::root.isInitialized) return
        root.setBackgroundColor(theme.surface)
        if (page < 0) {
            val offset: Int = (if (root.getChildCount() == 0) 0 else root.getChildAt(0).getScrollY())
            root.removeAllViews()
            renderHome(offset)
        } else if (web != null) {
            // Preserve form input and any in-flight refresh or sync.
            web?.setBackgroundColor(theme.surface)
            refresh?.setColorFilter(theme.accent(page))
        }
    }

    private fun home() {
        if (this is TimePunch) {
            finish()
            return
        }
        release()
        page = -1
        root.removeAllViews()
        renderHome(0)
    }

    private fun renderHome(offset: Int) {
        val scroll = ScrollView(this)
        if (offset > 0) scroll.post({  scroll.scrollTo(0, offset) })
        val list: LinearLayout = column()
        list.setPadding(dp(22), dp(32), dp(22), dp(18))
        scroll.addView(list)
        root.addView(scroll)
        refresh = null
        selectSource()
        val heading = LinearLayout(this)
        heading.setGravity(Gravity.CENTER_VERTICAL)
        heading.addView(text("Ledger", 34, theme.ink, true), LinearLayout.LayoutParams(0, -2, 1f))
        refreshAll = action("刷新全部", theme.green, { v -> refreshPages(true) })
        refreshAll?.setBackground(null)
        val icon: android.graphics.drawable.Drawable = requireNotNull(getDrawable(R.drawable.refresh)).mutate()
        icon.setTint(theme.green)
        refreshAll?.setCompoundDrawablesWithIntrinsicBounds(icon, null, null, null)
        refreshAll?.setCompoundDrawablePadding(dp(6))
        heading.addView(refreshAll)
        list.addView(heading)
        updateIcon()
        refreshStatus = text("", 14, theme.pick(0xff516965.toInt(), theme.muted), false)
        refreshStatus?.setPadding(0, dp(4), 0, dp(22))
        list.addView(refreshStatus)
        updateIcon()
        for (i in NOTES.indices) {
            val n: Int = i
            val tile: LinearLayout = column()
            tile.setPadding(dp(20), dp(15), dp(16), dp(15))
            val bg = GradientDrawable()
            bg.setCornerRadius((dp(16)).toFloat())
            bg.setColor(theme.card)
            bg.setStroke(dp(1), theme.line)
            tile.setBackground(bg)
            tile.addView(text(NAMES[i] + "  ›", 19, theme.accent(i), true))
            val detail: TextView = text(NOTES[i], 14, theme.muted, false)
            detail.setPadding(0, dp(4), 0, 0)
            tile.addView(detail)
            tile.setOnClickListener({ v -> open(n) })
            tile.setFocusable(true)
            val lp = LinearLayout.LayoutParams(-1, -2)
            lp.bottomMargin = dp(10)
            list.addView(tile, lp)
        }
        // Keep the lock and account footer aligned across editions without invisible touch targets.
        val settings = LinearLayout(this)
        settings.setGravity((Gravity.END or Gravity.CENTER_VERTICAL))
        settings.addView(ThemeButton.controls(this, theme, ::switchAppearance, ::openAtlas))
        list.addView(settings, LinearLayout.LayoutParams(-1, dp(96)))
        val configureOwner: TextView = action((if (owner.isEmpty()) "设置 GitHub 仓库所有者" else "GitHub · " + owner), theme.green, { v -> configure() })
        configureOwner.setBackground(null)
        val footer = LinearLayout(this)
        footer.setGravity(Gravity.CENTER_VERTICAL)
        val account: LinearLayout = column()
        account.setPadding(0, dp(48), 0, 0)
        account.addView(configureOwner, LinearLayout.LayoutParams(-2, -2))
        footer.addView(account, LinearLayout.LayoutParams(0, -2, 1f))
        val icons = object : ImageButton(this) {
            override fun onWindowFocusChanged(focused: Boolean) {
                super.onWindowFocusChanged(focused)
                if (focused) LocalIcons.preview(this, LocalIcons.current(getContext()))
            }
        }
        icons.setPadding(0, 0, 0, 0)
        icons.setContentDescription("应用图标")
        icons.setTooltipText("自定义桌面图标")
        icons.setOnClickListener({ v -> startActivity(Intent(this, IconStudio::class.java)) })
        footer.addView(icons, dp(68), dp(68))
        list.addView(footer)
        icons.setBackground(null)
        LocalIcons.preview(icons, LocalIcons.current(this))
    }

    private var source: String = ""
    private var generation: Int = 0
    private var checking: Boolean = false
    private var refresh: RefreshIcon? = null

    private fun bundled(filename: String): String {
        getAssets().open(filename).use { input ->
            return String(WebAssets.read(input, 3000000), StandardCharsets.UTF_8)
        }
    }

    private val sites: MutableMap<String,WebAssets> = HashMap()
    private var refreshAll: TextView? = null
    private var refreshStatus: TextView? = null
    private var lastResult: String = ""
    private var refreshScope: Int = -1

    private fun currentSite(): WebAssets? {
        return (if (page < 0) null else sites.get(KEYS[page]))
    }

    private fun cache(user: String, key: String): android.util.AtomicFile {
        return android.util.AtomicFile(File(getNoBackupFilesDir(), "web/" + user + "/" + key + ".zip"))
    }

    private fun readCache(file: android.util.AtomicFile, key: String?): WebAssets {
        DataInputStream(file.openRead()).use { input ->
            val sha: String = input.readUTF()
            return WebAssets.load(WebAssets.read(input, if (key == "atlas") WebAssets.ARCHIVE_LIMIT else 6000000), sha, bundled("mobile/assets.txt"), bundled("mobile/adapter.js"), key)
        }
    }

    private fun saveCache(user: String, key: String, value: WebAssets) {
        val archive: ByteArray = value.archive()
        val file: android.util.AtomicFile = cache(user, key)
        val out: FileOutputStream = file.startWrite()
        try {
            val stored = DataOutputStream(out)
            stored.writeUTF(value.revision)
            stored.write(archive)
            stored.flush()
            file.finishWrite(out)
        } catch (err: IOException) {
            file.failWrite(out)
            throw err
        }
    }

    private fun selectSource() {
        if (source.equals(owner)) return
        source = owner
        mapVerified = false
        generation++
        checking = false
        sites.clear()
        lastResult = ""
        if (owner.isEmpty()) return
        // A 0.12 archive remains recoverable until every site has its own file.
        val legacy = android.util.AtomicFile(File(getNoBackupFilesDir(), "web-" + owner + ".zip"))
        if (legacy.getBaseFile().isFile()) {
            try {
                val all: WebAssets = readCache(legacy, null)
                for (key in KEYS.take(ATLAS)) {
                    if (!cache(owner, key).getBaseFile().isFile()) {
                        val site: WebAssets = all.site(key, bundled("mobile/assets.txt"), bundled("mobile/adapter.js"))
                        saveCache(owner, key, site)
                    }
                }
                legacy.delete()
            } catch (invalid: IOException) {
                message("旧网页缓存未完全迁移，已保留原文件")
            } catch (invalid: RuntimeException) {
                message("旧网页缓存未完全迁移，已保留原文件")
            }
        }
        for (key in KEYS.take(ATLAS)) {
            val stored: android.util.AtomicFile = cache(owner, key)
            if (!stored.getBaseFile().isFile()) continue
            try {
                sites.put(key, readCache(stored, key))
            } catch (invalid: IOException) {
                message("网页缓存不可用，已使用内置页面")
            } catch (invalid: RuntimeException) {
                message("网页缓存不可用，已使用内置页面")
            }
        }
    }

    private fun packagedIds(key: String): Map<String,String> {
        val ids: MutableMap<String,String> = HashMap()
        for (line in bundled("mobile/blobs.txt").split(Regex("\\s*\\r?\\n")).toTypedArray()) {
            val parts: Array<String> = line.split(Regex(" ")).toTypedArray()
            if (parts.size == 2 && WebAssets.accepts(key, parts[0])) ids.put(parts[0], parts[1])
        }
        return ids
    }

    private fun checkSite(remote: WebAssets.Remote, user: String, key: String, previous: WebAssets?): WebAssets? {
        val ids: Map<String,String> = remote.ids(key)
        if (previous == null && ids == packagedIds(key)) return null
        if (previous != null && previous.revision.equals(WebAssets.fingerprint(ids))) return previous
        val download = remote.downloads(key != "atlas" && previous == null && ids.size > 3)
        val value = WebAssets.sync(key, ids, previous, bundled("mobile/assets.txt"), bundled("mobile/adapter.js")) { name, id ->
            if (key == "atlas") atlasMap.cached(name, id) ?: download.read(name, id)
            else download.read(name, id)
        }
        try {
            saveCache(user, key, value)
        } catch (e: IOException) {
            throw IOException("cache", e)
        }
        return value
    }

    private fun updateIcon() {
        if (refreshAll != null) {
            refreshAll?.setText((if (checking) "刷新中…" else "刷新全部"))
            refreshAll?.setEnabled(!checking)
        }
        if (refreshStatus != null) {
            refreshStatus?.setText((if (checking) ((if (refreshScope < 0) "正在检查账本网页…" else "正在检查" + NAMES[refreshScope] + "…")) else (if (lastResult.isEmpty()) "我的账本" else lastResult)))
        }
        refresh?.setRefreshing(checking)
    }

    private fun versionInfo() {
        if (checking || web == null) return
        val latest: WebAssets? = currentSite()
        val info = LedgerDialog(this, NAMES[page] + " · 网页版本", null)
        info.explain(((if (latest == null) "APK 内置网页" else "缓存版本 " + latest.revision.substring(0, 7))) + ((if (owner.isEmpty()) "" else "\n来源 " + owner + "/Ledger · main")) + "\n\n刷新和恢复仅影响当前账本。仅使用可信仓库，网页代码可访问对应账本的本地数据。")
        if (latest == null) {
            info.acknowledge("关闭", {

            })
        } else {
            info.decision("关闭", "恢复内置网页", false, {
                if (page == ATLAS && !mapVerified) prepareAtlas(true) else restorePage()
            })
        }
        info.show()
    }

    private fun restorePage() {
        cache(owner, KEYS[page]).delete()
        sites.remove(KEYS[page])
        reloadPages(web, "已恢复内置网页")
    }

    private fun reloadPages(target: WebView?, result: String) {
        if (target == null || target !== web || page < 0 || isDestroyed()) {
            message(result + "，下次进入生效")
            return
        }
        target.evaluateJavascript("!!(document.querySelector('dialog[open]')||window.__ledgerEdited||window.ledgerSaving?.())", callback@ { value ->
            if (target == null || target !== web || isDestroyed()) return@callback
            val reload: Runnable = Runnable(callback@ {
                if (target == null || target !== web || isDestroyed()) return@callback
                target.setWebViewClient(LocalPages(origin, KEYS[page], owner, currentSite()))
                target.reload()
                message(result)
            })
            if ("true".equals(value)) {
                val dialog = LedgerDialog(this, "重新加载当前账本？", null)
                dialog.explain("页面有编辑或同步活动。重新加载可能丢失未保存的输入。也可以稍后重新进入。")
                dialog.decision("稍后", "重新加载", false, reload)
                dialog.show()
            } else reload.run()
        })
    }

    private fun refreshPages(all: Boolean) {
        if (checking || (!all && web == null)) return
        selectSource()
        if (owner.isEmpty()) {
            if (all) message("请先设置 GitHub 仓库所有者") else reloadPages(web, "已重新加载内置网页。设置 GitHub 所有者后可联网刷新")
            return
        }
        val request: Int = ++generation
        val selected: Int = page
        val user: String = owner
        val target: WebView? = web
        val before: MutableMap<String,WebAssets> = HashMap(sites)
        val installed = selected == ATLAS || before.containsKey("atlas") ||
            cache(user, "atlas").baseFile.isFile || atlasMap.ready()
        val count = if (installed) KEYS.size else NOTES.size
        refreshScope = selected
        checking = true
        updateIcon()
        FETCH.execute(callback@ {
            val changed: MutableMap<String,WebAssets> = HashMap()
            val remote = WebAssets.Remote(user, WebAssets.requests(user, TokenStore(this, user).refresh()), Ledger::parseTree, allowArchive = installed)
            val failed: MutableList<String> = ArrayList()
            val reasons: MutableSet<String> = LinkedHashSet()
            for (i in 0 until count) {
                if (!all && i != selected) continue
                val key: String = KEYS[i]
                try {
                    val old = before[key] ?: if (i == ATLAS) readAtlasCache(user) else null
                    val next: WebAssets? = checkSite(remote, user, key, old)
                    if (next != null && next !== old) changed.put(key, next)
                } catch (err: Exception) {
                    failed.add(NAMES[i])
                    reasons.add(WebAssets.reason(err))
                }
            }
            runOnUiThread(callback@ {
                if (request != generation || isDestroyed()) return@callback
                sites.putAll(changed)
                checking = false
                if (all) {
                    var result: String = (if (failed.isEmpty() && changed.isEmpty()) "$count 个账本均已是最新" else "已更新 " + changed.size + " 个账本，" + (count - changed.size - failed.size) + " 个已是最新")
                    if (!failed.isEmpty()) result += "\n" + java.lang.String.join("、", failed) + "检查失败，保留原版（" + java.lang.String.join("、", reasons) + "）"
                    if (page >= 0 && changed.containsKey(KEYS[page])) result += "\n当前账本重新进入后生效"
                    lastResult = result
                    updateIcon()
                    if (page >= 0) message(result)
                } else {
                    lastResult = ""
                    updateIcon()
                    if (!failed.isEmpty()) {
                        message(NAMES[selected] + "网页检查失败（" + java.lang.String.join("、", reasons) + "），当前页面已保留")
                        return@callback
                    }
                    reloadPages(target, NAMES[selected] + ((if (changed.isEmpty()) "已是最新，已重新加载" else "网页已更新")))
                }
            })
        })
    }

    private fun configure() {
        if (checking) {
            message("请等待网页刷新完成")
            return
        }
        if (owner.isEmpty()) configureOwner() else TokenSettings(this, owner, KEYS, NAMES, ::configureOwner).show()
    }

    private fun configureOwner() {
        val dialog = LedgerDialog(this, "连接 GitHub 仓库", null)
        dialog.explain("保存后可设置共享或独立 Token。更换所有者会切换本地数据空间，请先同步当前修改。")
        val name: EditText = dialog.field("仓库所有者", "GitHub 用户名或组织名", (android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS))
        name.setText(owner)
        dialog.confirm("保存", callback@ {
            val s: String = name.getText().toString().trim { it <= ' ' }.lowercase(Locale.ROOT)
            if (!s.matches(Regex("[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?")) || s.contains("--")) {
                name.setError("请填写有效的 GitHub 用户名或组织名")
                return@callback
            }
            owner = s
            getPreferences(0).edit().putString("owner", s).apply()
            dialog.dismiss()
            home()
            configure()
        })
        dialog.show()
    }

    private fun open(index: Int) {
        selectSource()
        page = index
        refreshStatus = null
        refreshAll = null
        root.removeAllViews()
        val refresh = RefreshIcon(this, theme.accent(index))
        this.refresh = refresh
        refresh.setOnClickListener({ v -> refreshPages(false) })
        refresh.setOnLongClickListener(callback@ { v ->
            versionInfo()
            return@callback true
        })
        val web = WebView(this)
        this.web = web
        web.setBackgroundColor(theme.surface)
        header = PageHeader(web, refresh, index == 0 || index == 3 || index == ATLAS,
            if (index == ATLAS) window else null)
        if (index == ATLAS) header?.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
            updateAtlasBottom(web)
        }
        root.addView(header, LinearLayout.LayoutParams(-1, 0, 1f))
        updateIcon()
        // WebView timers are process-wide. The main task may already be stopped.
        web.resumeTimers()
        val settings: WebSettings = web.getSettings()
        settings.setJavaScriptEnabled(true)
        settings.setDomStorageEnabled(true)
        settings.setAllowFileAccess(false)
        settings.setAllowContentAccess(false)
        settings.setSaveFormData(false)
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW)
        val key: String = KEYS[index]
        var space: String? = getPreferences(0).getString("space:" + owner, null)
        if (space == null) {
            space = UUID.randomUUID().toString()
            getPreferences(0).edit().putString("space:" + owner, space).apply()
        }
        origin = "https://" + key + "." + space + ".appassets.androidplatform.net"
        webDialogs = LedgerWebDialogs(this, origin, NAMES[index])
        web.setWebChromeClient(webDialogs)
        web.setWebViewClient(LocalPages(origin, key, owner, currentSite()))
        web.loadUrl(origin + "/" + key + "/index.html")
    }

    // The WebView already ends above the system navigation bar. Count that gap once.
    private fun updateAtlasBottom(view: WebView) {
        val frame = header ?: return
        if (view !== web || frame.height == 0) return
        val location = IntArray(2)
        frame.getLocationInWindow(location)
        val gap = (window.decorView.height - location[1] - frame.height).coerceAtLeast(0)
        val cssPixels = gap / resources.displayMetrics.density
        view.evaluateJavascript("document.documentElement.style.setProperty('--ledger-bottom-gap', '${cssPixels}px')", null)
    }

    private inner class LocalPages : WebViewClient {
        val base: String
        val key: String
        val user: String
        val version: WebAssets?

        @Volatile
        var access: TokenStore.Access? = null

        constructor(base: String, key: String, user: String, version: WebAssets?) {
            this.base = base
            this.key = key
            this.user = user
            this.version = version
        }

        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            if (view === web) {
                header?.reset()
                github.close()
            }
        }

        override fun onPageFinished(view: WebView, url: String) {
            if (view === web && (base + "/" + key + "/index.html").equals(url.split(Regex("[?#]"), 2).toTypedArray()[0])) {
                header?.connect(base)
                if (key == "atlas") updateAtlasBottom(view)
                github.connect(view, base, user, key, access)
            }
            if (view === web && this@Ledger is TimePunch && (base + "/time/index.html").equals(url)) {
                (this@Ledger as TimePunch).dispatchOnce(view)
            }
            if (view === web && url.startsWith(base + "/")) view.evaluateJavascript("if(!window.__ledgerEditWatch){window.__ledgerEditWatch=true;document.addEventListener('input',()=>window.__ledgerEdited=true,true)}", null)
        }

        private fun deny(): WebResourceResponse {
            return WebResourceResponse("text/plain", "utf-8", 403, "Blocked", Collections.emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }

        override fun shouldOverrideUrlLoading(w: WebView, r: WebResourceRequest): Boolean {
            val u: Uri = r.getUrl()
            if (key == "atlas" && w === web && r.isForMainFrame() && r.hasGesture()) {
                when (u.toString()) {
                    "$base/annual/#overview" -> {
                        w.post { if (w === web) configure() }
                        return true
                    }
                    "$base/annual/TERRAIN-SOURCES.md", "$base/atlas/BOUNDARIES.md" -> {
                        val name = u.path!!.drop(1)
                        w.post {
                            if (w === web) {
                                val dialog = LedgerDialog(this@Ledger, "地图数据来源", null)
                                dialog.explain(version?.page(name) ?: bundled(name))
                                dialog.acknowledge("关闭") {}
                                dialog.show()
                            }
                        }
                        return true
                    }
                }
            }
            if (w === web && r.isForMainFrame() && r.hasGesture() && (base + "/").equals(u.toString())) {
                w.post({
                    if (w === web) home()
                })
                return true
            }
            return !("https".equals(u.getScheme()) && base.equals("https://" + u.getAuthority()) && ("/" + key + "/index.html").equals(u.getPath()))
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
            val path: String? = u.getPath()
            val layoutFile: Boolean = "/mobile/header.js".equals(path) || "/mobile/header.css".equals(path)
            if (!base.equals("https://" + host) || path == null) return deny()
            val name = path.removePrefix("/")
            if (!layoutFile && !WebAssets.accepts(key, name)) return deny()
            try {
                if (WebAssets.streamed(name)) {
                    val binary = name.endsWith(".bin")
                    val data = if (version == null) atlasMap.open(name) else version.stream(name) ?: return deny()
                    return WebResourceResponse(if (binary) "application/octet-stream" else "text/javascript",
                        if (binary) null else "UTF-8", 200, "OK", mapOf("Cache-Control" to "no-store"), data)
                }
                var s: String? = (if (layoutFile || version == null) bundled(name) else version.page(name))
                if (s == null) return deny()
                if (name.equals(key + "/index.html")) {
                    val layout = "<link rel='stylesheet' href='/mobile/header.css'><script defer src='/mobile/header.js'></script>"
                    if (r.isForMainFrame()) {
                        access = (if (user.isEmpty() || ("learn".equals(key) && "1".equals(u.getQueryParameter("readonly")))) null else TokenStore(this@Ledger, user).resolve(key))
                        val resolved = access
                        if (resolved != null) {
                            val script: String = bundled("mobile/credentials.js").replace("@@SITE@@", "'" + key + "'").replace("@@REVISION@@", "'" + resolved.id + "'").replace("@@AUTO@@", resolved.automatic.toString())
                            s = WebAssets.once(s, "<head>", "<head><script>" + script + "</script>")
                        }
                    }
                    val end: Int = s.lastIndexOf("</head>")
                    s = (if (end < 0) s + layout else s.substring(0, end) + layout + s.substring(end))
                }
                if (this@Ledger is TimePunch && "time/app.mjs".equals(name)) s += "\n" + bundled("mobile/punch.js")
                s = s.replace("@@OWNER@@", (if (user.isEmpty()) "local-only" else user))
                val type: String = (if (path.endsWith(".html")) "text/html" else (if (path.endsWith(".css")) "text/css" else (if (path.endsWith(".svg")) "image/svg+xml" else (if (path.endsWith(".webmanifest")) "application/manifest+json" else "text/javascript"))))
                val headers: MutableMap<String,String> = HashMap()
                headers.put("Cache-Control", "no-store")
                headers.put("Referrer-Policy", "no-referrer")
                headers.put("Content-Security-Policy", if (key == "atlas")
                    "default-src 'none'; script-src 'self' 'unsafe-inline'; worker-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'"
                else "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src https://api.github.com https://api.frankfurter.dev; img-src 'self' blob: data:; frame-src blob:; object-src 'none'; base-uri 'none'; form-action 'none'")
                return WebResourceResponse(type, "UTF-8", 200, "OK", headers, ByteArrayInputStream(s.toByteArray(StandardCharsets.UTF_8)))
            } catch (e: IOException) {
                return deny()
            }
        }
    }

    private fun message(s: String) {
        Toast.makeText(this, s, Toast.LENGTH_LONG).show()
    }

    override fun dump(prefix: String, fd: FileDescriptor?, out: PrintWriter, args: Array<String>?) {
        if (args != null && args.size == 1 && "ledger-status".equals(args[0])) {
            val latest: WebAssets? = currentSite()
            out.println("ledger-flow: version=" + ((if (latest == null) "builtin" else latest.revision.substring(0, 7))) + " checking=" + checking + " scope=" + ((if (refreshScope < 0) "all" else KEYS[refreshScope])) + " paused=" + timersPaused)
            return
        }
        super.dump(prefix, fd, out, args)
    }

    private var timersPaused: Boolean = false

    override protected fun onStop() {
        super.onStop()
        startedLedgers--
        val web = this.web
        if (web != null && !timersPaused) {
            web.onPause()
            timersPaused = true
            if (startedLedgers == 0) web.pauseTimers()
        }
    }

    private fun resumeLedger() {
        val web = this.web
        if (web != null && timersPaused) {
            web.resumeTimers()
            web.onResume()
            timersPaused = false
        }
    }

    override protected fun onStart() {
        super.onStart()
        startedLedgers++
        resumeLedger()
    }

    private fun release() {
        val web = this.web ?: return
        resumeLedger()
        github.close()
        header?.reset()
        root.removeView(header)
        header?.removeAllViews()
        webDialogs.close()
        web.stopLoading()
        web.destroy()
        this.web = null
        header = null
    }

    override fun onBackPressed() {
        val web = this.web
        if (web == null) {
            super.onBackPressed()
            return
        }
        // These read-only sites add a history entry for every section and article.
        val key: String = KEYS[page]
        if ("life".equals(key) || "weekly".equals(key) || !web.canGoBack()) home() else web.goBack()
    }

    override protected fun onDestroy() {
        mapDialog?.dismiss()
        mapDialog = null
        release()
        super.onDestroy()
    }

    companion object {
        private const val ATLAS = 5
        private val KEYS: Array<String> = arrayOf("finance", "life", "time", "learn", "weekly", "atlas")
        private val NAMES: Array<String> = arrayOf("财务账本", "生活账本", "工时账本", "学习账本", "每周简报", "足迹账本")
        private val NOTES: Array<String> = arrayOf("收支、余额与投资收益", "日常记录与复盘", "上下班与工时", "计划、课程与进度", "阅读每周报告")
        private val FETCH: java.util.concurrent.ExecutorService = java.util.concurrent.Executors.newSingleThreadExecutor()

        private fun parseTree(data: ByteArray): Map<String,String> {
            try {
                val response = org.json.JSONObject(String(data, StandardCharsets.UTF_8))
                if (response.getBoolean("truncated")) throw IOException("incomplete tree")
                val list: org.json.JSONArray = response.getJSONArray("tree")
                val ids: MutableMap<String,String> = HashMap()
                for (i in 0 until list.length()) {
                    val entry: org.json.JSONObject = list.getJSONObject(i)
                    val name: String = entry.getString("path")
                    val slash: Int = name.indexOf('/')
                    if (slash < 1 || KEYS.none { WebAssets.accepts(it, name) }) continue
                    val id: String = entry.getString("sha")
                    if (!"blob".equals(entry.getString("type")) || !entry.getString("mode").matches(Regex("100(644|755)")) || !id.matches(Regex("[0-9a-f]{40}")) || ids.put(name, id) != null) throw IOException("unexpected file")
                }
                return ids
            } catch (e: org.json.JSONException) {
                throw IOException("invalid tree", e)
            }
        }

        private var startedLedgers: Int = 0
    }
}
