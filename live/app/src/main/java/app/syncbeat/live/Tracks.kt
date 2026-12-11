package app.syncbeat.live

import android.content.Context
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** One entry of the host queue. The URI is a persisted document URI. */
data class Track(val uri: String, val title: String, val durationMs: Long = 0L)

object Tracks {

    private const val KEY = "queue"

    fun load(context: Context): MutableList<Track> {
        val prefs = context.getSharedPreferences("syncbeat", Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY, null) ?: return mutableListOf()
        val list = mutableListOf<Track>()
        try {
            val array = JSONArray(raw)
            for (index in 0 until array.length()) {
                val item = array.getJSONObject(index)
                list.add(
                    Track(
                        item.getString("uri"),
                        item.getString("title"),
                        item.optLong("duration", 0L)
                    )
                )
            }
        } catch (error: Throwable) {
            return mutableListOf()
        }
        return list
    }

    fun save(context: Context, tracks: List<Track>) {
        val array = JSONArray()
        for (track in tracks) {
            val item = JSONObject()
            item.put("uri", track.uri)
            item.put("title", track.title)
            item.put("duration", track.durationMs)
            array.put(item)
        }
        context.getSharedPreferences("syncbeat", Context.MODE_PRIVATE)
            .edit()
            .putString(KEY, array.toString())
            .apply()
    }

    fun reader(context: Context, track: Track): PcmReader =
        PcmReader(context, Uri.parse(track.uri))

    fun titleFrom(context: Context, uri: Uri): String {
        val name = uri.lastPathSegment?.substringAfterLast('/') ?: return "Track"
        return name.substringBeforeLast('.')
    }
}
