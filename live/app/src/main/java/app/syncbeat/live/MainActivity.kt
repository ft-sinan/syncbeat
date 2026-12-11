package app.syncbeat.live

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast

/**
 * The app shell: a bottom nav with Source / Player / Room / More, and screens
 * built from the [Ui] kit. All playback lives in [LiveService]; this activity
 * only draws state and sends commands.
 */
class MainActivity : Activity() {

    private lateinit var ui: Ui
    private lateinit var content: FrameLayout
    private lateinit var navBar: LinearLayout

    private var screen = "source"
    private var playerMode = ""
    private var roomMode = ""

    private var tracks: MutableList<Track> = mutableListOf()
    private var shareServer: ShareServer? = null
    private var scanner: ScanView? = null
    private var browser: Discovery? = null
    private var peers: List<Discovery.Peer> = emptyList()
    private var target: JoinTarget? = null
    private var qrTab = "join"
    private var qrOpen = false
    private var manualOpen = false
    private var libraryTab = "songs"

    private var sourcePill: TextView? = null
    private var statusLine: TextView? = null
    private var trackTitle: TextView? = null
    private var trackMeta: TextView? = null
    private var seekBar: SeekBar? = null
    private var seekLabel: TextView? = null
    private var seekDragging = false
    private var queueBox: LinearLayout? = null
    private var joinBox: LinearLayout? = null
    private var qrBox: LinearLayout? = null
    private var libraryBox: LinearLayout? = null
    private var roomStatus: TextView? = null
    private var statOffset: TextView? = null
    private var statPing: TextView? = null
    private var statBuffer: TextView? = null
    private var statRoom: TextView? = null
    private var delayValue: TextView? = null

    private val handler = Handler(Looper.getMainLooper())

    /* ------------------------------------------------------------- lifecycle */

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        ui = Ui(this)
        window.statusBarColor = Theme.BG
        window.navigationBarColor = Theme.BG_SOFT
        tracks = Tracks.load(this)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Theme.BG)
        }
        content = FrameLayout(this)
        root.addView(
            content,
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f)
        )
        navBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setBackgroundColor(Theme.BG_SOFT)
            setPadding(ui.dp(10), ui.dp(8), ui.dp(10), ui.dp(12))
        }
        root.addView(
            navBar,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        )
        setContentView(root)

        askNotifications()
        handleIntent(intent)
        show(if (Live.client != null) "player" else "source")
        scheduleRefresh()
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        handleIntent(intent)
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

    private fun handleIntent(intent: Intent?) {
        val target = Qr.parse(intent?.data?.toString()) ?: return
        if (target.host.isNotEmpty()) join(target)
    }

    private fun askNotifications() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQUEST_NOTIFY)
        }
    }

    /* ------------------------------------------------------------------ shell */

    private fun show(next: String) {
        if (screen == "room" && next != "room") closeQr()
        screen = next
        clearRefs()
        val scroll = ScrollView(this).apply {
            isFillViewport = true
            setBackgroundColor(Theme.BG)
        }
        val body = ui.column(26, 30)
        scroll.addView(
            body,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            )
        )
        content.removeAllViews()
        content.addView(
            scroll,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )

        when (next) {
            "library" -> screenLibrary(body)
            "player" -> screenPlayer(body)
            "room" -> screenRoom(body)
            "more" -> screenMore(body)
            "creator" -> screenCreator(body)
            else -> screenSource(body)
        }
        buildNav()
        scheduleRefresh()
    }

    private fun scheduleRefresh() {
        handler.removeCallbacks(refresh)
        handler.post(refresh)
    }

    private fun clearRefs() {
        sourcePill = null
        statusLine = null
        trackTitle = null
        trackMeta = null
        seekBar = null
        seekLabel = null
        seekDragging = false
        queueBox = null
        joinBox = null
        qrBox = null
        libraryBox = null
        roomStatus = null
        statOffset = null
        statPing = null
        statBuffer = null
        statRoom = null
        delayValue = null
    }

    private fun tabOf(): String = when (screen) {
        "library", "source" -> "source"
        "player" -> "player"
        "room" -> "room"
        else -> "more"
    }

    private fun buildNav() {
        navBar.removeAllViews()
        val active = tabOf()
        navBar.addView(navItem("♫", "Source", active == "source") { show("source") })
        navBar.addView(navItem("▶", "Player", active == "player") { show("player") })
        navBar.addView(navItem("◎", "Room", active == "room") { show("room") })
        navBar.addView(navItem("⋯", "More", active == "more") { show("more") })
    }

    private fun navItem(glyph: String, label: String, active: Boolean, action: () -> Unit): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            isClickable = true
            setOnClickListener { action() }
            setPadding(0, ui.dp(6), 0, ui.dp(4))
            addView(ui.text(glyph, 17f, if (active) Theme.ACCENT else Theme.FAINT, true))
            addView(ui.text(label, 10f, if (active) Theme.TEXT else Theme.FAINT, active))
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

    private fun topBar(body: LinearLayout, label: String, pill: String?, pillActive: Boolean = false) {
        val row = ui.row()
        row.addView(
            ui.text(label.uppercase(), 11f, Theme.FAINT, true).apply { letterSpacing = 0.2f },
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        )
        if (pill != null) {
            val badge = ui.text(pill, 11f, if (pillActive) Theme.ACCENT else Theme.FAINT, true).apply {
                background = ui.fill(if (pillActive) Theme.ACCENT_SOFT else Theme.SURFACE, 999)
                setPadding(ui.dp(10), ui.dp(5), ui.dp(10), ui.dp(5))
            }
            row.addView(badge)
            if (label == "Player" || label == "Source") sourcePill = badge
        }
        body.addView(row)
    }

    /* ----------------------------------------------------------------- source */

    private fun screenSource(body: LinearLayout) {
        topBar(body, "SyncBeat", statusPillText(), Live.host != null || Live.client != null)

        val hero = ui.heroCard(Theme.HERO)
        hero.addView(ui.text("LOCAL PLAYBACK", 10f, Theme.ACCENT, true).apply { letterSpacing = 0.18f })
        hero.addView(ui.text("Same song.\nEvery phone.", 27f, Theme.TEXT, true).apply {
            letterSpacing = -0.03f
            setPadding(0, ui.dp(8), 0, 0)
        })
        hero.addView(ui.caption("One phone hosts the music, the rest follow it to the millisecond — over your own hotspot or Wi-Fi, with no internet at all."))
        val actions = ui.row()
        val host = ui.actionButton("Start a session") { startHostingQueue() }
        val join = ui.actionButton("Join a session", filled = false) { show("room") }
        actions.addView(host, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).also { it.marginEnd = ui.dp(8) })
        actions.addView(join, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        actions.setPadding(0, ui.dp(14), 0, 0)
        hero.addView(actions)
        body.addView(hero)

        body.addView(ui.overline("My music"))
        body.addView(
            ui.navRow(
                "♫",
                "Last playlist",
                if (tracks.isEmpty()) "Empty — pick songs from this phone" else "${tracks.size} songs · resume the queue"
            ) { startHostingQueue() }
        )
        body.addView(ui.navRow("≡", "Internal memory", "Songs, albums, artists, folders") { show("library") })
        body.addView(ui.navRow("⇄", "Network devices", "DLNA/UPnP · not in this build") {
            Toast.makeText(this, "DLNA is not in this build", Toast.LENGTH_SHORT).show()
        })
        body.addView(ui.navRow("⌁", "HTTP stream", "Custom URL · not in this build") {
            Toast.makeText(this, "A live URL cannot be clock-stamped yet", Toast.LENGTH_SHORT).show()
        })

        body.addView(ui.overline("Speaker mode"))
        body.addView(ui.navRow("◎", "Connect to player", "Join the host phone on this Wi-Fi") { show("room") })
        body.addView(ui.navRow("▣", "Scan a QR code", "Point the camera at the host's code") {
            show("room")
            startScan()
        })

        body.addView(ui.space(18))
        body.addView(ui.caption("Version ${Live.versionName(this)} · offline by design, no accounts, no telemetry."))
    }

    private fun statusPillText(): String = when {
        Live.host != null -> "HOSTING"
        Live.client != null -> "SPEAKER"
        else -> "NOT CONNECTED"
    }

    /* ---------------------------------------------------------------- library */

    private fun screenLibrary(body: LinearLayout) {
        topBar(body, "Internal memory", null)
        body.addView(ui.title("Your library"))
        body.addView(ui.caption("Read from this phone's media store. Nothing is uploaded or copied."))

        val permission = Library.permission()
        if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
            val card = ui.card()
            card.addView(ui.text("Audio access needed", 15f, Theme.TEXT, true))
            card.addView(ui.caption("SyncBeat only reads the audio files on this phone to list and queue them."))
            card.addView(ui.actionButton("Allow access") {
                requestPermissions(arrayOf(permission), REQUEST_MEDIA)
            })
            body.addView(card)
            return
        }

        val chips = ui.row()
        chips.addView(ui.chip("Songs", libraryTab == "songs") { libraryTab = "songs"; show("library") })
        chips.addView(ui.chip("Albums", libraryTab == "albums") { libraryTab = "albums"; show("library") })
        chips.addView(ui.chip("Artists", libraryTab == "artists") { libraryTab = "artists"; show("library") })
        chips.addView(ui.chip("Folders", libraryTab == "folders") { libraryTab = "folders"; show("library") })
        chips.addView(ui.chip("Playlists", libraryTab == "playlists") { libraryTab = "playlists"; show("library") })
        chips.setPadding(0, ui.dp(14), 0, 0)
        body.addView(chips)

        val box = ui.column()
        libraryBox = box
        body.addView(ui.block(box, 6))

        body.addView(ui.actionButton("Add files with the picker", filled = false) { pickSongs() })
        loadLibrary()
    }

    private fun loadLibrary() {
        val box = libraryBox ?: return
        box.removeAllViews()
        box.addView(ui.caption("Reading the media library…"))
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
        val queued = tracks.map { LibrarySong(it.uri, it.title, "", "", it.durationMs, "", 0L) }
        items.add(LibraryRow("Last playlist", "${queued.size} songs · the queue as it stands", queued, "queue"))
        val recent = Library.recent(this, 100)
        items.add(LibraryRow("Last added", "${recent.size} songs · newest files on this phone", recent))
        items.add(LibraryRow("Import an .m3u playlist", "Pick a playlist file from storage", emptyList(), "import"))
        return items
    }

    private fun renderLibraryItems(box: LinearLayout, items: List<LibraryRow>) {
        box.removeAllViews()
        if (items.isEmpty()) {
            box.addView(ui.caption("Nothing here yet. Copy music onto this phone, or use the picker below."))
            return
        }
        box.addView(ui.overline("${items.size} entries"))
        for (item in items) {
            box.addView(ui.navRow("♪", item.title, item.subtitle) {
                when (item.action) {
                    "queue" -> startHostingQueue()
                    "import" -> pickPlaylist()
                    else -> queueSongs(item.songs)
                }
            })
        }
    }

    /* ----------------------------------------------------------------- player */

    private fun modeNow(): String = when {
        Live.client != null -> "client"
        Live.host != null -> "host"
        else -> "idle"
    }

    private fun screenPlayer(body: LinearLayout) {
        playerMode = modeNow()
        topBar(body, "Player", statusPillText(), Live.host != null || Live.client != null)

        val snapshot = Live.snapshot
        val hero = ui.heroCard(Theme.HERO_COOL)
        hero.addView(ui.text(if (playerMode == "client") "SPEAKER" else "NOW PLAYING", 10f, Theme.ACCENT, true).apply {
            letterSpacing = 0.18f
        })
        trackTitle = ui.text(
            snapshot.title.ifEmpty { if (playerMode == "idle") "Nothing queued" else "Waiting for the host" },
            22f,
            Theme.TEXT,
            true,
            lines = 2
        ).also { it.setPadding(0, ui.dp(8), 0, 0); hero.addView(it) }
        trackMeta = ui.text("", 12f, Theme.MUTED, lines = 2).also {
            it.setPadding(0, ui.dp(4), 0, ui.dp(10))
            hero.addView(it)
        }

        seekBar = ui.slider(1000, 0) { progress ->
            if (!seekDragging) return@slider
            val duration = Live.snapshot.durationMs
            if (duration > 0) {
                seekLabel?.text = "${clock(duration * progress / 1000)} / ${clock(duration)}"
            }
        }.also { bar ->
            bar.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(sb: SeekBar?, progress: Int, fromUser: Boolean) {
                    if (!fromUser) return
                    val duration = Live.snapshot.durationMs
                    if (duration > 0) seekLabel?.text = "${clock(duration * progress / 1000)} / ${clock(duration)}"
                }

                override fun onStartTrackingTouch(sb: SeekBar?) {
                    seekDragging = true
                }

                override fun onStopTrackingTouch(sb: SeekBar?) {
                    seekDragging = false
                    val duration = Live.snapshot.durationMs
                    val value = if (duration > 0) duration * (sb?.progress ?: 0) / 1000 else 0L
                    val host = Live.host
                    if (host != null) host.seekTo(value) else Live.client?.sendCommand(Proto.CMD_SEEK, value)
                }
            })
            hero.addView(bar)
        }
        seekLabel = ui.text("0:00 / 0:00", 11f, Theme.FAINT, mono = true).also { hero.addView(it) }

        val transport = ui.row(Gravity.CENTER)
        transport.setPadding(0, ui.dp(14), 0, 0)
        transport.addView(ui.glyphButton("⏮", 46) { skip(-1) })
        val play = ui.glyphButton(if (snapshot.playing) "⏸" else "▶", 62, filled = true) { toggle() }
        transport.addView(play, LinearLayout.LayoutParams(ui.dp(62), ui.dp(62)).also {
            it.marginStart = ui.dp(16)
            it.marginEnd = ui.dp(16)
        })
        transport.addView(ui.glyphButton("⏭", 46) { skip(1) })
        hero.addView(transport)
        body.addView(hero)

        val tiles = ui.row()
        statOffset = addTile(tiles, "—", if (playerMode == "client") "clock" else "speakers")
        statPing = addTile(tiles, "—", if (playerMode == "client") "ping" else "rate")
        statBuffer = addTile(tiles, "—", if (playerMode == "client") "buffer" else "chunks")
        body.addView(ui.block(tiles, 12))

        if (playerMode == "idle") {
            val card = ui.card()
            card.addView(ui.text("No session yet", 15f, Theme.TEXT, true))
            card.addView(ui.caption("Host from this phone and pick songs, or join a host that is already playing."))
            card.addView(ui.actionButton("Host this phone") { startHostingQueue() })
            card.addView(ui.actionButton("Join a session", filled = false) { show("room") })
            body.addView(card)
            return
        }

        val delayCard = ui.card()
        delayCard.addView(ui.text("Delay for this phone", 14f, Theme.TEXT, true))
        delayCard.addView(ui.caption("Raise it for Bluetooth speakers and soundbars until they line up with the room."))
        delayValue = ui.text("0 ms", 12f, Theme.ACCENT, true).also { delayCard.addView(it) }
        val initial = when (playerMode) {
            "client" -> Live.client?.latencyOffset() ?: Live.snapshot.latencyOffsetMs
            else -> Live.snapshot.latencyOffsetMs
        }
        delayValue?.text = "$initial ms"
        delayCard.addView(ui.slider(400, initial) { value ->
            delayValue?.text = "$value ms"
            val host = Live.host
            if (host != null) host.setLatencyOffset(value) else Live.client?.setLatencyOffset(value)
        })
        body.addView(delayCard)

        if (playerMode == "client") {
            val volume = ui.card()
            volume.addView(ui.text("Volume", 14f, Theme.TEXT, true))
            volume.addView(ui.slider(100, 100) { value -> Live.client?.setVolume(value / 100f) })
            body.addView(volume)
        } else {
            body.addView(ui.overline("Queue (${tracks.size})"))
            val box = ui.column()
            queueBox = box
            body.addView(box)
            renderQueue(box)
            body.addView(ui.actionButton("Add songs", filled = false) { pickSongs() })
        }

        body.addView(ui.actionButton("Show the join QR", filled = false) {
            qrOpen = true
            show("room")
        })
    }

    private fun addTile(row: LinearLayout, value: String, label: String): TextView {
        val tile = ui.statTile(value, label)
        val valueView = tile.getChildAt(0) as TextView
        row.addView(tile, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).also {
            it.marginEnd = ui.dp(8)
        })
        return valueView
    }

    private fun renderQueue(box: LinearLayout) {
        box.removeAllViews()
        if (tracks.isEmpty()) {
            box.addView(ui.caption("The queue is empty — add a few files from this phone."))
            return
        }
        val shown = tracks.take(6)
        shown.forEachIndexed { index, track ->
            box.addView(ui.navRow("${index + 1}", track.title, "") {
                Live.host?.jumpTo(index)
            })
        }
        if (tracks.size > shown.size) {
            box.addView(ui.caption("+ ${tracks.size - shown.size} more in the queue"))
        }
    }

    private fun toggle() {
        val host = Live.host
        if (host != null) {
            host.toggle()
        } else {
            val client = Live.client ?: return
            client.sendCommand(if (Live.snapshot.playing) Proto.CMD_PAUSE else Proto.CMD_PLAY)
        }
        handler.postDelayed({ if (screen == "player") show("player") }, 250)
    }

    private fun skip(direction: Int) {
        val host = Live.host
        if (host != null) {
            if (direction > 0) host.next() else host.previous()
        } else {
            Live.client?.sendCommand(if (direction > 0) Proto.CMD_NEXT else Proto.CMD_PREV)
        }
        handler.postDelayed({ if (screen == "player") show("player") }, 250)
    }

    private fun clock(ms: Long): String {
        val total = ms / 1000
        return String.format(java.util.Locale.US, "%d:%02d", total / 60, total % 60)
    }

    /* ------------------------------------------------------------------- room */

    private fun screenRoom(body: LinearLayout) {
        roomMode = modeNow()
        topBar(body, "Room", statusPillText(), Live.host != null || Live.client != null)
        body.addView(ui.title("The room"))
        roomStatus = ui.caption("").also { body.addView(it) }

        if (Live.host != null) {
            val chips = ui.row()
            chips.setPadding(0, ui.dp(10), 0, 0)
            chips.addView(ui.chip("Join QR", qrTab == "join") {
                qrTab = "join"
                qrOpen = true
                show("room")
            })
            chips.addView(ui.chip("Get the app", qrTab == "app") {
                qrTab = "app"
                qrOpen = true
                show("room")
            })
            chips.addView(ui.chip("Speakers · ${Live.snapshot.clients}") {
                Toast.makeText(this, "${Live.snapshot.clients} speakers connected", Toast.LENGTH_SHORT).show()
            })
            body.addView(chips)

            val panel = ui.column()
            qrBox = panel
            body.addView(panel)
            if (qrOpen) renderQr(panel)

            body.addView(ui.actionButton("Share the APK", filled = false) { shareApk() })
            body.addView(ui.actionButton("Stop hosting", filled = false) {
                LiveService.stop(this)
                Live.reset()
                qrOpen = false
                show("room")
            })
            return
        }

        if (Live.client != null) {
            val card = ui.card()
            card.addView(ui.text("You are a speaker", 15f, Theme.TEXT, true))
            card.addView(ui.caption("Playing with ${Live.snapshot.status.ifEmpty { "the host" }}. Delay and volume live in the Player tab."))
            card.addView(ui.actionButton("Open the player") { show("player") })
            card.addView(ui.actionButton("Disconnect", filled = false) {
                LiveService.stop(this)
                Live.reset()
                show("room")
            })
            body.addView(card)
            return
        }

        body.addView(ui.actionButton("Host from this phone") { startHostingQueue() })

        if (browser == null) {
            val nsd = Discovery(this)
            browser = nsd
            nsd.browse { found ->
                peers = found
                handler.post { if (screen == "room") renderPeers() }
            }
        }

        body.addView(ui.overline("Hosts found here"))
        val box = ui.column()
        joinBox = box
        body.addView(box)
        renderPeers()

        body.addView(ui.actionButton("Scan the host's QR", filled = false) { startScan() })
        body.addView(ui.actionButton(
            if (manualOpen) "Hide the address box" else "Type the address instead",
            filled = false
        ) {
            manualOpen = !manualOpen
            show("room")
        })
        if (manualOpen) {
            val card = ui.card()
            val field = EditText(this).apply {
                hint = "192.168.43.1:45454#SESSION"
                setTextColor(Theme.TEXT)
                setHintTextColor(Theme.FAINT)
                textSize = 14f
                setSingleLine(true)
            }
            card.addView(field)
            card.addView(ui.actionButton("Connect") {
                val parsed = Qr.parse(field.text.toString())
                if (parsed == null) {
                    Toast.makeText(this, "That does not look like an address", Toast.LENGTH_SHORT).show()
                } else {
                    join(parsed)
                }
            })
            body.addView(card)
        }

        body.addView(ui.space(10))
        body.addView(ui.caption("Both phones must be on the same Wi-Fi or hotspot. The host phone must be hosting and its screen can stay off."))
    }

    private fun renderPeers() {
        val box = joinBox ?: return
        box.removeAllViews()
        if (peers.isEmpty()) {
            box.addView(ui.caption("Searching the network… tap “Scan the host's QR” if nothing shows up."))
            return
        }
        for (peer in peers) {
            box.addView(ui.navRow("◎", peer.name, "${peer.host}:${peer.port}") {
                join(JoinTarget(peer.host, peer.port, peer.session, Proto.VERSION))
            })
        }
    }

    private fun renderQr(panel: LinearLayout) {
        val host = Live.host ?: return
        val server = shareServer ?: ShareServer(this).also {
            it.start()
            shareServer = it
        }
        setBrightness(1f)

        val address = Live.localAddress()
        val link = Qr.joinLink(address, host.port, host.sessionToken)
        server.joinLink = link
        Live.snapshot = Live.snapshot.copy(joinUrl = link, shareUrl = server.downloadUrl)

        val text = if (qrTab == "app") server.downloadUrl else link
        val bitmap = if (text.isEmpty()) null else Qr.bitmap(text, 720)
        val card = ui.card(18, 24)
        if (bitmap != null) {
            val image = ImageView(this).apply {
                setImageBitmap(bitmap)
                setBackgroundColor(Color.WHITE)
                setPadding(ui.dp(10), ui.dp(10), ui.dp(10), ui.dp(10))
            }
            card.addView(
                image,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
            )
        } else {
            card.addView(ui.caption("Could not draw the QR code — use the address below."))
        }
        card.addView(ui.caption(
            if (qrTab == "app") {
                "Scan with the guest's camera: it opens the installer in their browser."
            } else {
                "Scan inside SyncBeat (Room → scan), or with the camera app, which opens SyncBeat."
            }
        ))
        card.addView(ui.text(text.ifEmpty { "Starting…" }, 11f, Theme.ACCENT, mono = true).apply {
            setTextIsSelectable(true)
            setPadding(0, ui.dp(8), 0, 0)
        })
        card.addView(ui.caption("Version ${server.version} · this page stops the moment you leave the Room tab."))
        panel.addView(card)
    }

    private fun closeQr() {
        qrOpen = false
        shareServer?.stop()
        shareServer = null
        setBrightness(-1f)
    }

    /* ------------------------------------------------------------------- more */

    private fun screenMore(body: LinearLayout) {
        topBar(body, "More", null)

        val hero = ui.heroCard(Theme.HERO_WARM)
        hero.addView(ui.text("SyncBeat", 22f, Theme.TEXT, true))
        hero.addView(ui.caption("Offline multi-room audio for phones. Version ${Live.versionName(this)}."))
        hero.addView(ui.actionButton("Creator space") { show("creator") })
        body.addView(hero)

        body.addView(ui.overline("Playback"))
        body.addView(ui.navRow("▣", "Show the join QR", "Serves the APK from this phone") {
            qrOpen = true
            show("room")
        })
        body.addView(ui.navRow("↗", "Share the APK", "Hand the installer to another phone") { shareApk() })

        body.addView(ui.overline("How it works"))
        val card = ui.card()
        card.addView(ui.text("The clock comes first", 15f, Theme.TEXT, true))
        card.addView(ui.caption("Every speaker measures its offset to the host with a ping/pong exchange and keeps the sample with the shortest round trip. The host cuts the song into 20 ms PCM chunks, stamps each one with a “play at” time and sends it 400 ms early. Each speaker turns that stamp into a local deadline and writes to a low-latency AudioTrack exactly then — late frames are dropped, never played late."))
        card.addView(ui.caption("Nothing leaves your network: no accounts, no cloud, no analytics."))
        body.addView(card)

        body.addView(ui.overline("About"))
        body.addView(ui.navRow("‹›", "Source code", "github.com/ft-sinan/syncbeat") {
            openLink("https://github.com/ft-sinan/syncbeat")
        })
        body.addView(ui.navRow("⤓", "Releases", "Download the APK for another phone") {
            openLink("https://github.com/ft-sinan/syncbeat/releases")
        })
        body.addView(ui.navRow("i", "This build", "app.syncbeat.live · Android 8+") {
            Toast.makeText(
                this,
                "Version ${Live.versionName(this)} · protocol v${Proto.VERSION} · 16-bit PCM, 20 ms frames",
                Toast.LENGTH_LONG
            ).show()
        })
    }

    private fun screenCreator(body: LinearLayout) {
        topBar(body, "Creator space", null)

        val hero = ui.heroCard(Theme.HERO)
        val row = ui.row(Gravity.CENTER_VERTICAL)
        row.addView(ui.badge("fs", 56, Theme.ACCENT, Theme.ACCENT_INK))
        val column = ui.column()
        column.setPadding(ui.dp(14), 0, 0, 0)
        column.addView(ui.text("ft.sinan", 20f, Theme.TEXT, true))
        column.addView(ui.text("Building offline-first tools", 12f, Theme.MUTED))
        row.addView(column)
        hero.addView(row)
        hero.addView(ui.caption("Small apps that keep your files, your network and your privacy where they belong: on your own devices."))

        val tiles = ui.row()
        addTileStatic(tiles, Live.versionName(this), "version")
        addTileStatic(tiles, "26+", "android")
        addTileStatic(tiles, "OFFLINE", "design")
        body.addView(ui.block(tiles, 12))

        body.addView(ui.overline("Links"))
        body.addView(ui.navRow("‹›", "GitHub", "github.com/ft-sinan") { openLink("https://github.com/ft-sinan") })
        body.addView(ui.navRow("{}", "SyncBeat source", "Read it, fork it, file issues") {
            openLink("https://github.com/ft-sinan/syncbeat")
        })
        body.addView(ui.navRow("⤓", "Downloads", "Every release of this app") {
            openLink("https://github.com/ft-sinan/syncbeat/releases")
        })

        body.addView(ui.overline("This app"))
        val info = ui.card()
        infoRow(info, "Package", "app.syncbeat.live")
        infoRow(info, "Version", Live.versionName(this))
        infoRow(info, "Protocol", "SyncBeat v${Proto.VERSION}")
        infoRow(info, "Audio", "16-bit PCM · 20 ms frames")
        infoRow(info, "Transport", "TCP ${Proto.PORT} · share page ${Proto.SHARE_PORT}")
        body.addView(info)

        body.addView(ui.overline("More from the workshop"))
        body.addView(ui.navRow("▤", "ft Vault", "Files, kept local") {
            Toast.makeText(this, "Link comes with its release", Toast.LENGTH_SHORT).show()
        })
        body.addView(ui.navRow("☁", "ft Cloud", "Your own storage, no subscription") {
            Toast.makeText(this, "Link comes with its release", Toast.LENGTH_SHORT).show()
        })
        body.addView(ui.navRow("♫", "ft Music", "Local playback, no streaming") {
            Toast.makeText(this, "Link comes with its release", Toast.LENGTH_SHORT).show()
        })

        body.addView(ui.overline("Credits"))
        val credits = ui.card()
        credits.addView(ui.caption("Built with platform APIs only: MediaExtractor and MediaCodec for decoding, AudioTrack for output, the NSD service for discovery and ZXing for QR codes. No player SDK, no Snapcast code, no ads, no tracking."))
        credits.addView(ui.caption("SyncBeat is open source. Ideas and bug reports are welcome on GitHub."))
        body.addView(credits)

        body.addView(ui.space(18))
        body.addView(ui.caption("Made for rooms with more phones than speakers."))
    }

    private fun addTileStatic(row: LinearLayout, value: String, label: String) {
        val tile = ui.statTile(value, label)
        row.addView(tile, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).also {
            it.marginEnd = ui.dp(8)
        })
    }

    private fun infoRow(card: LinearLayout, key: String, value: String) {
        val row = ui.row()
        row.addView(ui.text(key, 12f, Theme.MUTED), LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(ui.text(value, 12f, Theme.TEXT, mono = true))
        row.setPadding(0, ui.dp(4), 0, ui.dp(4))
        card.addView(row)
    }

    private fun openLink(url: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (error: Throwable) {
            Toast.makeText(this, "No app can open that link", Toast.LENGTH_SHORT).show()
        }
    }

    /* ---------------------------------------------------------------- actions */

    private fun startHostingQueue() {
        if (tracks.isEmpty()) {
            pickSongs()
            return
        }
        LiveService.host(this)
        show("player")
    }

    private fun join(entry: JoinTarget) {
        target = entry
        Live.snapshot = Live.snapshot.copy(error = "")
        LiveService.join(this, entry)
        Toast.makeText(this, "Joining ${entry.host}", Toast.LENGTH_SHORT).show()
        show("player")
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
        } else {
            LiveService.host(this)
        }
        show("player")
    }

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

    private fun startScan() {
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.CAMERA), REQUEST_CAMERA)
            return
        }
        if (scanner != null) return
        val view = ScanView(this)
        view.onCode = { code ->
            val parsed = Qr.parse(code)
            if (parsed == null) {
                Toast.makeText(this, "That QR is not a SyncBeat code", Toast.LENGTH_SHORT).show()
            } else {
                stopScan()
                join(parsed)
            }
        }
        scanner = view
        val wrapper = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
            addView(view, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, ui.dp(280), Gravity.TOP))
            addView(ui.text("Point at the host's QR", 12f, Color.WHITE).apply {
                setPadding(ui.dp(14), ui.dp(10), ui.dp(14), ui.dp(10))
                setBackgroundColor(Color.argb(140, 0, 0, 0))
            }, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
        }
        val holder = ui.card(8, 22)
        holder.addView(wrapper, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, ui.dp(280)))
        holder.addView(ui.actionButton("Cancel scanning", filled = false) { stopScan() })
        // Put it at the top of the current screen.
        val scroll = content.getChildAt(0) as? ScrollView
        val body = scroll?.getChildAt(0) as? LinearLayout
        body?.addView(holder, 0)
    }

    private fun stopScan() {
        scanner?.shutdown()
        scanner = null
        show("room")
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
            Toast.makeText(this, "No app can share the APK", Toast.LENGTH_SHORT).show()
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

    private fun setBrightness(value: Float) {
        val params = window.attributes
        params.screenBrightness =
            if (value < 0f) android.view.WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE else value
        window.attributes = params
    }

    /* -------------------------------------------------------------- results */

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

        val additions = mutableListOf<LibrarySong>()
        val clip = data.clipData
        if (clip != null) {
            for (index in 0 until clip.itemCount) {
                val uri = clip.getItemAt(index).uri
                additions.add(LibrarySong(uri.toString(), Tracks.titleFrom(this, uri), "", "", 0L, "", 0L))
                keepPermission(uri)
            }
        } else {
            val uri = data.data
            if (uri != null) {
                additions.add(LibrarySong(uri.toString(), Tracks.titleFrom(this, uri), "", "", 0L, "", 0L))
                keepPermission(uri)
            }
        }
        if (additions.isEmpty()) return
        queueSongs(additions)
    }

    private fun keepPermission(uri: Uri) {
        try {
            contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } catch (error: Throwable) {
            // Some providers refuse; the queue entry still works for this session.
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        val granted = grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED
        when (requestCode) {
            REQUEST_MEDIA -> if (granted) show("library") else Toast.makeText(
                this,
                "Without audio access the library stays empty, but the picker still works",
                Toast.LENGTH_LONG
            ).show()

            REQUEST_CAMERA -> if (granted) startScan() else Toast.makeText(
                this,
                "Camera access is only used to read a join QR",
                Toast.LENGTH_SHORT
            ).show()
        }
    }

    /* --------------------------------------------------------------- refresh */

    private val refresh = object : Runnable {
        override fun run() {
            val snapshot = Live.snapshot
            sourcePill?.text = statusPillText()
            when (screen) {
                "player" -> {
                    if (modeNow() != playerMode) {
                        show("player")
                    } else {
                        refreshPlayer(snapshot)
                    }
                }
                "room" -> {
                    if (modeNow() != roomMode) {
                        show("room")
                    } else {
                        refreshRoom(snapshot)
                    }
                }
            }
            handler.postDelayed(this, 500)
        }
    }

    private fun refreshPlayer(snapshot: Snapshot) {
        trackTitle?.text = snapshot.title.ifEmpty {
            when (modeNow()) {
                "idle" -> "Nothing queued"
                "client" -> "Waiting for the host"
                else -> "Silence"
            }
        }
        trackMeta?.text = when {
            snapshot.error.isNotEmpty() -> snapshot.error
            snapshot.sampleRate > 0 -> buildString {
                append("${snapshot.sampleRate / 1000} kHz ")
                append(if (snapshot.channels == 1) "mono" else "stereo")
                append(" · 20 ms frames")
                if (snapshot.durationMs > 0) append(" · ${clock(snapshot.positionMs)} / ${clock(snapshot.durationMs)}")
            }
            else -> snapshot.status
        }

        val bar = seekBar
        if (bar != null && !seekDragging) {
            val duration = snapshot.durationMs
            if (duration > 0) {
                bar.progress = ((snapshot.positionMs * 1000) / duration).toInt().coerceIn(0, 1000)
                seekLabel?.text = "${clock(snapshot.positionMs)} / ${clock(duration)}"
            }
        }

        if (modeNow() == "client") {
            statOffset?.text = String.format(java.util.Locale.US, "%.1f", snapshot.offsetMs)
            statPing?.text = String.format(java.util.Locale.US, "%.1f", snapshot.rttMs)
            statBuffer?.text = "${snapshot.bufferMs}"
        } else {
            statOffset?.text = "${snapshot.clients}"
            statPing?.text = if (snapshot.sampleRate > 0) "${snapshot.sampleRate / 1000}k" else "—"
            statBuffer?.text = "20"
        }
    }

    private fun refreshRoom(snapshot: Snapshot) {
        roomStatus?.text = when {
            Live.host != null && snapshot.playing -> "Hosting to ${snapshot.clients + 1} phones · ${snapshot.title.ifEmpty { "playing" }}"
            Live.host != null -> "Hosting · ${snapshot.clients} speakers connected · paused"
            Live.client != null -> "Speaker · ${snapshot.status.ifEmpty { "connected" }} · clock ${String.format(java.util.Locale.US, "%.1f", snapshot.offsetMs)} ms"
            snapshot.error.isNotEmpty() -> snapshot.error
            else -> "Not connected. Host here, or join a phone that is already playing."
        }
    }

    companion object {
        private const val REQUEST_PICK = 11
        private const val REQUEST_CAMERA = 12
        private const val REQUEST_NOTIFY = 13
        private const val REQUEST_MEDIA = 14
        private const val REQUEST_PLAYLIST = 15
    }
}
