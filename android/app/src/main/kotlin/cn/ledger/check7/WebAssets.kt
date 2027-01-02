package cn.ledger.check7

import java.io.*
import java.net.*
import java.nio.charset.StandardCharsets
import java.util.*
import java.util.zip.*

/** A validated snapshot of the local sites. Never extract archive paths to disk. */
class WebAssets
private constructor(
    val revision: String,
    private val pages: Map<String, String>,
    private val files: Map<String, ByteArray>,
) {
    fun stream(path: String): InputStream? = files[path]?.inputStream()

    fun page(path: String): String? = pages[path]

    fun interface Http {
        fun get(url: String, limit: Int): ByteArray
    }

    fun interface Tree {
        fun parse(data: ByteArray): Map<String, String>
    }

    /** One lazy index and archive per repository. Never send a ledger token to Atlas. */
    class Remote(user: String, http: Http, tree: Tree, allowArchive: Boolean = true) {
        private val ledger = Source("$user/Ledger", http, tree, allowArchive)
        private val atlas = Source("He1senbergg/AtlasLedger", http, tree, allowArchive)

        fun ids(key: String) = (if (key == "atlas") atlas else ledger).ids(key)

        fun downloads(bulk: Boolean) = Download { name, id ->
            val source = if (accepts("atlas", name)) atlas else ledger
            source.download(name, id, bulk)
        }
    }

    private class Source(private val repo: String, private val http: Http, private val tree: Tree, private val allowArchive: Boolean) {
        private var index: Map<String, String>? = null
        private var backup: Map<String, ByteArray>? = null
        private var archiveError: IOException? = null
        private var indexError: IOException? = null

        private fun archiveFiles(): Map<String, ByteArray> {
            if (!allowArchive) throw IOException("archive disabled")
            val previousError = archiveError
            if (previousError != null) throw previousError
            if (backup == null) {
                try {
                    val data =
                        http.get(
                            "https://codeload.github.com/" + repo + "/zip/refs/heads/main",
                            ARCHIVE_LIMIT,
                        )
                    backup = unzip(data, "main", repo.substringAfterLast('/'))
                } catch (e: IOException) {
                    archiveError = e
                    throw e
                }
            }
            return checkNotNull(backup)
        }

        private fun readIndex(): Map<String, String> {
            val data: ByteArray
            try {
                data =
                    http.get(
                        "https://api.github.com/repos/" + repo + "/git/trees/main?recursive=1",
                        1500000,
                    )
            } catch (api: IOException) {
                // A public API quota is separate from signed-in ledger synchronization.
                val ids = HashMap<String, String>()
                try {
                    for (file in archiveFiles().entries) ids.put(file.key, blob(file.value))
                } catch (unavailable: IOException) {
                    if (unavailable !== api) unavailable.addSuppressed(api)
                    throw unavailable
                }
                return ids
            }
            return tree.parse(data)
        }

        fun ids(key: String): Map<String, String> {
            indexError?.let { throw it }
            if (index == null) {
                try {
                    index = readIndex()
                } catch (e: IOException) {
                    indexError = e
                    throw e
                }
            }
            return checkNotNull(index).filterKeys { accepts(key, it) }
        }

        fun download(name: String, id: String, bulk: Boolean): ByteArray {
            // First update after installation lacks raw cache files. Avoid dozens of GETs.
            if (bulk && allowArchive && backup == null && archiveError == null) {
                try {
                    archiveFiles()
                } catch (_: IOException) {
                    // A single-file request can still succeed.
                }
            }
            if (backup != null) {
                val file = backup?.get(name)
                if (file != null && id.equals(blob(file))) return file
            }
            try {
                val raw =
                    http.get("https://raw.githubusercontent.com/" + repo + "/main/" + name, fileLimit(name))
                if (id.equals(blob(raw))) return raw
            } catch (network: IOException) {
                if (!allowArchive || backup != null || archiveError != null) throw network
            }
            // sync rechecks even the fallback bytes against the original index.
            val file = archiveFiles().get(name)
            if (file == null) throw IOException("missing file")
            return file
        }
    }

    fun interface Download {
        fun read(name: String, id: String): ByteArray
    }

    fun site(key: String, manifest: String, adapter: String): WebAssets {
        val selected = files.filterKeys { accepts(key, it) }
        return prepareSite(key, revision, selected, manifest, adapter)
    }

    fun archive(): ByteArray {
        val data = ByteArrayOutputStream()
        ZipOutputStream(data).use { zip ->
            for (entry in files.entries) {
                zip.putNextEntry(ZipEntry("Ledger-" + revision + "/" + entry.key))
                zip.write(entry.value)
                zip.closeEntry()
            }
        }
        val bytes = data.toByteArray()
        if (bytes.size > ARCHIVE_LIMIT) throw IOException("cache too large")
        return bytes
    }

    companion object {
        // A repository ZIP also contains the other sites. Bound both transfer and expansion.
        private const val ATLAS_LIMIT = 100_000_000
        const val ARCHIVE_LIMIT = ATLAS_LIMIT + 8_000_000
        private const val UNPACKED_LIMIT = ATLAS_LIMIT + 16_000_000
        private val atlasFile = Regex(
            "(?:atlas/(?:[a-zA-Z0-9-]+[.](?:m?js|html|css|svg)|(?:countries|districts|places-us)[.]bin|terrain/(?:index|r[0-9]+-[0-9]+)[.]js|BOUNDARIES[.]md)|annual/(?:(?:cloud|credentials|narrative|prompt-state)[.]mjs|(?:real-bridge|land|globe)[.]js|terrain-hires/(?:index|b[0-9]+-[0-9]+-[0-9]+)[.]js|TERRAIN-SOURCES[.]md))"
        )

        fun fileLimit(name: String) = when (name) {
            "annual/land.js" -> 20_000_000
            "atlas/countries.bin" -> 9_000_000
            "atlas/districts.bin", "atlas/places-us.bin" -> 5_000_000
            else -> 3000000
        }

        // Do not decode map data or perform text substitutions in encoded images.
        fun streamed(name: String): Boolean =
            name.endsWith(".bin") || name == "annual/land.js" ||
                name.startsWith("annual/terrain-hires/") || name.startsWith("atlas/terrain/")

        private val allowedFile =
            Regex(
                "(?:finance|life|time|learn|weekly)/[a-zA-Z0-9-]+[.](?:m?js|html|css|svg|webmanifest)"
            )
        private val revisionId = Regex("[0-9a-f]{40}")

        fun read(source: InputStream, limit: Int): ByteArray {
            val out = ByteArrayOutputStream()
            val buf = ByteArray(16384)
            while (true) {
                val n = source.read(buf)
                if (n == -1) break
                if (out.size() + n > limit) throw IOException("size")
                out.write(buf, 0, n)
            }
            return out.toByteArray()
        }

        fun get(url: String, limit: Int): ByteArray {
            return get(url, limit, "")
        }

        private fun get(url: String, limit: Int, token: String): ByteArray {
            val conn = URL(url).openConnection() as HttpURLConnection
            conn.connectTimeout = 6000
            conn.readTimeout = 12000
            conn.instanceFollowRedirects = false
            conn.useCaches = false
            if (token.isNotEmpty()) conn.setRequestProperty("Authorization", "Bearer $token")
            conn.setRequestProperty("User-Agent", "Ledger-Android")
            conn.setRequestProperty("Accept-Encoding", "identity")
            try {
                val status = conn.responseCode
                if (status != 200) throw IOException("status $status")
                return conn.inputStream.use { read(it, limit) }
            } finally {
                conn.disconnect()
            }
        }

        fun requests(owner: String, token: String): Http {
            val plain = Http { url, limit -> get(url, limit) }
            if (token.isEmpty()) return plain
            val signed = Http { url, limit -> get(url, limit, token) }
            return Http { url, limit -> fetchIndex(owner, url, limit, signed, plain) }
        }

        fun fetchIndex(
            owner: String,
            url: String,
            limit: Int,
            signed: Http,
            plain: Http,
        ): ByteArray {
            if (
                url.equals(
                    "https://api.github.com/repos/" + owner + "/Ledger/git/trees/main?recursive=1"
                )
            ) {
                try {
                    return signed.get(url, limit)
                } catch (_: IOException) {
                    // Never send the shared credential to raw files or fallback archives.
                }
            }
            return plain.get(url, limit)
        }

        fun reason(error: Exception): String {
            if (error.suppressed.any { it.message == "status 403" || it.message == "status 429" }) {
                return "GitHub 拒绝访问或限流，备用下载失败"
            }
            if (error is SocketTimeoutException) return "网络超时"
            if (
                error is UnknownHostException ||
                    error is ConnectException ||
                    error is javax.net.ssl.SSLException
            )
                return "连接失败"
            return when (val message = error.message) {
                "status 403",
                "status 429" -> "GitHub 拒绝访问或限流"
                "status 404" -> "仓库或文件不存在"
                "cache" -> "本机缓存写入失败"
                "incompatible finance sync" -> "财务网页不兼容"
                "changed during refresh" -> "版本不一致，请稍后重试"
                else ->
                    if (message != null && message.matches(Regex("status [0-9]{3}")))
                        "GitHub HTTP " + message.substring(7)
                    else "下载或校验失败"
            }
        }

        fun once(data: String, needle: String, replacement: String): String {
            val pos = data.indexOf(needle)
            if (pos < 0 || pos != data.lastIndexOf(needle))
                throw IOException("incompatible finance sync")
            return data.replace(needle, replacement)
        }

        private fun prepare(name: String, source: String, adapter: String): String {
            var s =
                source
                    .replace(Regex("<meta [^>]*property=\"og:image\"[^>]*>"), "")
                    .replace(
                        Regex(
                            "(?i)[a-z0-9-]+/(?=(?:finance|time|work|life|weekly|learn)ledger(?:-data)?\\b)"
                        ),
                        "@@OWNER@@/",
                    )
            if (name == "annual/cloud.mjs")
                s = s.replace(Regex("(?i)[a-z0-9-]+/(?=AnnualReview-Data\\b)"), "@@OWNER@@/")
            if (name.endsWith("/index.html") && !s.lowercase(Locale.ROOT).contains("</html>"))
                throw IOException("incomplete page")
            if (name == "finance/index.html")
                s = s.replace("if ('serviceWorker' in navigator)", "if (false)")
            if (name == "finance/app.mjs") {
                s =
                    once(
                        s,
                        "async function submitBatch(batch){",
                        "async function submitBatch(batch){\n await checkPrivate();",
                    )
                s += "\n" + adapter
            }
            return s
        }

        private fun allowed(name: String): Boolean =
            name.matches(atlasFile) || name.matches(allowedFile) && !name.endsWith(".test.mjs") && !name.endsWith("/sw.js")

        fun accepts(key: String, name: String): Boolean =
            if (key == "atlas") name.matches(atlasFile)
            else name.startsWith("$key/") && !name.matches(atlasFile) && allowed(name)

        private fun hex(digest: ByteArray): String {
            val text = StringBuilder()
            for (b in digest) text.append(
                Integer.toHexString((b.toInt() and 255) + 256).substring(1)
            )
            return text.toString()
        }

        private fun digest(name: String): java.security.MessageDigest {
            try {
                return java.security.MessageDigest.getInstance(name)
            } catch (impossible: java.security.NoSuchAlgorithmException) {
                throw AssertionError(impossible)
            }
        }

        // GitHub identifies each file by its Git blob object ID.
        fun blob(bytes: ByteArray): String {
            val md = digest("SHA-1")
            md.update(("blob " + bytes.size + "\u0000").toByteArray(StandardCharsets.US_ASCII))
            return hex(md.digest(bytes))
        }

        fun fingerprint(ids: Map<String, String>): String {
            val md = digest("SHA-256")
            for (item in TreeMap(ids).entries) md.update(
                (item.key + " " + item.value + "\n").toByteArray(StandardCharsets.US_ASCII)
            )
            return hex(md.digest()).substring(0, 40)
        }

        fun sync(
            key: String,
            ids: Map<String, String>,
            old: WebAssets?,
            manifest: String,
            adapter: String,
            fetch: Download,
        ): WebAssets {
            if (ids.isEmpty() || ids.size > 200) throw IOException("invalid file list")
            val revision = fingerprint(ids)
            val result = HashMap<String, ByteArray>()
            var total = 0
            for (item in ids.entries) {
                val name = item.key
                val id = item.value
                if (!accepts(key, name) || !id.matches(Regex("[0-9a-f]{40}")))
                    throw IOException("unexpected input")
                var data = old?.files?.get(name)
                if (data == null || !blob(data).equals(id)) data = fetch.read(name, id)
                total += data.size
                if (data.isEmpty() || data.size > fileLimit(name) || total > (if (key == "atlas") ATLAS_LIMIT else 5500000) || !blob(data).equals(id))
                    throw IOException("changed during refresh")
                result.put(name, data)
            }
            if (old != null && old.files.size == result.size && old.files.equals(result)) return old
            return prepareSite(key, revision, result, manifest, adapter)
        }

        private fun prepareSite(
            key: String?,
            sha: String,
            files: Map<String, ByteArray>,
            manifest: String,
            adapter: String,
        ): WebAssets {
            val result = HashMap<String, String>()
            for (file in files.entries) {
                val name = file.key
                if (key != null && !accepts(key, name)) throw IOException("wrong site")
                if (streamed(name)) continue
                val s = file.value.decodeToString()
                if (s.isEmpty() || s.indexOf('\u0000') >= 0 || s.indexOf('\ufffd') >= 0)
                    throw IOException("invalid text")
                result.put(name, prepare(name, s, adapter))
            }
            if (key != null && !result.containsKey(key + "/index.html"))
                throw IOException("missing entry")
            for (path in manifest.split(Regex("\\s+")).dropLastWhile { it.isEmpty() }) {
                // Legacy combined caches predate Atlas. Its two directories migrate together.
                val required = if (key == null) !path.matches(atlasFile) else accepts(key, path)
                if (required && !files.containsKey(path))
                    throw IOException("missing " + path)
            }
            return WebAssets(sha, result, files)
        }

        fun load(
            archive: ByteArray,
            sha: String,
            manifest: String,
            adapter: String,
            key: String? = null,
        ): WebAssets {
            if (!sha.matches(revisionId)) throw IOException("archive")
            return prepareSite(key, sha, unzip(archive, sha), manifest, adapter)
        }

        private fun ByteArray.shortLE(offset: Int): Int =
            (this[offset].toInt() and 255) or ((this[offset + 1].toInt() and 255) shl 8)

        private fun unzip(archive: ByteArray, ref: String, repository: String = "Ledger"): Map<String, ByteArray> {
            if (archive.size < 22 || archive.size > ARCHIVE_LIMIT) throw IOException("archive")
            // GitHub archives have a central directory and an optional commit comment.
            var end = archive.size - 22
            while (end >= 0 && archive.size - end < 65558) {
                if (
                    archive.shortLE(end) == 0x4b50 &&
                        archive.shortLE(end + 2) == 0x0605 &&
                        end + 22 + archive.shortLE(end + 20) == archive.size
                )
                    break
                end--
            }
            if (end <= 0 || archive.size - end >= 65558) throw IOException("truncated")
            if (ref == "main") {
                val commit =
                    String(archive, end + 22, archive.size - end - 22, StandardCharsets.US_ASCII)
                if (!commit.matches(revisionId)) throw IOException("invalid snapshot")
            }
            val prefix = "$repository-$ref/"
            val result = HashMap<String, ByteArray>()
            var count = 0
            var total = 0
            ZipInputStream(ByteArrayInputStream(archive)).use { zip ->
                while (true) {
                    val e = zip.nextEntry ?: break
                    if (++count > 2500 || !e.name.startsWith(prefix))
                        throw IOException("unexpected tree")
                    val name = e.name.substring(prefix.length)
                    val data = read(zip, Math.min(fileLimit(name), UNPACKED_LIMIT - total))
                    total += data.size
                    if (!allowed(name)) continue
                    if (result.containsKey(name) || data.isEmpty())
                        throw IOException("duplicate or empty file")
                    result.put(name, data)
                }
            }
            val listed = archive.shortLE(end + 10)
            if (count != listed) throw IOException("incomplete archive")
            return result
        }
    }
}
