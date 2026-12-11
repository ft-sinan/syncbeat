package app.syncbeat.live

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.SystemClock
import android.util.Log
import java.util.concurrent.LinkedBlockingDeque
import java.util.concurrent.TimeUnit

/**
 * Timestamped PCM output.
 *
 * Frames arrive stamped with the host clock; this converts each stamp into a
 * local deadline, waits until the deadline is within the write window, and
 * writes to a low-latency AudioTrack. A frame that is already late is dropped
 * (better a click than a permanent echo), and a growing backlog is trimmed so
 * the buffer stays around [targetBufferMs].
 */
class AudioSink(private val clock: ClockSync?) {

    @Volatile var latencyOffsetMs: Int = 0
    @Volatile var targetBufferMs: Int = 260
    @Volatile var dropped: Long = 0L
        private set
    @Volatile var underruns: Long = 0L
        private set
    @Volatile var bufferDepth: Int = 0
        private set
    @Volatile var writing: Boolean = false
        private set

    private val queue = LinkedBlockingDeque<Frame>()
    private var track: AudioTrack? = null
    private var thread: Thread? = null
    private var running = false
    private var sampleRate = 44100
    private var channels = 2
    private var lastWriteNanos = 0L

    private class Frame(val playAtHost: Long, val data: ByteArray)

    fun configure(rate: Int, channelCount: Int) {
        synchronized(this) {
            if (rate == sampleRate && channelCount == channels && track != null) return
            releaseTrack()
            sampleRate = rate
            channels = channelCount
            createTrack()
        }
    }

    fun start() {
        synchronized(this) {
            if (running) return
            running = true
            if (track == null) createTrack()
            thread = Thread({ loop() }, "syncbeat-sink").also { it.start() }
        }
    }

    fun stop() {
        synchronized(this) {
            running = false
            thread?.interrupt()
            thread = null
            queue.clear()
            releaseTrack()
        }
    }

    fun flush() {
        queue.clear()
        try {
            track?.pause()
            track?.flush()
            track?.play()
        } catch (error: Throwable) {
            Log.w("SyncBeat", "flush failed", error)
        }
    }

    fun setVolume(value: Float) {
        try {
            track?.setVolume(value)
        } catch (error: Throwable) {
            Log.w("SyncBeat", "volume failed", error)
        }
    }

    fun enqueue(playAtHost: Long, data: ByteArray) {
        if (!running) return
        queue.addLast(Frame(playAtHost, data))
        // Only a runaway queue is trimmed: frames that are early are exactly what
        // the buffer is for, and a latency offset deliberately holds audio back.
        val ceiling = targetBufferMs * 3 + latencyOffsetMs
        while (queue.size * Proto.CHUNK_MS > ceiling) {
            queue.pollFirst()
            dropped += 1
        }
        bufferDepth = queue.size * Proto.CHUNK_MS
    }

    private fun createTrack() {
        releaseTrack()
        val channelMask =
            if (channels == 1) AudioFormat.CHANNEL_OUT_MONO else AudioFormat.CHANNEL_OUT_STEREO
        val minBuffer = AudioTrack.getMinBufferSize(
            sampleRate,
            channelMask,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(sampleRate / 2)
        val target = maxOf(minBuffer, sampleRate * channels * 2 * targetBufferMs / 1000)
        try {
            track = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(sampleRate)
                        .setChannelMask(channelMask)
                        .build()
                )
                .setBufferSizeInBytes(target)
                .setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
            track?.play()
            lastWriteNanos = SystemClock.elapsedRealtimeNanos()
        } catch (error: Throwable) {
            Log.w("SyncBeat", "could not build AudioTrack", error)
            track = null
        }
    }

    private fun releaseTrack() {
        try {
            track?.stop()
        } catch (ignored: Throwable) {
        }
        try {
            track?.release()
        } catch (ignored: Throwable) {
        }
        track = null
    }

    private fun loop() {
        val writeAheadNanos = 60L * 1_000_000L
        val lateNanos = 60L * 1_000_000L
        while (running) {
            var polled: Frame? = null
            try {
                polled = queue.pollFirst(40, TimeUnit.MILLISECONDS)
            } catch (interrupted: InterruptedException) {
                return
            }
            val frame = polled
            val output = track
            if (output == null) continue
            if (frame == null) {
                bufferDepth = 0
                val silentFor = SystemClock.elapsedRealtimeNanos() - lastWriteNanos
                if (writing && silentFor > 400L * 1_000_000L) {
                    writing = false
                    underruns += 1
                }
                continue
            }

            val synced = clock == null || clock.sampleCount >= 2
            if (!synced) continue

            bufferDepth = queue.size * Proto.CHUNK_MS
            val offset = clock?.offsetNanos ?: 0L
            val playAt = frame.playAtHost - offset + latencyOffsetMs * 1_000_000L

            if (playAt < SystemClock.elapsedRealtimeNanos() - lateNanos) {
                dropped += 1
                continue
            }

            while (running) {
                val wait = playAt - SystemClock.elapsedRealtimeNanos() - writeAheadNanos
                if (wait <= 0) break
                try {
                    Thread.sleep(minOf(wait / 1_000_000L, 20L).coerceAtLeast(1L))
                } catch (interrupted: InterruptedException) {
                    return
                }
            }

            try {
                output.write(frame.data, 0, frame.data.size)
                lastWriteNanos = SystemClock.elapsedRealtimeNanos()
                writing = true
            } catch (error: Throwable) {
                Log.w("SyncBeat", "write failed", error)
            }
        }
    }
}
