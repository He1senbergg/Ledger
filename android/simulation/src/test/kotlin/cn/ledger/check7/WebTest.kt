package cn.ledger.check7

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.SocketTimeoutException
import java.nio.file.Path as FilePath
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream
import org.junit.Assert.*
import org.junit.Test

class WebTest {
    private val root = FilePath.of(System.getProperty("ledger.pages"))
    private val manifest = FilePath.of("android/assets.txt").toFile().readText()
    private val files = manifest.trim().split(Regex("\\s+"))
    private val adapter = FilePath.of("android/web/adapter.js").toFile().readText()
    private val sites = listOf("finance", "life", "time", "learn", "weekly", "atlas")
    private val sha = "a".repeat(40)
    private val noIndex = WebAssets.Tree { error("no index response expected") }

    private fun raw(name: String): ByteArray =
        if (name.endsWith(".bin")) root.resolve(name).toFile().readBytes()
        else root.resolve(name).toFile().readText().replace("\r\n", "\n").toByteArray()

    private fun fixture(
        skip: String = "",
        breakHooks: Boolean = false,
        ref: String = sha,
        legacyOnly: Boolean = false,
        repository: String = "Ledger",
    ): ByteArray {
        val buf = ByteArrayOutputStream()
        ZipOutputStream(buf).use { out ->
            if (ref == "main") out.setComment(sha)
            for (name in files) {
                if (name == skip || (legacyOnly && WebAssets.accepts("atlas", name))) continue
                if (repository == "AtlasLedger" && !WebAssets.accepts("atlas", name)) continue
                out.putNextEntry(ZipEntry("$repository-$ref/$name"))
                val data = raw(name)
                out.write(
                    if (breakHooks && name == "finance/app.mjs")
                        data
                            .decodeToString()
                            .replace("submitBatch(batch)", "other(batch)")
                            .toByteArray()
                    else data
                )
                out.closeEntry()
            }
        }
        return buf.toByteArray()
    }

    @Test
    fun atlasUsesItsOwnAnonymousTreeAndRawFiles() {
        val calls = mutableListOf<String>()
        val name = "annual/globe.js"
        val bytes = raw(name)
        val id = WebAssets.blob(bytes)
        val remote = WebAssets.Remote("example", { url, limit ->
            calls += url
            WebAssets.fetchIndex("example", url, limit, { _, _ -> error("token leaked") }, { _, _ -> bytes })
        }, { mapOf(name to id, "life/index.html" to id) })
        assertEquals(mapOf(name to id), remote.ids("atlas"))
        assertArrayEquals(bytes, remote.downloads(false).read(name, id))
        assertEquals(listOf(
            "https://api.github.com/repos/He1senbergg/AtlasLedger/git/trees/main?recursive=1",
            "https://raw.githubusercontent.com/He1senbergg/AtlasLedger/main/$name",
        ), calls)
    }

    @Test
    fun rateLimitFallsBackOnceAndChecksEveryOriginalBlob() {
        val zip = fixture(ref = "main", legacyOnly = true)
        val atlasZip = fixture(ref = "main", repository = "AtlasLedger")
        val calls = mutableListOf<String>()
        val limited =
            WebAssets.Remote(
                "example",
                { url, _ ->
                    calls += url
                    if (url.startsWith("https://api.github.com/")) throw IOException("status 403")
                    if (url == "https://codeload.github.com/He1senbergg/AtlasLedger/zip/refs/heads/main")
                        return@Remote atlasZip
                    assertEquals(
                        "https://codeload.github.com/example/Ledger/zip/refs/heads/main",
                        url,
                    )
                    zip
                },
                noIndex,
            )
        val tree = mutableMapOf<String, String>()
        for (key in sites) {
            val ids = limited.ids(key)
            tree.putAll(ids)
            val item = WebAssets.sync(key, ids, null, manifest, adapter, limited.downloads(true))
            assertNotNull(item.page("$key/index.html"))
            assertSame(
                item,
                WebAssets.sync(key, ids, item, manifest, adapter, limited.downloads(false)),
            )
        }
        assertEquals(calls.toString(), 4, calls.size)
        assertTrue("https://api.github.com/repos/He1senbergg/AtlasLedger/git/trees/main?recursive=1" in calls)
        calls.clear()
        val mixed =
            WebAssets.Remote(
                "example",
                { url, _ ->
                    calls += url
                    when {
                        "api.github.com" in url -> ByteArray(0)
                        "raw.githubusercontent.com" in url -> byteArrayOf(1)
                        else -> zip
                    }
                },
                { tree },
            )
        val ids = mixed.ids("life").toMutableMap()
        assertTrue(ids.keys.all { it.startsWith("life/") })
        val item = WebAssets.sync("life", ids, null, manifest, adapter, mixed.downloads(false))
        assertEquals(3, calls.size)
        assertNull(item.page("finance/index.html"))
        assertTrue(mixed.ids("time").containsKey("time/index.html"))
        assertEquals(3, calls.size)
        ids["life/index.html"] = "0".repeat(40)
        assertThrows(IOException::class.java) {
            WebAssets.sync("life", ids, null, manifest, adapter, mixed.downloads(true))
        }
    }

    @Test
    fun partialSiteDoesNotBreakAnotherAndTruncationIsNotRetriedPerSite() {
        val partial = fixture(skip = "life/index.html", ref = "main")
        val missing =
            WebAssets.Remote(
                "example",
                { url, _ ->
                    if ("api.github.com" in url) throw SocketTimeoutException()
                    partial
                },
                noIndex,
            )
        assertThrows(IOException::class.java) {
            WebAssets.sync(
                "life",
                missing.ids("life"),
                null,
                manifest,
                adapter,
                missing.downloads(true),
            )
        }
        assertNotNull(
            WebAssets.sync(
                    "time",
                    missing.ids("time"),
                    null,
                    manifest,
                    adapter,
                    missing.downloads(true),
                )
                .page("time/index.html")
        )
        val zip = fixture(ref = "main")
        val calls = mutableListOf<String>()
        val broken =
            WebAssets.Remote(
                "example",
                { url, _ ->
                    calls += url
                    if ("api.github.com" in url) throw IOException("status 429")
                    zip.copyOf(zip.size - 40)
                },
                noIndex,
            )
        for (key in sites) {
            val failure = assertThrows(IOException::class.java) { broken.ids(key) }
            assertTrue(WebAssets.reason(failure).contains("限流"))
        }
        assertEquals(calls.toString(), 4, calls.size)
        assertFalse(WebAssets.reason(IOException("sensitive")).contains("sensitive"))
    }

    @Test
    fun incompatibleOrIncompleteSnapshotsCannotReplaceCachedPages() {
        val source = fixture()
        for (invalid in
            listOf(
                source.copyOf(source.size - 16),
                fixture("finance/app.mjs"),
                fixture(breakHooks = true),
            )) {
            assertThrows(IOException::class.java) {
                WebAssets.load(invalid, sha, manifest, adapter)
            }
        }
    }

    @Test
    fun bundledPagesAndBlobManifestMatchRefreshedPages() {
        val archive = System.getenv("LEDGER_TEST_ARCHIVE")
        val snapshot =
            if (archive == null) WebAssets.load(fixture(), sha, manifest, adapter)
            else
                WebAssets.load(
                    FilePath.of(archive).toFile().readBytes(),
                    requireNotNull(System.getenv("LEDGER_TEST_SHA")),
                    manifest,
                    adapter,
                )
        ZipFile(System.getenv("LEDGER_TEST_APK") ?: "android/local/Ledger-local.apk").use { apk ->
            fun text(name: String) =
                apk.getInputStream(apk.getEntry("assets/$name")).bufferedReader().use {
                    it.readText()
                }
            val blobs = text("mobile/blobs.txt").trimEnd().lines()
            val expected = files.map { it + " " + WebAssets.blob(raw(it)) }
            assertEquals("APK blob list", expected, blobs)
            val map = text("mobile/map.txt")
            val revision = map.lineSequence().first()
            val folder = java.nio.file.Files.createTempDirectory("atlas-test").toFile()
            try {
                val cache = AtlasMap(folder, map)
                assertFalse(cache.ready())
                assertThrows(IOException::class.java) {
                    cache.prepare({}) { _, file, _ -> file.writeBytes(byteArrayOf(1, 2)) }
                }
                assertFalse(cache.ready())
                assertFalse(folder.resolve("download.tmp").exists())
                val fetch = { url: String, dest: java.io.File, _: (Int) -> Unit ->
                    assertEquals("https://codeload.github.com/He1senbergg/AtlasLedger/zip/$revision", url)
                    dest.writeBytes(fixture(ref = revision, repository = "AtlasLedger"))
                    Unit
                }
                cache.prepare({}, fetch)
                assertTrue(cache.ready())
                val reopened = AtlasMap(folder, map)
                reopened.prepare({}) { _, _, _ -> error("unnecessary network") }
                for (name in files.filter(WebAssets::streamed)) {
                    assertNull(apk.getEntry("assets/$name"))
                    val bytes = reopened.open(name).use { it.readBytes() }
                    assertArrayEquals(name, raw(name), bytes)
                    assertArrayEquals(name, bytes, snapshot.stream(name)!!.readBytes())
                    assertArrayEquals(name, bytes, cache.cached(name, WebAssets.blob(bytes)))
                }
                val path = "atlas/countries.bin"
                val id = map.lines().single { it.startsWith("$path ") }.substringAfter(' ')
                folder.resolve(id).writeBytes(ByteArray(raw(path).size))
                assertNull(reopened.cached(path, WebAssets.blob(raw(path))))
                reopened.prepare({}, fetch)
                assertArrayEquals(raw(path), reopened.open(path).use { it.readBytes() })
            } finally {
                folder.deleteRecursively()
            }
            for (name in files) {
                if (WebAssets.streamed(name)) continue
                assertEquals(
                    name,
                    text(name).replace("\r\n", "\n"),
                    snapshot.page(name)?.replace("\r\n", "\n"),
                )
            }
        }
        assertTrue(snapshot.page("finance/app.mjs")!!.contains("await checkPrivate()"))
    }

    @Test
    fun refreshBeforeFirstAtlasUseNeverDownloadsWholeRepository() {
        val calls = mutableListOf<String>()
        val remote = WebAssets.Remote("example", { url, _ ->
            calls += url
            throw IOException("status 403")
        }, noIndex, allowArchive = false)
        assertThrows(IOException::class.java) { remote.ids("life") }
        assertThrows(IOException::class.java) { remote.downloads(true).read("life/index.html", sha) }
        assertEquals(2, calls.size)
        assertFalse(calls.any { "codeload" in it })
    }

    @Test
    fun installedAtlasCanRefreshAndReopenOffline() {
        val ids = files.filter { WebAssets.accepts("atlas", it) }.associateWith { WebAssets.blob(raw(it)) }
        val fresh = WebAssets.sync("atlas", ids, null, manifest, adapter) { name, _ -> raw(name) }
        val offline = WebAssets.load(fresh.archive(), fresh.revision, manifest, adapter, "atlas")
        assertSame(offline, WebAssets.sync("atlas", ids, offline, manifest, adapter) { _, _ ->
            error("verified offline map should not require any download")
        })
    }

    @Test
    fun atlasRefreshRequiresTheSharedRendererAndBinaryBoundaries() {
        assertFalse(WebAssets.accepts("atlas", "annual/index.html"))
        assertFalse(WebAssets.accepts("annual", "annual/cloud.mjs"))
        assertFalse(WebAssets.accepts("atlas", "atlas/../finance/index.html"))
        val ids = files.filter { WebAssets.accepts("atlas", it) }.associateWith { WebAssets.blob(raw(it)) }
        for (missing in listOf("atlas/countries.bin", "annual/globe.js")) {
            assertThrows(IOException::class.java) {
                WebAssets.sync("atlas", ids - missing, null, manifest, adapter) { name, _ -> raw(name) }
            }
        }
        val legacy = files.filterNot { WebAssets.accepts("atlas", it) }
        assertNotNull(WebAssets.load(fixture(legacyOnly = true), sha, manifest, adapter)
            .site("life", legacy.joinToString("\n"), adapter).page("life/index.html"))
    }

    @Test
    fun splittingAndReloadingCachesFetchesOnlyChangedFilesWithinSite() {
        val snapshot = WebAssets.load(fixture(), sha, manifest, adapter)
        val cache = mutableMapOf<String, WebAssets>()
        val index = mutableMapOf<String, MutableMap<String, String>>()
        for (key in sites) {
            val subset = snapshot.site(key, manifest, adapter)
            val saved = WebAssets.load(subset.archive(), subset.revision, manifest, adapter, key)
            assertEquals(snapshot.page("$key/index.html"), saved.page("$key/index.html"))
            for (other in sites) if (key != other) assertNull(saved.page("$other/index.html"))
            cache[key] = saved
            val ids =
                files
                    .filter { WebAssets.accepts(key, it) }
                    .associateWith { WebAssets.blob(raw(it)) }
                    .toMutableMap()
            index[key] = ids
            assertSame(
                saved,
                WebAssets.sync(key, ids, saved, manifest, adapter) { name, _ ->
                    error("unnecessary download $name")
                },
            )
        }
        assertThrows(IOException::class.java) {
            WebAssets.load(cache.getValue("weekly").archive(), sha, manifest, adapter, "finance")
        }
        val before = cache.toMap()
        val edits = index.getValue("finance").toMutableMap()
        val css = "finance/ledger-layout.css"
        val replacement = "body{color:navy}".toByteArray()
        edits[css] = WebAssets.blob(replacement)
        val downloaded = mutableListOf<String>()
        val revision =
            WebAssets.sync("finance", edits, cache["finance"], manifest, adapter) { name, _ ->
                downloaded += name
                if (name == css) replacement else raw(name)
            }
        assertEquals(listOf(css), downloaded)
        cache["finance"] = revision
        for (key in before.keys) assertEquals(key == "finance", before[key] !== cache[key])
        assertTrue(
            WebAssets.load(revision.archive(), revision.revision, manifest, adapter, "finance")
                .page(css)!!
                .contains("navy")
        )
        assertThrows(IOException::class.java) {
            WebAssets.sync("finance", edits, before["finance"], manifest, adapter) { _, _ ->
                byteArrayOf(1)
            }
        }
        edits["time/index.html"] = sha
        assertThrows(IOException::class.java) {
            WebAssets.sync("finance", edits, revision, manifest, adapter) { name, _ ->
                error("unexpected $name")
            }
        }
    }
}
