package app.syncbeat.live

import android.content.Context
import android.graphics.Color
import android.graphics.ImageFormat
import android.hardware.Camera
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.util.Log
import android.view.Gravity
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.widget.FrameLayout
import android.widget.TextView
import java.util.concurrent.atomic.AtomicBoolean

/**
 * In-app QR scanner: a small SurfaceView preview feeding NV21 frames to ZXing.
 * Uses the platform camera so the app has no CameraX/ML Kit download; decoding
 * happens on a worker thread and only while this view is attached.
 */
class ScanView(context: Context) : FrameLayout(context), SurfaceHolder.Callback, Camera.PreviewCallback {

    var onCode: ((String) -> Unit)? = null

    private val surface = SurfaceView(context)
    private val hint = TextView(context).apply {
        text = "Point the camera at the host's QR code"
        setTextColor(Color.WHITE)
        textSize = 13f
        gravity = Gravity.CENTER
        setPadding(24, 20, 24, 20)
        setBackgroundColor(Color.argb(150, 0, 0, 0))
    }
    private val worker = HandlerThread("syncbeat-scan").also { it.start() }
    private val workerHandler = Handler(worker.looper)
    private var camera: Camera? = null
    private var previewWidth = 0
    private var previewHeight = 0
    private var lastFrameAt = 0L
    private var lastCode = ""
    private val busy = AtomicBoolean(false)

    init {
        addView(surface, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        addView(hint, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
        surface.holder.addCallback(this)
    }

    override fun surfaceCreated(holder: SurfaceHolder) {
        open(holder)
    }

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {}

    override fun surfaceDestroyed(holder: SurfaceHolder) {
        release()
    }

    override fun onPreviewFrame(data: ByteArray?, camera: Camera?) {
        val bytes = data ?: return
        val now = SystemClock.elapsedRealtime()
        if (now - lastFrameAt < 150) return
        lastFrameAt = now
        if (!busy.compareAndSet(false, true)) return
        val width = previewWidth
        val height = previewHeight
        workerHandler.post {
            val code = Qr.decodeFrame(bytes, width, height)
            busy.set(false)
            if (code != null && code != lastCode) {
                lastCode = code
                post { onCode?.invoke(code) }
            }
        }
    }

    private fun open(holder: SurfaceHolder) {
        try {
            val camera = Camera.open()
            this.camera = camera
            val info = camera.parameters
            val size = pickSize(info.supportedPreviewSizes)
            if (size != null) info.setPreviewSize(size.width, size.height)
            info.previewFormat = ImageFormat.NV21
            info.focusMode = if (info.supportedFocusModes.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE)) {
                Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE
            } else {
                Camera.Parameters.FOCUS_MODE_AUTO
            }
            camera.parameters = info
            val applied = camera.parameters.previewSize
            previewWidth = applied?.width ?: 640
            previewHeight = applied?.height ?: 480
            camera.setPreviewDisplay(holder)
            camera.setPreviewCallback(this)
            camera.startPreview()
        } catch (error: Throwable) {
            Log.w("SyncBeat", "camera unavailable", error)
            hint.text = "Camera not available — type the address instead"
        }
    }

    private fun pickSize(sizes: List<Camera.Size>?): Camera.Size? {
        if (sizes.isNullOrEmpty()) return null
        val usable = sizes.filter { it.width * it.height <= 1280 * 720 }
        return (usable.ifEmpty { sizes }).minByOrNull { kotlin.math.abs(it.width - 960) }
    }

    fun release() {
        val camera = camera ?: return
        this.camera = null
        try {
            camera.setPreviewCallback(null)
            camera.stopPreview()
            camera.release()
        } catch (error: Throwable) {
            Log.w("SyncBeat", "camera release failed", error)
        }
    }

    fun shutdown() {
        release()
        worker.quit()
    }
}
