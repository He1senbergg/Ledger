package cn.ledger.check7

import android.content.ContentResolver
import android.content.ContentValues
import android.net.Uri
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.Base64
import android.webkit.WebMessage
import android.webkit.WebMessagePort
import android.webkit.WebView
import java.io.OutputStream
import java.nio.ByteBuffer
import java.util.concurrent.Executors
import org.json.JSONObject

/** Only the Atlas document receives this channel; it cannot read files or access credentials. */
class AtlasVideoPort(private val resolver: ContentResolver) {
    private val main = Handler(Looper.getMainLooper())
    private var current: Session? = null

    fun connect(page: WebView, origin: String) {
        if (current != null) return
        val pair = page.createWebMessageChannel()
        val session = Session(pair[0], resolver)
        current = session
        pair[0].setWebMessageCallback(object : WebMessagePort.WebMessageCallback() {
            override fun onMessage(sender: WebMessagePort, msg: WebMessage) {
                if (current !== session || session.closed) return
                val raw = msg.data ?: return
                if (raw.length > 360_000) return
                // A timed-out request can still be writing when the page sends abort.
                val work = when (session.state) {
                    State.IDLE -> State.BUSY
                    State.BUSY -> {
                        if (raw.length > 128 || runCatching { JSONObject(raw).optString("action") }.getOrNull() != "abort") return
                        State.ABORTING
                    }
                    State.ABORTING -> return
                }
                session.state = work
                IO.execute {
                    val response = JSONObject()
                    try {
                        val input = JSONObject(raw)
                        response.put("id", input.getInt("id"))
                        check(!session.closed)
                        session.action(input)
                        response.put("ok", true)
                    } catch (e: Exception) {
                        session.abort()
                        response.put("ok", false).put("error", "视频保存失败，请检查存储空间后重试")
                    }
                    main.post {
                        if (session.state == work) session.state = State.IDLE
                        if (current === session && !session.closed) {
                            try { sender.postMessage(WebMessage(response.toString())) }
                            catch (_: IllegalStateException) { close() }
                        }
                    }
                }
            }
        })
        page.postWebMessage(WebMessage("ledger-atlas-video", arrayOf(pair[1])), Uri.parse(origin))
    }

    fun close() {
        val session = current ?: return
        current = null
        session.closed = true
        session.port.close()
        IO.execute { session.abort() }
    }

    private enum class State { IDLE, BUSY, ABORTING }

    private class Session(val port: WebMessagePort, val resolver: ContentResolver) {
        @Volatile var closed = false
        @Volatile var state = State.IDLE
        private var uri: Uri? = null
        private var output: OutputStream? = null
        private var size = 0L

        fun action(input: JSONObject) {
            when (input.getString("action")) {
                "begin" -> {
                    check(uri == null)
                    val name = input.getString("name")
                    require(name.matches(Regex("AtlasLedger-[0-9TZ-]{15,40}\\.mp4")))
                    val values = ContentValues().apply {
                        put(MediaStore.Video.Media.DISPLAY_NAME, name)
                        put(MediaStore.Video.Media.MIME_TYPE, "video/mp4")
                        put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/AtlasLedger")
                        put(MediaStore.Video.Media.IS_PENDING, 1)
                    }
                    uri = resolver.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values)
                        ?: error("No destination")
                    output = resolver.openOutputStream(uri!!, "w") ?: error("No output")
                    size = 0L
                }
                "chunk" -> {
                    val bytes = Base64.decode(input.getString("data"), Base64.NO_WRAP)
                    require(bytes.isNotEmpty() && bytes.size <= 256 * 1024 && size + bytes.size <= 2L * 1024 * 1024 * 1024)
                    if (size == 0L) {
                        require(bytes.size >= 16)
                        val boxSize = ByteBuffer.wrap(bytes).int
                        require(boxSize in 16..bytes.size && boxSize % 4 == 0)
                        require(String(bytes, 4, 8, Charsets.US_ASCII) == "ftypiso5")
                    }
                    checkNotNull(output).write(bytes)
                    size += bytes.size
                }
                "finish" -> {
                    val destination = checkNotNull(uri)
                    check(size > 0 && size == input.getLong("size"))
                    checkNotNull(output).close()
                    output = null
                    check(!closed && state != State.ABORTING)
                    val published = ContentValues().apply { put(MediaStore.Video.Media.IS_PENDING, 0) }
                    check(resolver.update(destination, published, null, null) == 1)
                    uri = null
                    size = 0
                }
                "abort" -> abort()
                else -> error("Unknown operation")
            }
        }

        fun abort() {
            try { output?.close() } catch (_: Exception) {}
            output = null
            uri?.let { try { resolver.delete(it, null, null) } catch (_: Exception) {} }
            uri = null
            size = 0
        }
    }

    companion object {
        private val IO = Executors.newSingleThreadExecutor()
    }
}
