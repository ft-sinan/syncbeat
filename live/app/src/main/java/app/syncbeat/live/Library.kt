package app.syncbeat.live

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import java.io.File

/** One song the device knows about, from MediaStore. */
data class LibrarySong(
    val uri: String,
    val title: String,
    val artist: String,
    val album: String,
    val durationMs: Long,
    val path: String,
    val addedAt: Long
) {
    val folder: String
        get() = if (path.contains('/')) path.substring(0, path.lastIndexOf('/')) else ""
}

/** A tappable row: an album, an artist, a folder, a playlist or a single song. */
data class LibraryRow(
    val title: String,
    val subtitle: String,
    val songs: List<LibrarySong>,
    val action: String = "add"
)

/**
 * The phone's own media library, read straight from MediaStore — no indexing
 * service, no network, nothing leaves the device.
 */
object Library {

    fun permission(): String =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Manifest.permission.READ_MEDIA_AUDIO
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }

    fun songs(context: Context): List<LibrarySong> {
        val songs = mutableListOf<LibrarySong>()
        val projection = arrayOf(
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.DATA,
            MediaStore.Audio.Media.DATE_ADDED
        )
        try {
            context.contentResolver.query(
                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                projection,
                MediaStore.Audio.Media.IS_MUSIC + " != 0",
                null,
                MediaStore.Audio.Media.TITLE + " COLLATE NOCASE ASC"
            )?.use { cursor ->
                val idColumn = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
                val titleColumn = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
                val artistColumn = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
                val albumColumn = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)
                val durationColumn = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
                val dataColumn = cursor.getColumnIndex(MediaStore.Audio.Media.DATA)
                val addedColumn = cursor.getColumnIndex(MediaStore.Audio.Media.DATE_ADDED)

                while (cursor.moveToNext()) {
                    val id = cursor.getLong(idColumn)
                    val path = if (dataColumn >= 0) cursor.getString(dataColumn).orEmpty() else ""
                    songs.add(
                        LibrarySong(
                            uri = ContentUris.withAppendedId(
                                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                                id
                            ).toString(),
                            title = cursor.getString(titleColumn)?.takeIf { it.isNotBlank() }
                                ?: File(path).nameWithoutExtension,
                            artist = cursor.getString(artistColumn)
                                ?.takeIf { it.isNotBlank() && it != "<unknown>" } ?: "",
                            album = cursor.getString(albumColumn)
                                ?.takeIf { it.isNotBlank() && it != "<unknown>" } ?: "",
                            durationMs = cursor.getLong(durationColumn),
                            path = path,
                            addedAt = if (addedColumn >= 0) cursor.getLong(addedColumn) else 0L
                        )
                    )
                }
            }
        } catch (error: Throwable) {
            return songs
        }
        return songs
    }

    fun rows(context: Context, tab: String): List<LibraryRow> {
        val songs = songs(context)
        return when (tab) {
            "albums" -> songs.groupBy { it.album.ifEmpty { "Unknown album" } }
                .map { (album, list) ->
                    LibraryRow(album, subtitle(list.size, list.firstOrNull()?.artist.orEmpty()), list)
                }
                .sortedBy { it.title.lowercase() }

            "artists" -> songs.groupBy { it.artist.ifEmpty { "Unknown artist" } }
                .map { (artist, list) ->
                    LibraryRow(artist, subtitle(list.size, list.firstOrNull()?.album.orEmpty()), list)
                }
                .sortedBy { it.title.lowercase() }

            "folders" -> songs.filter { it.folder.isNotEmpty() }
                .groupBy { it.folder }
                .map { (folder, list) -> LibraryRow(File(folder).name, subtitle(list.size, folder), list) }
                .sortedBy { it.title.lowercase() }

            else -> songs.map { song ->
                LibraryRow(song.title, listOf(song.artist, song.album).filter { it.isNotEmpty() }.joinToString(" · "), listOf(song))
            }
        }
    }

    /** "Last added" — the automatic playlist every player has. */
    fun recent(context: Context, limit: Int = 100): List<LibrarySong> =
        songs(context).sortedByDescending { it.addedAt }.take(limit)

    /**
     * Reads an .m3u/.m3u8 playlist and matches its entries against the library
     * (absolute paths first, then file names, so a playlist copied between phones
     * still resolves).
     */
    fun importPlaylist(context: Context, uri: Uri): List<LibrarySong> {
        val lines = try {
            context.contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readLines() }
                ?: emptyList()
        } catch (error: Throwable) {
            emptyList()
        }
        if (lines.isEmpty()) return emptyList()

        val library = songs(context)
        val byPath = library.associateBy { it.path }
        val byName = library.groupBy { File(it.path).name.lowercase() }
        val result = mutableListOf<LibrarySong>()
        for (raw in lines) {
            val line = raw.trim()
            if (line.isEmpty() || line.startsWith("#")) continue
            val hit = byPath[line]
                ?: byName[File(line).name.lowercase()]?.firstOrNull()
                ?: continue
            if (result.none { it.uri == hit.uri }) result.add(hit)
        }
        return result
    }

    private fun subtitle(count: Int, extra: String): String {
        val songs = "$count song${if (count == 1) "" else "s"}"
        return if (extra.isEmpty()) songs else "$songs · $extra"
    }
}
