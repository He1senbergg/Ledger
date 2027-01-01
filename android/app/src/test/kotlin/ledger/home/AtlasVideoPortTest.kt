package ledger.home

import android.app.Application
import android.content.ContentResolver
import android.net.Uri
import android.os.Looper
import android.provider.MediaStore.Video.Media
import android.util.Base64
import android.webkit.WebMessage
import android.webkit.WebView
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.fakes.RoboWebMessagePort

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class AtlasVideoPortTest {
    private val app = RuntimeEnvironment.getApplication()
    private val type = Class.forName(app.packageName + ".AtlasVideoPort")
    private val bridge = type.getConstructor(ContentResolver::class.java).newInstance(app.contentResolver)
    private val web = WebView(app)
    private lateinit var port: RoboWebMessagePort
    private val store = shadowOf(app.contentResolver)
    private val collection = Uri.parse("content://media/external_primary/video/media")
    private val item = Uri.withAppendedPath(collection, "1")
    private val name = "AtlasLedger-2026-12-31T12-30-45-123Z.mp4"
    // Fragmented MP4 ftyp box written by atlas/mp4-muxer.mjs.
    private val header = "AAAAHGZ0eXBpc281AAACAGlzbzVpc282bXA0MQ=="
    private val first = Base64.decode(header, Base64.NO_WRAP)
    private val output = object : ByteArrayOutputStream() {
        var closed = false
        var full = false
        var beforeClose: () -> Unit = {}
        override fun write(bytes: ByteArray, off: Int, len: Int) {
            if (full) throw IOException("Storage full")
            super.write(bytes, off, len)
        }
        override fun close() {
            beforeClose()
            closed = true
            super.close()
        }
    }

    @Before fun connect() {
        store.setNextDatabaseIdForInserts(0)
        store.registerOutputStream(item, output)
        type.getMethod("connect", WebView::class.java, String::class.java)
            .invoke(bridge, web, "https://atlas.test.appassets.androidplatform.net")
        port = shadowOf(web).createdPorts.last()[1]
    }

    @After fun close() {
        type.getMethod("close").invoke(bridge)
    }

    private fun request(action: String, field: Pair<String, Any>? = null, ok: Boolean = true) {
        val id = port.receivedMessages.size + 1
        val input = JSONObject().put("action", action).put("id", id)
        if (field != null) input.put(field.first, field.second)
        port.postMessage(WebMessage(input.toString()))
        checkReply(id, action, ok)
    }

    private fun checkReply(id: Int, action: String, ok: Boolean = true) {
        val deadline = System.nanoTime() + 5_000_000_000L
        while (port.receivedMessages.size < id && System.nanoTime() < deadline) {
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(5)
        }
        assertEquals(action, id, port.receivedMessages.size)
        val reply = JSONObject(port.receivedMessages.last())
        assertEquals(id, reply.getInt("id"))
        assertEquals(action, ok, reply.getBoolean("ok"))
        if (!ok) assertTrue(reply.getString("error").isNotBlank())
    }

    private fun assertDiscarded() {
        assertTrue(output.closed)
        assertEquals(item, store.deleteStatements.single().uri)
        assertTrue(store.updateStatements.isEmpty())
    }

    @Test fun publishesOnlyAfterWritingBothChunksAndCheckingTheTotal() {
        request("begin", "name" to name)
        val insert = store.insertStatements.single()
        assertEquals(collection, insert.uri)
        with(insert.contentValues) {
            assertEquals(name, getAsString(Media.DISPLAY_NAME))
            assertEquals("video/mp4", getAsString(Media.MIME_TYPE))
            assertEquals("Movies/AtlasLedger", getAsString(Media.RELATIVE_PATH))
            assertEquals(1, getAsInteger(Media.IS_PENDING).toInt())
        }
        val block = first.copyOf(256 * 1024)
        request("chunk", "data" to Base64.encodeToString(block, Base64.NO_WRAP))
        request("chunk", "data" to "AQID")
        assertArrayEquals(block + byteArrayOf(1, 2, 3), output.toByteArray())
        assertTrue(store.updateStatements.isEmpty())
        request("finish", "size" to block.size + 3)
        assertTrue(output.closed)
        val publish = store.updateStatements.single()
        assertEquals(item, publish.uri)
        assertEquals(0, publish.contentValues.getAsInteger(Media.IS_PENDING).toInt())
        request("abort")
        assertTrue(store.deleteStatements.isEmpty())
    }

    @Test fun invalidNameAndChunkWithoutBeginCreateNothing() {
        request("begin", "name" to "../$name", ok = false)
        request("chunk", "data" to header, ok = false)
        assertTrue(store.insertStatements.isEmpty())
        assertTrue(store.updateStatements.isEmpty())
    }

    @Test fun emptyMovieIsDiscarded() {
        request("begin", "name" to name)
        request("finish", "size" to 0, ok = false)
        assertDiscarded()
    }

    @Test fun mismatchedLengthIsDiscarded() {
        request("begin", "name" to name)
        request("chunk", "data" to header)
        request("finish", "size" to first.size + 1, ok = false)
        assertDiscarded()
    }

    @Test fun arbitraryBytesCannotBePublishedAsVideo() {
        request("begin", "name" to name)
        request("chunk", "data" to "AQID", ok = false)
        assertEquals(0, output.size())
        assertDiscarded()
    }

    @Test fun rejectsWrongBoxTypeBeforeWriting() {
        request("begin", "name" to name)
        first[4] = 'x'.code.toByte()
        request("chunk", "data" to Base64.encodeToString(first, Base64.NO_WRAP), ok = false)
        assertEquals(0, output.size())
        assertDiscarded()
    }

    @Test fun truncatedFileTypeBoxIsDiscarded() {
        request("begin", "name" to name)
        val short = first.copyOf(first.size - 1)
        request("chunk", "data" to Base64.encodeToString(short, Base64.NO_WRAP), ok = false)
        assertEquals(0, output.size())
        assertDiscarded()
    }

    @Test fun oversizedChunkIsRejectedBeforeWriting() {
        request("begin", "name" to name)
        val data = Base64.encodeToString(first.copyOf(256 * 1024 + 1), Base64.NO_WRAP)
        request("chunk", "data" to data, ok = false)
        assertEquals(0, output.size())
        assertDiscarded()
    }

    @Test fun diskFullAfterFirstChunkDiscardsPartialMovie() {
        request("begin", "name" to name)
        request("chunk", "data" to header)
        output.full = true
        request("chunk", "data" to "BAUG", ok = false)
        assertArrayEquals(first, output.toByteArray())
        assertDiscarded()
    }

    @Test fun failureOpeningStreamRemovesPendingEntry() {
        store.registerOutputStreamSupplier(item) { throw IOException("Storage unavailable") }
        request("begin", "name" to name, ok = false)
        assertEquals(item, store.deleteStatements.single().uri)
        assertTrue(store.updateStatements.isEmpty())
    }

    @Test fun cancelDeletesOnlyThePendingMovie() {
        request("begin", "name" to name)
        request("chunk", "data" to header)
        request("abort")
        request("abort")
        assertDiscarded()
    }

    @Test fun abortBeforeBeginReplyDeletesTheLateDestination() {
        port.postMessage(WebMessage("""{"id":1,"action":"begin","name":"$name"}"""))
        port.postMessage(WebMessage("""{"id":2,"action":"abort"}"""))
        checkReply(2, "abort")
        assertDiscarded()
    }

    @Test fun abortBeforeChunkReplyDeletesThePendingMovie() {
        request("begin", "name" to name)
        port.postMessage(WebMessage("""{"id":2,"action":"chunk","data":"$header"}"""))
        port.postMessage(WebMessage("""{"id":3,"action":"abort"}"""))
        checkReply(3, "abort")
        request("finish", "size" to first.size, ok = false)
        assertDiscarded()
    }

    @Test fun timeoutWhileClosingStreamPreventsPublication() {
        request("begin", "name" to name)
        request("chunk", "data" to header)
        val closing = CountDownLatch(1)
        val resume = CountDownLatch(1)
        output.beforeClose = {
            closing.countDown()
            check(resume.await(5, TimeUnit.SECONDS))
        }
        try {
            port.postMessage(WebMessage("""{"id":3,"action":"finish","size":${first.size}}"""))
            assertTrue(closing.await(5, TimeUnit.SECONDS))
            port.postMessage(WebMessage("""{"id":4,"action":"abort"}"""))
        } finally {
            resume.countDown()
        }
        checkReply(4, "abort")
        assertFalse(JSONObject(port.receivedMessages[2]).getBoolean("ok"))
        assertDiscarded()
    }

    @Test fun pageCloseDiscardsPendingMovieAndInvalidatesOldChannel() {
        request("begin", "name" to name)
        request("chunk", "data" to header)
        val previous = port
        close()
        assertTrue(previous.connectedPort.isClosed)
        previous.postMessage(WebMessage("""{"id":3,"action":"finish","size":${first.size}}"""))
        connect()
        request("abort")
        assertEquals(2, previous.receivedMessages.size)
        assertDiscarded()
    }
}
