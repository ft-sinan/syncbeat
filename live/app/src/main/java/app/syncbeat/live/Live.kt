package app.syncbeat.live

import android.content.Context
import android.content.pm.PackageManager
import java.net.Inet4Address
import java.net.NetworkInterface
import java.security.SecureRandom

/** Everything the UI draws, updated by whichever engine is running. */
data class Snapshot(
    val mode: String = "idle",
    val playing: Boolean = false,
    val title: String = "",
    val status: String = "",
    val clients: Int = 0,
    val offsetMs: Double = 0.0,
    val rttMs: Double = 0.0,
    val dropped: Long = 0L,
    val bufferMs: Int = 0,
    val latencyOffsetMs: Int = 0,
    val positionMs: Long = 0L,
    val durationMs: Long = 0L,
    val sampleRate: Int = 0,
    val channels: Int = 0,
    val joinUrl: String = "",
    val shareUrl: String = "",
    val version: String = "",
    val error: String = ""
)

object Live {

    @Volatile
    var snapshot: Snapshot = Snapshot()

    @Volatile
    var host: HostEngine? = null

    @Volatile
    var client: ClientEngine? = null

    @Volatile
    var discovery: Discovery? = null

    /** Random per session; reused when the queue is edited so speakers stay joined. */
    @Volatile
    var sessionToken: String = ""

    fun reset() {
        snapshot = Snapshot()
    }

    fun randomToken(): String {
        val random = SecureRandom()
        val alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        val builder = StringBuilder()
        repeat(6) { builder.append(alphabet[random.nextInt(alphabet.length)]) }
        return builder.toString()
    }

    /** First usable IPv4 address — the hotspot gateway on most Androids. */
    fun localAddress(): String {
        try {
            val interfaces = NetworkInterface.getNetworkInterfaces()
            var fallback = ""
            while (interfaces.hasMoreElements()) {
                val network = interfaces.nextElement()
                if (!network.isUp || network.isLoopback) continue
                for (address in network.inetAddresses) {
                    if (address !is Inet4Address) continue
                    val host = address.hostAddress ?: continue
                    if (host.startsWith("169.254.")) continue
                    if (host.startsWith("192.168.") || host.startsWith("10.") ||
                        host.startsWith("172.")
                    ) {
                        return host
                    }
                    if (fallback.isEmpty()) fallback = host
                }
            }
            return fallback
        } catch (error: Throwable) {
            return ""
        }
    }

    fun versionName(context: Context): String {
        return try {
            val info = context.packageManager.getPackageInfo(context.packageName, 0)
            info.versionName ?: "1.0"
        } catch (error: PackageManager.NameNotFoundException) {
            "1.0"
        }
    }
}
