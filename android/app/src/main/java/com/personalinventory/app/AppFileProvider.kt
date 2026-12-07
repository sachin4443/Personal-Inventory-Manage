package com.personalinventory.app

import android.net.Uri
import androidx.core.content.FileProvider

/**
 * FileProvider that reports the MIME types the web app's server expects
 * (e.g. "text/csv" rather than Android's "text/comma-separated-values").
 */
class AppFileProvider : FileProvider() {
    override fun getType(uri: Uri): String? =
        MimeUtil.mimeForName(uri.lastPathSegment) ?: super.getType(uri)
}
