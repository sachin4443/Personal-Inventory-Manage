package com.personalinventory.app

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.OpenableColumns
import android.provider.Settings
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.widget.Toast
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.lifecycleScope
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Answers the web app's <input type="file"> with Camera, Gallery or Files.
 *
 * Every picked file is copied into the app cache with a correct name/extension and
 * returned as a content URI, so the web app sees the same File.name / File.type
 * it would see in a desktop browser. Images from the camera or in formats the server
 * does not accept everywhere (HEIC …) are converted to upright JPEGs.
 *
 * Must be constructed during Activity initialisation (registers result launchers).
 */
class FileChooser(private val activity: AppCompatActivity) {

    private var callback: ValueCallback<Array<Uri>>? = null
    private var multiple = false
    private var cameraFile: File? = null

    // Read lazily: the Activity has no Context yet while it is being constructed.
    private val authority get() = activity.packageName + ".files"
    private val uploadsRoot get() = File(activity.cacheDir, "uploads")

    private val cameraPermission = activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) launchCamera() else {
            val permanentlyDenied = !activity.shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)
            if (permanentlyDenied) showOpenSettings() else Toast.makeText(activity, R.string.camera_permission_denied, Toast.LENGTH_LONG).show()
            deliver(null)
        }
    }
    private val takePicture = activity.registerForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val f = cameraFile
        if (!ok || f == null || !f.exists() || f.length() == 0L) { deliver(null); return@registerForActivityResult }
        process { listOf(cameraToUpload(f)) }
    }
    private val pickOne = activity.registerForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri == null) deliver(null) else process { listOfNotNull(copyForUpload(uri, forceImage = true)) }
    }
    private val pickMany = activity.registerForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(20)) { uris ->
        if (uris.isEmpty()) deliver(null) else process { uris.mapNotNull { copyForUpload(it, forceImage = true) } }
    }
    private val openOne = activity.registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) deliver(null) else process { listOfNotNull(copyForUpload(uri, forceImage = false)) }
    }
    private val openMany = activity.registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (uris.isEmpty()) deliver(null) else process { uris.mapNotNull { copyForUpload(it, forceImage = false) } }
    }

    private var docMimes: Array<String> = arrayOf("*/*")

    /** WebChromeClient.onShowFileChooser entry point. */
    fun show(cb: ValueCallback<Array<Uri>>, params: WebChromeClient.FileChooserParams): Boolean {
        callback?.onReceiveValue(null) // never leave an earlier request hanging
        callback = cb
        multiple = params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE
        val accept = MimeUtil.parseAccept(params.acceptTypes)
        docMimes = accept.mimeTypes.toTypedArray()

        if (!accept.allowsImages) { launchFiles(); return true } // e.g. Excel/CSV import
        if (params.isCaptureEnabled) { startCamera(); return true } // v1.2 "Camera" tile (capture=environment)

        val options = arrayOf(
            activity.getString(R.string.source_camera),
            activity.getString(R.string.source_gallery),
            activity.getString(R.string.source_files),
        )
        var chosen = false
        MaterialAlertDialogBuilder(activity)
            .setTitle(R.string.choose_source)
            .setItems(options) { _, which ->
                chosen = true
                when (which) { 0 -> startCamera(); 1 -> launchGallery(); else -> launchFiles() }
            }
            .setOnDismissListener { if (!chosen) deliver(null) }
            .show()
        return true
    }

    private fun startCamera() {
        if (ContextCompat.checkSelfPermission(activity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) launchCamera()
        else cameraPermission.launch(Manifest.permission.CAMERA)
    }

    private fun launchCamera() {
        val dir = File(activity.cacheDir, "camera").apply { mkdirs() }
        val f = File(dir, "capture_${System.currentTimeMillis()}.jpg")
        cameraFile = f
        try {
            takePicture.launch(FileProvider.getUriForFile(activity, authority, f))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(activity, R.string.no_camera, Toast.LENGTH_LONG).show(); deliver(null)
        }
    }

    private fun launchGallery() {
        val req = PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
        try { if (multiple) pickMany.launch(req) else pickOne.launch(req) }
        catch (_: ActivityNotFoundException) { launchFiles() }
    }

    private fun launchFiles() {
        try { if (multiple) openMany.launch(docMimes) else openOne.launch(docMimes) }
        catch (_: ActivityNotFoundException) { deliver(null) }
    }

    private fun process(work: suspend () -> List<Uri>) {
        activity.lifecycleScope.launch {
            val result = try { withContext(Dispatchers.IO) { work() } } catch (_: Exception) { emptyList() }
            if (result.isEmpty()) Toast.makeText(activity, R.string.file_read_error, Toast.LENGTH_LONG).show()
            deliver(result.takeIf { it.isNotEmpty() }?.toTypedArray())
        }
    }

    private fun deliver(uris: Array<Uri>?) {
        val cb = callback ?: return
        callback = null
        cb.onReceiveValue(uris)
    }

    private fun newUploadDir(): File =
        File(uploadsRoot, System.nanoTime().toString()).apply { mkdirs() }

    private fun cameraToUpload(captured: File): Uri {
        val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
        val out = ImageProcessor.toJpeg(activity, Uri.fromFile(captured), File(newUploadDir(), "photo_$stamp.jpg"))
        captured.delete()
        return FileProvider.getUriForFile(activity, authority, out)
    }

    /** Copies one picked file into the cache; returns null if it cannot be read or is too large. */
    private fun copyForUpload(source: Uri, forceImage: Boolean): Uri? {
        val resolver = activity.contentResolver
        var displayName: String? = null
        var size = -1L
        resolver.query(source, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                displayName = c.getString(0)
                if (!c.isNull(1)) size = c.getLong(1)
            }
        }
        val mime = MimeUtil.normalize(resolver.getType(source)) ?: MimeUtil.mimeForName(displayName)
        val isImage = mime?.startsWith("image/") == true || forceImage
        val dir = newUploadDir()

        // JPEG/PNG under the upload limit are sent unchanged; other images (HEIC, WebP, GIF, huge files) become JPEG.
        if (isImage && (mime !in listOf("image/jpeg", "image/png") || size > MAX_UPLOAD_BYTES)) {
            val base = (displayName ?: "image").substringBeforeLast('.').ifBlank { "image" }
            val out = ImageProcessor.toJpeg(activity, source, File(dir, MimeUtil.safeFileName("$base.jpg", "image/jpeg")))
            return FileProvider.getUriForFile(activity, authority, out)
        }
        if (size > MAX_COPY_BYTES) return null
        val out = File(dir, MimeUtil.safeFileName(displayName, mime, "file"))
        resolver.openInputStream(source)?.use { input ->
            out.outputStream().use { output ->
                val buf = ByteArray(64 * 1024); var total = 0L
                while (true) {
                    val n = input.read(buf); if (n < 0) break
                    total += n
                    if (total > MAX_COPY_BYTES) { out.delete(); return null }
                    output.write(buf, 0, n)
                }
            }
        } ?: return null
        return FileProvider.getUriForFile(activity, authority, out)
    }

    private fun showOpenSettings() {
        MaterialAlertDialogBuilder(activity)
            .setMessage(R.string.camera_permission_denied)
            .setPositiveButton(R.string.open_settings) { _, _ ->
                activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", activity.packageName, null)))
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    /** Deletes uploads from earlier sessions. */
    fun cleanUp() {
        uploadsRoot.deleteRecursively()
        File(activity.cacheDir, "camera").deleteRecursively()
    }

    companion object {
        const val MAX_UPLOAD_BYTES = 10L * 1024 * 1024
        const val MAX_COPY_BYTES = 30L * 1024 * 1024
    }
}
