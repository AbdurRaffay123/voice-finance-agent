package app.voiceledger.reminders

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    // One whose time passed while the phone was off fires right away.
    ReminderStore.all(context).forEach { ReminderAlarms.set(context, it) }
  }
}
