package app.voiceledger.reminders

import android.Manifest
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import android.os.Bundle
import expo.modules.interfaces.permissions.Permissions
import expo.modules.interfaces.permissions.PermissionsResponse
import expo.modules.interfaces.permissions.PermissionsStatus
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private class ReminderInvalidException(detail: String) : CodedException("REMINDER_INVALID", detail, null)
private class ReminderStoreException : CodedException("REMINDER_NOT_STORED", "The phone could not store the reminder. Check the free space.", null)

class LocalRemindersModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private fun enabled(): Boolean = (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).areNotificationsEnabled()

  override fun definition() = ModuleDefinition {
    Name("LocalReminders")

    AsyncFunction("getPermissionsAsync") { promise: Promise ->
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        Permissions.getPermissionsWithPermissionsManager(appContext.permissions, promise, Manifest.permission.POST_NOTIFICATIONS)
      } else {
        promise.resolve(settingAsPermission())
      }
    }

    AsyncFunction("requestPermissionsAsync") { promise: Promise ->
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        Permissions.askForPermissionsWithPermissionsManager(appContext.permissions, promise, Manifest.permission.POST_NOTIFICATIONS)
      } else {
        promise.resolve(settingAsPermission())
      }
    }

    AsyncFunction("scheduleAsync") { id: String, atMillis: Double, title: String, body: String ->
      if (id.isEmpty() || id.length > 128) throw ReminderInvalidException("The reminder id is not valid.")
      if (!atMillis.isFinite() || atMillis <= 0.0) throw ReminderInvalidException("The reminder time is not valid.")
      if (title.isEmpty() || title.length > 80 || body.length > 200) throw ReminderInvalidException("The reminder text is not valid.")
      val reminder = Reminder(id, atMillis.toLong(), title, body)
      if (!ReminderStore.put(context, reminder)) throw ReminderStoreException()
      try {
        ReminderAlarms.set(context, reminder)
      } catch (e: RuntimeException) {
        ReminderStore.remove(context, id) // the phone limits alarms per app; never leave one that looks set
        throw CodedException("REMINDER_NOT_SET", e.message ?: "The phone refused the alarm.", e)
      }
    }

    AsyncFunction("cancelAsync") { id: String ->
      ReminderAlarms.cancel(context, id)
      if (!ReminderStore.remove(context, id)) throw ReminderStoreException()
      Unit
    }

    AsyncFunction("listAsync") {
      ReminderStore.all(context).map { mapOf("id" to it.id, "at" to it.atMillis.toDouble()) }
    }
  }

  /** Before Android 13 there is no permission to ask for, only the switch in the phone settings. */
  private fun settingAsPermission(): Bundle {
    val on = enabled()
    return Bundle().apply {
      putString(PermissionsResponse.EXPIRES_KEY, PermissionsResponse.PERMISSION_EXPIRES_NEVER)
      putString(PermissionsResponse.STATUS_KEY, if (on) PermissionsStatus.GRANTED.status else PermissionsStatus.DENIED.status)
      putBoolean(PermissionsResponse.CAN_ASK_AGAIN_KEY, false)
      putBoolean(PermissionsResponse.GRANTED_KEY, on)
    }
  }
}
