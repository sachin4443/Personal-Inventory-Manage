package com.personalinventory.app

import org.json.JSONObject
import java.io.File
import java.io.IOException

/**
 * Sends waiting drafts to the server: first the product (with the draft id as clientKey, so a retry never makes a
 * second product), then each photo (with an uploadKey, so a retry never makes a second copy). Network errors and
 * server errors 5xx wait for the next run; sign-in problems wait too; anything the server refuses (400/403/404/409)
 * becomes a conflict with the server's reason – never merged or changed silently.
 */
class DraftSync(private val store: DraftStore, private val api: Api) {
    data class Resp(val code: Int, val body: String)
    interface Api {
        @Throws(IOException::class) fun createItem(bizId: Long, json: JSONObject): Resp
        @Throws(IOException::class) fun uploadPhoto(bizId: Long, itemId: Long, kind: String, file: File, uploadKey: String): Resp
    }
    data class Outcome(val sent: Int, val conflicts: Int, val retryLater: Boolean, val needsSignIn: Boolean)

    fun run(): Outcome {
        var sent = 0; var conflicts = 0; var later = false; var signIn = false
        for (d in store.waiting()) {
            when (val r = one(d)) {
                Step.DONE -> sent++
                Step.CONFLICT -> conflicts++
                Step.LATER -> later = true
                Step.SIGN_IN -> { signIn = true; later = true; break }
            }
        }
        return Outcome(sent, conflicts, later, signIn)
    }

    private enum class Step { DONE, CONFLICT, LATER, SIGN_IN }

    private fun one(d0: DraftStore.Draft): Step {
        var d = d0
        store.tried(d.id)
        try {
            if (d.itemId <= 0) {
                val body = JSONObject().put("clientKey", d.id).put("openingStock", 1)
                if (d.name.isNotBlank()) body.put("name", d.name)
                else body.put("name", "Draft from phone " + java.text.SimpleDateFormat("d MMM HH:mm", java.util.Locale("en", "IN")).format(java.util.Date(d.createdAt)))
                if (d.itemType.isNotBlank()) body.put("itemType", d.itemType)
                if (d.notes.isNotBlank()) body.put("notes", d.notes)
                val r = api.createItem(d.bizId, body)
                classify(d, r)?.let { return it }
                val id = data(r)?.optLong("id", 0) ?: 0
                if (id <= 0) return Step.LATER
                store.setItem(d.id, id)
                d = store.get(d.id) ?: return Step.DONE
            }
            for (p in d.photos) {
                if (p.uploaded) continue
                val f = File(p.path)
                if (!f.exists()) { store.conflict(d.id, "Photo ${p.idx + 1} is missing on this phone."); return Step.CONFLICT }
                val r = api.uploadPhoto(d.bizId, d.itemId, p.kind, f, "${d.id}-${p.idx}")
                classify(d, r)?.let { return it }
                store.photoUploaded(d.id, p.idx)
            }
            store.done(d.id)
            return Step.DONE
        } catch (_: IOException) {
            return Step.LATER
        }
    }

    /** null = success; otherwise what to do. */
    private fun classify(d: DraftStore.Draft, r: Resp): Step? = when {
        r.code in 200..299 -> null
        r.code == 401 -> Step.SIGN_IN
        r.code == 404 && d.itemId > 0 -> { store.conflict(d.id, "The product was deleted on the server before the photos arrived."); Step.CONFLICT }
        r.code in setOf(400, 402, 403, 404, 409, 413, 422) -> { store.conflict(d.id, message(r) ?: "The server refused it (${r.code})."); Step.CONFLICT }
        else -> Step.LATER
    }

    private fun data(r: Resp): JSONObject? = try { JSONObject(r.body).optJSONObject("data") } catch (_: Exception) { null }
    private fun message(r: Resp): String? = try {
        val o = JSONObject(r.body); val e = o.optJSONObject("error"); (e?.optString("message") ?: o.optString("message")).takeIf { it.isNotBlank() }
    } catch (_: Exception) { null }
}
