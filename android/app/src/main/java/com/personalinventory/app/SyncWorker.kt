package com.personalinventory.app

import android.content.Context
import android.webkit.CookieManager
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.DataOutputStream
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

/** Uploads waiting drafts when the phone is online; Android runs it again later if the network drops. */
class SyncWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val store = DraftStore(applicationContext)
        val scans = ScanQueue(applicationContext)
        try {
            val api = HttpSyncApi(BuildConfig.APP_URL) { CookieManager.getInstance().getCookie(BuildConfig.APP_URL) }
            val out = DraftSync(store, api).run()
            val s = ScanSync(scans, api).run()
            scans.prune()
            if ((out.retryLater && !out.needsSignIn) || (s.retryLater && !s.needsSignIn)) Result.retry() else Result.success()
        } finally { store.close(); scans.close() }
    }

    companion object {
        private const val NAME = "draft-sync"
        fun enqueue(ctx: Context) {
            val req = OneTimeWorkRequestBuilder<SyncWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            try { WorkManager.getInstance(ctx).enqueueUniqueWork(NAME, ExistingWorkPolicy.APPEND_OR_REPLACE, req) }
            catch (e: IllegalStateException) { android.util.Log.w("SyncWorker", "WorkManager not ready: " + e.message) }
        }
    }
}

/** The app's own server, with the same session cookie as the web pages. */
class HttpSyncApi(private val base: String, private val cookie: () -> String?) : DraftSync.Api, ScanSync.Api {
    private fun open(path: String, bizId: Long): HttpURLConnection {
        val c = URL(base + path).openConnection() as HttpURLConnection
        c.connectTimeout = 15_000; c.readTimeout = 60_000
        c.requestMethod = "POST"; c.doOutput = true
        c.setRequestProperty("X-SH", "1")
        c.setRequestProperty("Accept", "application/json")
        cookie()?.let { c.setRequestProperty("Cookie", it) }
        if (bizId > 0) c.setRequestProperty("X-Business", bizId.toString())
        return c
    }

    private fun read(c: HttpURLConnection): DraftSync.Resp {
        val code = c.responseCode
        val s = (if (code >= 400) c.errorStream else c.inputStream)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
        c.disconnect()
        return DraftSync.Resp(code, s)
    }

    @Throws(IOException::class)
    override fun createItem(bizId: Long, json: JSONObject): DraftSync.Resp {
        val c = open("/api/items", bizId)
        c.setRequestProperty("Content-Type", "application/json")
        c.outputStream.use { it.write(json.toString().toByteArray()) }
        return read(c)
    }

    @Throws(IOException::class)
    override fun scan(bizId: Long, stocktakeId: Long, json: JSONObject): DraftSync.Resp {
        val c = open("/api/items/stocktakes/$stocktakeId/scan", bizId)
        c.setRequestProperty("Content-Type", "application/json")
        c.outputStream.use { it.write(json.toString().toByteArray()) }
        return read(c)
    }

    @Throws(IOException::class)
    override fun uploadPhoto(bizId: Long, itemId: Long, kind: String, file: File, uploadKey: String): DraftSync.Resp {
        val b = "----369numis" + System.nanoTime()
        val c = open("/api/files", bizId)
        c.setRequestProperty("Content-Type", "multipart/form-data; boundary=$b")
        c.setChunkedStreamingMode(64 * 1024)
        DataOutputStream(c.outputStream).use { o ->
            fun field(n: String, v: String) { o.writeBytes("--$b\r\nContent-Disposition: form-data; name=\"$n\"\r\n\r\n$v\r\n") }
            field("ownerType", "item"); field("ownerId", itemId.toString()); field("kind", "photo")
            field("caption", if (kind == "back") "Back" else "Front"); field("uploadKey", uploadKey)
            o.writeBytes("--$b\r\nContent-Disposition: form-data; name=\"file\"; filename=\"${kind}.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n")
            file.inputStream().use { it.copyTo(o) }
            o.writeBytes("\r\n--$b--\r\n")
        }
        return read(c)
    }
}
