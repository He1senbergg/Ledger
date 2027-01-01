package cn.ledger.check7

import java.io.*
import java.net.HttpURLConnection
import java.net.URL
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.util.zip.ZipFile

/** Only public, immutable map assets live here. Account pages and credentials are separate. */
class AtlasMap(private val dir: File, manifest: String) {
    private val revision = manifest.substringBefore('\n').trim()
    private val hashes = manifest.trim().lines().drop(1).associate {
        val (name, hash) = it.trim().split(' ')
        require(WebAssets.accepts("atlas", name) && WebAssets.streamed(name))
        require(hash.matches(Regex("[0-9a-f]{64}")))
        name to hash
    }

    init {
        require(revision.matches(Regex("[0-9a-f]{40}")) && hashes.isNotEmpty())
    }

    private fun file(name: String) = File(dir, hashes[name] ?: throw FileNotFoundException(name))

    private fun valid(name: String, data: ByteArray): Boolean {
        val digest = MessageDigest.getInstance("SHA-256").digest(data)
        return digest.joinToString("") { ((it.toInt() and 255) + 256).toString(16).substring(1) } == hashes[name]
    }

    fun open(name: String): InputStream = file(name).inputStream()

    fun cached(name: String, id: String): ByteArray? {
        if (name !in hashes || !file(name).isFile) return null
        return try {
            val data = open(name).use { WebAssets.read(it, WebAssets.fileLimit(name)) }
            data.takeIf { valid(name, it) && WebAssets.blob(it) == id }
        } catch (_: IOException) {
            null
        }
    }

    fun ready(): Boolean = File(dir, "installed").isFile

    fun prepare(progress: (Int) -> Unit, fetch: (String, File, (Int) -> Unit) -> Unit = ::download) {
        if (!dir.isDirectory && !dir.mkdirs()) throw IOException("map storage")
        val missing = hashes.keys.filterNot { name ->
            val item = file(name)
            item.isFile && item.length() <= WebAssets.fileLimit(name) && valid(name, item.readBytes())
        }
        if (missing.isNotEmpty()) {
            val archive = File(dir, "download.tmp")
            val pending = File(dir, "entry.tmp")
            try {
                progress(0)
                fetch("https://codeload.github.com/He1senbergg/AtlasLedger/zip/$revision", archive, progress)
                progress(-1)
                ZipFile(archive).use { zip ->
                    for (name in missing) {
                        progress(-1)
                        val entry = zip.getEntry("AtlasLedger-$revision/$name") ?: throw IOException("missing map")
                        val data = zip.getInputStream(entry).use { WebAssets.read(it, WebAssets.fileLimit(name)) }
                        if (!valid(name, data)) throw IOException("map integrity")
                        pending.writeBytes(data)
                        Files.move(pending.toPath(), file(name).toPath(), StandardCopyOption.ATOMIC_MOVE)
                    }
                }
            } finally {
                archive.delete()
                pending.delete()
            }
        }
        File(dir, "installed").createNewFile()
        val active = hashes.values.toSet()
        val digestName = Regex("[0-9a-f]{64}")
        dir.listFiles()?.filter { it.name.matches(digestName) && it.name !in active }?.forEach { it.delete() }
    }

    private fun download(url: String, dest: File, progress: (Int) -> Unit) {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.instanceFollowRedirects = false
        conn.connectTimeout = 10000
        conn.readTimeout = 30000
        conn.useCaches = false
        conn.setRequestProperty("Accept-Encoding", "identity")
        try {
            if (conn.responseCode != 200) throw IOException("map download")
            conn.inputStream.buffered().use { input ->
                dest.outputStream().use { output ->
                    var total = 0
                    val buffer = ByteArray(65536)
                    while (true) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        total += n
                        if (total > WebAssets.ARCHIVE_LIMIT) throw IOException("map size")
                        output.write(buffer, 0, n)
                        progress(total)
                    }
                }
            }
        } finally {
            conn.disconnect()
        }
    }
}
