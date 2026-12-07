package com.personalinventory.app

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.FileProvider
import java.io.File

/**
 * Saves downloaded files:
 *  - Android 10+: public Downloads/PersonalInventory (MediaStore, no permission needed)
 *  - Android 8–9: the app's own Downloads folder (no storage permission needed)
 */
object DownloadSaver {
    const val SUBFOLDER = "PersonalInventory"

    data class Saved(val uri: Uri, val displayName: String, val mime: String)

    fun save(context: Context, rawName: String, rawMime: String, bytes: ByteArray): Saved {
        val mime = MimeUtil.normalize(rawMime) ?: MimeUtil.mimeForName(rawName) ?: "application/octet-stream"
        val name = MimeUtil.safeFileName(rawName, mime, "download")
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = context.contentResolver
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, name)
                put(MediaStore.Downloads.MIME_TYPE, mime)
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + SUBFOLDER)
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException("Storage unavailable")
            try {
                resolver.openOutputStream(uri)!!.use { it.write(bytes) }
                resolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
            } catch (e: Exception) {
                resolver.delete(uri, null, null); throw e
            }
            Saved(uri, name, mime)
        } else {
            val dir = File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: File(context.filesDir, "Download"), "")
            dir.mkdirs()
            val file = uniqueFile(dir, name)
            file.writeBytes(bytes)
            Saved(FileProvider.getUriForFile(context, context.packageName + ".files", file), file.name, mime)
        }
    }

    private fun uniqueFile(dir: File, name: String): File {
        var f = File(dir, name)
        if (!f.exists()) return f
        val ext = MimeUtil.extensionOf(name)
        val base = if (ext.isEmpty()) name else name.dropLast(ext.length + 1)
        var i = 1
        while (f.exists()) { f = File(dir, if (ext.isEmpty()) "$base ($i)" else "$base ($i).$ext"); i++ }
        return f
    }
}
