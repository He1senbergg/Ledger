package cn.ledger.check7

import android.content.ContentResolver
import android.graphics.*
import android.net.Uri
import java.io.IOException

/** Decode only the chosen image. Preview sampling never sets the saved icon's resolution. */
class IconPhoto {
    private val source: ImageDecoder.Source
    val width: Int
    val height: Int
    val preview: Bitmap

    constructor(resolver: ContentResolver, uri: Uri) {
        source = ImageDecoder.createSource({ resolver.openAssetFileDescriptor(uri, "r") })
        val dimensions: IntArray = IntArray(2)
        preview = ImageDecoder.decodeBitmap(source, { decoder, info, s ->
            val w = info.size.width
            val h = info.size.height
            dimensions[0] = w
            dimensions[1] = h
            decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE)
            // Bound the movable preview by area; a very tall photo should not lose its short edge.
            var ratio: Double = Math.min(1.0, Math.sqrt(4_000_000.0 / w / h))
            ratio = Math.min(ratio, 8192.0 / Math.max(w, h))
            decoder.setTargetSize(Math.max(1, (Math.round(w * ratio)).toInt()), Math.max(1, (Math.round(h * ratio)).toInt()))
        })
        width = dimensions[0]
        height = dimensions[1]
    }

    fun region(area: Rect, pixels: Int): Bitmap {
        return ImageDecoder.decodeBitmap(source, { decoder, info, s ->
            if (info.getSize().getWidth() != width || info.getSize().getHeight() != height) throw IllegalStateException("Image changed")
            decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE)
            val ratio: Double = Math.min(1.0, (pixels).toDouble() / area.width())
            val w: Int = (Math.round(width * ratio)).toInt()
            val h: Int = (Math.round(height * ratio)).toInt()
            val size: Int = Math.min(area.width(), pixels)
            val x: Int = Math.min(w - size, (Math.round(area.left * ratio)).toInt())
            val y: Int = Math.min(h - size, (Math.round(area.top * ratio)).toInt())
            decoder.setTargetSize(w, h)
            decoder.setCrop(Rect(x, y, x + size, y + size))
        })
    }

    fun result(area: Rect): Bitmap {
        val part: Bitmap = region(area, OUTPUT * 2)
        val out: Bitmap = Bitmap.createBitmap(OUTPUT, OUTPUT, Bitmap.Config.ARGB_8888)
        val c = Canvas(out)
        c.drawColor(Color.WHITE)
        c.drawBitmap(part, null, Rect(0, 0, OUTPUT, OUTPUT), Paint(Paint.FILTER_BITMAP_FLAG))
        return out
    }

    companion object {
        const val OUTPUT: Int = 384
    }
}
