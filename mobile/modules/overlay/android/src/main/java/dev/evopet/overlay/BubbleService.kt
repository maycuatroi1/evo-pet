package dev.evopet.overlay

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import kotlin.math.abs

class BubbleService : Service() {
  companion object {
    private const val CHANNEL = "evo-pet-bubble"
    private const val NOTIFICATION_ID = 4107
    private const val BUBBLE_DP = 60

    @Volatile
    var instance: BubbleService? = null
      private set

    fun start(context: Context) {
      ContextCompat.startForegroundService(context, Intent(context, BubbleService::class.java))
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, BubbleService::class.java))
    }
  }

  private val main = Handler(Looper.getMainLooper())
  private lateinit var windowManager: WindowManager
  private var bubble: PipBubbleView? = null
  private var snapshot = Snapshot.EMPTY
  private var appVisible = true

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
    snapshot = SnapshotStore.read(this)
    instance = this
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    startInForeground()
    render()
    return START_STICKY
  }

  override fun onDestroy() {
    instance = null
    removeBubble()
    super.onDestroy()
  }

  fun update(next: Snapshot) {
    main.post {
      snapshot = next
      render()
    }
  }

  fun setAppVisible(visible: Boolean) {
    main.post {
      appVisible = visible
      render()
    }
  }

  private fun render() {
    if (appVisible || snapshot.open == 0 || !Settings.canDrawOverlays(this)) {
      removeBubble()
      return
    }
    (bubble ?: addBubble()).show(snapshot)
  }

  @SuppressLint("ClickableViewAccessibility")
  private fun addBubble(): PipBubbleView {
    val size = (BUBBLE_DP * resources.displayMetrics.density).toInt()
    val metrics = resources.displayMetrics
    val lp = WindowManager.LayoutParams(
      size,
      size,
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
      PixelFormat.TRANSLUCENT,
    ).apply {
      gravity = Gravity.TOP or Gravity.START
      x = metrics.widthPixels - size
      y = metrics.heightPixels / 3
    }
    val view = PipBubbleView(this)
    val slop = ViewConfiguration.get(this).scaledTouchSlop
    var downX = 0f
    var downY = 0f
    var startX = 0
    var startY = 0
    var dragging = false
    view.setOnTouchListener { _, event ->
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          downX = event.rawX
          downY = event.rawY
          startX = lp.x
          startY = lp.y
          dragging = false
        }
        MotionEvent.ACTION_MOVE -> {
          val dx = event.rawX - downX
          val dy = event.rawY - downY
          if (dragging || abs(dx) > slop || abs(dy) > slop) {
            dragging = true
            lp.x = startX + dx.toInt()
            lp.y = startY + dy.toInt()
            windowManager.updateViewLayout(view, lp)
          }
        }
        MotionEvent.ACTION_UP -> {
          if (dragging) {
            lp.x = if (lp.x + size / 2 < metrics.widthPixels / 2) 0 else metrics.widthPixels - size
            windowManager.updateViewLayout(view, lp)
          } else {
            view.performClick()
          }
        }
      }
      true
    }
    view.setOnClickListener { openTopNote() }
    windowManager.addView(view, lp)
    bubble = view
    return view
  }

  private fun removeBubble() {
    bubble?.let { windowManager.removeView(it) }
    bubble = null
  }

  // The app holds SYSTEM_ALERT_WINDOW, which exempts this start from the background activity launch limits.
  private fun openTopNote() {
    startActivity(openAppIntent(this))
  }

  private fun startInForeground() {
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL, getString(R.string.evo_pet_bubble_channel), NotificationManager.IMPORTANCE_MIN),
      )
    }
    val tap = PendingIntent.getActivity(this, 0, openAppIntent(this), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val notification: Notification = NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(applicationInfo.icon)
      .setContentTitle(getString(R.string.evo_pet_bubble_running))
      .setContentText(getString(R.string.evo_pet_bubble_hint))
      .setContentIntent(tap)
      .setOngoing(true)
      .setPriority(NotificationCompat.PRIORITY_MIN)
      .build()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }
}
