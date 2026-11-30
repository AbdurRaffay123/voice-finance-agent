package app.voiceledger.reminders

import android.content.Context
import org.json.JSONObject

internal data class Reminder(val id: String, val atMillis: Long, val title: String, val body: String)

/**
 * Reminders waiting to fire, so they can be set again after a restart. This file is NOT encrypted (the database is),
 * so callers must pass general wording only: no names, no amounts.
 */
internal object ReminderStore {
  private const val FILE = "vl_local_reminders"
  private fun prefs(context: Context) = context.getSharedPreferences(FILE, Context.MODE_PRIVATE)

  fun put(context: Context, r: Reminder): Boolean {
    val json = JSONObject().put("at", r.atMillis).put("title", r.title).put("body", r.body)
    return prefs(context).edit().putString(r.id, json.toString()).commit()
  }

  fun remove(context: Context, id: String): Boolean = prefs(context).edit().remove(id).commit()

  fun get(context: Context, id: String): Reminder? = parse(id, prefs(context).getString(id, null))

  fun all(context: Context): List<Reminder> = prefs(context).all.mapNotNull { (id, value) -> parse(id, value as? String) }

  private fun parse(id: String, text: String?): Reminder? = try {
    if (text == null) {
      null
    } else {
      val o = JSONObject(text)
      Reminder(id, o.getLong("at"), o.getString("title"), o.getString("body"))
    }
  } catch (_: Exception) {
    null
  }
}
