package com.personalinventory.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import androidx.lifecycle.lifecycleScope
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.ScriptHandler
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.material.snackbar.Snackbar
import com.personalinventory.app.databinding.ActivityMainBinding
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File

/**
 * Hosts the 369numis web app (https://<APP_HOST>, Node.js server on IIS).
 *
 * All data, sign-in and permissions stay on the server exactly as in the browser (session cookie).
 * The app adds what a plain WebView lacks: fingerprint sign-in, reminder notifications,
 * camera/gallery/PDF uploads, saving and sharing files (WhatsApp), PDF viewer, clipboard,
 * Back button, deep links, splash, loading and error screens. See bridge.js (window.SHNative).
 */
// WEB_MESSAGE_LISTENER and DOCUMENT_START_SCRIPT are checked in onCreate before any WebView is created.
@SuppressLint("RequiresFeature")
class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private var webView: WebView? = null
    private var scriptHandler: ScriptHandler? = null

    private val policy = UrlPolicy(BuildConfig.APP_HOST, BuildConfig.LEGACY_HOSTS.split(','))
    private val fileChooser = FileChooser(this)
    private val assembler = ChunkAssembler()
    private val bioAuth by lazy { BioAuth(this) }
    private var pendingReminders: List<ReminderScheduler.Reminder>? = null
    /** The page's smart camera (getUserMedia) asked for the camera: answered once Android's permission is known. */
    private var pendingCameraRequest: PermissionRequest? = null
    private val pageCameraPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        pendingCameraRequest?.let { if (granted) it.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else it.deny() }
        pendingCameraRequest = null
    }
    private var qrWaiting: Pair<JavaScriptReplyProxy, Int>? = null
    private val qrScan = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val (proxy, id) = qrWaiting ?: return@registerForActivityResult
        qrWaiting = null
        val d = r.data
        reply(proxy, id, JSONObject().put("text", d?.getStringExtra(QrScanActivity.RES_TEXT) ?: "")
            .put("scanned", d?.getIntExtra(QrScanActivity.RES_SCANNED, 0) ?: 0)
            .put("waiting", d?.getIntExtra(QrScanActivity.RES_WAITING, 0) ?: 0)
            .put("conflicts", d?.getIntExtra(QrScanActivity.RES_CONFLICTS, 0) ?: 0), null)
    }
    private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { _ ->
        pendingReminders?.let { ReminderScheduler.replaceAll(this, it) }
        pendingReminders = null
    }

    private val handler = Handler(Looper.getMainLooper())
    private var appProxy: JavaScriptReplyProxy? = null
    private var appReady = false
    private var lastBackPress = 0L
    private var backSeq = 0
    private var pendingBack: Runnable? = null
    private var pendingBackId = -1
    private var currentUrl: String = policy.home

    @OptIn(ExperimentalCoroutinesApi::class)
    private val fileDispatcher = Dispatchers.Default.limitedParallelism(1)

    /** Fallback if the web app never reports ready: take the launch screen away. */
    private val hideOverlay = Runnable { splash?.dismissNow() }
    /** Stage 2 of the launch screen; only on a cold start (null once gone). */
    private var splash: SplashController? = null
    private lateinit var barBackground: BarBackground

    override fun onCreate(savedInstanceState: Bundle?) {
        setTheme(R.style.Theme_PersonalInventory) // leave the launch theme (stage 1) now that our own screen is ready
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        applyInsets()
        startSplash(coldStart = savedInstanceState == null)
        fileChooser.cleanUp()
        File(cacheDir, "pdf").deleteRecursively()
        File(cacheDir, "share").deleteRecursively()

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        binding.retryButton.setOnClickListener { load(currentUrl) }
        binding.scanOfflineButton.setOnClickListener { ScanActivity.open(this, 0) }
        SyncWorker.enqueue(this) // drafts photographed while offline go up once the phone is online
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = onBack()
        })

        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) ||
            !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            showError(getString(R.string.webview_missing), retry = false)
            return
        }
        createWebView()
        val start = urlFromIntent(intent) ?: policy.home
        // A fresh start (the app was closed): a sign-in without "Keep me signed in" uses a session cookie, which ends here.
        if (savedInstanceState == null) CookieManager.getInstance().removeSessionCookies { load(start) } else load(start)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        urlFromIntent(intent)?.let { load(it) }
    }

    /** A light, system-standard vibration (follows the phone's own touch-feedback setting). */
    private fun haptic(kind: String) {
        val v = webView ?: return
        val c = when {
            Build.VERSION.SDK_INT >= 30 && kind == "success" -> HapticFeedbackConstants.CONFIRM
            Build.VERSION.SDK_INT >= 30 && kind == "error" -> HapticFeedbackConstants.REJECT
            Build.VERSION.SDK_INT >= 23 -> HapticFeedbackConstants.CONTEXT_CLICK
            else -> HapticFeedbackConstants.VIRTUAL_KEY
        }
        v.performHapticFeedback(c)
    }

    // ---------------------------------------------------------------- WebView

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView() {
        val wv = WebView(this)
        wv.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        binding.webContainer.removeAllViews()
        binding.webContainer.addView(wv)
        webView = wv

        wv.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(true)       // target=_blank → onCreateWindow → browser
            javaScriptCanOpenWindowsAutomatically = false
            mediaPlaybackRequiresUserGesture = true
            setSupportZoom(false)
            // follow the phone's font size, but only a little: a very large system font made the screens crowded
            textZoom = (resources.configuration.fontScale * 100).toInt().coerceIn(90, 110)
            userAgentString = "$userAgentString SeetaramApp/${BuildConfig.VERSION_NAME}"
            builtInZoomControls = false
            loadWithOverviewMode = true
            useWideViewPort = true
            cacheMode = WebSettings.LOAD_DEFAULT
            safeBrowsingEnabled = true
        }
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(wv, false)
        }

        val origins = setOf("https://${BuildConfig.APP_HOST}")
        WebViewCompat.addWebMessageListener(wv, "SHAndroid", origins) { _, message, sourceOrigin, isMainFrame, replyProxy ->
            if (!isMainFrame || sourceOrigin.scheme != "https" || !sourceOrigin.host.equals(BuildConfig.APP_HOST, true)) return@addWebMessageListener
            onBridgeMessage(message, replyProxy)
        }
        val js = assets.open("bridge.js").bufferedReader().use { it.readText() }
        scriptHandler = WebViewCompat.addDocumentStartJavaScript(wv, js, origins)

        wv.webViewClient = AppWebViewClient()
        wv.webChromeClient = AppChromeClient()
        wv.setDownloadListener { url, _, _, _, _ -> openExternally(url) }
    }

    private fun load(url: String) {
        val wv = webView ?: return
        currentUrl = url
        appReady = false
        appProxy = null
        binding.errorView.visibility = View.GONE
        // later loads (a link from a notification, Retry) keep the page and show the thin progress bar instead
        if (splash?.showing == true) {
            handler.removeCallbacks(hideOverlay)
            handler.postDelayed(hideOverlay, 25_000)
        }
        wv.loadUrl(url)
    }

    private fun urlFromIntent(intent: Intent?): String? {
        intent ?: return null
        intent.getStringExtra(EXTRA_PATH)?.let { p -> return policy.pathUrl(p) }
        return when (intent.action) {
            Intent.ACTION_VIEW -> policy.urlForIntent(intent.dataString)
                ?: run { toast(R.string.link_not_supported); null }
            Intent.ACTION_SEND -> policy.extractAppLink(intent.getStringExtra(Intent.EXTRA_TEXT))
                ?: run { toast(R.string.link_not_supported); null }
            else -> null
        }
    }

    // ---------------------------------------------------------------- bridge

    private fun onBridgeMessage(message: WebMessageCompat, proxy: JavaScriptReplyProxy) {
        val msg = BridgeMessage.parse(message.data) ?: return
        when (msg) {
            BridgeMessage.AppReady -> {
                appProxy = proxy
                appReady = true
                handler.removeCallbacks(hideOverlay)
                splash?.ready()
            }
            is BridgeMessage.Bio -> onBio(msg, proxy)
            is BridgeMessage.Reminders -> onReminders(msg.list)
            is BridgeMessage.Copy -> copyToClipboard(msg.text)
            is BridgeMessage.Haptic -> haptic(msg.kind)
            is BridgeMessage.BackResult -> onBackResult(msg)
            is BridgeMessage.Error -> snack(msg.message)
            is BridgeMessage.File -> onFileChunk(msg.chunk)
            is BridgeMessage.ShareText -> share(msg.text, null, null, msg.target)
            is BridgeMessage.Theme -> if (splash?.showing != true) applyTheme(msg) else pendingTheme = msg
            is BridgeMessage.Splash -> saveSplash(msg.palette)
            is BridgeMessage.Scan -> ScanActivity.open(this, msg.bizId)
            is BridgeMessage.Qr -> {
                qrWaiting?.let { (p, i) -> reply(p, i, null, "CANCELLED") }
                qrWaiting = proxy to msg.id
                qrScan.launch(QrScanActivity.intent(this, msg.mode, msg.bizId, msg.stocktakeId, msg.label))
            }
            is BridgeMessage.Drafts -> {
                val c = DraftStore(this).use { it.counts() }
                reply(proxy, msg.id, JSONObject().put("waiting", c.waiting).put("conflicts", c.conflicts), null)
            }
        }
    }

    private fun onFileChunk(chunk: ChunkAssembler.FileChunk) {
        lifecycleScope.launch {
            try {
                val file = withContext(fileDispatcher) { assembler.add(chunk) } ?: return@launch
                when (file.kind) {
                    "view" -> openPdf(file)
                    "share" -> shareFile(file)
                    else -> saveDownload(file)
                }
            } catch (_: ChunkAssembler.TooLargeException) {
                snack(getString(R.string.download_failed, "file too large"))
            } catch (e: Exception) {
                snack(getString(R.string.download_failed, e.message ?: "error"))
            }
        }
    }

    private suspend fun saveDownload(file: ChunkAssembler.CompleteFile) {
        val saved = withContext(Dispatchers.IO) { DownloadSaver.save(this@MainActivity, file.name, file.mime, file.bytes) }
        Snackbar.make(binding.root, getString(R.string.download_saved, saved.displayName), Snackbar.LENGTH_LONG)
            .setAction(R.string.open) { openSaved(saved) }
            .show()
    }

    private fun openSaved(saved: DownloadSaver.Saved) {
        if (saved.mime == "application/pdf") {
            startActivity(PdfViewerActivity.intent(this, saved.uri, saved.displayName, viewOnly = false))
            return
        }
        val view = Intent(Intent.ACTION_VIEW).setDataAndType(saved.uri, saved.mime)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        try { startActivity(Intent.createChooser(view, saved.displayName)) }
        catch (_: ActivityNotFoundException) { toast(R.string.no_app_to_open) }
    }

    /** Opens a PDF (invoice, report) in the in-app viewer, with Share / Open with. */
    private suspend fun openPdf(file: ChunkAssembler.CompleteFile) {
        val uri = withContext(Dispatchers.IO) {
            val dir = File(cacheDir, "share").apply { mkdirs() }
            dir.listFiles()?.forEach { if (System.currentTimeMillis() - it.lastModified() > 3_600_000) it.delete() }
            val out = File(dir, MimeUtil.safeFileName(file.name, "application/pdf", "document")).apply { writeBytes(file.bytes) }
            androidx.core.content.FileProvider.getUriForFile(this@MainActivity, "$packageName.files", out)
        }
        startActivity(PdfViewerActivity.intent(this, uri, file.name, viewOnly = false))
    }

    // ---------------------------------------------------------------- fingerprint + reminders

    private fun reply(proxy: JavaScriptReplyProxy, id: Int, data: JSONObject?, error: String?) {
        val m = JSONObject().put("t", "reply").put("id", id).put("ok", error == null)
        if (data != null) m.put("data", data)
        if (error != null) m.put("error", error)
        try { proxy.postMessage(m.toString()) } catch (_: Exception) { /* page went away */ }
    }

    private fun onBio(m: BridgeMessage.Bio, proxy: JavaScriptReplyProxy) {
        when (m.op) {
            "status" -> bioAuth.status().let { st ->
                reply(proxy, m.id, JSONObject().put("available", st.available).put("enrolled", st.enrolled).put("reason", st.reason), null)
            }
            "clear" -> { bioAuth.clear(); reply(proxy, m.id, JSONObject(), null) }
            "enroll" -> bioAuth.enroll(BioAuth.Credential(m.deviceId, m.secret, m.email)) { r ->
                r.fold({ reply(proxy, m.id, JSONObject(), null) }, { e -> reply(proxy, m.id, null, e.message ?: "Fingerprint failed") })
            }
            "unlock" -> bioAuth.unlock { r ->
                r.fold({ c -> reply(proxy, m.id, JSONObject().put("deviceId", c.deviceId).put("secret", c.secret).put("email", c.email), null) },
                    { e -> reply(proxy, m.id, null, e.message ?: "Fingerprint failed") })
            }
        }
    }

    private fun onReminders(list: List<ReminderScheduler.Reminder>) {
        val needAsk = list.isNotEmpty() && Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        val prefs = getSharedPreferences("sh_app", MODE_PRIVATE)
        if (needAsk && !prefs.getBoolean("asked_notifications", false)) {
            prefs.edit().putBoolean("asked_notifications", true).apply()
            pendingReminders = list
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
            return
        }
        ReminderScheduler.replaceAll(this, list)
    }

    // ---------------------------------------------------------------- v1.1: native share

    /** Writes the file to cache/share (served only via the app's FileProvider, read-grant per share) and shares it. */
    private suspend fun shareFile(file: ChunkAssembler.CompleteFile) {
        val mime = MimeUtil.normalize(file.mime) ?: MimeUtil.mimeForName(file.name) ?: "application/octet-stream"
        val uri = withContext(Dispatchers.IO) {
            val dir = File(cacheDir, "share").apply { mkdirs() }
            dir.listFiles()?.forEach { if (System.currentTimeMillis() - it.lastModified() > 3_600_000) it.delete() }
            val out = File(dir, MimeUtil.safeFileName(file.name, mime, "file")).apply { writeBytes(file.bytes) }
            androidx.core.content.FileProvider.getUriForFile(this@MainActivity, "$packageName.files", out)
        }
        share(file.text, uri, mime, file.target)
    }

    private fun share(text: String, uri: Uri?, mime: String?, target: String) {
        val send = Intent(Intent.ACTION_SEND).apply {
            if (uri != null) {
                type = mime
                putExtra(Intent.EXTRA_STREAM, uri)
                clipData = ClipData.newRawUri("", uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            } else type = "text/plain"
            if (text.isNotBlank()) putExtra(Intent.EXTRA_TEXT, text)
        }
        for (pkg in ShareTargets.packagesFor(target)) {
            try { startActivity(Intent(send).setPackage(pkg)); return } catch (_: ActivityNotFoundException) { /* try next */ }
        }
        if (target == ShareTargets.WHATSAPP) toast(R.string.whatsapp_missing)
        try { startActivity(Intent.createChooser(send, getString(R.string.share_via))) }
        catch (_: ActivityNotFoundException) { toast(R.string.no_app_to_open) }
    }

    private fun copyToClipboard(text: String) {
        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText("369numis link", text))
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) toast(R.string.copied)
    }

    // ---------------------------------------------------------------- Back button

    private fun onBack() {
        if (binding.errorView.visibility == View.VISIBLE || webView == null) { finish(); return }
        val proxy = appProxy
        if (proxy == null || !appReady) { exitOrHint(); return }
        val id = ++backSeq
        pendingBackId = id
        val timeout = Runnable { pendingBack = null; pendingBackId = -1; exitOrHint() }
        pendingBack = timeout
        handler.postDelayed(timeout, 400)
        try { proxy.postMessage(JSONObject().put("t", "back").put("id", id).toString()) }
        catch (_: Exception) { handler.removeCallbacks(timeout); pendingBack = null; exitOrHint() }
    }

    private fun onBackResult(r: BridgeMessage.BackResult) {
        if (r.id != pendingBackId) return
        pendingBack?.let { handler.removeCallbacks(it) }
        pendingBack = null
        pendingBackId = -1
        if (!r.handled) exitOrHint() else lastBackPress = 0
    }

    private fun exitOrHint() {
        val now = System.currentTimeMillis()
        if (now - lastBackPress < 2000) finish()
        else { lastBackPress = now; toast(R.string.press_back_again) }
    }

    // ---------------------------------------------------------------- clients

    private inner class AppWebViewClient : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (!request.isForMainFrame) return false // sandbox frames of the web app
            val url = request.url.toString()
            policy.legacyToApp(url)?.let { load(it); return true } // old address -> new one
            return when (policy.decideMainFrame(url)) {
                UrlPolicy.Decision.LOAD_IN_APP -> false
                UrlPolicy.Decision.OPEN_EXTERNALLY -> { openExternally(url); true }
                UrlPolicy.Decision.BLOCK -> true
            }
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            appReady = false
            appProxy = null
        }

        override fun onPageCommitVisible(view: WebView, url: String?) { splash?.pageVisible() }

        override fun onPageFinished(view: WebView, url: String?) {
            if (binding.errorView.visibility != View.VISIBLE && !appReady && splash?.showing == true) {
                handler.removeCallbacks(hideOverlay)
                handler.postDelayed(hideOverlay, 8_000) // fallback if the app frame never reports ready
            }
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            val msg = if (!isOnline()) getString(R.string.error_offline)
            else getString(R.string.error_generic, error.description ?: "network error")
            showError(msg, retry = true)
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: android.webkit.WebResourceResponse) {
            if (request.isForMainFrame && response.statusCode >= 500) {
                showError(getString(R.string.error_generic, "HTTP ${response.statusCode}"), retry = true)
            }
        }

        @SuppressLint("WebViewClientOnReceivedSslError")
        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            handler.cancel() // never proceed on certificate errors
            showError(getString(R.string.error_ssl), retry = true)
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (view !== webView) return true
            binding.webContainer.removeView(view)
            view.destroy()
            webView = null
            appProxy = null
            assembler.clear()
            toast(R.string.webview_crashed)
            createWebView()
            load(currentUrl)
            return true
        }
    }

    private inner class AppChromeClient : WebChromeClient() {
        override fun onProgressChanged(view: WebView, newProgress: Int) {
            binding.progress.visibility = if (newProgress in 1..99) View.VISIBLE else View.GONE
            binding.progress.setProgressCompat(newProgress, true)
        }

        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean =
            fileChooser.show(callback, params)

        /** Camera inside the page (369numis AI Smart Camera): only for the app's own server, only the camera (no microphone). */
        override fun onPermissionRequest(request: PermissionRequest) {
            val host = request.origin?.host.orEmpty()
            val ownServer = request.origin?.scheme == "https" && host.equals(BuildConfig.APP_HOST, ignoreCase = true)
            if (!ownServer || !request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) { request.deny(); return }
            if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
            } else {
                pendingCameraRequest?.deny()
                pendingCameraRequest = request
                pageCameraPermission.launch(Manifest.permission.CAMERA)
            }
        }

        override fun onPermissionRequestCanceled(request: PermissionRequest) {
            if (pendingCameraRequest == request) pendingCameraRequest = null
        }

        /** target=_blank / window.open: never open inside the app; hand the URL to the browser. */
        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
            if (!isUserGesture) return false
            val catcher = WebView(this@MainActivity)
            catcher.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean {
                    handleNewWindowUrl(request.url.toString()); v.destroy(); return true
                }
                override fun onPageStarted(v: WebView, url: String?, favicon: Bitmap?) {
                    if (url != null && url != "about:blank") { handleNewWindowUrl(url); v.stopLoading(); v.destroy() }
                }
            }
            (resultMsg.obj as WebView.WebViewTransport).webView = catcher
            resultMsg.sendToTarget()
            return true
        }
    }

    private fun handleNewWindowUrl(url: String) {
        policy.legacyToApp(url)?.let { load(it); return }
        when (policy.decideMainFrame(url)) {
            UrlPolicy.Decision.LOAD_IN_APP -> load(url)
            UrlPolicy.Decision.OPEN_EXTERNALLY -> openExternally(url)
            UrlPolicy.Decision.BLOCK -> Unit
        }
    }

    // ---------------------------------------------------------------- helpers

    private fun openExternally(url: String) {
        val uri = Uri.parse(url)
        if (uri.scheme !in setOf("https", "mailto", "tel", "whatsapp", "upi")) return
        try { startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)) }
        catch (_: ActivityNotFoundException) { toast(R.string.no_browser) }
    }

    private fun showError(message: String, retry: Boolean) {
        handler.removeCallbacks(hideOverlay)
        splash?.dismissNow()
        binding.errorMessage.text = message
        binding.retryButton.visibility = if (retry) View.VISIBLE else View.GONE
        binding.errorView.visibility = View.VISIBLE
    }

    private fun isOnline(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun applyInsets() {
        barBackground = BarBackground(ContextCompat.getColor(this, R.color.surface), ContextCompat.getColor(this, R.color.splash))
        binding.root.background = barBackground
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            v.updatePadding(left = bars.left, top = bars.top, right = bars.right, bottom = maxOf(bars.bottom, ime.bottom))
            barBackground.top = bars.top
            barBackground.bottom = bars.bottom
            WindowInsetsCompat.CONSUMED
        }
    }

    /** The page's top-bar colour that arrived while the launch screen still showed; applied when it goes. */
    private var pendingTheme: BridgeMessage.Theme? = null

    /**
     * Stage 2 of the launch screen, in the colours of the look used last time. Cold start: the animated reveal
     * (still when the phone asks for less motion or saves battery). A recreated screen (rotation, dark mode
     * switch) gets the still logo while the page reloads; a warm resume never shows it.
     */
    private fun startSplash(coldStart: Boolean) {
        val palette = SplashPalette.load(getSharedPreferences(SplashPalette.PREFS, MODE_PRIVATE))
        val s = SplashController(binding.loadingOverlay, palette, onColors = { bg, dark ->
            applyTheme(BridgeMessage.Theme(bg, dark))
            barBackground.bottomColor = bg
        }, onGone = {
            splash = null
            barBackground.bottomColor = null
            pendingTheme?.let { applyTheme(it) }; pendingTheme = null
        })
        splash = s
        s.start(animate = coldStart && !SplashController.stillOnly(this))
    }

    /** The look changed (or was reported on start): remember its colours for the next launch screen. */
    private fun saveSplash(p: SplashPalette) {
        val prefs = getSharedPreferences(SplashPalette.PREFS, MODE_PRIVATE)
        if (SplashPalette.load(prefs) == p) return
        p.save(prefs)
        if (Build.VERSION.SDK_INT >= 33) {
            val style = when (p.nativeLook()) {
                "green" -> R.style.Theme_PersonalInventory_Starting_Green
                "black" -> R.style.Theme_PersonalInventory_Starting_Black
                else -> R.style.Theme_PersonalInventory_Starting
            }
            try { splashScreen.setSplashScreenTheme(style) } catch (_: Exception) { /* older launcher builds: keep the default */ }
        }
    }

    /** v1.2: the phone layout reports its top-bar colour; the status bar follows it. */
    private fun applyTheme(t: BridgeMessage.Theme) {
        barBackground.topColor = t.color
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = !t.dark
    }

    private fun toast(res: Int) = Toast.makeText(this, res, Toast.LENGTH_SHORT).show()
    private fun snack(text: String) = Snackbar.make(binding.root, text, Snackbar.LENGTH_LONG).show()

    override fun onResume() { super.onResume(); webView?.onResume() }
    override fun onPause() { webView?.onPause(); CookieManager.getInstance().flush(); super.onPause() }

    companion object {
        /** Path inside the app to open, e.g. "/reminders" from a reminder notification. */
        const val EXTRA_PATH = "sh_path"
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        scriptHandler?.remove()
        webView?.let { binding.webContainer.removeView(it); it.destroy() }
        webView = null
        super.onDestroy()
    }
}
