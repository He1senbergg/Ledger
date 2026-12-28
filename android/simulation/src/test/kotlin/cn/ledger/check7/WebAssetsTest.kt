package cn.ledger.check7

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import org.junit.Assert.*
import org.junit.Test

class WebAssetsTest {
    private val page = "life/index.html"
    private val html = "<html></html>"
    private val blobId = "6c70bcfe4d48d15f8a6531d6b491e65d641a377c"
    private val revision = "dec67519ec5b8f015af48f9adb9da9acf580658e"

    private fun legacyArchive(): ByteArray {
        val bytes = ByteArrayOutputStream()
        ZipOutputStream(bytes).use {
            it.putNextEntry(ZipEntry("Ledger-$revision/$page"))
            it.write(html.toByteArray())
            it.closeEntry()
        }
        return bytes.toByteArray()
    }

    @Test
    fun legacyFileIdentityAndZipLayoutSurviveARefresh() {
        val ids = mapOf(page to blobId)
        assertEquals(blobId, WebAssets.blob(html.toByteArray()))
        assertEquals(revision, WebAssets.fingerprint(ids))
        val old = WebAssets.load(legacyArchive(), revision, "$page\r\n", "", "life")
        assertEquals(html, old.page(page))
        assertSame(
            old,
            WebAssets.sync("life", ids, old, page, "") { _, _ ->
                error("unchanged legacy snapshot must not re-download")
            },
        )
        ZipInputStream(old.archive().inputStream()).use {
            assertEquals("Ledger-$revision/$page", it.nextEntry.name)
            assertEquals(html, it.readBytes().decodeToString())
            assertNull(it.nextEntry)
        }
    }

    @Test
    fun invalidContentNeverReplacesThePreviousPage() {
        val old = WebAssets.load(legacyArchive(), revision, page, "", "life")
        for (invalid in listOf("<html>", "$html\u0000", "$html\ufffd")) {
            val bytes = invalid.toByteArray()
            val ids = mapOf(page to WebAssets.blob(bytes))
            assertThrows(IOException::class.java) {
                WebAssets.sync("life", ids, old, page, "") { _, _ -> bytes }
            }
            assertEquals(html, old.page(page))
        }
        assertThrows(IOException::class.java) { WebAssets.read(ByteArray(11).inputStream(), 10) }
        assertThrows(IOException::class.java) {
            WebAssets.load(legacyArchive(), "b".repeat(40), page, "", "life")
        }
    }

    @Test
    fun unsupportedInputsAreRejectedBeforeAnyDownload() {
        for (ids in
            listOf(
                emptyMap(),
                mapOf(page to "invalid"),
                mapOf("life/../time/index.html" to blobId),
                mapOf("life/sw.js" to blobId),
                mapOf("life/page.test.mjs" to blobId),
                (0..200).associate { "life/file-$it.js" to blobId },
            )) {
            assertThrows(IOException::class.java) {
                WebAssets.sync("life", ids, null, page, "") { _, _ -> error("unexpected download") }
            }
        }
    }
}
