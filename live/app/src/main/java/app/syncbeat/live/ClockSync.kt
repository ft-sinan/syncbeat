package app.syncbeat.live

import android.os.SystemClock
import java.util.ArrayDeque

/**
 * NTP-style clock sync against the host: the client stamps t0, the host stamps
 * its receive/send time (one stamp, it answers immediately), the client stamps
 * t3. offset = hostStamp - (t0 + rtt/2). The best (lowest RTT) sample of the
 * last nine wins, which filters Wi-Fi jitter better than averaging.
 */
class ClockSync {
    private val samples = ArrayDeque<LongArray>()

    @Volatile var offsetNanos: Long = 0L
        private set

    @Volatile var rttNanos: Long = 0L
        private set

    @Volatile var sampleCount: Int = 0
        private set

    fun nowHost(): Long = SystemClock.elapsedRealtimeNanos() + offsetNanos

    fun nowLocal(): Long = SystemClock.elapsedRealtimeNanos()

    fun offer(t0: Long, hostStamp: Long) {
        val t3 = SystemClock.elapsedRealtimeNanos()
        val rtt = t3 - t0
        if (rtt <= 0 || rtt > 3_000_000_000L) return
        val offset = hostStamp - (t0 + rtt / 2)
        synchronized(samples) {
            samples.addLast(longArrayOf(rtt, offset))
            while (samples.size > 9) samples.removeFirst()
            var best = samples.first
            for (sample in samples) if (sample[0] < best[0]) best = sample
            offsetNanos = best[1]
            rttNanos = best[0]
            sampleCount = samples.size
        }
    }

    fun reset() {
        synchronized(samples) {
            samples.clear()
            offsetNanos = 0L
            rttNanos = 0L
            sampleCount = 0
        }
    }
}
