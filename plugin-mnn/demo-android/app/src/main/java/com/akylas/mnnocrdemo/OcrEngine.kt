package com.akylas.mnnocrdemo

import android.graphics.Bitmap

data class OcrOptions(
    val detMaxSide: Int = 1920,
    // 0: the fast cores only, see mnn::performanceCoreIds
    val threads: Int = 0,
    // e.g. "6,7": run on these cores only
    val cores: String = "",
    val fp16: Boolean = false,
    val fixRotation: Boolean = true,
    val binThresh: Float = 0.3f,
    val boxThresh: Float = 0.6f,
    val unclipRatio: Float = 1.5f,
    val dropScore: Float = 0.5f,
)

// built from the JNI layer: `quad` is x0, y0 ... x3, y3 (top-left, top-right, bottom-right, bottom-left), `box` is x, y, width, height
class OcrLine(textBytes: ByteArray, val confidence: Float, val quad: FloatArray, val box: IntArray) {
    val text = String(textBytes, Charsets.UTF_8)
}

// `rotation`: degrees clockwise applied to the input (0, 90, 180, 270), quads and boxes stay in input coordinates.
// `initMs` is the part of `recMs` spent loading the models, only Tesseract reports it (it loads them for every image)
class OcrResult @JvmOverloads constructor(val lines: Array<OcrLine>, val detMs: Double, val recMs: Double, val detectedBoxes: Int, val rotation: Int, val initMs: Double = 0.0)

interface Recognizer : AutoCloseable {
    // `bitmap` must be ARGB_8888
    fun recognize(bitmap: Bitmap): OcrResult
}

// PP-OCR det + rec on MNN. Not thread safe by itself: calls are serialized, run them off the main thread.
class OcrEngine(detPath: String, recPath: String, dictPath: String, val options: OcrOptions = OcrOptions()) : Recognizer {
    private var handle = nativeCreate(
        detPath, recPath, dictPath, options.detMaxSide, options.threads, options.cores, options.fp16, options.fixRotation,
        options.binThresh, options.boxThresh, options.unclipRatio, options.dropScore,
    )

    @Synchronized
    override fun recognize(bitmap: Bitmap): OcrResult {
        check(handle != 0L) { "engine closed" }
        return nativeRecognize(handle, bitmap)
    }

    @Synchronized
    override fun close() {
        if (handle != 0L) {
            nativeDestroy(handle)
            handle = 0
        }
    }

    private external fun nativeCreate(
        detPath: String, recPath: String, dictPath: String, detMaxSide: Int, threads: Int, cores: String, fp16: Boolean, fixRotation: Boolean,
        binThresh: Float, boxThresh: Float, unclipRatio: Float, dropScore: Float,
    ): Long

    private external fun nativeDestroy(handle: Long)
    private external fun nativeRecognize(handle: Long, bitmap: Bitmap): OcrResult

    companion object {
        init {
            System.loadLibrary("mnnocr")
        }
    }
}
