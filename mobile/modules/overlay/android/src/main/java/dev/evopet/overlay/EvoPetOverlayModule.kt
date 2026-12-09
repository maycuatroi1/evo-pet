package dev.evopet.overlay

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class SurfaceNoteRecord : Record {
  @Field val key: String = ""
  @Field val title: String = ""
  @Field val kind: String = ""
  @Field val urgent: Boolean = false
}

class SnapshotRecord : Record {
  @Field val open: Int = 0
  @Field val urgent: Int = 0
  @Field val top: SurfaceNoteRecord? = null
}

class EvoPetOverlayModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext).applicationContext

  override fun definition() = ModuleDefinition {
    Name("EvoPetOverlay")

    Function("canDrawOverlays") {
      Settings.canDrawOverlays(context)
    }

    Function("requestPermission") {
      val intent = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }

    Function("setBubbleEnabled") { enabled: Boolean ->
      if (enabled && Settings.canDrawOverlays(context)) BubbleService.start(context) else BubbleService.stop(context)
    }

    Function("setSnapshot") { record: SnapshotRecord ->
      val snapshot = Snapshot(
        open = record.open,
        urgent = record.urgent,
        topKey = record.top?.key,
        topTitle = record.top?.title,
        topKind = record.top?.kind,
        topUrgent = record.top?.urgent ?: false,
      )
      SnapshotStore.write(context, snapshot)
      BubbleService.instance?.update(snapshot)
      NotesWidget.refresh(context)
    }

    OnActivityEntersForeground {
      BubbleService.instance?.setAppVisible(true)
    }

    OnActivityEntersBackground {
      BubbleService.instance?.setAppVisible(false)
    }
  }
}
