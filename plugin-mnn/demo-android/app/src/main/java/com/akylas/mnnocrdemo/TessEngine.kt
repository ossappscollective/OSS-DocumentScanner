package com.akylas.mnnocrdemo

import android.graphics.Bitmap

// Tesseract as plugin-nativeprocessor runs it, see cpp/tess_jni.cpp, in the same library as PP-OCR. `dataPath` holds <language>.traineddata, `language` is like "eng" or "eng+fra".
// Like in the app, the models are loaded for every image: `OcrResult.initMs` is that time.
// `detMs` is the preprocessing (adaptive threshold), `recMs` the load + recognition of tesseract. Not thread safe, no state: serialize the calls.
class TessEngine(private val dataPath: String, private val language: String) : Recognizer {
    override fun recognize(bitmap: Bitmap): OcrResult = nativeRecognize(dataPath, language, bitmap)

    override fun close() {}

    private external fun nativeRecognize(dataPath: String, language: String, bitmap: Bitmap): OcrResult

    companion object {
        init {
            System.loadLibrary("mnnocr")
        }
    }
}
