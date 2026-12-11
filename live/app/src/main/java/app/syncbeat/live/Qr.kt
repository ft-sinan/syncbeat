package app.syncbeat.live

import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.EncodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel

/** What a join QR carries. */
data class JoinTarget(val host: String, val port: Int, val session: String, val version: Int)

object Qr {

    /** Big, high-contrast QR so a cheap phone camera reads it across a room. */
    fun bitmap(text: String, size: Int = 720): Bitmap? {
        return try {
            val hints = mapOf<EncodeHintType, Any>(
                EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.H,
                EncodeHintType.MARGIN to 2,
                EncodeHintType.CHARACTER_SET to "UTF-8"
            )
            val matrix = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, size, size, hints)
            val width = matrix.width
            val height = matrix.height
            val pixels = IntArray(width * height)
            for (y in 0 until height) {
                val row = y * width
                for (x in 0 until width) {
                    pixels[row + x] = if (matrix.get(x, y)) Color.BLACK else Color.WHITE
                }
            }
            val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            bitmap.setPixels(pixels, 0, width, 0, 0, width, height)
            bitmap
        } catch (error: Throwable) {
            null
        }
    }

    fun joinLink(host: String, port: Int, session: String): String =
        "syncbeat://join?ip=$host&port=$port&session=$session&v=${Proto.VERSION}"

    /**
     * Accepts the deep link, a bare `192.168.43.1` or `192.168.43.1:45454`, and the
     * `host:port#session` form typed by hand.
     */
    fun parse(text: String?): JoinTarget? {
        val value = text?.trim().orEmpty()
        if (value.isEmpty()) return null

        if (value.startsWith("syncbeat://", true) || value.startsWith("syncplay://", true)) {
            val uri = Uri.parse(value)
            val host = uri.getQueryParameter("ip")
                ?: uri.getQueryParameter("host")
                ?: uri.host
                ?: return null
            val port = uri.getQueryParameter("port")?.toIntOrNull() ?: Proto.PORT
            val session = uri.getQueryParameter("session")
                ?: uri.getQueryParameter("token")
                ?: ""
            val version = uri.getQueryParameter("v")?.toIntOrNull() ?: Proto.VERSION
            return JoinTarget(host, port, session, version)
        }

        val cleaned = value
            .removePrefix("http://")
            .removePrefix("https://")
            .substringBefore('/')
        val host = cleaned.substringBefore(':')
        if (host.count { it == '.' } != 3) return null
        val port = cleaned.substringAfter(':', "").substringBefore('#').toIntOrNull() ?: Proto.PORT
        val session = cleaned.substringAfter('#', "")
        return JoinTarget(host, port, session, Proto.VERSION)
    }

    /** Decodes a camera frame (NV21 luminance plane) without leaving the app. */
    fun decodeFrame(data: ByteArray, width: Int, height: Int): String? {
        return try {
            val source = PlanarYUVLuminanceSource(data, width, height, 0, 0, width, height, false)
            val bitmap = BinaryBitmap(HybridBinarizer(source))
            val hints = mapOf<DecodeHintType, Any>(
                DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
                DecodeHintType.TRY_HARDER to true
            )
            MultiFormatReader().decode(bitmap, hints).text
        } catch (error: Throwable) {
            null
        }
    }
}
