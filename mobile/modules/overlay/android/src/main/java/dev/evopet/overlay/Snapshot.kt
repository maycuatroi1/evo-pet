package dev.evopet.overlay

import android.content.Context
import android.graphics.Color
import org.json.JSONObject

data class Snapshot(
  val open: Int,
  val urgent: Int,
  val topKey: String?,
  val topTitle: String?,
  val topKind: String?,
  val topUrgent: Boolean,
) {
  val lampColor: Int
    get() = when {
      urgent > 0 || topUrgent -> Palette.URGENT
      open == 0 -> Palette.CALM
      topKind == "decide" -> Palette.ATTENTION
      topKind == "do" || topKind == "visual" -> Palette.ACCENT
      topKind == "step" -> Palette.CALM
      else -> Palette.IDLE
    }

  val summary: String
    get() {
      if (open == 0) return "All clear"
      val notes = if (open == 1) "1 note" else "$open notes"
      return if (urgent > 0) "$notes, $urgent urgent" else notes
    }

  companion object {
    val EMPTY = Snapshot(0, 0, null, null, null, false)
  }
}

object Palette {
  val PAPER = Color.parseColor("#fffdf7")
  val INK = Color.parseColor("#1f2430")
  val MUTED = Color.parseColor("#6b7280")
  val ACCENT = Color.parseColor("#4f7cff")
  val URGENT = Color.parseColor("#e5484d")
  val ATTENTION = Color.parseColor("#f5a524")
  val CALM = Color.parseColor("#30a46c")
  val IDLE = Color.parseColor("#9aa3b2")
}

object SnapshotStore {
  private const val PREFS = "evo-pet.surface"
  private const val KEY = "snapshot"

  fun read(context: Context): Snapshot {
    val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: return Snapshot.EMPTY
    return runCatching {
      val o = JSONObject(raw)
      Snapshot(
        open = o.optInt("open"),
        urgent = o.optInt("urgent"),
        topKey = o.optString("topKey").ifEmpty { null },
        topTitle = o.optString("topTitle").ifEmpty { null },
        topKind = o.optString("topKind").ifEmpty { null },
        topUrgent = o.optBoolean("topUrgent"),
      )
    }.getOrDefault(Snapshot.EMPTY)
  }

  fun write(context: Context, s: Snapshot) {
    val o = JSONObject()
      .put("open", s.open)
      .put("urgent", s.urgent)
      .put("topKey", s.topKey ?: "")
      .put("topTitle", s.topTitle ?: "")
      .put("topKind", s.topKind ?: "")
      .put("topUrgent", s.topUrgent)
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, o.toString()).apply()
  }
}
