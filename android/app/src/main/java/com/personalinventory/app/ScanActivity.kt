package com.personalinventory.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.os.Bundle
import android.view.View
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import androidx.exifinterface.media.ExifInterface
import androidx.lifecycle.lifecycleScope
import com.personalinventory.app.databinding.ActivityScanBinding
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

/**
 * Native camera screen for adding products, also with no internet: a box shows where the item goes, each photo is
 * checked on the phone (dark, blurry, glare, not in the box) with a reason to retake, and the photos plus a few
 * details are kept as a draft on the phone until SyncWorker can upload them. The saved photo is the camera's original.
 */
class ScanActivity : AppCompatActivity() {
    private lateinit var b: ActivityScanBinding
    private lateinit var store: DraftStore
    private var capture: ImageCapture? = null
    private var draftId = ""
    private val photos = ArrayList<Pair<String, File>>()
    private var pending: File? = null
    private var bizId = 0L

    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) startCamera() else { Toast.makeText(this, "The camera is needed to photograph products.", Toast.LENGTH_LONG).show(); finish() }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        b = ActivityScanBinding.inflate(layoutInflater)
        setContentView(b.root)
        store = DraftStore(this)
        bizId = intent.getLongExtra(EXTRA_BIZ, 0).takeIf { it > 0 } ?: prefs(this).getLong(KEY_BIZ, 0)
        newDraft()
        b.shutter.setOnClickListener { take() }
        b.skipBack.setOnClickListener { showForm() }
        b.retake.setOnClickListener { pending?.delete(); pending = null; b.review.visibility = View.GONE }
        b.useAnyway.setOnClickListener { accept() }
        b.save.setOnClickListener { saveDraft() }
        b.discard.setOnClickListener { photos.forEach { it.second.delete() }; newDraft() }
        b.syncText.setOnClickListener { showDrafts() }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) startCamera()
        else askCamera.launch(Manifest.permission.CAMERA)
        SyncWorker.enqueue(this)
    }

    override fun onResume() { super.onResume(); showCounts() }
    override fun onDestroy() { store.close(); super.onDestroy() }

    private fun newDraft() {
        draftId = store.newId(); photos.clear(); pending = null
        b.form.visibility = View.GONE; b.review.visibility = View.GONE
        b.name.setText(""); b.notes.setText(""); b.type.clearCheck()
        step()
    }

    private fun step() {
        b.stepText.text = if (photos.isEmpty()) "Front: place the item inside the box" else "Back: turn the item over"
        b.skipBack.visibility = if (photos.isEmpty()) View.GONE else View.VISIBLE
    }

    private fun showCounts() {
        val c = store.counts()
        b.syncText.text = when {
            c.waiting == 0 && c.conflicts == 0 -> "All drafts are on the server."
            else -> listOfNotNull(c.waiting.takeIf { it > 0 }?.let { "$it waiting to sync" }, c.conflicts.takeIf { it > 0 }?.let { "$it need attention" }).joinToString(" · ") + " – tap to see"
        }
    }

    private fun startCamera() {
        val f = ProcessCameraProvider.getInstance(this)
        f.addListener({
            val provider = f.get()
            val preview = Preview.Builder().build().also { it.surfaceProvider = b.preview.surfaceProvider }
            capture = ImageCapture.Builder().setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY).build()
            try {
                provider.unbindAll()
                provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, capture)
            } catch (e: Exception) { Toast.makeText(this, "Camera could not start: ${e.message}", Toast.LENGTH_LONG).show() }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun take() {
        val cap = capture ?: return
        b.shutter.isEnabled = false
        val side = if (photos.isEmpty()) "front" else "back"
        val out = File(store.photoDir(draftId), "$side-${System.currentTimeMillis()}.jpg")
        cap.takePicture(ImageCapture.OutputFileOptions.Builder(out).build(), ContextCompat.getMainExecutor(this), object : ImageCapture.OnImageSavedCallback {
            override fun onImageSaved(r: ImageCapture.OutputFileResults) { b.shutter.isEnabled = true; pending = out; review(out) }
            override fun onError(e: ImageCaptureException) { b.shutter.isEnabled = true; Toast.makeText(this@ScanActivity, "Photo failed: ${e.message}", Toast.LENGTH_LONG).show() }
        })
    }

    private fun review(f: File) {
        lifecycleScope.launch {
            val (bmp, res) = withContext(Dispatchers.Default) { checkPhoto(f, b.frame.fw.toDouble(), b.frame.fh.toDouble()) }
            b.reviewImage.setImageBitmap(bmp)
            b.reviewText.text = if (res == null) "Could not check this photo." else if (res.ok) "Looks good." else res.problems.joinToString("\n") { it.message }
            b.useAnyway.text = if (res == null || res.ok) "Use photo" else "Use anyway"
            b.review.visibility = View.VISIBLE
        }
    }

    private fun accept() {
        val f = pending ?: return
        photos += (if (photos.isEmpty()) "front" else "back") to f
        pending = null
        b.review.visibility = View.GONE
        if (photos.size >= 2) showForm() else step()
    }

    private fun showForm() {
        b.formPhotos.text = "${photos.size} photo${if (photos.size == 1) "" else "s"} taken"
        b.form.visibility = View.VISIBLE
    }

    private fun saveDraft() {
        if (photos.isEmpty()) return
        val type = when (b.type.checkedRadioButtonId) { R.id.typeNote -> "banknote"; R.id.typeCoin -> "coin"; R.id.typeOther -> "other"; else -> "" }
        store.save(draftId, bizId, b.name.text.toString(), type, b.notes.text.toString(), photos)
        SyncWorker.enqueue(this)
        Toast.makeText(this, "Saved on this phone. It uploads when you are online.", Toast.LENGTH_LONG).show()
        newDraft(); showCounts()
    }

    private fun showDrafts() {
        val list = store.all()
        if (list.isEmpty()) { showCounts(); return }
        val labels = list.map { d ->
            val n = d.name.ifBlank { "Unnamed draft" }
            when (d.status) { DraftStore.Status.CONFLICT -> "⚠ $n – ${d.error}"; else -> "⏳ $n – waiting to sync (${d.photos.size} photos)" }
        }.toTypedArray()
        AlertDialog.Builder(this).setTitle("Drafts on this phone").setItems(labels) { _, i ->
            val d = list[i]
            if (d.status != DraftStore.Status.CONFLICT) return@setItems
            AlertDialog.Builder(this).setTitle(d.name.ifBlank { "Unnamed draft" }).setMessage("The server did not accept this draft:\n\n${d.error}\n\nNothing was changed on the server. Fix the cause (for example sign in, or a free product slot), then retry – or discard it.")
                .setPositiveButton("Retry") { _, _ -> store.retry(d.id); SyncWorker.enqueue(this); showCounts() }
                .setNegativeButton("Discard") { _, _ -> store.delete(d.id); showCounts() }
                .setNeutralButton("Close", null).show()
        }.setPositiveButton("Sync now") { _, _ -> SyncWorker.enqueue(this) }.setNegativeButton("Close", null).show()
    }

    companion object {
        const val EXTRA_BIZ = "biz"
        private const val KEY_BIZ = "scan_biz"
        fun prefs(ctx: Context) = ctx.getSharedPreferences("scan", Context.MODE_PRIVATE)
        fun open(ctx: Context, bizId: Long) {
            if (bizId > 0) prefs(ctx).edit().putLong(KEY_BIZ, bizId).apply()
            ctx.startActivity(Intent(ctx, ScanActivity::class.java).putExtra(EXTRA_BIZ, bizId))
        }

        /** Small, upright copy of the photo for the screen and the checks (the file itself is not changed). */
        fun checkPhoto(f: File, fw: Double, fh: Double): Pair<Bitmap?, QualityCheck.Result?> {
            val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(f.absolutePath, o)
            var s = 1
            while (o.outWidth / (s * 2) >= 640 && o.outHeight / (s * 2) >= 480) s *= 2
            val raw = BitmapFactory.decodeFile(f.absolutePath, BitmapFactory.Options().apply { inSampleSize = s }) ?: return null to null
            val deg = when (ExifInterface(f.absolutePath).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90f; ExifInterface.ORIENTATION_ROTATE_180 -> 180f; ExifInterface.ORIENTATION_ROTATE_270 -> 270f; else -> 0f
            }
            val bmp = if (deg == 0f) raw else Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, Matrix().apply { postRotate(deg) }, true)
            val small = Bitmap.createScaledBitmap(bmp, 320, (320.0 * bmp.height / bmp.width).toInt().coerceAtLeast(3), true)
            val px = IntArray(small.width * small.height)
            small.getPixels(px, 0, small.width, 0, 0, small.width, small.height)
            val luma = IntArray(px.size) { val c = px[it]; (299 * ((c shr 16) and 255) + 587 * ((c shr 8) and 255) + 114 * (c and 255)) / 1000 }
            return bmp to QualityCheck.check(luma, small.width, small.height, QualityCheck.centredFrame(small.width, small.height, fw, fh))
        }
    }
}
