package com.personalinventory.app

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.util.LruCache
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.ImageView
import android.widget.Toast
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.personalinventory.app.databinding.ActivityPdfBinding
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.Executors

/**
 * Native PDF viewer (Android's PdfRenderer).
 *  - viewOnly = true : a document the user may view but not download. Screenshots are
 *    blocked, there is no Share/Open-with, and the temporary copy is deleted on close.
 *  - viewOnly = false: a downloaded file in Downloads; Open with / Share are offered.
 */
class PdfViewerActivity : AppCompatActivity() {

    private lateinit var binding: ActivityPdfBinding
    private var pfd: ParcelFileDescriptor? = null
    private var renderer: PdfRenderer? = null
    private lateinit var uri: Uri
    private var viewOnly = true

    // PdfRenderer is not thread-safe: every call runs on this one thread, closing included.
    private val renderExecutor = Executors.newSingleThreadExecutor()
    private val renderDispatcher = renderExecutor.asCoroutineDispatcher()
    private val cache = object : LruCache<Int, Bitmap>(48 * 1024 * 1024) {
        override fun sizeOf(key: Int, value: Bitmap) = value.byteCount
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        viewOnly = intent.getBooleanExtra(EXTRA_VIEW_ONLY, true)
        if (viewOnly) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        binding = ActivityPdfBinding.inflate(layoutInflater)
        setContentView(binding.root)
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.updatePadding(left = bars.left, top = bars.top, right = bars.right, bottom = bars.bottom)
            WindowInsetsCompat.CONSUMED
        }

        uri = intent.data ?: run { finish(); return }
        binding.toolbar.title = intent.getStringExtra(EXTRA_NAME) ?: getString(R.string.pdf_viewer)
        binding.toolbar.setNavigationOnClickListener { finish() }
        if (!viewOnly) {
            binding.toolbar.inflateMenu(R.menu.pdf_menu)
            binding.toolbar.setOnMenuItemClickListener {
                when (it.itemId) { R.id.action_open_with -> openWith(); R.id.action_share -> share() }
                true
            }
        }
        binding.pages.layoutManager = LinearLayoutManager(this)

        lifecycleScope.launch {
            val count = try {
                withContext(renderDispatcher) {
                    pfd = contentResolver.openFileDescriptor(uri, "r") ?: throw IllegalStateException("cannot open")
                    renderer = PdfRenderer(pfd!!)
                    renderer!!.pageCount
                }
            } catch (_: SecurityException) { showError(getString(R.string.pdf_protected)); return@launch }
            catch (_: Exception) { showError(getString(R.string.pdf_error)); return@launch }
            binding.toolbar.subtitle = getString(R.string.pdf_page, 1, count)
            binding.pages.adapter = PageAdapter(count)
            binding.pages.addOnScrollListener(object : RecyclerView.OnScrollListener() {
                override fun onScrolled(rv: RecyclerView, dx: Int, dy: Int) {
                    val first = (rv.layoutManager as LinearLayoutManager).findFirstVisibleItemPosition()
                    if (first >= 0) binding.toolbar.subtitle = getString(R.string.pdf_page, first + 1, count)
                }
            })
        }
    }

    private fun showError(text: String) {
        binding.pdfError.text = text
        binding.pdfError.visibility = View.VISIBLE
    }

    private suspend fun renderPage(index: Int, widthPx: Int): Bitmap? = withContext(renderDispatcher) {
        cache.get(index)?.let { return@withContext it }
        val r = renderer ?: return@withContext null
        r.openPage(index).use { page ->
            val w = widthPx.coerceIn(400, 2000)
            val h = (w.toFloat() * page.height / page.width).toInt().coerceAtLeast(1)
            val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            bmp.eraseColor(Color.WHITE)
            page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
            cache.put(index, bmp)
            bmp
        }
    }

    private inner class PageHolder(val image: ImageView) : RecyclerView.ViewHolder(image) { var job: Job? = null }

    private inner class PageAdapter(private val count: Int) : RecyclerView.Adapter<PageHolder>() {
        override fun getItemCount() = count
        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int) =
            PageHolder(LayoutInflater.from(parent.context).inflate(R.layout.item_pdf_page, parent, false) as ImageView)

        override fun onBindViewHolder(holder: PageHolder, position: Int) {
            holder.job?.cancel()
            holder.image.setImageBitmap(null)
            holder.image.minimumHeight = (binding.pages.width * 1.3f).toInt()
            holder.image.contentDescription = getString(R.string.pdf_page, position + 1, count)
            // Render at 1.5× the screen width so text stays sharp when zoomed in.
            val width = (binding.pages.width.takeIf { it > 0 } ?: resources.displayMetrics.widthPixels) * 3 / 2
            holder.job = lifecycleScope.launch {
                val bmp = try { renderPage(position, width) } catch (_: Exception) { null }
                if (bmp != null) { holder.image.minimumHeight = 0; holder.image.setImageBitmap(bmp) }
            }
        }

        override fun onViewRecycled(holder: PageHolder) { holder.job?.cancel() }
    }

    private fun openWith() {
        val view = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/pdf").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        try { startActivity(Intent.createChooser(view, getString(R.string.pdf_open_with))) }
        catch (_: ActivityNotFoundException) { Toast.makeText(this, R.string.no_app_to_open, Toast.LENGTH_SHORT).show() }
    }

    private fun share() {
        val send = Intent(Intent.ACTION_SEND).setType("application/pdf").putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        startActivity(Intent.createChooser(send, getString(R.string.pdf_share)))
    }

    override fun onDestroy() {
        val r = renderer; val p = pfd
        renderer = null; pfd = null
        val deleteFile = if (viewOnly && isFinishing && uri.scheme == "file") uri.path?.let { File(it) } else null
        renderExecutor.execute {
            try { r?.close() } catch (_: Exception) {}
            try { p?.close() } catch (_: Exception) {}
            if (deleteFile?.parentFile?.name == "pdf") deleteFile.delete()
        }
        renderExecutor.shutdown()
        cache.evictAll()
        super.onDestroy()
    }

    companion object {
        private const val EXTRA_NAME = "name"
        private const val EXTRA_VIEW_ONLY = "view_only"

        fun intent(context: Context, uri: Uri, name: String, viewOnly: Boolean): Intent =
            Intent(context, PdfViewerActivity::class.java)
                .setData(uri)
                .putExtra(EXTRA_NAME, name)
                .putExtra(EXTRA_VIEW_ONLY, viewOnly)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
}
