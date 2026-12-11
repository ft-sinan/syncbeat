package app.syncbeat.live

import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.util.Log
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.DataOutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit

/**
 * The host: decodes the local playlist, cuts it into 20 ms PCM chunks, stamps
 * every chunk with a "play at" time from this phone's monotonic clock, plays it
 * locally and pushes it to every speaker over TCP.
 */
class HostEngine(
    private val context: Context,
    private val playlist: List<Track>,
    val sessionToken: String = Live.randomToken()
) {
    val sessionName: String = "SyncBeat " + (Build.MODEL ?: "phone")
    val port: Int = Proto.PORT

    private val clients = CopyOnWriteArrayList<ClientConn>()
    private val audioLock = Any()
    private var serverSocket: ServerSocket? = null
    private var reader: PcmReader? = null
    private var sink: AudioSink? = null
    @Volatile private var running = false
    @Volatile private var playing = false
    private var trackIndex = 0
    private var nextPlayAt = 0L
    private var sequence = 0
    private var chunkBytes = 0
    private var positionMs = 0L
    private var durationMs = 0L
    private var sampleRate = 0
    private var channels = 0
    private var title = ""
    private var lastError = ""

    fun start(): Boolean {
        if (running) return true
        try {
            val socket = ServerSocket()
            socket.reuseAddress = true
            socket.bind(InetSocketAddress(Proto.PORT), 20)
            serverSocket = socket
        } catch (error: Throwable) {
            lastError = "Port ${Proto.PORT} is busy"
            publish()
            return false
        }

        sink = AudioSink(null).also { it.start() }
        running = true
        Thread({ acceptLoop() }, "syncbeat-accept").start()
        Thread({ stateLoop() }, "syncbeat-state").start()
        Thread({ decodeLoop() }, "syncbeat-decode").start()
        publish()
        return true
    }

    fun stop() {
        running = false
        playing = false
        try {
            serverSocket?.close()
        } catch (ignored: Throwable) {
        }
        serverSocket = null
        for (client in clients) client.close()
        clients.clear()
        reader?.close()
        reader = null
        sink?.stop()
        sink = null
        publish()
    }

    /* ------------------------------------------------------------- controls */

    fun play() {
        if (playlist.isEmpty()) return
        playing = true
        synchronized(audioLock) { nextPlayAt = 0L }
        sink?.flush()
        broadcastReset()
        publish()
    }

    fun pause() {
        playing = false
        sink?.flush()
        broadcastReset()
        publish()
        broadcastState()
    }

    fun toggle() {
        if (playing) pause() else play()
    }

    fun next() {
        if (playlist.isEmpty()) return
        trackIndex = (trackIndex + 1) % playlist.size
        reader?.close()
        reader = null
        sink?.flush()
        broadcastReset()
        publish()
    }

    fun previous() {
        if (playlist.isEmpty()) return
        trackIndex = if (trackIndex > 0) trackIndex - 1 else playlist.size - 1
        reader?.close()
        reader = null
        sink?.flush()
        broadcastReset()
        publish()
    }

    fun jumpTo(index: Int) {
        if (index < 0 || index >= playlist.size) return
        trackIndex = index
        reader?.close()
        reader = null
        sink?.flush()
        broadcastReset()
        publish()
    }

    fun seekTo(ms: Long) {
        val decoder = reader ?: return
        decoder.seekTo(ms)
        positionMs = ms
        synchronized(audioLock) { nextPlayAt = 0L }
        sink?.flush()
        broadcastReset()
        broadcastState()
    }

    fun setLocalVolume(value: Float) {
        sink?.setVolume(value)
    }

    fun setLatencyOffset(ms: Int) {
        sink?.latencyOffsetMs = ms
    }

    fun snapshotClients(): Int = clients.size

    /* ---------------------------------------------------------------- loops */

    private fun acceptLoop() {
        val socket = serverSocket ?: return
        while (running) {
            val client = try {
                socket.accept()
            } catch (error: Throwable) {
                if (running) Log.w("SyncBeat", "accept failed", error)
                break
            }
            Thread({ handleClient(client) }, "syncbeat-hello").start()
        }
    }

    private fun handleClient(client: Socket) {
        try {
            client.tcpNoDelay = true
            val input = BufferedInputStream(client.getInputStream())

            var hello: Pair<Int, ByteArray>? = null
            try {
                hello = Proto.readFrame(input)
            } catch (error: Throwable) {
                hello = null
            }
            val message = hello
            if (message == null || message.first != Proto.C_HELLO) {
                client.close()
                return
            }

            val reader = PayloadReader(message.second)
            val token = reader.text()
            val name = reader.text()
            val version = reader.int()

            if (version != Proto.VERSION) {
                val out = DataOutputStream(BufferedOutputStream(client.getOutputStream()))
                writeFrame(out, Proto.S_REJECT, Payload().text("Update SyncBeat on this phone").build())
                client.close()
                return
            }

            if (token != sessionToken) {
                val out = DataOutputStream(BufferedOutputStream(client.getOutputStream()))
                writeFrame(out, Proto.S_REJECT, Payload().text("wrong session").build())
                client.close()
                return
            }

            val connection = ClientConn(client, input, name.ifBlank { "Phone" })
            clients.add(connection)
            connection.send(
                Proto.S_WELCOME,
                Payload()
                    .text(sessionName)
                    .int(sampleRate)
                    .int(channels)
                    .int(Proto.CHUNK_MS)
                    .long(SystemClock.elapsedRealtimeNanos())
                    .build()
            )
            if (sampleRate > 0) {
                connection.send(
                    Proto.S_FORMAT,
                    Payload().int(sampleRate).int(channels).int(Proto.CHUNK_MS).build()
                )
                connection.send(
                    Proto.S_TRACK,
                    Payload().text(title).text("").long(durationMs).build()
                )
            }
            connection.send(Proto.S_STATE, statePayload())
            publish()
            connection.readLoop()
        } catch (error: Throwable) {
            Log.w("SyncBeat", "handshake failed", error)
            try {
                client.close()
            } catch (ignored: Throwable) {
            }
        }
    }

    private fun decodeLoop() {
        while (running) {
            if (!playing || playlist.isEmpty()) {
                try {
                    Thread.sleep(40)
                } catch (interrupted: InterruptedException) {
                    return
                }
                continue
            }

            var decoder = reader
            if (decoder == null) {
                if (!openTrack()) {
                    playing = false
                    publish()
                    continue
                }
                decoder = reader
            }
            val current = decoder ?: continue

            val chunk = try {
                current.readChunk(chunkBytes)
            } catch (error: Throwable) {
                Log.w("SyncBeat", "decode failed", error)
                null
            }

            if (chunk == null) {
                if (trackIndex + 1 < playlist.size) {
                    trackIndex += 1
                    current.close()
                    reader = null
                    continue
                }
                playing = false
                publish()
                broadcastState()
                continue
            }
            schedule(chunk)
        }
    }

    private fun openTrack(): Boolean {
        reader?.close()
        reader = null
        val entry = playlist.getOrNull(trackIndex) ?: return false
        val decoder = Tracks.reader(context, entry)
        if (!decoder.open()) {
            lastError = "Cannot play ${entry.title}"
            return false
        }
        reader = decoder
        sampleRate = decoder.sampleRate
        channels = decoder.channels
        durationMs = decoder.durationMs
        title = entry.title
        positionMs = 0L
        chunkBytes = maxOf(1024, sampleRate * channels * 2 * Proto.CHUNK_MS / 1000)
        sink?.configure(sampleRate, channels)
        synchronized(audioLock) { nextPlayAt = 0L }
        broadcastFormat()
        broadcastTrack()
        return true
    }

    private fun schedule(chunk: ByteArray) {
        val rate = reader?.sampleRate ?: 44100
        val channelCount = reader?.channels ?: 2
        val chunkNanos = chunk.size.toLong() * 1_000_000_000L / (rate.toLong() * channelCount * 2L)

        val playAt: Long
        synchronized(audioLock) {
            val now = SystemClock.elapsedRealtimeNanos()
            if (nextPlayAt == 0L || nextPlayAt < now - 150_000_000L) {
                nextPlayAt = now + Proto.START_LEAD_MS * 1_000_000L
            }
            playAt = nextPlayAt
            nextPlayAt += chunkNanos
        }

        // Send each chunk exactly one lead-time before it has to be heard. Pacing
        // here (instead of blasting decoded audio) keeps every speaker's buffer at
        // roughly START_LEAD_MS instead of overflowing it.
        if (!waitUntil(playAt - Proto.START_LEAD_MS * 1_000_000L)) return

        sequence += 1
        val frame = Proto.socketFrame(
            Proto.S_AUDIO,
            Payload().long(playAt).int(sequence).int(chunk.size).raw(chunk).build()
        )
        for (client in clients) client.sendAudio(frame)
        sink?.enqueue(playAt, chunk)
        positionMs += Proto.CHUNK_MS
    }

    /** Sleeps until [deadline]; false means the session stopped in the meantime. */
    private fun waitUntil(deadline: Long): Boolean {
        while (true) {
            if (!running || !playing) return false
            val wait = deadline - SystemClock.elapsedRealtimeNanos()
            if (wait <= 0L) return true
            try {
                Thread.sleep(minOf(wait / 1_000_000L, 20L).coerceAtLeast(1L))
            } catch (interrupted: InterruptedException) {
                return false
            }
        }
    }

    private fun stateLoop() {
        while (running) {
            broadcastState()
            publish()
            try {
                Thread.sleep(500)
            } catch (interrupted: InterruptedException) {
                return
            }
        }
    }

    /* ------------------------------------------------------------ broadcast */

    private fun statePayload(): ByteArray =
        Payload()
            .bool(playing)
            .long(positionMs)
            .int(clients.size)
            .long(durationMs)
            .int(sampleRate)
            .int(channels)
            .build()

    private fun broadcastState() {
        val payload = statePayload()
        for (client in clients) client.send(Proto.S_STATE, payload)
    }

    private fun broadcastFormat() {
        val payload = Payload().int(sampleRate).int(channels).int(Proto.CHUNK_MS).build()
        for (client in clients) client.send(Proto.S_FORMAT, payload)
    }

    private fun broadcastTrack() {
        val payload = Payload().text(title).text("").long(durationMs).build()
        for (client in clients) client.send(Proto.S_TRACK, payload)
    }

    private fun broadcastReset() {
        val payload = Payload().build()
        for (client in clients) client.send(Proto.S_RESET, payload)
    }

    private fun applyRemoteCommand(command: Int, value: Long) {
        when (command) {
            Proto.CMD_PLAY -> play()
            Proto.CMD_PAUSE -> pause()
            Proto.CMD_NEXT -> next()
            Proto.CMD_PREV -> previous()
            Proto.CMD_SEEK -> seekTo(value)
        }
    }

    private fun publish() {
        val address = Live.localAddress()
        Live.snapshot = Live.snapshot.copy(
            mode = "host",
            playing = playing,
            title = title,
            status = if (playing) "Playing to ${clients.size + 1} phones" else "Ready",
            clients = clients.size,
            positionMs = positionMs,
            durationMs = durationMs,
            sampleRate = sampleRate,
            channels = channels,
            latencyOffsetMs = sink?.latencyOffsetMs ?: 0,
            joinUrl = if (address.isNotEmpty()) {
                "syncbeat://join?ip=$address&port=$port&session=$sessionToken&v=${Proto.VERSION}"
            } else {
                ""
            },
            error = lastError
        )
    }

    /* --------------------------------------------------------------- client */

    private inner class ClientConn(
        private val socket: Socket,
        private val input: BufferedInputStream,
        val name: String
    ) {
        private val output = DataOutputStream(BufferedOutputStream(socket.getOutputStream()))
        private val queue = ArrayBlockingQueue<ByteArray>(80)

        @Volatile
        private var alive = true

        init {
            Thread({ sendLoop() }, "syncbeat-send").start()
            Live.snapshot = Live.snapshot.copy(clients = clients.size)
        }

        fun send(type: Int, payload: ByteArray) {
            if (!alive) return
            queue.offer(Proto.socketFrame(type, payload))
        }

        fun sendAudio(frame: ByteArray) {
            if (!alive) return
            if (!queue.offer(frame)) close()
        }

        fun readLoop() {
            val stream = input
            while (alive) {
                var frame: Pair<Int, ByteArray>? = null
                try {
                    frame = Proto.readFrame(stream)
                } catch (error: Throwable) {
                    frame = null
                }
                val message = frame
                if (message == null) break
                when (message.first) {
                    Proto.C_PING -> {
                        val ping = PayloadReader(message.second)
                        val t0 = ping.long()
                        send(
                            Proto.S_PONG,
                            Payload().long(t0).long(SystemClock.elapsedRealtimeNanos()).build()
                        )
                    }
                    Proto.C_CMD -> {
                        val command = PayloadReader(message.second)
                        applyRemoteCommand(command.byte(), command.long())
                    }
                }
            }
            close()
        }

        private fun sendLoop() {
            while (alive) {
                var frame: ByteArray? = null
                try {
                    frame = queue.poll(1, TimeUnit.SECONDS)
                } catch (interrupted: InterruptedException) {
                    return
                }
                val data = frame ?: continue
                try {
                    output.write(data)
                } catch (error: Throwable) {
                    close()
                    return
                }
            }
        }

        fun close() {
            if (!alive) return
            alive = false
            try {
                socket.close()
            } catch (ignored: Throwable) {
            }
            clients.remove(this)
            publish()
        }
    }
}
