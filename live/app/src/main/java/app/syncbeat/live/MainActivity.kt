package app.syncbeat.live

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast

class MainActivity : Activity() {

    private lateinit var root: LinearLayout
    private lateinit var body: LinearLayout
    private var screen = "home"
    private var tracks: MutableList<Track> = mutableListOf()
    private var shareServer: ShareServer? = null
    private var scanner: ScanView? = null
    private var peers: List<Discovery.Peer> = emptyList()
    private var browser: Discovery? = null

    private var statusLabel: TextView? = null
    private var titleLabel: TextView? = null
    private var metaLabel: TextView? = null
    private var queueBox: LinearLayout? = null
    private var peerBox: LinearLayout? = null
    private var ipField: EditText? = null
    private var qrTab = "join"
    private var qrContent: LinearLayout? = null
    private var seekBar: SeekBar? = null
    private var seekLabel: TextView? = null
    private var seekDragging = false
    private var target: JoinTarget? = null
    private var clientRendered = false
    private var libraryTab = "songs"
    private var libraryBox: LinearLayout? = null
    private var playerBar: TextView? = null

    private val handler = Handler(Looper.getMainLooper())

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.statusBarColor = Color.BLACK
        window.navigationBarColor = Color.BLACK
        tracks = Tracks.load(this)

        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(BG)
            setPadding(dp(18), dp(26), dp(18), dp(12))
        }
        body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val scroll = ScrollView(this).apply { isFillViewport = true }
        scroll.addView(body, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(scroll, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        playerBar = TextView(this).apply {
            text = "Not connected"
            setTextColor(GREEN)
            textSize = 12f
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(18), dp(10), dp(18), dp(14))
        }
        root.addView(
            playerBar,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        )
        setContentView(root)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQUEST_NOTIFY)
        }

        handleIntent(intent)
        show(when {
            Live.host != null -> "host"
            Live.client != null -> "client"
            else -> "home"
        })
        handler.post(refresh)
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        handleIntent(intent)
        show(if (screen == "home") "join" else screen)
    }

    private fun handleIntent(intent: Intent?) {
        val data = intent?.data?.toString() ?: return
        val target = Qr.parse(data) ?: return
        if (target.host.isNotEmpty()) join(target)
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        scanner?.shutdown()
        scanner = null
        shareServer?.stop()
        shareServer = null
        browser?.release()
        browser = null
        super.onDestroy()
    }

    override fun onStop() {
        super.onStop()
        // The download page only needs to exist while its QR is on screen.
        if (screen != "qr") {
            shareServer?.stop()
            shareServer = null
        }
    }

    /* ---------------------------------------------------------------- screens */

    private fun show(next: String) {
        if (screen == "qr" && next != "qr") {
            shareServer?.stop()
            shareServer = null
            setBrightness(-1f)
        }
        screen = next
        scanner?.shutdown()
        scanner = null
        statusLabel = null
        titleLabel = null
        metaLabel = null
        queueBox = null
        peerBox = null
        ipField = null
        qrContent = null
        seekBar = null
        seekLabel = null
        seekDragging = false
        clientRendered = false
        libraryBox = null
        body.removeAllViews()
        when (next) {
            "host" -> renderHost()
            "client" -> renderClient()
            "join" -> renderJoin()
            "library" -> renderLibrary()
            "qr" -> renderQr()
            else -> renderHome()
        }
        handler.post(refresh)
    }

    private fun renderHome() {
        body.addView(heading("Select your Source"))
        errorLine()?.let { body.addView(it) }

        body.addView(sectionTitle("My Music"))
        body.addView(
            row(
                "Last Playlist",
                if (tracks.isEmpty()) "No songs in the queue yet — pick some" else queueSummary()
            ) {
                if (tracks.isEmpty()) pickSongs() else startHostingQueue()
            }
        )
        body.addView(row("Internal Memory", "Open the media library") { show("library") })
        body.addView(row("Network Devices", "DLNA/UPnP server — not supported yet") {
            Toast.makeText(this, "DLNA is not in this build", Toast.LENGTH_SHORT).show()
        })
        body.addView(row("HTTP Stream", "Custom URL — not supported yet") {
            Toast.makeText(this, "Streaming a URL is not in this build", Toast.LENGTH_SHORT).show()
        })

        body.addView(sectionTitle("Online Radio"))
        body.addView(row("Radio", "Offline only: this build plays your own files") {
            Toast.makeText(this, "No internet playback in this build", Toast.LENGTH_SHORT).show()
        })

        body.addView(sectionTitle("Other Sources"))
        body.addView(row("SMB, cloud, podcasts", "Not in this build") {
            Toast.makeText(this, "Not in this build", Toast.LENGTH_SHORT).show()
        })

        body.addView(sectionTitle("Speaker Mode"))
        body.addView(row("Connect to Player", "Join the host phone on this Wi-Fi or hotspot") {
            show("join")
        })

        body.addView(spacer(16))
        if (tracks.isNotEmpty()) {
            body.addView(secondary("Clear the queue") {
                tracks = mutableListOf()
                Tracks.save(this, tracks)
                show("home")
            })
        }
        body.addView(caption("Version ${Live.versionName(this)} · everything stays on this network. Turn on the hotspot on this phone before hosting."))
    }

    /* --------------------------------------------------------------- library */

    private fun renderLibrary() {
        body.addView(heading("Internal Memory"))
        val permission = Library.permission()
        if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
            body.addView(caption("SyncBeat reads the audio on this phone to list it. The files never leave the device."))
            body.addView(primary("Allow access to audio") {
                requestPermissions(arrayOf(permission), REQUEST_MEDIA)
            })
            body.addView(secondary("Back") { show("home") })
            return
        }

        val tabs = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        tabs.addView(smallTab("SONGS", libraryTab == "songs") { libraryTab = "songs"; show("library") })
        tabs.addView(smallTab("ALBUMS", libraryTab == "albums") { libraryTab = "albums"; show("library") })
        tabs.addView(smallTab("ARTISTS", libraryTab == "artists") { libraryTab = "artists"; show("library") })
        tabs.addView(smallTab("FOLD", libraryTab == "folders") { libraryTab = "folders"; show("library") })
        tabs.addView(smallTab("PLAYLISTS", libraryTab == "playlists") { libraryTab = "playlists"; show("library") })
        body.addView(tabs)

        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        libraryBox = box
        body.addView(box)

        body.addView(spacer(12))
        body.addView(secondary("Add files with the file picker") { pickSongs() })
        body.addView(secondary("Back") { show("home") })
        loadLibrary()
    }

    private fun loadLibrary() {
        val box = libraryBox ?: return
        box.removeAllViews()
        box.addView(caption("Reading the media library…"))
        val tab = libraryTab
        Thread({
            val items = try {
                libraryItems(tab)
            } catch (error: Throwable) {
                emptyList<LibraryRow>()
            }
            handler.post {
                if (screen == "library" && libraryTab == tab) renderLibraryItems(box, items)
            }
        }, "syncbeat-library").start()
    }

    private fun libraryItems(tab: String): List<LibraryRow> {
        if (tab != "playlists") return Library.rows(this, tab)

        val items = mutableListOf<LibraryRow>()
        val queued = tracks.map { track ->
            LibrarySong(track.uri, track.title, "", "", track.durationMs, "", 0L)
        }
        items.add(
            LibraryRow(
                "Last Playlist",
                "${queued.size} songs · the queue as it stands",
                queued,
                "queue"
            )
        )
        val recent = Library.recent(this, 100)
        items.add(
            LibraryRow("Last added", "${recent.size} songs · newest files on this phone", recent)
        )
        items.add(
            LibraryRow(
                "Import an .m3u playlist",
                "Pick a playlist file from storage",
                emptyList(),
                "import"
            )
        )
        return items
    }

    private fun renderLibraryItems(box: LinearLayout, items: List<LibraryRow>) {
        box.removeAllViews()
        if (items.isEmpty()) {
            box.addView(caption("Nothing here yet. Copy music onto this phone, or use the file picker below."))
            return
        }
        box.addView(caption("${items.size} entries · tap one to queue it"))
        for (item in items) {
            box.addView(row(item.title, item.subtitle) {
                when (item.action) {
                    "queue" -> startHostingQueue()
                    "import" -> pickPlaylist()
                    else -> queueSongs(item.songs)
                }
            })
        }
    }

    private fun queueSongs(songs: List<LibrarySong>) {
        if (songs.isEmpty()) return
        var added = 0
        for (song in songs) {
            if (tracks.any { it.uri == song.uri }) continue
            tracks.add(Track(song.uri, song.title, song.durationMs))
            added += 1
        }
        Tracks.save(this, tracks)
        Toast.makeText(
            this,
            if (added == 0) "Already in the queue" else "Queued $added songs",
            Toast.LENGTH_SHORT
        ).show()
        if (Live.host != null) {
            restartHostIfNeeded()
            show("host")
        } else {
            LiveService.host(this)
            show("host")
        }
    }

    private fun startHostingQueue() {
        if (tracks.isEmpty()) {
            pickSongs()
            return
        }
        LiveService.host(this)
        show("host")
    }

    private fun pickPlaylist() {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(
                Intent.EXTRA_MIME_TYPES,
                arrayOf(
                    "audio/x-mpegurl",
                    "audio/mpegurl",
                    "application/vnd.apple.mpegurl",
                    "audio/x-m3u",
                    "text/plain",
                    "application/octet-stream"
                )
            )
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        try {
            startActivityForResult(intent, REQUEST_PLAYLIST)
        } catch (error: Throwable) {
            Toast.makeText(this, "No file picker available", Toast.LENGTH_SHORT).show()
        }
    }

    private fun renderHost() {
        val host = Live.host
        body.addView(heading("Hosting"))
        statusLabel = label("Starting…", 15f, MID).also { body.addView(it) }
        titleLabel = label(if (host != null) "Silence" else "No session", 18f, TEXT, true).also {
            it.setPadding(0, dp(10), 0, dp(4))
            body.addView(it)
        }
        metaLabel = label("", 13f, MID).also { body.addView(it) }

        body.addView(controls(
            onPrev = { Live.host?.previous() },
            onToggle = { Live.host?.toggle() },
            onNext = { Live.host?.next() }
        ))

        body.addView(spacer(6))
        seekLabel = label("0:00", 12f, MID).also { body.addView(it) }
        val bar = SeekBar(this).apply { max = 1000 }
        bar.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(sb: SeekBar?, progress: Int, fromUser: Boolean) {
                if (!fromUser) return
                val duration = Live.snapshot.durationMs
                if (duration > 0) {
                    seekLabel?.text = "${time(duration * progress / 1000)} / ${time(duration)}"
                }
            }

            override fun onStartTrackingTouch(sb: SeekBar?) {
                seekDragging = true
            }

            override fun onStopTrackingTouch(sb: SeekBar?) {
                seekDragging = false
                val duration = Live.snapshot.durationMs
                val target = if (duration > 0) duration * (sb?.progress ?: 0) / 1000 else 0L
                Live.host?.seekTo(target)
            }
        })
        seekBar = bar
        body.addView(bar)

        body.addView(spacer(8))
        body.addView(label("This phone's delay (for Bluetooth speakers)", 12f, MID))
        body.addView(latencySlider { Live.host?.setLatencyOffset(it) })

        body.addView(spacer(12))
        body.addView(sectionTitle("Queue (${tracks.size})"))
        val queue = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        queueBox = queue
        body.addView(queue)
        renderQueue(queue)

        body.addView(spacer(10))
        body.addView(secondary("Add songs") { pickSongs() })
        body.addView(secondary("Join QR + share the app") { show("qr") })
        body.addView(danger("Stop hosting") {
            LiveService.stop(this)
            Live.reset()
            show("home")
        })
    }

    private fun renderQueue(container: LinearLayout) {
        container.removeAllViews()
        if (tracks.isEmpty()) {
            container.addView(caption("The queue is empty. Add a few files from this phone."))
            return
        }
        tracks.forEachIndexed { index, track ->
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(0, dp(8), 0, dp(8))
            }
            val name = TextView(this).apply {
                text = "${index + 1}.  ${track.title}"
                setTextColor(TEXT)
                textSize = 14f
                maxLines = 1
                isSingleLine = true
                ellipsize = android.text.TextUtils.TruncateAt.END
            }
            row.addView(name, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            if (Live.host != null) {
                row.addView(small("Play") { Live.host?.jumpTo(index) })
            }
            row.addView(small("Remove") {
                tracks.removeAt(index)
                Tracks.save(this, tracks)
                restartHostIfNeeded()
                show("host")
            })
            container.addView(row)
        }
    }

    private fun renderJoin() {
        val client = Live.client
        if (client != null) {
            show("client")
            return
        }

        body.addView(heading("Join a session"))
        errorLine()?.let { body.addView(it) }
        body.addView(caption("Choose the host phone, scan its QR, or type the address it shows."))

        if (browser == null) {
            val nsd = Discovery(this)
            browser = nsd
            nsd.browse { found ->
                peers = found
                handler.post { if (screen == "join") renderPeerList() }
            }
        }

        body.addView(sectionTitle("Found on this Wi-Fi"))
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        peerBox = box
        body.addView(box)
        renderPeerList()

        body.addView(spacer(14))
        body.addView(primary("Scan the host's QR") { startScan() })

        body.addView(spacer(14))
        body.addView(sectionTitle("Or type the address"))
        val field = EditText(this).apply {
            hint = "192.168.43.1:45454#SESSION"
            setTextColor(TEXT)
            setHintTextColor(FAINT)
            textSize = 15f
            setSingleLine(true)
        }
        ipField = field
        body.addView(field)
        body.addView(secondary("Connect") {
            val text = field.text.toString()
            val target = Qr.parse(text)
            if (target == null) {
                Toast.makeText(this, "That does not look like an address", Toast.LENGTH_SHORT).show()
            } else {
                join(target)
            }
        })
        body.addView(spacer(10))
        body.addView(caption("The host phone must be hosting, and both phones have to be on the same Wi-Fi or hotspot."))
    }

    private fun renderPeerList() {
        val box = peerBox ?: return
        box.removeAllViews()
        if (peers.isEmpty()) {
            box.addView(caption("Searching… (tap Scan QR if nothing appears)"))
            return
        }
        for (peer in peers) {
            box.addView(primary("${peer.name} · ${peer.host}") {
                join(JoinTarget(peer.host, peer.port, peer.session, Proto.VERSION))
            })
        }
    }

    private fun startScan() {
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.CAMERA), REQUEST_CAMERA)
            return
        }
        val view = ScanView(this)
        view.onCode = { code ->
            val target = Qr.parse(code)
            if (target == null) {
                Toast.makeText(this, "That QR is not a SyncBeat code", Toast.LENGTH_SHORT).show()
            } else {
                hideScanner()
                join(target)
            }
        }
        scanner = view
        val wrapper = FrameLayout(this)
        wrapper.setBackgroundColor(Color.BLACK)
        wrapper.addView(view, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, dp(320), Gravity.TOP))
        wrapper.addView(secondary("Cancel scanning") { hideScanner() }, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM
        ))
        body.addView(wrapper, 0)
    }

    private fun hideScanner() {
        scanner?.shutdown()
        scanner = null
        show("join")
    }

    private fun renderClient() {
        val client = Live.client
        if (client == null) {
            if (target != null) {
                renderConnecting()
            } else {
                show("join")
            }
            return
        }
        clientRendered = true
        body.addView(heading("Speaker"))
        statusLabel = label("Connecting…", 14f, MID).also { body.addView(it) }
        titleLabel = label("", 18f, TEXT, true).also {
            it.setPadding(0, dp(8), 0, dp(4))
            body.addView(it)
        }
        metaLabel = label("", 13f, MID).also { body.addView(it) }

        body.addView(controls(
            onPrev = { client.sendCommand(Proto.CMD_PREV) },
            onToggle = {
                val playing = Live.snapshot.playing
                client.sendCommand(if (playing) Proto.CMD_PAUSE else Proto.CMD_PLAY)
            },
            onNext = { client.sendCommand(Proto.CMD_NEXT) }
        ))

        body.addView(spacer(10))
        body.addView(label("Delay for this phone (Bluetooth, soundbars)", 12f, MID))
        body.addView(latencySlider(client.latencyOffset()) { client.setLatencyOffset(it) })

        body.addView(spacer(10))
        body.addView(label("Volume", 12f, MID))
        body.addView(volumeSlider { client.setVolume(it) })

        body.addView(spacer(14))
        body.addView(danger("Disconnect") {
            LiveService.stop(this)
            Live.reset()
            show("home")
        })
        body.addView(caption("Keep this screen off if you like — playback continues in the background."))
    }

    private fun renderConnecting() {
        val waiting = target
        body.addView(heading("Connecting"))
        statusLabel = label("Reaching ${waiting?.host ?: "the host"}…", 15f, MID).also { body.addView(it) }
        errorLine()?.let { body.addView(it) }
        body.addView(caption("Keep both phones on the same Wi-Fi or hotspot. The host must have SyncBeat open and hosting."))
        body.addView(spacer(12))
        body.addView(secondary("Cancel") {
            target = null
            LiveService.stop(this)
            Live.reset()
            show("join")
        })
    }

    private fun errorLine(): TextView? {
        val error = Live.snapshot.error
        if (error.isEmpty()) return null
        return label(error, 13f, Color.parseColor("#ff9a9a")).apply {
            setPadding(0, dp(6), 0, dp(6))
        }
    }

    private fun renderQr() {
        val host = Live.host
        if (host == null) {
            body.addView(caption("Start hosting first."))
            return
        }
        val server = shareServer ?: ShareServer(this).also {
            it.start()
            shareServer = it
        }
        setBrightness(1f)

        val address = Live.localAddress()
        val link = Qr.joinLink(address, host.port, host.sessionToken)
        server.joinLink = link
        Live.snapshot = Live.snapshot.copy(joinUrl = link, shareUrl = server.downloadUrl)

        body.addView(heading("Share the session"))

        val tabs = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(10), 0, dp(10))
        }
        tabs.addView(tab("Join", qrTab == "join") {
            qrTab = "join"
            renderQrBody()
        })
        tabs.addView(tab("Get the app", qrTab == "app") {
            qrTab = "app"
            renderQrBody()
        })
        body.addView(tabs)

        val content = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        qrContent = content
        body.addView(content)
        renderQrBody()

        body.addView(spacer(16))
        body.addView(secondary("Share the APK with the share sheet") { shareApk() })
        body.addView(secondary("Done") { show("host") })
        body.addView(caption("Version ${server.version} · the download page closes when this screen does."))
    }

    private fun renderQrBody() {
        val content = qrContent ?: return
        content.removeAllViews()
        val server = shareServer
        val join = Live.snapshot.joinUrl
        val download = server?.downloadUrl.orEmpty()
        val text = if (qrTab == "app") download else join

        content.addView(
            caption(
                if (qrTab == "app") {
                    "Scan this with the guest's camera — it opens the installer page in their browser."
                } else {
                    "Scan this inside SyncBeat: Join → Scan the host's QR. The camera app works too, it opens SyncBeat."
                }
            )
        )

        val bitmap = if (text.isEmpty()) null else Qr.bitmap(text, 720)
        if (bitmap != null) {
            val image = ImageView(this).apply {
                setImageBitmap(bitmap)
                setBackgroundColor(Color.WHITE)
                setPadding(dp(10), dp(10), dp(10), dp(10))
            }
            val wrap = FrameLayout(this)
            wrap.addView(
                image,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.WRAP_CONTENT
                )
            )
            content.addView(wrap)
        } else {
            content.addView(caption("Could not draw the QR code — use the address below."))
        }

        content.addView(code(text.ifEmpty { "Starting the server…" }))

        if (qrTab == "app") {
            content.addView(
                caption(
                    "Install the APK, allow 'Install unknown apps' for the guest's browser, then open " +
                        "SyncBeat and tap Join. Version ${server?.version ?: Live.versionName(this)}."
                )
            )
        } else {
            content.addView(caption("Session ${Live.sessionToken}. Guest phones need this code or the address."))
        }
    }

    private fun tab(value: String, active: Boolean, action: () -> Unit): Button = Button(this).apply {
        text = value
        textSize = 14f
        isAllCaps = false
        setTextColor(if (active) Color.parseColor("#04120c") else TEXT)
        backgroundTintList = ColorStateList.valueOf(if (active) GREEN else CARD)
        setOnClickListener { action() }
        val params = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        params.marginEnd = dp(8)
        layoutParams = params
    }

    private fun shareApk() {
        val uri = ApkProvider.shareableUri(this)
        if (uri == null) {
            Toast.makeText(this, "Could not read the installed APK", Toast.LENGTH_SHORT).show()
            return
        }
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = ApkProvider.APK_MIME
            putExtra(Intent.EXTRA_STREAM, uri)
            clipData = android.content.ClipData.newRawUri("SyncBeat.apk", uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        try {
            startActivity(Intent.createChooser(intent, "Share the SyncBeat APK"))
        } catch (error: Throwable) {
            Toast.makeText(this, "No app available to share the APK", Toast.LENGTH_SHORT).show()
        }
    }

    /* ----------------------------------------------------------------- action */

    private fun pickSongs() {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "audio/*"
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        }
        try {
            startActivityForResult(intent, REQUEST_PICK)
        } catch (error: Throwable) {
            Toast.makeText(this, "No file picker available", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (resultCode != RESULT_OK || data == null) return

        if (requestCode == REQUEST_PLAYLIST) {
            val playlist = data.data ?: return
            Thread({
                val songs = Library.importPlaylist(this, playlist)
                handler.post {
                    if (songs.isEmpty()) {
                        Toast.makeText(
                            this,
                            "No entries from that playlist matched this phone's library",
                            Toast.LENGTH_LONG
                        ).show()
                    } else {
                        queueSongs(songs)
                    }
                }
            }, "syncbeat-m3u").start()
            return
        }

        if (requestCode != REQUEST_PICK) return

        val additions = mutableListOf<Track>()
        val clip = data.clipData
        if (clip != null) {
            for (index in 0 until clip.itemCount) {
                val uri = clip.getItemAt(index).uri
                additions.add(Track(uri.toString(), Tracks.titleFrom(this, uri)))
                keepPermission(uri)
            }
        } else {
            val uri = data.data
            if (uri != null) {
                additions.add(Track(uri.toString(), Tracks.titleFrom(this, uri)))
                keepPermission(uri)
            }
        }
        if (additions.isEmpty()) return
        tracks.addAll(additions)
        Tracks.save(this, tracks)
        if (Live.host != null) {
            restartHostIfNeeded()
            show("host")
        } else {
            LiveService.host(this)
            show("host")
        }
    }

    private fun keepPermission(uri: Uri) {
        try {
            contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } catch (error: Throwable) {
            // Some providers refuse; the queue entry still works for this session.
        }
    }

    private fun restartHostIfNeeded() {
        if (Live.host == null) return
        val wasPlaying = Live.snapshot.playing
        LiveService.host(this)
        if (!wasPlaying) return
        handler.postDelayed({
            if (Live.host != null && !Live.snapshot.playing) Live.host?.play()
        }, 600)
    }

    private fun join(entry: JoinTarget) {
        target = entry
        clientRendered = false
        Live.snapshot = Live.snapshot.copy(error = "")
        LiveService.join(this, entry)
        show("client")
        Toast.makeText(this, "Joining ${entry.host}", Toast.LENGTH_SHORT).show()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQUEST_MEDIA) {
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
                show("library")
            } else {
                Toast.makeText(this, "Without audio access the library stays empty, but you can still use the file picker", Toast.LENGTH_LONG).show()
            }
            return
        }
        if (requestCode == REQUEST_CAMERA) {
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
                startScan()
            } else {
                Toast.makeText(this, "Camera permission is only used to read the join QR", Toast.LENGTH_SHORT).show()
            }
        }
    }

    /* ---------------------------------------------------------------- refresh */

    private val refresh = object : Runnable {
        override fun run() {
            val snapshot = Live.snapshot
            updatePlayerBar()
            when (screen) {
                "host" -> renderHostState(snapshot)
                "client" -> {
                    val client = Live.client
                    if (client != null && !clientRendered) {
                        show("client")
                    } else {
                        renderClientState(snapshot)
                    }
                }
            }
            handler.postDelayed(this, 500)
        }
    }

    private fun renderHostState(snapshot: Snapshot) {
        val bar = seekBar
        if (bar != null && !seekDragging) {
            val duration = snapshot.durationMs
            if (duration > 0) {
                bar.progress = ((snapshot.positionMs * 1000) / duration).toInt().coerceIn(0, 1000)
                seekLabel?.text = "${time(snapshot.positionMs)} / ${time(duration)}"
            } else {
                bar.progress = 0
                seekLabel?.text = "0:00"
            }
        }
        statusLabel?.text = when {
            Live.host == null -> "Stopped"
            snapshot.error.isNotEmpty() -> snapshot.error
            snapshot.playing -> "Playing to ${snapshot.clients + 1} phones"
            else -> "${snapshot.clients} speakers connected · ready"
        }
        titleLabel?.text = snapshot.title.ifEmpty { "Choose a song" }
        metaLabel?.text = buildString {
            if (snapshot.sampleRate > 0) {
                append("${snapshot.sampleRate / 1000} kHz ")
                append(if (snapshot.channels == 1) "mono" else "stereo")
                append(" · 20 ms chunks")
            } else {
                append("No track loaded")
            }
            if (snapshot.positionMs > 0) {
                append(" · ${time(snapshot.positionMs)}")
                if (snapshot.durationMs > 0) append(" / ${time(snapshot.durationMs)}")
            }
        }
    }

    private fun renderClientState(snapshot: Snapshot) {
        statusLabel?.text = when {
            snapshot.error.isNotEmpty() -> snapshot.error
            snapshot.status.isNotEmpty() -> snapshot.status
            else -> "Connected"
        }
        titleLabel?.text = snapshot.title.ifEmpty { "Waiting for the host" }
        metaLabel?.text = buildString {
            append("clock ${format(snapshot.offsetMs)} ms · ping ${format(snapshot.rttMs)} ms")
            append(" · buffer ${snapshot.bufferMs} ms")
            if (snapshot.dropped > 0) append(" · ${snapshot.dropped} late frames")
        }
    }

    /* -------------------------------------------------------------- utilities */

    private fun queueSummary(): String =
        if (tracks.isEmpty()) "No songs in the queue yet." else "${tracks.size} song${if (tracks.size == 1) "" else "s"} in the queue."

    private fun updatePlayerBar() {
        val bar = playerBar ?: return
        val snapshot = Live.snapshot
        bar.text = when {
            Live.host != null -> "● Hosting · ${snapshot.clients + 1} phones · " +
                (if (snapshot.playing) snapshot.title.ifEmpty { "playing" } else "paused")

            Live.client != null -> "● Speaker · " + snapshot.status.ifEmpty { "connected" } +
                " · ${format(snapshot.offsetMs)} ms"

            else -> "○ Not connected"
        }
    }

    private fun row(title: String, subtitle: String, action: () -> Unit): LinearLayout {
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            isClickable = true
            isFocusable = true
            setPadding(0, dp(10), 0, dp(10))
            setOnClickListener { action() }
        }
        container.addView(TextView(this).apply {
            text = title
            setTextColor(TEXT)
            textSize = 16f
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        })
        container.addView(TextView(this).apply {
            text = subtitle
            setTextColor(MID)
            textSize = 12f
            setPadding(0, dp(2), 0, 0)
        })
        container.addView(View(this).apply {
            setBackgroundColor(CARD)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(1)
            ).also { it.topMargin = dp(10) }
        })
        return container
    }

    private fun smallTab(value: String, active: Boolean, action: () -> Unit): Button = Button(this).apply {
        text = value
        textSize = 10f
        isAllCaps = true
        minWidth = 0
        minimumWidth = 0
        setPadding(dp(2), 0, dp(2), 0)
        setTextColor(if (active) Color.parseColor("#04120c") else MID)
        backgroundTintList = ColorStateList.valueOf(if (active) GREEN else CARD)
        setOnClickListener { action() }
        layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
    }

    private fun heading(value: String): TextView = TextView(this).apply {
        text = value
        setTextColor(TEXT)
        textSize = 26f
        typeface = Typeface.create("sans-serif", Typeface.BOLD)
        setPadding(0, 0, 0, dp(6))
    }

    private fun sectionTitle(value: String): TextView = TextView(this).apply {
        text = value
        setTextColor(TEXT)
        textSize = 14f
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        setPadding(0, dp(12), 0, dp(6))
    }

    private fun caption(value: String): TextView = TextView(this).apply {
        text = value
        setTextColor(MID)
        textSize = 13f
        setLineSpacing(dp(3).toFloat(), 1f)
        setPadding(0, dp(4), 0, dp(4))
    }

    private fun label(value: String, size: Float, color: Int, bold: Boolean = false): TextView =
        TextView(this).apply {
            text = value
            setTextColor(color)
            textSize = size
            if (bold) typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        }

    private fun code(value: String): TextView = TextView(this).apply {
        text = value
        setTextColor(GREEN)
        textSize = 12f
        typeface = Typeface.MONOSPACE
        setPadding(0, dp(6), 0, dp(6))
        setTextIsSelectable(true)
    }

    private fun primary(value: String, action: () -> Unit): Button = Button(this).apply {
        text = value
        textSize = 16f
        isAllCaps = false
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        setTextColor(Color.parseColor("#04120c"))
        backgroundTintList = ColorStateList.valueOf(GREEN)
        setOnClickListener { action() }
        val params = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        )
        params.topMargin = dp(10)
        layoutParams = params
    }

    private fun secondary(value: String, action: () -> Unit): Button = Button(this).apply {
        text = value
        textSize = 15f
        isAllCaps = false
        setTextColor(TEXT)
        backgroundTintList = ColorStateList.valueOf(CARD)
        setOnClickListener { action() }
        val params = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        )
        params.topMargin = dp(8)
        layoutParams = params
    }

    private fun danger(value: String, action: () -> Unit): Button = Button(this).apply {
        text = value
        textSize = 15f
        isAllCaps = false
        setTextColor(Color.parseColor("#ff9a9a"))
        backgroundTintList = ColorStateList.valueOf(Color.parseColor("#2a1418"))
        setOnClickListener { action() }
        val params = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        )
        params.topMargin = dp(14)
        layoutParams = params
    }

    private fun small(value: String, action: () -> Unit): Button = Button(this).apply {
        text = value
        textSize = 12f
        isAllCaps = false
        setTextColor(MID)
        backgroundTintList = ColorStateList.valueOf(Color.TRANSPARENT)
        minWidth = 0
        minimumWidth = 0
        setPadding(dp(8), 0, dp(8), 0)
        setOnClickListener { action() }
    }

    private fun controls(onPrev: () -> Unit, onToggle: () -> Unit, onNext: () -> Unit): LinearLayout {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            setPadding(0, dp(10), 0, dp(4))
        }
        fun round(value: String, action: () -> Unit): Button = Button(this).apply {
            text = value
            textSize = 20f
            isAllCaps = false
            setTextColor(TEXT)
            backgroundTintList = ColorStateList.valueOf(CARD)
            setOnClickListener { action() }
            val params = LinearLayout.LayoutParams(0, dp(56), 1f)
            params.marginEnd = dp(8)
            layoutParams = params
        }
        row.addView(round("⏮", onPrev))
        row.addView(round("⏯", onToggle))
        row.addView(round("⏭", onNext))
        return row
    }

    private fun latencySlider(initial: Int = 0, onChange: (Int) -> Unit): LinearLayout {
        val wrap = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val value = label("${initial} ms", 12f, GREEN)
        val bar = SeekBar(this).apply {
            max = 400
            progress = initial.coerceIn(0, 400)
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(seekBar: SeekBar?, progress: Int, fromUser: Boolean) {
                    value.text = "$progress ms"
                    if (fromUser) onChange(progress)
                }

                override fun onStartTrackingTouch(seekBar: SeekBar?) {}

                override fun onStopTrackingTouch(seekBar: SeekBar?) {}
            })
        }
        wrap.addView(bar)
        wrap.addView(value)
        return wrap
    }

    private fun volumeSlider(onChange: (Float) -> Unit): SeekBar = SeekBar(this).apply {
        max = 100
        progress = 100
        setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(seekBar: SeekBar?, progress: Int, fromUser: Boolean) {
                if (fromUser) onChange(progress / 100f)
            }

            override fun onStartTrackingTouch(seekBar: SeekBar?) {}

            override fun onStopTrackingTouch(seekBar: SeekBar?) {}
        })
    }

    private fun divider(): View = View(this).apply {
        setBackgroundColor(CARD)
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            dp(1)
        ).also { it.topMargin = dp(16); it.bottomMargin = dp(12) }
    }

    private fun spacer(height: Int): View = View(this).apply {
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            dp(height)
        )
    }

    private fun setBrightness(value: Float) {
        val params = window.attributes
        params.screenBrightness = if (value < 0f) android.view.WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE else value
        window.attributes = params
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun format(value: Double): String = String.format(java.util.Locale.US, "%.1f", value)

    private fun time(ms: Long): String {
        val total = ms / 1000
        return String.format(java.util.Locale.US, "%d:%02d", total / 60, total % 60)
    }

    companion object {
        private const val REQUEST_PICK = 11
        private const val REQUEST_CAMERA = 12
        private const val REQUEST_NOTIFY = 13
        private const val REQUEST_MEDIA = 14
        private const val REQUEST_PLAYLIST = 15

        private val BG = Color.parseColor("#07090d")
        private val CARD = Color.parseColor("#151a24")
        private val TEXT = Color.parseColor("#e9edf5")
        private val MID = Color.parseColor("#93a0b8")
        private val FAINT = Color.parseColor("#5f6a80")
        private val GREEN = Color.parseColor("#37d39b")
    }
}
