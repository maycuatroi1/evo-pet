package dev.evopet.overlay

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.view.View

class PipBubbleView(context: Context) : View(context) {
  private var snapshot = Snapshot.EMPTY
  private val density = resources.displayMetrics.density
  private val body = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Palette.PAPER }
  private val outline = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Palette.INK
    alpha = 64
    style = Paint.Style.STROKE
    strokeWidth = 1.5f * density
  }
  private val eye = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Palette.INK }
  private val lamp = Paint(Paint.ANTI_ALIAS_FLAG)
  private val badge = Paint(Paint.ANTI_ALIAS_FLAG)
  private val count = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Palette.PAPER
    textAlign = Paint.Align.CENTER
    isFakeBoldText = true
    textSize = 11f * density
  }
  private val rect = RectF()

  fun show(next: Snapshot) {
    snapshot = next
    contentDescription = "evo-pet: ${next.summary}"
    invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val w = width.toFloat()
    val h = height.toFloat()
    val pad = 6f * density
    rect.set(pad, pad + h * 0.12f, w - pad, h - pad)
    val radius = rect.width() * 0.42f
    canvas.drawRoundRect(rect, radius, radius, body)
    canvas.drawRoundRect(rect, radius, radius, outline)
    val eyeY = rect.centerY()
    val eyeR = rect.width() * 0.06f
    canvas.drawCircle(rect.centerX() - rect.width() * 0.17f, eyeY, eyeR, eye)
    canvas.drawCircle(rect.centerX() + rect.width() * 0.17f, eyeY, eyeR, eye)
    lamp.color = snapshot.lampColor
    canvas.drawCircle(rect.centerX(), rect.top - h * 0.02f, rect.width() * 0.1f, lamp)

    val label = if (snapshot.open > 99) "99+" else snapshot.open.toString()
    val badgeR = 10f * density
    val cx = w - badgeR
    val cy = badgeR
    badge.color = if (snapshot.urgent > 0) Palette.URGENT else Palette.ACCENT
    canvas.drawCircle(cx, cy, badgeR, badge)
    canvas.drawText(label, cx, cy - (count.descent() + count.ascent()) / 2, count)
  }
}
