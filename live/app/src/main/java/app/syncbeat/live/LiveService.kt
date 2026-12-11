package app.syncbeat.live

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log

/**
 * Keeps a session alive with the screen off: foreground service, wake lock,
 * high-performance Wi-Fi lock and a multicast lock for NSD.
 */
class LiveService : Service() {

    private var wifiLock: WifiManager.WifiLock? = null
    private var multicastLock: WifiManager.MulticastLock? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var discovery: Discovery? = null
    private var joinIp = ""
    private var joinPort = Proto.PORT
    private var joinSession = ""
    private var reconnectAttempts = 0
    private var watchdog: Thread? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createChannel()
        acquireLocks()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Must happen within a few seconds of startForegroundService().
        startForegroundCompat(notification())
        val action = intent?.action
        when (action) {
            ACTION_HOST -> Thread({
                startHosting()
                updateNotification()
            }, "syncbeat-host-start").start()
            ACTION_JOIN -> {
                val copy = intent
                Thread({
                    startJoining(copy)
                    updateNotification()
                }, "syncbeat-join-start").start()
            }
            ACTION_STOP -> shutdown()
            ACTION_TOGGLE -> togglePlayback()
            ACTION_NEXT -> skip(1)
            ACTION_PREV -> skip(-1)
        }
        if (action != ACTION_STOP) updateNotification()
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        shutdownInternal()
        releaseLocks()
        super.onDestroy()
    }

    /* ----------------------------------------------------------- host/client */

    private fun startHosting() {
        stopClient()
        Live.host?.stop()
        Live.host = null

        val playlist = Tracks.load(this)
        if (playlist.isEmpty()) {
            Live.snapshot = Live.snapshot.copy(
                mode = "host",
                status = "Add a few songs first",
                error = "The queue is empty"
            )
            return
        }

        val token = Live.sessionToken.ifEmpty { Live.randomToken() }
        Live.sessionToken = token
        val host = HostEngine(this, playlist, token)
        if (!host.start()) {
            Live.snapshot = Live.snapshot.copy(mode = "host", error = "Could not open port ${Proto.PORT}")
            return
        }
        Live.host = host

        val nsd = Discovery(this)
        discovery = nsd
        nsd.register(host.sessionName, host.port, host.sessionToken)
        Live.discovery = nsd
        Live.snapshot = Live.snapshot.copy(version = Live.versionName(this))
    }

    private fun startJoining(intent: Intent?) {
        val ip = intent?.getStringExtra(EXTRA_IP).orEmpty()
        val port = intent?.getIntExtra(EXTRA_PORT, Proto.PORT) ?: Proto.PORT
        val session = intent?.getStringExtra(EXTRA_SESSION).orEmpty()
        joinIp = ip
        joinPort = port
        joinSession = session
        reconnectAttempts = 0
        connect()
    }

    private fun connect() {
        stopHosting()
        Live.client?.disconnect()
        Live.client = null
        if (joinIp.isEmpty()) {
            Live.snapshot = Live.snapshot.copy(mode = "client", error = "No host address")
            return
        }

        val name = "${Build.MANUFACTURER} ${Build.MODEL}".trim()
        val client = ClientEngine(joinIp, joinPort, joinSession, name)
        if (!client.start()) {
            Live.snapshot = Live.snapshot.copy(mode = "client", status = "Not connected")
            scheduleReconnect()
            return
        }
        Live.client = client
        Live.snapshot = Live.snapshot.copy(version = Live.versionName(this))
        startWatchdog()
    }

    private fun scheduleReconnect() {
        if (reconnectAttempts >= 6 || joinIp.isEmpty()) return
        reconnectAttempts += 1
        Thread({
            try {
                Thread.sleep(2500)
            } catch (ignored: InterruptedException) {
                return@Thread
            }
            if (Live.client?.connected != true && joinIp.isNotEmpty()) {
                connect()
                updateNotification()
            }
        }, "syncbeat-reconnect").start()
    }

    private fun startWatchdog() {
        if (watchdog?.isAlive == true) return
        watchdog = Thread({
            while (true) {
                try {
                    Thread.sleep(2000)
                } catch (ignored: InterruptedException) {
                    return@Thread
                }
                val client = Live.client ?: return@Thread
                if (!client.connected) {
                    if (joinIp.isNotEmpty() && reconnectAttempts < 6) {
                        scheduleReconnect()
                    }
                } else {
                    reconnectAttempts = 0
                }
                updateNotification()
            }
        }, "syncbeat-watchdog").also { it.start() }
    }

    private fun stopClient() {
        Live.client?.disconnect()
        Live.client = null
        watchdog?.interrupt()
        watchdog = null
    }

    private fun stopHosting() {
        Live.host?.stop()
        Live.host = null
        discovery?.release()
        discovery = null
        Live.discovery = null
    }

    private fun togglePlayback() {
        val host = Live.host
        if (host != null) {
            host.toggle()
        } else {
            val client = Live.client ?: return
            val playing = Live.snapshot.playing
            client.sendCommand(if (playing) Proto.CMD_PAUSE else Proto.CMD_PLAY)
        }
    }

    private fun skip(direction: Int) {
        val host = Live.host
        if (host != null) {
            if (direction > 0) host.next() else host.previous()
        } else {
            val client = Live.client ?: return
            client.sendCommand(if (direction > 0) Proto.CMD_NEXT else Proto.CMD_PREV)
        }
    }

    private fun shutdown() {
        shutdownInternal()
        stopForeground(true)
        stopSelf()
    }

    private fun shutdownInternal() {
        stopClient()
        stopHosting()
        Live.sessionToken = ""
    }

    /* ------------------------------------------------------------ foreground */

    private fun createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        val channel = NotificationChannel(
            CHANNEL,
            "Playback",
            NotificationManager.IMPORTANCE_LOW
        )
        channel.description = "Keeps the SyncBeat session running"
        channel.setShowBadge(false)
        manager.createNotificationChannel(channel)
    }

    private fun notification(): Notification {
        val snapshot = Live.snapshot
        val open = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            pendingFlags()
        )
        val title = if (snapshot.mode == "host") "Hosting SyncBeat" else "SyncBeat speaker"
        val text = when {
            snapshot.title.isNotEmpty() -> snapshot.title
            snapshot.status.isNotEmpty() -> snapshot.status
            else -> "Ready"
        }
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL)
        } else {
            Notification.Builder(this)
        }
        builder
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(open)
            .addAction(
                if (snapshot.playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play,
                if (snapshot.playing) "Pause" else "Play",
                servicePending(ACTION_TOGGLE, 1)
            )
            .addAction(
                android.R.drawable.ic_media_next,
                "Next",
                servicePending(ACTION_NEXT, 2)
            )
            .addAction(
                android.R.drawable.ic_menu_close_clear_cancel,
                "Stop",
                servicePending(ACTION_STOP, 3)
            )
        return builder.build()
    }

    private fun servicePending(action: String, code: Int): PendingIntent {
        val intent = Intent(this, LiveService::class.java).setAction(action)
        return PendingIntent.getService(this, code, intent, pendingFlags())
    }

    private fun pendingFlags(): Int {
        val immutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PendingIntent.FLAG_IMMUTABLE
        } else {
            0
        }
        return PendingIntent.FLAG_UPDATE_CURRENT or immutable
    }

    private fun startForegroundCompat(note: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        } else {
            startForeground(NOTIFICATION_ID, note)
        }
    }

    private fun updateNotification() {
        try {
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            manager?.notify(NOTIFICATION_ID, notification())
        } catch (error: Throwable) {
            Log.w("SyncBeat", "notification update failed", error)
        }
    }

    /* ----------------------------------------------------------------- locks */

    private fun acquireLocks() {
        try {
            val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            if (wifi != null) {
                wifiLock = wifi.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "syncbeat:wifi")
                wifiLock?.setReferenceCounted(false)
                wifiLock?.acquire()
                multicastLock = wifi.createMulticastLock("syncbeat:mdns")
                multicastLock?.setReferenceCounted(false)
                multicastLock?.acquire()
            }
            val power = getSystemService(Context.POWER_SERVICE) as? PowerManager
            wakeLock = power?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "syncbeat:cpu")
            wakeLock?.setReferenceCounted(false)
            wakeLock?.acquire()
        } catch (error: Throwable) {
            Log.w("SyncBeat", "lock acquisition failed", error)
        }
    }

    private fun releaseLocks() {
        try {
            if (wifiLock?.isHeld == true) wifiLock?.release()
            if (multicastLock?.isHeld == true) multicastLock?.release()
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (error: Throwable) {
            Log.w("SyncBeat", "lock release failed", error)
        }
        wifiLock = null
        multicastLock = null
        wakeLock = null
    }

    companion object {
        const val ACTION_HOST = "app.syncbeat.live.HOST"
        const val ACTION_JOIN = "app.syncbeat.live.JOIN"
        const val ACTION_STOP = "app.syncbeat.live.STOP"
        const val ACTION_TOGGLE = "app.syncbeat.live.TOGGLE"
        const val ACTION_NEXT = "app.syncbeat.live.NEXT"
        const val ACTION_PREV = "app.syncbeat.live.PREV"

        const val EXTRA_IP = "ip"
        const val EXTRA_PORT = "port"
        const val EXTRA_SESSION = "session"

        private const val CHANNEL = "syncbeat"
        private const val NOTIFICATION_ID = 41

        fun host(context: Context) {
            launch(context, intent(context, ACTION_HOST))
        }

        fun join(context: Context, target: JoinTarget) {
            val intent = intent(context, ACTION_JOIN)
                .putExtra(EXTRA_IP, target.host)
                .putExtra(EXTRA_PORT, target.port)
                .putExtra(EXTRA_SESSION, target.session)
            launch(context, intent)
        }

        fun stop(context: Context) {
            launch(context, intent(context, ACTION_STOP))
        }

        fun command(context: Context, action: String) {
            launch(context, intent(context, action))
        }

        private fun launch(context: Context, intent: Intent) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        private fun intent(context: Context, action: String): Intent =
            Intent(context, LiveService::class.java).setAction(action)
    }
}
