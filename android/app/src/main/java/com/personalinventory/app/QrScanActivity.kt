package com.personalinventory.app

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.text.InputType
import android.widget.EditText
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import android.webkit.CookieManager
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import com.personalinventory.app.databinding.ActivityQrBinding
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.concurrent.Executors

/**
 * Native QR scanning (ML Kit, on the phone, no internet needed).
 *  stocktake – every label goes into ScanQueue at once (beep + vibration), then is sent when there is signal; the
 *              server's answer ("found", "not expected here"…) is shown when it arrives. Works in a vault without signal.
 *  find      – the first label read is handed back to the web page, which opens that product.
 */
class QrScanActivity : AppCompatActivity() {
    private lateinit var b: ActivityQrBinding
    private lateinit var queue: ScanQueue
    private var mode = MODE_FIND
    private var bizId = 0L
    private var stId = 0L
    private var lastRaw = ""; private var lastAt = 0L
    private var lastScan: ScanQueue.Scan? = null
    private var session = 0
    private val analysis = Executors.newSingleThreadExecutor()
    private var tone: ToneGenerator? = null
    @Volatile private var finished = false

    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) startCamera() else { Toast.makeText(this, "The camera is needed to scan labels.", Toast.LENGTH_LONG).show(); finishWith(null) }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        b = ActivityQrBinding.inflate(layoutInflater)
        setContentView(b.root)
        queue = ScanQueue(this)
        mode = intent.getStringExtra(EXTRA_MODE) ?: MODE_FIND
        bizId = intent.getLongExtra(EXTRA_BIZ, 0)
        stId = intent.getLongExtra(EXTRA_ST, 0)
        b.frame.fw = 0.62f; b.frame.fh = 0.32f
        b.title.text = if (mode == MODE_STOCKTAKE) (intent.getStringExtra(EXTRA_LABEL) ?: "Stock-take") else "Scan a label"
        b.typeId.setOnClickListener { typeId() }
        b.count.setOnClickListener { askCount(lastScan) }
        b.done.setOnClickListener { finishWith(null) }
        if (mode != MODE_STOCKTAKE) b.done.text = "Cancel"
        try { tone = ToneGenerator(AudioManager.STREAM_NOTIFICATION, 70) } catch (_: Exception) { tone = null }
        showCounts()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) startCamera()
        else askCamera.launch(Manifest.permission.CAMERA)
    }

    override fun onDestroy() { analysis.shutdown(); tone?.release(); queue.close(); super.onDestroy() }

    @Deprecated("Back finishes like Done")
    override fun onBackPressed() { finishWith(null) }

    private fun startCamera() {
        val f = ProcessCameraProvider.getInstance(this)
        f.addListener({
            val provider = f.get()
            val preview = Preview.Builder().build().also { it.surfaceProvider = b.preview.surfaceProvider }
            val scanner = BarcodeScanning.getClient(BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build())
            val ia = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
            ia.setAnalyzer(analysis) { proxy ->
                val img = proxy.image
                if (img == null || finished) { proxy.close(); return@setAnalyzer }
                scanner.process(InputImage.fromMediaImage(img, proxy.imageInfo.rotationDegrees))
                    .addOnSuccessListener { list -> list.firstOrNull { !it.rawValue.isNullOrBlank() }?.rawValue?.let { runOnUiThread { onCode(it) } } }
                    .addOnCompleteListener { proxy.close() }
            }
            try {
                provider.unbindAll()
                provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, ia)
            } catch (e: Exception) { Toast.makeText(this, "Camera could not start: ${e.message}", Toast.LENGTH_LONG).show() }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun onCode(raw0: String) {
        val raw = raw0.trim().take(300)
        val now = System.currentTimeMillis()
        if (finished || (raw == lastRaw && now - lastAt < 2500)) return // the same label still in front of the camera
        lastRaw = raw; lastAt = now
        if (mode != MODE_STOCKTAKE) { feedback(true); finishWith(raw); return }
        add(raw, null)
    }

    private fun add(raw: String, counted: Double?) {
        if (counted == null && queue.seen(stId, raw)) {
            feedback(false); show("Already scanned – counted once", WARN); return
        }
        val s = queue.add(bizId, stId, raw, counted)
        if (counted == null) { session++; lastScan = s }
        feedback(true)
        show(if (counted == null) "Saved · sending…" else "Count saved · sending…", OK)
        showCounts()
        send(s.id)
    }

    /** Try to send this scan now; without signal it waits for SyncWorker. */
    private fun send(id: String) {
        lifecycleScope.launch {
            val out = withContext(Dispatchers.IO) {
                ScanSync(queue, HttpSyncApi(BuildConfig.APP_URL) { CookieManager.getInstance().getCookie(BuildConfig.APP_URL) }).run(only = id)
            }
            val s = queue.get(id)
            when {
                s == null -> {}
                s.status == ScanQueue.Status.DONE -> {
                    val good = s.result == "ok" || s.result == "count"
                    show(s.message.ifBlank { "Sent" }, if (good) OK else WARN)
                    if (!good) feedback(false)
                    if (s.counted == null) b.count.visibility = if (s.result == "ok" || s.result == "unexpected") android.view.View.VISIBLE else android.view.View.GONE
                    if (s.needsCount) askCount(s)
                }
                s.status == ScanQueue.Status.CONFLICT -> { feedback(false); show(s.message, ERR) }
                out.needsSignIn -> { show("Saved on the phone. Sign in again in the app to send it.", WARN); SyncWorker.enqueue(this@QrScanActivity) }
                else -> { show("No signal – saved on the phone, sent when online", WARN); SyncWorker.enqueue(this@QrScanActivity) }
            }
            showCounts()
        }
    }

    private fun askCount(s: ScanQueue.Scan?) {
        s ?: return
        val input = EditText(this).apply { inputType = InputType.TYPE_CLASS_NUMBER; hint = "Pieces counted" }
        AlertDialog.Builder(this).setTitle("How many pieces?")
            .setMessage("For a quantity item, count the pieces of this product here.")
            .setView(input)
            .setPositiveButton("Save") { _, _ -> input.text.toString().toDoubleOrNull()?.takeIf { it >= 0 }?.let { add(s.raw, it) } }
            .setNegativeButton("Later", null).show()
    }

    private fun typeId() {
        val input = EditText(this).apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS; hint = "e.g. INB-000123" }
        AlertDialog.Builder(this).setTitle("Type the product ID").setView(input)
            .setPositiveButton("Add") { _, _ -> input.text.toString().trim().takeIf { it.isNotEmpty() }?.let { onCode(it) } }
            .setNegativeButton("Cancel", null).show()
    }

    private fun showCounts() {
        if (mode != MODE_STOCKTAKE) { b.counts.text = "Opens the product it belongs to"; return }
        val c = queue.counts(stId)
        b.counts.text = buildString {
            append("$session scanned now")
            if (c.waiting > 0) append(" · ${c.waiting} waiting to send")
            if (c.conflicts > 0) append(" · ${c.conflicts} refused")
        }
    }

    private fun show(text: String, kind: Int) {
        b.result.text = text
        b.result.setBackgroundColor(when (kind) { OK -> 0xCC1E6B47.toInt(); WARN -> 0xCC8A5A12.toInt(); else -> 0xCCA33A3A.toInt() })
    }

    private fun feedback(good: Boolean) {
        try { tone?.startTone(if (good) ToneGenerator.TONE_PROP_BEEP else ToneGenerator.TONE_PROP_NACK, if (good) 120 else 250) } catch (_: Exception) { }
        try {
            val v = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator ?: return
            if (Build.VERSION.SDK_INT >= 26) v.vibrate(if (good) VibrationEffect.createOneShot(40, 180) else VibrationEffect.createWaveform(longArrayOf(0, 80, 60, 80), -1))
            else @Suppress("DEPRECATION") v.vibrate(if (good) 40 else 200)
        } catch (_: Exception) { }
    }

    private fun finishWith(text: String?) {
        if (finished) return
        finished = true
        val c = if (mode == MODE_STOCKTAKE) queue.counts(stId) else ScanQueue.Counts(0, 0)
        setResult(Activity.RESULT_OK, Intent().putExtra(RES_TEXT, text ?: "").putExtra(RES_SCANNED, session).putExtra(RES_WAITING, c.waiting).putExtra(RES_CONFLICTS, c.conflicts))
        finish()
    }

    companion object {
        const val MODE_FIND = "find"; const val MODE_STOCKTAKE = "stocktake"
        const val EXTRA_MODE = "mode"; const val EXTRA_BIZ = "biz"; const val EXTRA_ST = "st"; const val EXTRA_LABEL = "label"
        const val RES_TEXT = "text"; const val RES_SCANNED = "scanned"; const val RES_WAITING = "waiting"; const val RES_CONFLICTS = "conflicts"
        private const val OK = 0; private const val WARN = 1; private const val ERR = 2
        fun intent(ctx: Context, mode: String, bizId: Long, stocktakeId: Long, label: String): Intent =
            Intent(ctx, QrScanActivity::class.java).putExtra(EXTRA_MODE, mode).putExtra(EXTRA_BIZ, bizId).putExtra(EXTRA_ST, stocktakeId).putExtra(EXTRA_LABEL, label.take(80))
    }
}
