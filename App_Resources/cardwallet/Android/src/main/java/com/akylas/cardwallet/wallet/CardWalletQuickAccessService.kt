package com.akylas.cardwallet.wallet

import android.app.PendingIntent
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Typeface
import android.graphics.drawable.Icon
import android.os.Build
import android.service.quickaccesswallet.GetWalletCardsCallback
import android.service.quickaccesswallet.GetWalletCardsError
import android.service.quickaccesswallet.GetWalletCardsRequest
import android.service.quickaccesswallet.GetWalletCardsResponse
import android.service.quickaccesswallet.QuickAccessWalletService
import android.service.quickaccesswallet.SelectWalletCardRequest
import android.service.quickaccesswallet.WalletCard
import android.text.TextPaint
import android.text.TextUtils
import android.util.Log
import androidx.annotation.RequiresApi
import com.akylas.cardwallet.R
import com.akylas.documentscanner.CustomImageAnalysisCallback
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Gives the cards to the system wallet (Quick Settings, lock screen, power button), which opens the wallet page of the app.
 * The cards come from the snapshot the app writes (app/services/wallet.ts), the barcodes are drawn at the size the system asks.
 */
@RequiresApi(Build.VERSION_CODES.R)
class CardWalletQuickAccessService : QuickAccessWalletService() {
    companion object {
        private const val TAG = "CardWalletQAW"
        // keys written by the app (ApplicationSettings uses the prefs.db shared preferences)
        private const val PREFS_NAME = "prefs.db"
        private const val SETTINGS_WALLET_CARDS = "wallet_cards_enabled"
        private val APP_LOCK_SETTINGS = listOf("biometricEnabled", "pincodeEnabled")
        private const val SNAPSHOT_FILE_NAME = "wallet_cards.json"
    }

    private val executor = Executors.newSingleThreadExecutor()

    override fun onWalletCardsRequested(request: GetWalletCardsRequest, callback: GetWalletCardsCallback) {
        // called on the main thread: the cards are drawn on the executor, the callback must be called only once
        val answered = AtomicBoolean(false)
        try {
            executor.execute {
                val cards = try {
                    getCards(request)
                } catch (error: Throwable) {
                    Log.w(TAG, "could not get the cards", error)
                    null
                }
                if (answered.compareAndSet(false, true)) {
                    if (cards != null) {
                        callback.onSuccess(GetWalletCardsResponse(cards, 0))
                    } else {
                        callback.onFailure(GetWalletCardsError(null, getString(R.string.wallet_cards_error)))
                    }
                }
            }
        } catch (error: RejectedExecutionException) {
            if (answered.compareAndSet(false, true)) {
                callback.onFailure(GetWalletCardsError(null, getString(R.string.wallet_cards_error)))
            }
        }
    }

    // the wallet page of the app (app/components/wallet/WalletView.svelte) in place of the system card switcher
    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    override fun getTargetActivityPendingIntent(): PendingIntent = createWalletPageIntent(null)

    override fun onWalletCardSelected(request: SelectWalletCardRequest) {}

    override fun onWalletDismissed() {}

    override fun onDestroy() {
        executor.shutdownNow()
        super.onDestroy()
    }

    private fun getCards(request: GetWalletCardsRequest): List<WalletCard> {
        val prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
        // no card while the app is locked: the barcodes would be visible without unlocking it
        if (!prefs.getBoolean(SETTINGS_WALLET_CARDS, false) || APP_LOCK_SETTINGS.any { prefs.getBoolean(it, false) }) {
            return emptyList()
        }
        val file = File(filesDir, SNAPSHOT_FILE_NAME)
        if (!file.exists()) {
            return emptyList()
        }
        val snapshotCards = JSONObject(file.readText()).optJSONArray("cards") ?: return emptyList()
        val cards = mutableListOf<WalletCard>()
        for (index in 0 until snapshotCards.length()) {
            if (cards.size >= request.maxCards) {
                break
            }
            val snapshotCard = snapshotCards.optJSONObject(index) ?: continue
            try {
                createCard(snapshotCard, request)?.let { cards.add(it) }
            } catch (error: Throwable) {
                // a card which can not be drawn must not hide the others
                Log.w(TAG, "could not draw a card", error)
            }
        }
        return cards
    }

    private fun createCard(snapshotCard: JSONObject, request: GetWalletCardsRequest): WalletCard? {
        val id = snapshotCard.optString("id")
        val barcode = snapshotCard.optJSONObject("barcode") ?: return null
        val text = barcode.optString("text")
        val format = barcode.optString("format")
        if (id.isEmpty() || text.isEmpty() || format.isEmpty()) {
            return null
        }
        val name = snapshotCard.optString("name")
        val image = drawCard(name, text, format, barcode.optString("encoding"), request.cardWidthPx, request.cardHeightPx) ?: return null
        val label = name.ifEmpty { getString(R.string.wallet_card) }
        return WalletCard.Builder(id, Icon.createWithBitmap(image), label, createWalletPageIntent(id))
            .setCardLabel(label)
            .build()
    }

    /** opens the wallet page, with the card of [documentId] shown when given (handled in app/utils/ui/index.android.ts) */
    private fun createWalletPageIntent(documentId: String?): PendingIntent {
        val intent = Intent(Intent.ACTION_MAIN)
            .setClassName(this, "$packageName.MainActivity")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra("action", "wallet")
            // extras do not make intents different: without it all the cards would open the same document
            .setIdentifier(documentId ?: "wallet")
        documentId?.let { intent.putExtra("id", it) }
        return PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun drawCard(name: String, text: String, format: String, encoding: String, width: Int, height: Int): Bitmap? {
        val padding = (minOf(width, height) * 0.06f).toInt()
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        try {
            val canvas = Canvas(bitmap)
            // white background and black code: the scanners read it in any theme
            canvas.drawColor(Color.WHITE)
            var codeTop = padding
            if (name.isNotEmpty()) {
                val textPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = Color.BLACK
                    textSize = height * 0.1f
                    typeface = Typeface.DEFAULT_BOLD
                }
                val line = TextUtils.ellipsize(name, textPaint, (width - 2 * padding).toFloat(), TextUtils.TruncateAt.END).toString()
                canvas.drawText(line, padding.toFloat(), padding - textPaint.ascent(), textPaint)
                codeTop = (padding + textPaint.descent() - textPaint.ascent() + padding).toInt()
            }
            val codeArea = Rect(padding, codeTop, width - padding, height - padding)
            val code = generateCode(text, format, encoding, codeArea.width(), codeArea.height()) ?: return null
            try {
                // scaled without filtering so the bars stay sharp
                val scale = minOf(codeArea.width().toFloat() / code.width, codeArea.height().toFloat() / code.height)
                val codeWidth = (code.width * scale).toInt()
                val codeHeight = (code.height * scale).toInt()
                val left = codeArea.left + (codeArea.width() - codeWidth) / 2
                val top = codeArea.top + (codeArea.height() - codeHeight) / 2
                canvas.drawBitmap(code, null, Rect(left, top, left + codeWidth, top + codeHeight), Paint())
            } finally {
                code.recycle()
            }
            // the system only accepts hardware bitmaps for the card images
            return bitmap.copy(Bitmap.Config.HARDWARE, false)
        } finally {
            bitmap.recycle()
        }
    }

    private fun generateCode(text: String, format: String, encoding: String, width: Int, height: Int): Bitmap? {
        fun draw(options: String): Bitmap? {
            // declared not null, but the native generator gives null when the code can not be created (see document_detector.cpp)
            val code: Bitmap? = CustomImageAnalysisCallback.generateQRCodeSync(text, format, width, height, options)
            return if (code != null && code.width > 0 && code.height > 0) code else null
        }
        // as the card view: an encoding the text does not fit gives no code, then draw it without
        return (if (encoding.isNotEmpty()) draw(JSONObject().put("eci", encoding).toString()) else null) ?: draw("")
    }
}
