package com.akylas.mnn

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * PP-OCR (detection + recognition) on MNN. The models are loaded by the constructor, which throws when it fails.
 * Recognition runs one call at a time on a background thread, `callback` is invoked from that thread.
 */
class MNNOcr(detPath: String, recPath: String, dictPath: String, optionsJson: String) {
    interface Callback {
        /** exactly one of the two is not null. `json` is the result described in plugin-mnn/index.d.ts */
        fun onResult(json: String?, error: String?)
    }

    private val lock = Any()
    private val executor = Executors.newSingleThreadExecutor { runnable -> Thread(runnable, "MNNOcr") }
    private var handle: Long
    @Volatile private var destroyed = false

    init {
        loadError?.let {
            throw IllegalStateException("plugin-mnn native libraries could not be loaded (plugin-opencv is needed too), supported ABIs: arm64-v8a, armeabi-v7a (device: ${Build.SUPPORTED_ABIS.joinToString()}): ${it.message}", it)
        }
        val options = JSONObject(optionsJson.ifEmpty { "{}" })
        handle = nativeCreate(
            detPath, recPath, dictPath,
            options.optInt("detMaxSide", 1920),
            options.optInt("threads", -1),
            if (options.has("fp16")) (if (options.getBoolean("fp16")) 1 else 0) else -1,
            if (options.has("fixRotation")) (if (options.getBoolean("fixRotation")) 1 else 0) else -1,
            options.optDouble("binThresh", Double.NaN).toFloat(),
            options.optDouble("boxThresh", Double.NaN).toFloat(),
            options.optDouble("unclipRatio", Double.NaN).toFloat(),
            options.optDouble("dropScore", Double.NaN).toFloat(),
        )
    }

    /** The pixels are read as is, the bitmap is not recycled. Keep it alive until the callback is called. */
    fun recognize(bitmap: Bitmap, callback: Callback) {
        submit(callback) { recognizeBitmap(bitmap) }
    }

    /**
     * Decodes the file without applying its EXIF orientation. Above 24 MP it is decoded at 1/2, 1/4... of its size:
     * the coordinates of the result (and imageWidth / imageHeight) are those of the decoded image.
     */
    fun recognizeFile(path: String, callback: Callback) {
        submit(callback) {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(path, bounds)
            var sampleSize = 1
            while (bounds.outWidth.toLong() * bounds.outHeight / (sampleSize * sampleSize) > MAX_DECODED_PIXELS) {
                sampleSize *= 2
            }
            val options = BitmapFactory.Options().apply {
                inPreferredConfig = Bitmap.Config.ARGB_8888
                inSampleSize = sampleSize
            }
            val bitmap = BitmapFactory.decodeFile(path, options) ?: throw IllegalArgumentException("cannot decode image $path")
            try {
                recognizeBitmap(bitmap)
            } finally {
                bitmap.recycle()
            }
        }
    }

    /**
     * Frees the models once the call in progress is done. Calls waiting are answered with an error, so are the later ones.
     * Does not block.
     */
    fun destroy() {
        synchronized(lock) {
            if (destroyed) {
                return
            }
            destroyed = true
            // runs after the call in progress, the pending ones fail on `destroyed`
            executor.execute {
                nativeDestroy(handle)
                handle = 0
            }
            executor.shutdown()
        }
    }

    private fun recognizeBitmap(bitmap: Bitmap): String {
        val argb = if (bitmap.config == Bitmap.Config.ARGB_8888) bitmap else bitmap.copy(Bitmap.Config.ARGB_8888, false)
        try {
            return String(nativeRecognize(handle, argb), Charsets.UTF_8)
        } finally {
            if (argb !== bitmap) {
                argb.recycle()
            }
        }
    }

    private fun submit(callback: Callback, work: () -> String) {
        synchronized(lock) {
            if (!destroyed) {
                executor.execute {
                    var json: String? = null
                    var error: String? = null
                    try {
                        check(!destroyed) { DESTROYED_MESSAGE }
                        json = work()
                    } catch (exception: Throwable) {
                        error = exception.message ?: exception.toString()
                    }
                    callback.onResult(json, error)
                }
                return
            }
        }
        callback.onResult(null, DESTROYED_MESSAGE)
    }

    private external fun nativeCreate(
        detPath: String, recPath: String, dictPath: String, detMaxSide: Int, threads: Int, fp16: Int, fixRotation: Int,
        binThresh: Float, boxThresh: Float, unclipRatio: Float, dropScore: Float,
    ): Long

    private external fun nativeDestroy(handle: Long)
    private external fun nativeRecognize(handle: Long, bitmap: Bitmap): ByteArray

    companion object {
        private const val DESTROYED_MESSAGE = "MNNOcr has been destroyed"
        private const val MAX_DECODED_PIXELS = 24_000_000L

        // loaded on first use: an app packaged for an ABI without the libraries (x86_64) only fails when MNNOcr is used
        private val loadError: Throwable? by lazy {
            try {
                // plugin-opencv libraries first: libmnnocr.so needs them and the OpenMP runtime must be the one shared by the whole app
                System.loadLibrary("omp")
                System.loadLibrary("nsopencv")
                System.loadLibrary("mnnocr")
                null
            } catch (error: UnsatisfiedLinkError) {
                error
            }
        }
    }
}
