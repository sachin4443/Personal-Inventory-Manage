package com.personalinventory.app

import java.util.Locale

/** File-type helpers (pure Kotlin, unit-tested). */
object MimeUtil {

    private val byExt = mapOf(
        "pdf" to "application/pdf",
        "txt" to "text/plain",
        "csv" to "text/csv",
        "json" to "application/json",
        "doc" to "application/msword",
        "docx" to "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xls" to "application/vnd.ms-excel",
        "xlsx" to "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "jpg" to "image/jpeg", "jpeg" to "image/jpeg",
        "png" to "image/png", "webp" to "image/webp", "gif" to "image/gif",
        "heic" to "image/heic", "heif" to "image/heif",
        "zip" to "application/zip",
    )
    private val extByMime: Map<String, String> = buildMap {
        byExt.forEach { (ext, mime) -> if (!containsKey(mime)) put(mime, ext) }
        put("image/jpeg", "jpg")
        put("text/comma-separated-values", "csv")
        put("application/csv", "csv")
    }

    fun extensionOf(name: String?): String {
        val n = name ?: return ""
        val dot = n.lastIndexOf('.')
        return if (dot in 0 until n.length - 1) n.substring(dot + 1).lowercase(Locale.ROOT) else ""
    }

    fun mimeForName(name: String?): String? = byExt[extensionOf(name)]

    fun extensionForMime(mime: String?): String? =
        mime?.lowercase(Locale.ROOT)?.substringBefore(';')?.trim()?.let { extByMime[it] }

    /** Normalises MIME aliases the web app's server would reject (e.g. Android's csv alias). */
    fun normalize(mime: String?): String? = when (val m = mime?.lowercase(Locale.ROOT)?.substringBefore(';')?.trim()) {
        null, "" -> null
        "text/comma-separated-values", "application/csv" -> "text/csv"
        "image/jpg", "image/pjpeg" -> "image/jpeg"
        else -> m
    }

    /** What an <input type=file accept="..."> wants. */
    data class Accept(val mimeTypes: List<String>, val imagesOnly: Boolean, val allowsImages: Boolean)

    fun parseAccept(acceptTypes: Array<String>?): Accept {
        val tokens = acceptTypes.orEmpty()
            .flatMap { it.split(',') }
            .map { it.trim().lowercase(Locale.ROOT) }
            .filter { it.isNotEmpty() }
        if (tokens.isEmpty()) return Accept(listOf("*/*"), imagesOnly = false, allowsImages = true)
        val mimes = LinkedHashSet<String>()
        for (t in tokens) {
            when {
                t.startsWith(".") -> byExt[t.substring(1)]?.let { mimes += it }
                t.contains('/') -> mimes += t
            }
            // Android reports csv as text/comma-separated-values; accept both.
            if (t == ".csv" || t == "text/csv") mimes += "text/comma-separated-values"
        }
        if (mimes.isEmpty()) mimes += "*/*"
        val imagesOnly = mimes.all { it.startsWith("image/") }
        val allowsImages = mimes.any { it.startsWith("image/") || it == "*/*" }
        return Accept(mimes.toList(), imagesOnly, allowsImages)
    }

    /**
     * Builds a safe file name: strips path separators and control characters,
     * keeps it short, and makes sure the extension matches the MIME type.
     */
    fun safeFileName(raw: String?, mime: String?, fallbackBase: String = "file"): String {
        var name = (raw ?: "").substringAfterLast('/').substringAfterLast('\\')
            .replace(Regex("[\\u0000-\\u001f\\u007f\"*:<>?|]"), "_")
            .trim().trim('.')
        if (name.isEmpty()) name = fallbackBase
        val wantedExt = extensionForMime(normalize(mime))
        val ext = extensionOf(name)
        if (wantedExt != null && ext != wantedExt && !(wantedExt == "jpg" && ext == "jpeg")) {
            name = "$name.$wantedExt"
        }
        if (name.length > 120) {
            val e = extensionOf(name)
            name = name.take(120 - e.length - 1).trimEnd('.') + if (e.isNotEmpty()) ".$e" else ""
        }
        return name
    }
}
