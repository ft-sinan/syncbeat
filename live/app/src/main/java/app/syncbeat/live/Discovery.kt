package app.syncbeat.live

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.util.Log
import java.util.concurrent.CopyOnWriteArrayList

/**
 * LAN discovery with the platform NSD service: the host advertises
 * `_syncbeat._tcp` with its session token in the TXT record, so a client that
 * has the app installed joins without scanning anything.
 */
class Discovery(private val context: Context) {

    data class Peer(val name: String, val host: String, val port: Int, val session: String)

    private val manager: NsdManager? =
        context.getSystemService(Context.NSD_SERVICE) as? NsdManager

    private var registration: NsdManager.RegistrationListener? = null
    private var discovery: NsdManager.DiscoveryListener? = null
    private val found = CopyOnWriteArrayList<Peer>()
    private var registering = false
    private var browsing = false
    private var resolving = false

    fun register(serviceName: String, port: Int, session: String) {
        val nsd = manager ?: return
        unregister()
        registering = true
        val info = NsdServiceInfo()
        info.serviceName = serviceName
        info.serviceType = SERVICE
        info.port = port
        try {
            info.setAttribute("session", session)
            info.setAttribute("app", "syncbeat")
        } catch (error: Throwable) {
            Log.w("SyncBeat", "cannot attach session to the advert", error)
        }

        val listener = object : NsdManager.RegistrationListener {
            override fun onServiceRegistered(serviceInfo: NsdServiceInfo) {
                Log.i("SyncBeat", "advertising ${serviceInfo.serviceName}")
            }

            override fun onRegistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                Log.w("SyncBeat", "advert failed ($errorCode)")
                registering = false
            }

            override fun onServiceUnregistered(serviceInfo: NsdServiceInfo) {
                registering = false
            }

            override fun onUnregistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                registering = false
            }
        }
        registration = listener
        try {
            nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (error: Throwable) {
            Log.w("SyncBeat", "registerService failed", error)
        }
    }

    fun unregister() {
        val nsd = manager ?: return
        val listener = registration ?: return
        registration = null
        try {
            nsd.unregisterService(listener)
        } catch (ignored: Throwable) {
        }
    }

    fun browse(onChange: (List<Peer>) -> Unit) {
        val nsd = manager ?: return
        if (browsing) return
        browsing = true

        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(serviceType: String) {}

            override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                val type = serviceInfo.serviceType ?: return
                if (!type.contains(SERVICE)) return
                resolve(serviceInfo, onChange)
            }

            override fun onServiceLost(serviceInfo: NsdServiceInfo) {
                found.removeAll { it.name == serviceInfo.serviceName }
                onChange(found.toList())
            }

            override fun onDiscoveryStopped(serviceType: String) {
                browsing = false
            }

            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
                browsing = false
            }

            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {
                browsing = false
            }
        }
        discovery = listener
        try {
            nsd.discoverServices(SERVICE, NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (error: Throwable) {
            browsing = false
            Log.w("SyncBeat", "discoverServices failed", error)
        }
    }

    private fun resolve(info: NsdServiceInfo, onChange: (List<Peer>) -> Unit) {
        val nsd = manager ?: return
        if (resolving) return
        resolving = true
        try {
            nsd.resolveService(info, object : NsdManager.ResolveListener {
                override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                    resolving = false
                }

                override fun onServiceResolved(serviceInfo: NsdServiceInfo) {
                    resolving = false
                    val host = serviceInfo.host?.hostAddress ?: return
                    val session = try {
                        val raw = serviceInfo.attributes?.get("session")
                        if (raw == null) "" else String(raw, Charsets.UTF_8)
                    } catch (error: Throwable) {
                        ""
                    }
                    val peer = Peer(
                        serviceInfo.serviceName ?: "SyncBeat",
                        host,
                        serviceInfo.port,
                        session
                    )
                    found.removeAll { it.name == peer.name }
                    found.add(peer)
                    onChange(found.toList())
                }
            })
        } catch (error: Throwable) {
            resolving = false
            Log.w("SyncBeat", "resolve failed", error)
        }
    }

    fun stopBrowse() {
        val nsd = manager ?: return
        val listener = discovery ?: return
        discovery = null
        browsing = false
        try {
            nsd.stopServiceDiscovery(listener)
        } catch (ignored: Throwable) {
        }
    }

    fun release() {
        stopBrowse()
        unregister()
        found.clear()
    }

    companion object {
        private const val SERVICE = "_syncbeat._tcp"
    }
}
