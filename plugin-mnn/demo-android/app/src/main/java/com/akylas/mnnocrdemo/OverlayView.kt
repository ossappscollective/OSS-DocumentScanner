package com.akylas.mnnocrdemo

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.view.View
import kotlin.math.atan2
import kotlin.math.hypot
import kotlin.math.min

// The image fitted in the view, a semi-opaque white pill with the text over each detected quad
class OverlayView(context: Context) : View(context) {
    private val imagePaint = Paint(Paint.FILTER_BITMAP_FLAG)
    private val pillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#FFFFFF")
        alpha = 200
    }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#111111") }
    private val pill = RectF()

    private var bitmap: Bitmap? = null
    private var lines: Array<OcrLine> = emptyArray()

    fun show(bitmap: Bitmap?, lines: Array<OcrLine>) {
        this.bitmap = bitmap
        this.lines = lines
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        val image = bitmap ?: return
        val scale = min(width.toFloat() / image.width, height.toFloat() / image.height)
        canvas.save()
        canvas.translate((width - image.width * scale) / 2, (height - image.height * scale) / 2)
        canvas.scale(scale, scale)
        canvas.drawBitmap(image, 0f, 0f, imagePaint)
        for (line in lines) {
            drawPill(canvas, line)
        }
        canvas.restore()
    }

    // drawn in the frame of the quad: origin at its top-left corner, x along its top edge
    private fun drawPill(canvas: Canvas, line: OcrLine) {
        val quad = line.quad
        val pillWidth = hypot(quad[2] - quad[0], quad[3] - quad[1])
        val pillHeight = hypot(quad[6] - quad[0], quad[7] - quad[1])
        canvas.save()
        canvas.translate(quad[0], quad[1])
        canvas.rotate(Math.toDegrees(atan2(quad[3] - quad[1], quad[2] - quad[0]).toDouble()).toFloat())
        pill.set(0f, 0f, pillWidth, pillHeight)
        canvas.drawRoundRect(pill, pillHeight / 2, pillHeight / 2, pillPaint)

        textPaint.textSize = pillHeight * 0.6f
        textPaint.textScaleX = 1f
        val textWidth = textPaint.measureText(line.text)
        val available = pillWidth - pillHeight
        if (textWidth > available && available > 0) {
            textPaint.textScaleX = available / textWidth
        }
        val metrics = textPaint.fontMetrics
        canvas.drawText(line.text, pillHeight / 2, pillHeight / 2 - (metrics.ascent + metrics.descent) / 2, textPaint)
        canvas.restore()
    }
}
