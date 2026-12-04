package com.akylas.mnnocrdemo

import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Spinner
import android.widget.Switch
import android.widget.TextView
import java.util.Locale
import java.util.concurrent.Executors

// Benchmark from adb, see README.md:
//   am start -n com.akylas.mnnocrdemo/.MainActivity --ez bench true --es set <name> [--ei runs 4] [--ei threads 4] [--ez fp16 true] [--ez fixRotation false]
//     [--ei maxSide 1920 | --es maxSides 960,1920,2560]
//   tesseract instead of PP-OCR: --es engine tesseract --es set <best|standard|fast> --es lang <eng | eng+fra> [--ei runs 4]
class MainActivity : Activity() {
    private val executor = Executors.newSingleThreadExecutor()
    private lateinit var storage: Storage
    private var modelSets = emptyList<EngineSet>()

    // only used on the executor thread
    private var engine: Recognizer? = null
    private var engineKey: Pair<String, OcrOptions>? = null

    private var busy = false
    private var bitmap: Bitmap? = null
    private var imageName = ""

    private lateinit var engineSpinner: Spinner
    private lateinit var setSpinner: Spinner
    private lateinit var threadsSpinner: Spinner
    private lateinit var maxSideSpinner: Spinner
    private lateinit var runsSpinner: Spinner
    private lateinit var fp16Box: CheckBox
    private lateinit var fixRotationSwitch: Switch
    private lateinit var overlay: OverlayView
    private lateinit var statsText: TextView
    private lateinit var linesText: TextView
    private lateinit var buttons: List<Button>

    private val threadChoices = listOf(0, 1, 2, 3, 4, 6, 8)
    private val maxSideChoices = listOf(960, 1280, 1600, 1920, 2560)
    private val runChoices = listOf(1, 3, 4, 5, 10)
    private val engineChoices = listOf("mnn", "tesseract")

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        storage = Storage(this)
        buildLayout()
        handleIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        refreshModelSets()
    }

    override fun onDestroy() {
        super.onDestroy()
        executor.execute { engine?.close() }
        executor.shutdown()
    }

    @Deprecated("fine for a demo")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        val uri = data?.data
        if (requestCode == REQUEST_PICK && resultCode == RESULT_OK && uri != null) {
            loadAndRecognize(uri.lastPathSegment ?: "image") { contentResolver.openInputStream(uri) ?: error("cannot open $uri") }
        }
    }

    private fun buildLayout() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(8), dp(8), dp(8), dp(8))
        }
        engineSpinner = spinner(listOf("PP-OCR (MNN)", "Tesseract"), 0)
        engineSpinner.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) = refreshModelSets()
            override fun onNothingSelected(parent: AdapterView<*>?) {}
        }
        setSpinner = Spinner(this)
        threadsSpinner = spinner(threadChoices.map { if (it == 0) "auto thr" else "$it thr" }, 0)
        maxSideSpinner = spinner(maxSideChoices.map { "$it px" }, maxSideChoices.indexOf(1920))
        runsSpinner = spinner(runChoices.map { "x$it" }, runChoices.indexOf(4))
        fp16Box = CheckBox(this).apply { text = "fp16" }
        fixRotationSwitch = Switch(this).apply {
            text = "Fix rotation"
            isChecked = true
        }

        val pick = button("Image") { startActivityForResult(Intent(Intent.ACTION_GET_CONTENT).setType("image/*"), REQUEST_PICK) }
        val sample = button("Sample") { loadAndRecognize("sample.png") { assets.open("sample.png") } }
        val run = button("Run") { recognize() }
        val bench = button("Bench") { selectedModelSet()?.let { startBench(it, readOptions(), runChoices[runsSpinner.selectedItemPosition], listOf(readOptions().detMaxSide)) } }
        buttons = listOf(pick, sample, run, bench)

        root.addView(row(engineSpinner, setSpinner), matchWidth())
        root.addView(row(pick, sample, run, bench), matchWidth())
        root.addView(row(threadsSpinner, maxSideSpinner, runsSpinner), matchWidth())

        root.addView(row(fp16Box, fixRotationSwitch), matchWidth())

        overlay = OverlayView(this)
        root.addView(overlay, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 3f))
        statsText = TextView(this).apply { textSize = 12f }
        root.addView(statsText, matchWidth())
        linesText = TextView(this).apply { textSize = 11f }
        root.addView(ScrollView(this).apply { addView(linesText) }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)
    }

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    private fun matchWidth() = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)

    private fun spinner(labels: List<String>, selected: Int) = Spinner(this).apply {
        adapter = ArrayAdapter(context, android.R.layout.simple_spinner_dropdown_item, labels)
        setSelection(selected)
    }

    private fun button(label: String, onClick: () -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        setOnClickListener { onClick() }
    }

    private fun row(vararg views: android.view.View) = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        views.forEach { addView(it, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)) }
    }

    private fun selectedEngine() = engineChoices[engineSpinner.selectedItemPosition]

    private fun refreshModelSets() {
        val previous = (setSpinner.selectedItem as? String)
        val tesseract = selectedEngine() == "tesseract"
        modelSets = if (tesseract) storage.tessSets() else storage.modelSets()
        val names = modelSets.map { it.name }
        val empty = if (tesseract) "no tessdata in ${storage.root}/tessdata" else "no model set in ${storage.root}/models"
        setSpinner.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item, names.ifEmpty { listOf(empty) })
        names.indexOf(previous).takeIf { it >= 0 }?.let { setSpinner.setSelection(it) }
    }

    private fun selectedModelSet(): EngineSet? {
        val modelSet = modelSets.getOrNull(setSpinner.selectedItemPosition)
        if (modelSet == null) {
            statsText.text = if (selectedEngine() == "tesseract") "push tessdata to ${storage.root}/tessdata/<best|standard|fast>/<lang>.traineddata" else "push a model set to ${storage.root}/models/<name>/{det.mnn,rec.mnn,dict.txt}"
        }
        return modelSet
    }

    private fun readOptions() = OcrOptions(
        detMaxSide = maxSideChoices[maxSideSpinner.selectedItemPosition],
        threads = threadChoices[threadsSpinner.selectedItemPosition],
        fp16 = fp16Box.isChecked,
        fixRotation = fixRotationSwitch.isChecked,
    )

    private fun setBusy(value: Boolean) {
        busy = value
        buttons.forEach { it.isEnabled = !value }
    }

    // `work` runs on the executor, UI updates have to go through runOnUiThread
    private fun execute(message: String, work: () -> Unit) {
        setBusy(true)
        statsText.text = message
        executor.execute {
            try {
                work()
            } catch (error: Throwable) {
                Log.e(TAG, "failed", error)
                runOnUiThread { statsText.text = "error: ${error.message}" }
            } finally {
                runOnUiThread { setBusy(false) }
            }
        }
    }

    private fun engineFor(modelSet: EngineSet, options: OcrOptions): Recognizer {
        val key = modelSet.name to options
        if (engineKey != key) {
            engine?.close()
            engine = null
            engine = modelSet.createEngine(options)
            engineKey = key
        }
        return checkNotNull(engine)
    }

    private fun loadAndRecognize(name: String, open: () -> java.io.InputStream) {
        val modelSet = selectedModelSet() ?: return
        val options = readOptions()
        execute("loading $name") {
            val image = ImageLoader.load(open)
            bitmap = image
            imageName = name
            runOnUiThread { overlay.show(image, emptyArray()) }
            recognizeNow(image, modelSet, options)
        }
    }

    private fun recognize() {
        val image = bitmap
        val modelSet = selectedModelSet() ?: return
        if (image == null) {
            statsText.text = "pick an image or the sample first"
            return
        }
        val options = readOptions()
        execute("running") { recognizeNow(image, modelSet, options) }
    }

    private fun recognizeNow(image: Bitmap, modelSet: EngineSet, options: OcrOptions) {
        val start = SystemClock.elapsedRealtime()
        val ocr = engineFor(modelSet, options).recognize(image)
        val totalMs = SystemClock.elapsedRealtime() - start
        val stats = String.format(
            Locale.ROOT, "%s %dx%d | %s | %d lines (%d boxes) | rot %d | det %.0f ms, rec %.0f ms (init %.0f), total %d ms",
            imageName, image.width, image.height, modelSet.name, ocr.lines.size, ocr.detectedBoxes, ocr.rotation, ocr.detMs, ocr.recMs, ocr.initMs, totalMs,
        )
        val text = ocr.lines.joinToString("\n") { String.format(Locale.ROOT, "%.2f  %s", it.confidence, it.text) }
        Log.i(TAG, stats)
        runOnUiThread {
            statsText.text = stats
            linesText.text = text
            overlay.show(image, ocr.lines)
        }
    }

    private fun startBench(modelSet: EngineSet, options: OcrOptions, runs: Int, maxSides: List<Int>) {
        storage.writeStatus("running")
        execute("bench ${modelSet.name}") {
            engine?.close()
            engine = null
            engineKey = null
            try {
                val results = Bench.run(storage, modelSet, options, runs, maxSides) { progress -> runOnUiThread { statsText.text = "bench ${modelSet.name} $progress" } }
                storage.writeStatus("done " + results.joinToString(" ") { it.name })
                runOnUiThread { statsText.text = "bench done: " + results.joinToString("\n") { it.absolutePath } }
            } catch (error: Throwable) {
                storage.writeStatus("error ${error.message}")
                throw error
            }
        }
    }

    private fun handleIntent(intent: Intent) {
        if (!intent.getBooleanExtra("bench", false)) {
            return
        }
        engineSpinner.setSelection(engineChoices.indexOf(intent.getStringExtra("engine") ?: "mnn").coerceAtLeast(0))
        refreshModelSets()
        if (busy) {
            Log.w(TAG, "bench ignored, already running")
            return
        }
        val ui = readOptions()
        val options = OcrOptions(
            threads = intent.getIntExtra("threads", ui.threads),
            cores = intent.getStringExtra("cores") ?: "",
            fp16 = intent.getBooleanExtra("fp16", ui.fp16),
            fixRotation = intent.getBooleanExtra("fixRotation", ui.fixRotation),
        )
        val maxSides = intent.getStringExtra("maxSides")?.split(",")?.mapNotNull { it.trim().toIntOrNull() }?.filter { it > 0 }?.takeIf { it.isNotEmpty() }
            ?: listOf(intent.getIntExtra("maxSide", ui.detMaxSide))
        val requested = intent.getStringExtra("set")
        val modelSet = if (intent.getStringExtra("engine") == "tesseract") {
            storage.tessSet(requested ?: "best", intent.getStringExtra("lang") ?: "eng").takeIf { it.complete }
        } else {
            if (requested == null) modelSets.firstOrNull() else modelSets.find { it.name == requested }
        }
        if (modelSet == null) {
            storage.writeStatus("error set ${requested ?: ""} not found in ${storage.root}")
            return
        }
        startBench(modelSet, options, intent.getIntExtra("runs", 4).coerceAtLeast(1), maxSides)
    }

    companion object {
        private const val TAG = "MnnOcr"
        private const val REQUEST_PICK = 1
    }
}
