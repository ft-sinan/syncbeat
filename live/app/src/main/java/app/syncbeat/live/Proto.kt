package app.syncbeat.live

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.EOFException
import java.io.InputStream
import java.io.OutputStream

/**
 * Wire protocol between the host phone and its speakers.
 *
 * Every frame is `[type:u8][length:i32][payload]`. Audio frames carry a host
 * clock stamp ("play this at"), which is what makes several phones sound like
 * one system: clients convert the stamp into their own clock and hand the
 * samples to AudioTrack at the right moment.
 */
object Proto {
    const val VERSION = 1
    const val PORT = 45454
    const val SHARE_PORT = 8080

    /** 20 ms of PCM per frame, as the brief asks. */
    const val CHUNK_MS = 20

    /** How far ahead of the first frame the host schedules playback. */
    const val START_LEAD_MS = 400L

    const val C_HELLO = 1
    const val C_PING = 2
    const val C_CMD = 3

    const val S_WELCOME = 10
    const val S_PONG = 11
    const val S_FORMAT = 12
    const val S_TRACK = 13
    const val S_AUDIO = 14
    const val S_STATE = 15
    const val S_RESET = 16
    const val S_REJECT = 17

    const val CMD_PLAY = 1
    const val CMD_PAUSE = 2
    const val CMD_NEXT = 3
    const val CMD_PREV = 4
    const val CMD_SEEK = 5

    fun socketFrame(type: Int, payload: ByteArray): ByteArray {
        val out = ByteArrayOutputStream(payload.size + 5)
        out.write(type)
        out.write((payload.size ushr 24) and 0xff)
        out.write((payload.size ushr 16) and 0xff)
        out.write((payload.size ushr 8) and 0xff)
        out.write(payload.size and 0xff)
        out.write(payload)
        return out.toByteArray()
    }

    fun readFrame(input: InputStream): Pair<Int, ByteArray>? {
        val type = input.read()
        if (type < 0) return null
        val length = readInt(input)
        if (length < 0 || length > 8 * 1024 * 1024) return null
        val payload = ByteArray(length)
        var read = 0
        while (read < length) {
            val chunk = input.read(payload, read, length - read)
            if (chunk < 0) throw EOFException()
            read += chunk
        }
        return Pair(type, payload)
    }

    private fun readInt(input: InputStream): Int {
        val a = input.read()
        val b = input.read()
        val c = input.read()
        val d = input.read()
        if (a < 0 || b < 0 || c < 0 || d < 0) return -1
        return (a shl 24) or (b shl 16) or (c shl 8) or d
    }
}

/** Tiny builder so message construction stays readable. */
class Payload {
    private val buffer = ByteArrayOutputStream()
    private val out = DataOutputStream(buffer)

    fun byte(value: Int): Payload {
        out.writeByte(value)
        return this
    }

    fun int(value: Int): Payload {
        out.writeInt(value)
        return this
    }

    fun long(value: Long): Payload {
        out.writeLong(value)
        return this
    }

    fun bool(value: Boolean): Payload {
        out.writeBoolean(value)
        return this
    }

    fun text(value: String): Payload {
        out.writeUTF(value)
        return this
    }

    fun raw(value: ByteArray): Payload {
        out.write(value)
        return this
    }

    fun build(): ByteArray {
        out.flush()
        return buffer.toByteArray()
    }
}

class PayloadReader(bytes: ByteArray) {
    private val input = DataInputStream(ByteArrayInputStream(bytes))

    fun byte(): Int = input.readUnsignedByte()
    fun int(): Int = input.readInt()
    fun long(): Long = input.readLong()
    fun bool(): Boolean = input.readBoolean()
    fun text(): String = input.readUTF()
    fun raw(count: Int): ByteArray {
        val data = ByteArray(count)
        input.readFully(data)
        return data
    }
}

fun writeFrame(out: OutputStream, type: Int, payload: ByteArray) {
    out.write(Proto.socketFrame(type, payload))
    out.flush()
}
