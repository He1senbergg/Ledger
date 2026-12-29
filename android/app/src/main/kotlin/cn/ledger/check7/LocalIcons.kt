package cn.ledger.check7

import android.content.*
import android.content.pm.*
import android.graphics.*
import android.graphics.drawable.*
import android.os.PersistableBundle
import android.widget.ImageView
import java.io.*
import java.util.*

/** One launcher shortcut. The original launcher and clock shortcuts are never changed. */
object LocalIcons {
    private const val ID: String = "ledger.custom"
    private const val PHOTO: String = "photo"

    fun prefs(c: Context): SharedPreferences {
        return c.getSharedPreferences("local_icons", 0)
    }

    fun file(c: Context, key: String): File {
        if (!key.matches(Regex("[0-9a-f]{32}"))) throw IllegalArgumentException()
        return File(c.getNoBackupFilesDir(), key + ".png")
    }

    fun label(c: Context, key: String): String {
        return prefs(c).getString(key, "Ledger") ?: "Ledger"
    }

    fun keys(c: Context): MutableList<String> {
        val result = ArrayList<String>()
        for (k in prefs(c).getString("order", "").orEmpty().split(Regex(",")).toTypedArray()) {
            if (!k.isEmpty() && file(c, k).isFile()) result.add(k)
        }
        return result
    }

    fun save(c: Context, image: Bitmap): String {
        val key: String = UUID.randomUUID().toString().replace("-", "")
        val target: File = file(c, key)
        try {
            FileOutputStream(target).use { stream ->
                if (!image.compress(Bitmap.CompressFormat.PNG, 100, stream)) throw IOException()
            }
        } catch (e: IOException) {
            target.delete()
            throw e
        }
        val order = keys(c)
        order.add(key)
        prefs(c).edit().putString("order", order.joinToString(",")).apply()
        return key
    }

    private fun pinned(c: Context): ShortcutInfo? {
        for (item in c.getSystemService(ShortcutManager::class.java).getPinnedShortcuts()) {
            if (ID.equals(item.getId())) return item
        }
        return null
    }

    // Read the launcher's accepted choice, not a pending or cancelled pin request.
    fun current(c: Context): String {
        try {
            val key = pinned(c)?.extras?.getString(PHOTO).orEmpty()
            if (key.isNotEmpty() && file(c, key).isFile()) return key
        } catch (unavailable: RuntimeException) {}
        return ""
    }

    fun preview(view: ImageView, key: String) {
        val c: Context = view.getContext()
        val size: Int = view.getLayoutParams().width
        val mask = GradientDrawable()
        mask.setColor(Color.WHITE)
        mask.setCornerRadius(size * .23f)
        view.setBackground(mask)
        view.setClipToOutline(true)
        view.setScaleType(ImageView.ScaleType.FIT_XY)
        if (!key.isEmpty()) {
            val opts = BitmapFactory.Options()
            opts.inSampleSize = Math.max(1, Integer.highestOneBit(384 / Math.max(1, size)))
            val bitmap: Bitmap? = BitmapFactory.decodeFile(file(c, key).getPath(), opts)
            if (bitmap != null) {
                view.setImageBitmap(bitmap)
                return
            }
        }
        var art: Drawable = requireNotNull(c.getDrawable(R.drawable.icon))
        if (art is AdaptiveIconDrawable) {
            val icon = art
            val extra: Int = Math.round(size * AdaptiveIconDrawable.getExtraInsetFraction())
            art = InsetDrawable(LayerDrawable(arrayOf(icon.getBackground(), icon.getForeground())), -extra)
        }
        view.setImageDrawable(art)
    }

    private fun artwork(c: Context, key: String, size: Int): Icon {
        if (key.isEmpty()) return Icon.createWithResource(c, R.drawable.icon)
        val source: Bitmap? = BitmapFactory.decodeFile(file(c, key).getPath())
        if (source == null) throw IllegalStateException()
        val out: Bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        val path = Path()
        path.addRoundRect(0f, 0f, (size).toFloat(), (size).toFloat(), size * .23f, size * .23f, Path.Direction.CW)
        canvas.clipPath(path)
        canvas.drawBitmap(source, null, Rect(0, 0, size, size), Paint(Paint.FILTER_BITMAP_FLAG))
        return Icon.createWithBitmap(out)
    }

    fun use(c: Context, key: String, name: String): Boolean {
        val sm: ShortcutManager = c.getSystemService(ShortcutManager::class.java)
        val existing: ShortcutInfo? = pinned(c)
        if (existing == null && key.isEmpty()) return true
        val extras = PersistableBundle()
        extras.putString(PHOTO, key)
        val info: ShortcutInfo = ShortcutInfo.Builder(c, ID).setShortLabel(name).setExtras(extras).setIcon(artwork(c, key, Math.min(384, Math.max(96, sm.getIconMaxWidth())))).setActivity(ComponentName(c, Ledger::class.java)).setIntent(Intent(c, Ledger::class.java).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).addFlags((Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED))).build()
        if (existing == null) {
            if (!sm.isRequestPinShortcutSupported() || !sm.requestPinShortcut(info, null)) throw UnsupportedOperationException()
            return false
        }
        if (!sm.updateShortcuts(Collections.singletonList(info))) throw IllegalStateException()
        return true
    }

    fun remove(c: Context, key: String) {
        val item: ShortcutInfo? = pinned(c)
        if (key == item?.extras?.getString(PHOTO)) use(c, "", "Ledger")
        val order = keys(c)
        order.remove(key)
        if (!file(c, key).delete()) throw IOException()
        prefs(c).edit().remove(key).putString("order", order.joinToString(",")).apply()
    }
}
