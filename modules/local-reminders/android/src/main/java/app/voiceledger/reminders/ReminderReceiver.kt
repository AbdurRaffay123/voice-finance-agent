package app.voiceledger.reminders

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val id = intent.getStringExtra(ReminderAlarms.EXTRA_ID) ?: return
    // Cancelled reminders are gone from the store, so a late alarm shows nothing.
    val reminder = ReminderStore.get(context, id) ?: return
    ReminderStore.remove(context, id)
    show(context, reminder)
  }

  private fun show(context: Context, r: Reminder) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_DEFAULT))
      Notification.Builder(context, CHANNEL)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(context)
    }
    builder.setSmallIcon(R.drawable.vl_ic_reminder)
      .setContentTitle(r.title)
      .setContentText(r.body)
      .setStyle(Notification.BigTextStyle().bigText(r.body))
      .setVisibility(Notification.VISIBILITY_PRIVATE)
      .setCategory(Notification.CATEGORY_REMINDER)
      .setAutoCancel(true)
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.let { open ->
      builder.setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
    }
    // Without the notification permission the system drops this silently; the app asks for it before scheduling.
    manager.notify(r.id, 1, builder.build())
  }

  private companion object {
    const val CHANNEL = "vl_reminders"
  }
}
