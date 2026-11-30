package app.voiceledger.reminders

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri

/** Inexact alarms: no special permission. The phone may show them some minutes late to save battery. */
internal object ReminderAlarms {
  const val EXTRA_ID = "id"

  private fun manager(context: Context) = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager

  /** The id is part of the intent data, so each reminder has its own PendingIntent. */
  private fun intent(context: Context, id: String): Intent = Intent(context, ReminderReceiver::class.java)
    .setData(Uri.fromParts("vl-reminder", id, null))
    .putExtra(EXTRA_ID, id)

  fun set(context: Context, r: Reminder) {
    val pending = PendingIntent.getBroadcast(context, 0, intent(context, r.id), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    manager(context).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, r.atMillis, pending)
  }

  fun cancel(context: Context, id: String) {
    val pending = PendingIntent.getBroadcast(context, 0, intent(context, id), PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE) ?: return
    manager(context).cancel(pending)
    pending.cancel()
  }
}
