package dev.evopet.overlay

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.updateAll
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class NotesWidget : GlanceAppWidget() {
  override suspend fun provideGlance(context: Context, id: GlanceId) {
    val snapshot = SnapshotStore.read(context)
    val open = openAppIntent(context)
    provideContent { NotesContent(snapshot, open) }
  }

  companion object {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    fun refresh(context: Context) {
      scope.launch { NotesWidget().updateAll(context) }
    }
  }
}

class NotesWidgetReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget: GlanceAppWidget = NotesWidget()
}

fun openAppIntent(context: Context): Intent =
  (context.packageManager.getLaunchIntentForPackage(context.packageName) ?: Intent(Intent.ACTION_VIEW))
    .setData(Uri.parse("evopet://"))
    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

private fun color(argb: Int) = ColorProvider(Color(argb))

@Composable
private fun NotesContent(snapshot: Snapshot, open: Intent) {
  Column(
    modifier = GlanceModifier
      .fillMaxSize()
      .background(Color(Palette.PAPER))
      .cornerRadius(16.dp)
      .padding(12.dp)
      .clickable(actionStartActivity(open)),
  ) {
    Row(verticalAlignment = Alignment.CenterVertically) {
      Box(modifier = GlanceModifier.size(12.dp).cornerRadius(6.dp).background(Color(snapshot.lampColor))) {}
      Spacer(GlanceModifier.width(8.dp))
      Text(
        text = snapshot.open.toString(),
        style = TextStyle(fontSize = 28.sp, fontWeight = FontWeight.Bold, color = color(Palette.INK)),
      )
      Spacer(GlanceModifier.width(6.dp))
      Text(
        text = if (snapshot.open == 1) "open note" else "open notes",
        style = TextStyle(fontSize = 12.sp, color = color(Palette.MUTED)),
      )
    }
    if (snapshot.urgent > 0) {
      Text(
        text = "${snapshot.urgent} urgent",
        style = TextStyle(fontSize = 13.sp, fontWeight = FontWeight.Medium, color = color(Palette.URGENT)),
      )
    }
    Spacer(GlanceModifier.defaultWeight())
    Text(
      text = if (snapshot.open > 0) snapshot.topTitle.orEmpty() else "Nothing needs you right now.",
      maxLines = 2,
      style = TextStyle(fontSize = 13.sp, color = color(if (snapshot.open > 0) Palette.INK else Palette.MUTED)),
    )
  }
}
