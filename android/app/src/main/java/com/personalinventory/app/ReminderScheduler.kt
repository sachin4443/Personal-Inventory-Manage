package com.personalinventory.app

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject

/**
 * Phone notifications for reminders. The web app hands over the upcoming reminders whenever it loads them;
 * they are kept in preferences and scheduled with AlarmManager (also after a restart of the phone).
 * The server still sends the email and the in-app notification; this only adds the phone alert.
 */
object ReminderScheduler {
    data class Reminder(val id: Long, val title: String, val body: String, val at: Long)

    const val CHANNEL = "reminders"
    private const val PREFS = "sh_reminders"
    private const val KEY = "list"
    private const val EXTRA_ID = "id"
    private const val EXTRA_TITLE = "title"
    private const val EXTRA_BODY = "body"

    fun replaceAll(ctx: Context, list: List<Reminder>) {
        val app = ctx.applicationContext
        load(app).forEach { cancel(app, it.id) }
        val now = System.currentTimeMillis()
        val keep = list.filter { it.at > now - 60_000 }.take(50)
        val arr = JSONArray()
        keep.forEach { arr.put(JSONObject().put("id", it.id).put("title", it.title).put("body", it.body).put("at", it.at)) }
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, arr.toString()).apply()
        keep.forEach { schedule(app, it) }
    }

    fun rescheduleAll(ctx: Context) {
        val now = System.currentTimeMillis()
        load(ctx.applicationContext).filter { it.at > now - 3_600_000 }.forEach { schedule(ctx.applicationContext, it) }
    }

    fun load(ctx: Context): List<Reminder> {
        val raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: return emptyList()
        return try {
            val a = JSONArray(raw)
            (0 until a.length()).map { i -> a.getJSONObject(i).let { Reminder(it.getLong("id"), it.getString("title"), it.optString("body"), it.getLong("at")) } }
        } catch (_: Exception) { emptyList() }
    }

    private fun pending(ctx: Context, id: Long, r: Reminder?): PendingIntent {
        val i = Intent(ctx, ReminderReceiver::class.java).setAction("sh.reminder.$id")
        if (r != null) i.putExtra(EXTRA_ID, r.id).putExtra(EXTRA_TITLE, r.title).putExtra(EXTRA_BODY, r.body)
        return PendingIntent.getBroadcast(ctx, (id % Int.MAX_VALUE).toInt(), i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun schedule(ctx: Context, r: Reminder) {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val at = maxOf(r.at, System.currentTimeMillis() + 5_000)
        val pi = pending(ctx, r.id, r)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !am.canScheduleExactAlarms()) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            else am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        } catch (_: SecurityException) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        }
    }

    private fun cancel(ctx: Context, id: Long) {
        (ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(pending(ctx, id, null))
    }

    fun ensureChannel(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Payments to collect, bills to pay and other reminders"
            })
        }
    }

    fun show(ctx: Context, intent: Intent) {
        val id = intent.getLongExtra(EXTRA_ID, 0)
        val title = intent.getStringExtra(EXTRA_TITLE) ?: return
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        ensureChannel(ctx)
        val open = Intent(ctx, MainActivity::class.java).putExtra(MainActivity.EXTRA_PATH, "/reminders").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val pi = PendingIntent.getActivity(ctx, (id % Int.MAX_VALUE).toInt(), open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_reminder)
            .setContentTitle(title)
            .setContentText(intent.getStringExtra(EXTRA_BODY)?.takeIf { it.isNotBlank() } ?: "Reminder")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()
        try { NotificationManagerCompat.from(ctx).notify((id % Int.MAX_VALUE).toInt(), n) } catch (_: SecurityException) { /* permission removed */ }
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = ReminderScheduler.show(context, intent)
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) ReminderScheduler.rescheduleAll(context)
    }
}
