package com.personalinventory.app

import org.json.JSONObject
import java.io.IOException

/**
 * Sends waiting stock-take scans, oldest first, each with its own clientKey (the server keeps a resent scan once).
 * Network errors and 5xx wait for the next run; a sign-in problem stops and waits; anything the server refuses
 * (400/403/404/409) becomes a conflict with the server's reason.
 */
class ScanSync(private val queue: ScanQueue, private val api: Api) {
    interface Api {
        @Throws(IOException::class) fun scan(bizId: Long, stocktakeId: Long, json: JSONObject): DraftSync.Resp
    }
    data class Outcome(val sent: Int, val conflicts: Int, val retryLater: Boolean, val needsSignIn: Boolean)

    fun run(only: String? = null): Outcome {
        var sent = 0; var conflicts = 0; var later = false; var signIn = false
        for (s in queue.waiting()) {
            if (only != null && s.id != only) continue
            when (one(s)) {
                Step.DONE -> sent++
                Step.CONFLICT -> conflicts++
                Step.LATER -> later = true
                Step.SIGN_IN -> { signIn = true; later = true; break }
            }
        }
        return Outcome(sent, conflicts, later, signIn)
    }

    private enum class Step { DONE, CONFLICT, LATER, SIGN_IN }

    private fun one(s: ScanQueue.Scan): Step {
        val body = JSONObject().put("raw", s.raw).put("clientKey", s.id)
        if (s.counted != null) body.put("counted", s.counted)
        val r = try { api.scan(s.bizId, s.stocktakeId, body) } catch (_: IOException) { return Step.LATER }
        return when {
            r.code in 200..299 -> {
                val d = try { JSONObject(r.body).optJSONObject("data") } catch (_: Exception) { null }
                queue.done(s.id, d?.optString("result") ?: "", d?.optString("message") ?: "", d?.optBoolean("needsCount", false) ?: false)
                Step.DONE
            }
            r.code == 401 -> Step.SIGN_IN
            r.code == 409 && r.body.contains("\"RETRY\"") -> Step.LATER
            r.code in setOf(400, 403, 404, 409, 413, 422) -> { queue.conflict(s.id, message(r) ?: "The server refused it (${r.code})."); Step.CONFLICT }
            else -> Step.LATER
        }
    }

    private fun message(r: DraftSync.Resp): String? = try {
        val o = JSONObject(r.body); val e = o.optJSONObject("error"); (e?.optString("message") ?: o.optString("message")).takeIf { it.isNotBlank() }
    } catch (_: Exception) { null }
}
