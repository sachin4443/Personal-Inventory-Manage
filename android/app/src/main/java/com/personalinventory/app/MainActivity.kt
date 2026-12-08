package com.personalinventory.app

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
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
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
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
 * Hosts the existing Seetaram (formerly "Personal Inventory") web app (unchanged Apps Script deployment).
 *
 * All data, authentication (email OTP), permissions and sharing rules stay on the
 * server exactly as in the browser. The app adds what a plain WebView lacks:
 * camera/gallery/PDF uploads, file downloads, PDF viewing, clipboard, Back button,
 * persistent sign-in, deep links, loading and error screens. See bridge.js.
 */
// WEB_MESSAGE_LISTENER and DOCUMENT_START_SCRIPT are checked in onCreate before any WebView is created.
@SuppressLint("RequiresFeature")
class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private var webView: WebView? = null
    private var scriptHandler: ScriptHandler? = null

    private val policy = UrlPolicy(BuildConfig.DEPLOYMENT_ID)
    private val fileChooser = FileChooser(this)
    private val assembler = ChunkAssembler()
    private lateinit var tokenStore: TokenStore

    private val handler = Handler(Looper.getMainLooper())
    private var appProxy: JavaScriptReplyProxy? = null
    private var appReady = false
    private var lastBackPress = 0L
    private var backSeq = 0
    private var pendingBack: Runnable? = null
    private var pendingBackId = -1
    private var currentUrl: String = BuildConfig.WEB_APP_URL

    @OptIn(ExperimentalCoroutinesApi::class)
    private val fileDispatcher = Dispatchers.Default.limitedParallelism(1)

    private val hideOverlay = Runnable { binding.loadingOverlay.visibility = View.GONE }
    private lateinit var barBackground: BarBackground

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        tokenStore = TokenStore(this)
        applyInsets()
        fileChooser.cleanUp()
        File(cacheDir, "pdf").deleteRecursively()
        File(cacheDir, "share").deleteRecursively()

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        binding.retryButton.setOnClickListener { load(currentUrl) }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = onBack()
        })

        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) ||
            !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            showError(getString(R.string.webview_missing), retry = false)
            return
        }
        createWebView()
        load(urlFromIntent(intent) ?: BuildConfig.WEB_APP_URL)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        urlFromIntent(intent)?.let { load(it) }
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
            builtInZoomControls = false
            loadWithOverviewMode = true
            useWideViewPort = true
            cacheMode = WebSettings.LOAD_DEFAULT
            safeBrowsingEnabled = true
        }
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(wv, true) // the app runs in a *.googleusercontent.com frame
        }

        val origins = setOf("https://*.googleusercontent.com")
        WebViewCompat.addWebMessageListener(wv, "PIAndroid", origins) { _, message, sourceOrigin, isMainFrame, replyProxy ->
            if (isMainFrame || !policy.isSandboxContentHost(sourceOrigin.host) || sourceOrigin.scheme != "https") return@addWebMessageListener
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
        binding.loadingOverlay.visibility = View.VISIBLE
        splashStatusBar()
        handler.removeCallbacks(hideOverlay)
        handler.postDelayed(hideOverlay, 25_000)
        wv.loadUrl(url)
    }

    private fun urlFromIntent(intent: Intent?): String? {
        intent ?: return null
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
            BridgeMessage.Hello -> tokenStore.load()?.let { token ->
                proxy.postMessage(JSONObject().put("t", "restore").put("token", token).toString())
            }
            BridgeMessage.AppReady -> {
                appProxy = proxy
                appReady = true
                handler.removeCallbacks(hideOverlay)
                handler.postDelayed(hideOverlay, 150)
            }
            is BridgeMessage.Session -> if (msg.token != null) tokenStore.save(msg.token) else tokenStore.clear()
            is BridgeMessage.Copy -> copyToClipboard(msg.text)
            is BridgeMessage.BackResult -> onBackResult(msg)
            is BridgeMessage.Error -> snack(msg.message)
            is BridgeMessage.File -> onFileChunk(msg.chunk)
            is BridgeMessage.ShareText -> share(msg.text, null, null, msg.target)
            is BridgeMessage.Theme -> applyTheme(msg)
        }
    }

    private fun onFileChunk(chunk: ChunkAssembler.FileChunk) {
        lifecycleScope.launch {
            try {
                val file = withContext(fileDispatcher) { assembler.add(chunk) } ?: return@launch
                when (file.kind) {
                    "view" -> openPdfViewOnly(file)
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

    /** "View" of a PDF the user may not download: shown in-app only, screenshot-protected, deleted on close. */
    private suspend fun openPdfViewOnly(file: ChunkAssembler.CompleteFile) {
        val tmp = withContext(Dispatchers.IO) {
            val dir = File(cacheDir, "pdf").apply { mkdirs() }
            File(dir, "view_${System.nanoTime()}.pdf").apply { writeBytes(file.bytes) }
        }
        startActivity(PdfViewerActivity.intent(this, Uri.fromFile(tmp), file.name, viewOnly = true))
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
        cm.setPrimaryClip(ClipData.newPlainText("Seetaram Hisab link", text))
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
            return when (policy.decideMainFrame(url)) {
                UrlPolicy.Decision.LOAD_IN_APP -> false
                UrlPolicy.Decision.GOOGLE_SIGN_IN -> { snack(getString(R.string.google_signin_unsupported)); true }
                UrlPolicy.Decision.OPEN_EXTERNALLY -> { openExternally(url); true }
                UrlPolicy.Decision.BLOCK -> true
            }
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            appReady = false
            appProxy = null
        }

        override fun onPageFinished(view: WebView, url: String?) {
            if (binding.errorView.visibility != View.VISIBLE && !appReady) {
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
        when (policy.decideMainFrame(url)) {
            UrlPolicy.Decision.LOAD_IN_APP -> load(url)
            UrlPolicy.Decision.GOOGLE_SIGN_IN -> snack(getString(R.string.google_signin_unsupported))
            UrlPolicy.Decision.OPEN_EXTERNALLY -> openExternally(url)
            UrlPolicy.Decision.BLOCK -> Unit
        }
    }

    // ---------------------------------------------------------------- helpers

    private fun openExternally(url: String) {
        val uri = Uri.parse(url)
        if (uri.scheme !in setOf("https", "mailto", "tel")) return
        try { startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); toast(R.string.opened_externally) }
        catch (_: ActivityNotFoundException) { toast(R.string.no_browser) }
    }

    private fun showError(message: String, retry: Boolean) {
        handler.removeCallbacks(hideOverlay)
        binding.loadingOverlay.visibility = View.GONE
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
            WindowInsetsCompat.CONSUMED
        }
        splashStatusBar()
    }

    /** Status bar during the splash: brand blue with white icons. */
    private fun splashStatusBar() = applyTheme(BridgeMessage.Theme(ContextCompat.getColor(this, R.color.splash), dark = true))

    /** v1.2: the phone layout reports its top-bar colour; the status bar follows it. */
    private fun applyTheme(t: BridgeMessage.Theme) {
        barBackground.topColor = t.color
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = !t.dark
    }

    private fun toast(res: Int) = Toast.makeText(this, res, Toast.LENGTH_SHORT).show()
    private fun snack(text: String) = Snackbar.make(binding.root, text, Snackbar.LENGTH_LONG).show()

    override fun onResume() { super.onResume(); webView?.onResume() }
    override fun onPause() { webView?.onPause(); CookieManager.getInstance().flush(); super.onPause() }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        scriptHandler?.remove()
        webView?.let { binding.webContainer.removeView(it); it.destroy() }
        webView = null
        super.onDestroy()
    }
}
