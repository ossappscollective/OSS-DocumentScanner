package com.akylas.mnnocrdemo

import android.content.Context
import android.os.Build
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

// what the benchmark runs: PP-OCR models or tesseract data
interface EngineSet {
    // shown in the UI, `model` of the jsonl
    val name: String
    val engine: String
    fun createEngine(options: OcrOptions): Recognizer

    // fields of the jsonl line, after `device`
    fun jsonFields(options: OcrOptions): String
}

// <files>/models/<set>/{det.mnn,rec.mnn,dict.txt}
class ModelSet(override val name: String, directory: File) : EngineSet {
    val det = File(directory, "det.mnn")
    val rec = File(directory, "rec.mnn")
    val dict = File(directory, "dict.txt")
    val complete get() = det.isFile && rec.isFile && dict.isFile

    override val engine = "mnn"
    override fun createEngine(options: OcrOptions): Recognizer = OcrEngine(det.path, rec.path, dict.path, options)
    override fun jsonFields(options: OcrOptions) = String.format(Locale.ROOT, "\"fp16\":%b,\"fixRotation\":%b,\"threads\":%d,\"cores\":\"%s\",\"maxSide\":%d", options.fp16, options.fixRotation, options.threads, options.cores, options.detMaxSide)
}

// <files>/tessdata/<quality>/<language>.traineddata (quality: best, standard or fast, the tessdata repositories the app downloads from).
// `language` is one name or several joined by '+'
class TessSet(val quality: String, directory: File, val language: String) : EngineSet {
    private val dataPath = directory.path
    override val name = "$quality/$language"
    override val engine = "tesseract"
    val complete = language.split("+").all { File(directory, "$it.traineddata").isFile }

    override fun createEngine(options: OcrOptions): Recognizer = TessEngine(dataPath, language)
    override fun jsonFields(options: OcrOptions) = String.format(Locale.ROOT, "\"tessdata\":\"%s\",\"language\":\"%s\"", quality, language)
}

class Storage(context: Context) {
    val root: File = context.getExternalFilesDir(null) ?: context.filesDir
    val benchImages = File(root, "bench")
    val benchResults = File(root, "bench-results")

    fun modelSets(): List<ModelSet> = File(root, "models").listFiles().orEmpty()
        .filter { it.isDirectory }
        .map { ModelSet(it.name, it) }
        .filter { it.complete }
        .sortedBy { it.name }

    // one set per language file, osd is the orientation data of tesseract
    fun tessSets(): List<TessSet> = File(root, "tessdata").listFiles().orEmpty()
        .filter { it.isDirectory }
        .sortedBy { it.name }
        .flatMap { directory ->
            directory.listFiles().orEmpty()
                .filter { it.extension == "traineddata" && it.nameWithoutExtension != "osd" }
                .map { TessSet(directory.name, directory, it.nameWithoutExtension) }
                .sortedBy { it.language }
        }

    // `language` may combine several, like "eng+fra"
    fun tessSet(quality: String, language: String): TessSet = TessSet(quality, File(root, "tessdata/$quality"), language)

    fun benchImageFiles(): List<File> = benchImages.listFiles().orEmpty()
        .filter { it.isFile && it.extension.lowercase() in setOf("jpg", "jpeg", "png") }
        .sortedBy { it.name }

    // read by scripts/android-bench.sh: "running", "done <result file name>" or "error <message>"
    fun writeStatus(status: String) {
        benchResults.mkdirs()
        File(benchResults, "status.txt").writeText(status)
    }
}

// One jsonl per max side: same lines as the host command line (cpp/cli/ocr_cli.cpp), plus engine, model, device and the fields of the set
// (mnn: fp16, fixRotation, threads, maxSide; tesseract: tessdata, language, initMs). Tesseract has no max side: a single file.
object Bench {
    // returns the result files, one per entry of `maxSides` (`options.detMaxSide` is replaced)
    fun run(storage: Storage, modelSet: EngineSet, options: OcrOptions, runs: Int, maxSides: List<Int>, onProgress: (String) -> Unit): List<File> {
        val images = storage.benchImageFiles()
        require(images.isNotEmpty()) { "no jpg/png in ${storage.benchImages}" }
        storage.benchResults.mkdirs()
        val timestamp = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.ROOT).format(Date())

        // the max side only means something to PP-OCR
        val sides = if (modelSet.engine == "mnn") maxSides else listOf(options.detMaxSide)
        return sides.map { maxSide ->
            val sideOptions = options.copy(detMaxSide = maxSide)
            val label = if (modelSet.engine == "mnn") "${modelSet.name}-$maxSide" else "tesseract-${modelSet.name.replace('/', '-')}"
            val result = File(storage.benchResults, "$label-$timestamp.jsonl")
            val partial = File(storage.benchResults, "${result.name}.part")
            modelSet.createEngine(sideOptions).use { engine ->
                partial.bufferedWriter().use { writer ->
                    images.forEachIndexed { index, file ->
                        onProgress("side $maxSide ${index + 1}/${images.size} ${file.name}")
                        val bitmap = ImageLoader.load { file.inputStream() }
                        var last: OcrResult? = null
                        val detTimes = ArrayList<Double>()
                        val recTimes = ArrayList<Double>()
                        val initTimes = ArrayList<Double>()
                        repeat(runs) { run ->
                            val ocr = engine.recognize(bitmap)
                            last = ocr
                            // the first run of an image is a warm-up
                            if (run > 0 || runs == 1) {
                                detTimes.add(ocr.detMs)
                                recTimes.add(ocr.recMs)
                                initTimes.add(ocr.initMs)
                            }
                        }
                        last?.let { writer.appendLine(toJson(file.name, bitmap.width, bitmap.height, median(detTimes), median(recTimes), median(initTimes), it, modelSet, sideOptions)) }
                        bitmap.recycle()
                    }
                }
            }
            check(partial.renameTo(result)) { "cannot rename $partial" }
            result
        }
    }

    private fun median(values: List<Double>) = values.sorted().let { if (it.isEmpty()) 0.0 else it[it.size / 2] }

    private fun escape(value: String): String {
        val builder = StringBuilder()
        for (character in value) {
            when {
                character == '"' -> builder.append("\\\"")
                character == '\\' -> builder.append("\\\\")
                character == '\n' -> builder.append("\\n")
                character == '\r' -> builder.append("\\r")
                character == '\t' -> builder.append("\\t")
                character < ' ' -> builder.append(String.format(Locale.ROOT, "\\u%04x", character.code))
                else -> builder.append(character)
            }
        }
        return builder.toString()
    }

    private fun toJson(file: String, width: Int, height: Int, detMs: Double, recMs: Double, initMs: Double, ocr: OcrResult, modelSet: EngineSet, options: OcrOptions): String {
        val builder = StringBuilder()
        builder.append(
            String.format(
                Locale.ROOT, "{\"file\":\"%s\",\"imageWidth\":%d,\"imageHeight\":%d,\"detMs\":%.1f,\"recMs\":%.1f,\"detectedBoxes\":%d,\"rotation\":%d,\"lines\":[",
                escape(file), width, height, detMs, recMs, ocr.detectedBoxes, ocr.rotation,
            ),
        )
        ocr.lines.forEachIndexed { index, line ->
            builder.append(
                String.format(
                    Locale.ROOT, "%s{\"text\":\"%s\",\"confidence\":%.3f,\"box\":{\"x\":%d,\"y\":%d,\"width\":%d,\"height\":%d},\"quad\":[",
                    if (index > 0) "," else "", escape(line.text), line.confidence, line.box[0], line.box[1], line.box[2], line.box[3],
                ),
            )
            for (corner in 0 until 4) {
                builder.append(String.format(Locale.ROOT, "%s[%.1f,%.1f]", if (corner > 0) "," else "", line.quad[corner * 2], line.quad[corner * 2 + 1]))
            }
            builder.append("]}")
        }
        builder.append(
            String.format(Locale.ROOT, "],\"engine\":\"%s\",\"model\":\"%s\",\"device\":\"%s\",%s", modelSet.engine, escape(modelSet.name), escape(Build.MODEL), modelSet.jsonFields(options)),
        )
        if (modelSet.engine == "tesseract") {
            builder.append(String.format(Locale.ROOT, ",\"initMs\":%.1f", initMs))
        }
        builder.append('}')
        return builder.toString()
    }
}
