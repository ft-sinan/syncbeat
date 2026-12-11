package app.syncbeat.live

import android.content.ContentResolver
import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.util.Log
import java.io.File

/**
 * Decodes a local audio file to raw 16-bit PCM with MediaExtractor/MediaCodec
 * (mp3, m4a/aac, flac, ogg/opus, wav — anything the device can decode) and hands
 * out fixed-size chunks, which is exactly what the 20 ms framing needs.
 */
class PcmReader private constructor(
    private val file: File?,
    private val resolver: ContentResolver?,
    private val uri: Uri?,
    label: String
) {

    constructor(file: File) : this(file, null, null, file.nameWithoutExtension)

    constructor(context: Context, uri: Uri) : this(
        null,
        context.applicationContext.contentResolver,
        uri,
        uri.lastPathSegment?.substringAfterLast('/')?.substringBeforeLast('.') ?: "Track"
    )

    var sampleRate: Int = 44100
        private set
    var channels: Int = 2
        private set
    var durationMs: Long = 0L
        private set
    var title: String = label
        private set

    private var extractor: MediaExtractor? = null
    private var codec: MediaCodec? = null
    private var descriptor: ParcelFileDescriptor? = null
    private var pending = ByteArray(0)
    private var pendingOffset = 0
    private var inputDone = false
    private var outputDone = false

    fun open(): Boolean {
        val ex = MediaExtractor()
        try {
            val path = file
            val contentResolver = resolver
            val contentUri = uri
            if (path != null) {
                ex.setDataSource(path.absolutePath)
            } else if (contentResolver != null && contentUri != null) {
                val handle = contentResolver.openFileDescriptor(contentUri, "r") ?: run {
                    ex.release()
                    return false
                }
                descriptor = handle
                ex.setDataSource(handle.fileDescriptor)
            } else {
                ex.release()
                return false
            }
        } catch (error: Throwable) {
            Log.w("SyncBeat", "cannot open $title", error)
            ex.release()
            return false
        }

        var trackIndex = -1
        var format: MediaFormat? = null
        for (index in 0 until ex.trackCount) {
            val candidate = ex.getTrackFormat(index)
            val mime = candidate.getString(MediaFormat.KEY_MIME) ?: continue
            if (mime.startsWith("audio/")) {
                trackIndex = index
                format = candidate
                break
            }
        }
        if (trackIndex < 0 || format == null) {
            ex.release()
            return false
        }

        ex.selectTrack(trackIndex)
        val mime = format.getString(MediaFormat.KEY_MIME) ?: "audio/mpeg"
        try {
            format.setInteger(MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
        } catch (ignored: Throwable) {
            // older decoders ignore this and emit 16-bit anyway
        }

        val decoder = try {
            MediaCodec.createDecoderByType(mime)
        } catch (error: Throwable) {
            Log.w("SyncBeat", "no decoder for $mime", error)
            ex.release()
            return false
        }

        try {
            decoder.configure(format, null, null, 0)
            decoder.start()
        } catch (error: Throwable) {
            Log.w("SyncBeat", "decoder configure failed", error)
            decoder.release()
            ex.release()
            return false
        }

        extractor = ex
        codec = decoder
        sampleRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
        channels = maxOf(1, format.getInteger(MediaFormat.KEY_CHANNEL_COUNT))
        durationMs = if (format.containsKey(MediaFormat.KEY_DURATION)) {
            format.getLong(MediaFormat.KEY_DURATION) / 1000L
        } else {
            0L
        }
        return true
    }

    /** Fills exactly [size] bytes of PCM unless the track ends first. */
    fun readChunk(size: Int): ByteArray? {
        if (size <= 0) return null
        val out = ByteArray(size)
        var filled = 0
        while (filled < size) {
            if (pendingOffset >= pending.size) {
                if (!pump()) break
            }
            val take = minOf(size - filled, pending.size - pendingOffset)
            System.arraycopy(pending, pendingOffset, out, filled, take)
            pendingOffset += take
            filled += take
        }
        if (filled == 0) return null
        return if (filled == size) out else out.copyOf(filled)
    }

    /** Blocks until more PCM is decoded; false means end of track. */
    private fun pump(): Boolean {
        val decoder = codec ?: return false
        val ex = extractor ?: return false
        val info = MediaCodec.BufferInfo()

        while (true) {
            if (!inputDone) {
                val inputIndex = decoder.dequeueInputBuffer(10_000)
                if (inputIndex >= 0) {
                    val buffer = decoder.getInputBuffer(inputIndex)
                    if (buffer != null) {
                        val sampleSize = ex.readSampleData(buffer, 0)
                        if (sampleSize < 0) {
                            decoder.queueInputBuffer(
                                inputIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM
                            )
                            inputDone = true
                        } else {
                            decoder.queueInputBuffer(inputIndex, 0, sampleSize, ex.sampleTime, 0)
                            ex.advance()
                        }
                    }
                }
            }

            val outputIndex = decoder.dequeueOutputBuffer(info, 20_000)
            if (outputIndex >= 0) {
                val buffer = decoder.getOutputBuffer(outputIndex)
                if (buffer != null && info.size > 0) {
                    buffer.position(info.offset)
                    buffer.limit(info.offset + info.size)
                    val data = ByteArray(info.size)
                    buffer.get(data)
                    decoder.releaseOutputBuffer(outputIndex, false)
                    pending = data
                    pendingOffset = 0
                    return true
                }
                decoder.releaseOutputBuffer(outputIndex, false)
                if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) {
                    outputDone = true
                    return false
                }
            } else if (outputIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                val current = decoder.outputFormat
                if (current.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                    sampleRate = current.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                }
                if (current.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                    channels = maxOf(1, current.getInteger(MediaFormat.KEY_CHANNEL_COUNT))
                }
            } else if (outputIndex == MediaCodec.INFO_TRY_AGAIN_LATER) {
                if (outputDone && inputDone) return false
            }
        }
    }

    fun seekTo(ms: Long) {
        try {
            extractor?.seekTo(ms * 1000L, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
            codec?.flush()
        } catch (error: Throwable) {
            Log.w("SyncBeat", "seek failed", error)
        }
        pending = ByteArray(0)
        pendingOffset = 0
        inputDone = false
        outputDone = false
    }

    fun close() {
        try {
            codec?.stop()
        } catch (ignored: Throwable) {
        }
        try {
            codec?.release()
        } catch (ignored: Throwable) {
        }
        try {
            extractor?.release()
        } catch (ignored: Throwable) {
        }
        try {
            descriptor?.close()
        } catch (ignored: Throwable) {
        }
        codec = null
        extractor = null
        descriptor = null
        pending = ByteArray(0)
        pendingOffset = 0
    }
}
