package app.syncbeat.live

import android.os.SystemClock
import android.util.Log
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.DataOutputStream
import java.net.InetSocketAddress
import java.net.Socket

/**
 * A speaker: connects to the host, syncs its clock with the ping exchange, and
 * plays each timestamped chunk through [AudioSink].
 */
class ClientEngine(
    private val address: String,
    private val port: Int,
    private val token: String,
    private val clientName: String
) {

    val clock = ClockSync()
    private var socket: Socket? = null
    private var input: BufferedInputStream? = null
    private var output: DataOutputStream? = null
    private var sink: AudioSink? = null

    @Volatile private var running = false
    @Volatile var connected = false
        private set
    @Volatile var playing = false
        private set
    @Volatile var title = ""
        private set
    @Volatile var positionMs = 0L
        private set
    @Volatile var durationMs = 0L
        private set
    @Volatile var sampleRate = 0
        private set
    @Volatile var channels = 0
        private set
    @Volatile var lastError = ""
        private set
    @Volatile var serverName = ""
        private set

    fun start(): Boolean {
        try {
            val socket = Socket()
            socket.tcpNoDelay = true
            socket.connect(InetSocketAddress(address, port), 4000)
            this.socket = socket
            input = BufferedInputStream(socket.getInputStream())
            output = DataOutputStream(BufferedOutputStream(socket.getOutputStream()))
        } catch (error: Throwable) {
            lastError = "Cannot reach $address:$port"
            publish()
            return false
        }

        val out = output
        val stream = input
        if (out == null || stream == null) return false

        try {
            writeFrame(
                out,
                Proto.C_HELLO,
                Payload().text(token).text(clientName).int(Proto.VERSION).build()
            )
        } catch (error: Throwable) {
            lastError = "Handshake failed"
            publish()
            return false
        }

        var welcome: Pair<Int, ByteArray>? = null
        try {
            welcome = Proto.readFrame(stream)
        } catch (error: Throwable) {
            welcome = null
        }
        val message = welcome
        if (message == null) {
            lastError = "Host closed the connection"
            publish()
            return false
        }
        if (message.first == Proto.S_REJECT) {
            lastError = PayloadReader(message.second).text().ifBlank { "Rejected" }
            publish()
            return false
        }
        if (message.first != Proto.S_WELCOME) {
            lastError = "Unexpected reply from the host"
            publish()
            return false
        }

        val reader = PayloadReader(message.second)
        serverName = reader.text()
        val rate = reader.int()
        val channelCount = reader.int()
        reader.int()
        val hostNow = reader.long()

        clock.offer(SystemClock.elapsedRealtimeNanos(), hostNow)
        if (rate > 0) {
            sampleRate = rate
            channels = channelCount
            val audio = AudioSink(clock)
            audio.configure(rate, channelCount)
            audio.start()
            sink = audio
        }

        running = true
        connected = true
        Thread({ readLoop() }, "syncbeat-read").start()
        Thread({ pingLoop() }, "syncbeat-ping").start()
        publish()
        return true
    }

    fun disconnect() {
        if (!running && !connected && sink == null) return
        running = false
        connected = false
        sink?.stop()
        sink = null
        try {
            socket?.close()
        } catch (ignored: Throwable) {
        }
        socket = null
        clock.reset()
        publish()
    }

    fun sendCommand(command: Int, value: Long = 0L) {
        val out = output ?: return
        try {
            writeFrame(out, Proto.C_CMD, Payload().byte(command).long(value).build())
        } catch (error: Throwable) {
            Log.w("SyncBeat", "command failed", error)
        }
    }

    fun setLatencyOffset(ms: Int) {
        sink?.latencyOffsetMs = ms
        publish()
    }

    fun setVolume(value: Float) {
        sink?.setVolume(value)
    }

    fun latencyOffset(): Int = sink?.latencyOffsetMs ?: 0

    private fun readLoop() {
        val stream = input ?: return
        while (running) {
            var frame: Pair<Int, ByteArray>? = null
            try {
                frame = Proto.readFrame(stream)
            } catch (error: Throwable) {
                frame = null
            }
            val message = frame
            if (message == null) break

            val reader = PayloadReader(message.second)
            when (message.first) {
                Proto.S_PONG -> clock.offer(reader.long(), reader.long())
                Proto.S_FORMAT -> {
                    sampleRate = reader.int()
                    channels = reader.int()
                    reader.int()
                    if (sink == null && sampleRate > 0) {
                        val audio = AudioSink(clock)
                        audio.configure(sampleRate, channels)
                        audio.start()
                        sink = audio
                    } else {
                        sink?.configure(sampleRate, channels)
                    }
                    publish()
                }
                Proto.S_TRACK -> {
                    title = reader.text()
                    reader.text()
                    durationMs = reader.long()
                    publish()
                }
                Proto.S_AUDIO -> {
                    val playAt = reader.long()
                    reader.int()
                    val length = reader.int()
                    val data = reader.raw(length)
                    sink?.enqueue(playAt, data)
                }
                Proto.S_STATE -> {
                    playing = reader.bool()
                    positionMs = reader.long()
                    reader.int()
                    durationMs = reader.long()
                    val rate = reader.int()
                    reader.int()
                    if (rate > 0 && rate != sampleRate) {
                        sampleRate = rate
                        sink?.configure(rate, channels)
                    }
                    publish()
                }
                Proto.S_RESET -> sink?.flush()
                Proto.S_REJECT -> {
                    lastError = reader.text()
                    running = false
                }
            }
        }
        if (running) {
            lastError = "Lost the connection to the host"
        }
        disconnect()
    }

    private fun pingLoop() {
        // Three quick pings on join so audio can start within half a second,
        // then a steady 2.5 s cadence to track drift.
        var sent = 0
        while (running) {
            val out = output ?: return
            try {
                writeFrame(
                    out,
                    Proto.C_PING,
                    Payload().long(SystemClock.elapsedRealtimeNanos()).build()
                )
            } catch (error: Throwable) {
                return
            }
            sent += 1
            try {
                Thread.sleep(if (sent < 3) 250L else 2500L)
            } catch (interrupted: InterruptedException) {
                return
            }
        }
    }

    private fun publish() {
        Live.snapshot = Live.snapshot.copy(
            mode = "client",
            playing = playing,
            title = title,
            status = if (connected) (serverName.ifBlank { "Connected" }) else "Disconnected",
            offsetMs = clock.offsetNanos / 1_000_000.0,
            rttMs = clock.rttNanos / 1_000_000.0,
            dropped = sink?.dropped ?: 0L,
            bufferMs = sink?.bufferDepth ?: 0,
            latencyOffsetMs = latencyOffset(),
            positionMs = positionMs,
            durationMs = durationMs,
            sampleRate = sampleRate,
            channels = channels,
            error = lastError
        )
    }
}
