package app.syncbeat.live

import android.content.Context
import android.util.Log
import java.io.BufferedOutputStream
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Serves exactly one thing: this installed APK, so a phone without the app can
 * fetch it from the host over the hotspot. Nothing else is exposed.
 */
class ShareServer(private val context: Context, private val port: Int = Proto.SHARE_PORT) {

    private var serverSocket: ServerSocket? = null

    /** Set by the QR screen so the web page can show the same code. */
    @Volatile
    var joinLink: String = ""

    @Volatile
    private var running = false

    val address: String
        get() = Live.localAddress()

    val downloadUrl: String
        get() = if (address.isEmpty()) "" else "http://$address:$port/app.apk"

    val version: String
        get() = Live.versionName(context)

    fun start(): Boolean {
        if (running) return true
        try {
            val socket = ServerSocket()
            socket.reuseAddress = true
            socket.bind(InetSocketAddress(port), 20)
            serverSocket = socket
        } catch (error: Throwable) {
            Log.w("SyncBeat", "share server cannot bind $port", error)
            return false
        }
        running = true
        Thread({ loop() }, "syncbeat-share").start()
        return true
    }

    fun stop() {
        running = false
        try {
            serverSocket?.close()
        } catch (ignored: Throwable) {
        }
        serverSocket = null
    }

    private fun loop() {
        val socket = serverSocket ?: return
        while (running) {
            val client = try {
                socket.accept()
            } catch (error: Throwable) {
                if (running) Log.w("SyncBeat", "share accept failed", error)
                break
            }
            Thread({ serve(client) }, "syncbeat-share-http").start()
        }
    }

    private fun serve(client: Socket) {
        try {
            client.soTimeout = 8000
            val input = client.getInputStream()
            val requestLine = readLine(input) ?: return
            val parts = requestLine.split(' ')
            val path = parts.getOrNull(1)?.substringBefore('?')?.ifEmpty { "/" } ?: "/"
            val output = BufferedOutputStream(client.getOutputStream())

            when {
                path == "/" || path == "/index.html" -> sendPage(output)
                path == "/app.apk" || path == "/syncbeat.apk" -> sendApk(output)
                path == "/qr.png" -> sendQr(output)
                path == "/version" -> sendText(output, version, "text/plain; charset=utf-8")
                else -> sendText(output, "Not found", "text/plain; charset=utf-8", 404)
            }
            output.flush()
        } catch (error: Throwable) {
            Log.w("SyncBeat", "share request failed", error)
        } finally {
            try {
                client.close()
            } catch (ignored: Throwable) {
            }
        }
    }

    private fun sendApk(output: OutputStream) {
        val apk = File(context.applicationInfo.sourceDir)
        if (!apk.exists()) {
            sendText(output, "APK missing", "text/plain; charset=utf-8", 500)
            return
        }
        val length = apk.length()
        val header = buildString {
            append("HTTP/1.1 200 OK\r\n")
            append("Content-Type: application/vnd.android.package-archive\r\n")
            append("Content-Disposition: attachment; filename=\"syncbeat.apk\"\r\n")
            append("Content-Length: $length\r\n")
            append("Cache-Control: no-store\r\n")
            append("Connection: close\r\n\r\n")
        }
        output.write(header.toByteArray())
        apk.inputStream().use { file ->
            file.copyTo(output, 64 * 1024)
        }
    }

    private fun sendQr(output: OutputStream) {
        val content = joinLink.ifEmpty { downloadUrl }
        val bitmap = if (content.isEmpty()) null else Qr.bitmap(content, 640)
        if (bitmap == null) {
            sendText(output, "No QR code", "text/plain; charset=utf-8", 500)
            return
        }
        val buffer = java.io.ByteArrayOutputStream()
        bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, buffer)
        val bytes = buffer.toByteArray()
        val header = buildString {
            append("HTTP/1.1 200 OK\r\n")
            append("Content-Type: image/png\r\n")
            append("Content-Length: " + bytes.size + "\r\n")
            append("Cache-Control: no-store\r\n")
            append("Connection: close\r\n\r\n")
        }
        output.write(header.toByteArray())
        output.write(bytes)
    }

    private fun sendPage(output: OutputStream) {
        val html = """
            <!doctype html>
            <html><head><meta charset="utf-8">
            <meta name="viewport" content="width=device-width,initial-scale=1">
            <title>SyncBeat ${escape(version)}</title>
            <style>
              body{font-family:system-ui,sans-serif;background:#07090d;color:#e9edf5;margin:0;
                display:flex;min-height:100vh;align-items:center;justify-content:center}
              .card{max-width:22rem;padding:2rem;text-align:center}
              h1{font-size:1.6rem;margin:0 0 .4rem}
              p{color:#93a0b8;line-height:1.5}
              a.btn{display:block;margin:1.6rem 0 1rem;padding:1rem;border-radius:.9rem;
                background:#37d39b;color:#04120c;font-weight:700;text-decoration:none}
              code{background:#121722;padding:.2rem .45rem;border-radius:.35rem;color:#8fe3c2}
              small{color:#5f6a80}
            </style></head>
            <body><div class="card">
              <h1>SyncBeat</h1>
              <p>Version ${escape(version)} &middot; same Wi-Fi as this phone.<br>
                 Download, install, then open it and tap <b>Join</b>.</p>
              <img src="/qr.png" alt="Join QR" width="220" height="220"
                   style="background:#fff;padding:8px;border-radius:12px">
              <p>Already installed? Scan this with the app: <b>Join → Scan the host's QR</b>.</p>
              <a class="btn" href="/app.apk">Download SyncBeat.apk</a>
              <p><code>${escape(downloadUrl)}</code></p>
              <small>If Android asks, allow "Install unknown apps" for this browser.</small>
            </div></body></html>
        """.trimIndent()
        sendText(output, html, "text/html; charset=utf-8")
    }

    private fun sendText(output: OutputStream, body: String, type: String, status: Int = 200) {
        val reason = if (status == 200) "OK" else "Error"
        val bytes = body.toByteArray()
        val header = buildString {
            append("HTTP/1.1 $status $reason\r\n")
            append("Content-Type: $type\r\n")
            append("Content-Length: ${bytes.size}\r\n")
            append("Cache-Control: no-store\r\n")
            append("Connection: close\r\n\r\n")
        }
        output.write(header.toByteArray())
        output.write(bytes)
    }

    private fun readLine(input: InputStream): String? {
        val builder = StringBuilder()
        while (true) {
            val value = input.read()
            if (value < 0) return if (builder.isEmpty()) null else builder.toString()
            if (value == '\n'.code) return builder.toString().trim()
            if (value != '\r'.code) builder.append(value.toChar())
            if (builder.length > 2048) return null
        }
    }

    private fun escape(value: String): String = value
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;")

    fun stamp(): String = SimpleDateFormat("HH:mm:ss", Locale.US).format(Date())
}
