package app.syncbeat.speaker;

import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Random;

/**
 * The music library that lives on the hosting phone: the audio files themselves
 * plus a small JSON index. No database, no cloud, nothing outside app storage.
 */
class Library {

    private static final String TAG = "SyncBeat";
    private static final String[] KNOWN_EXT = {
        ".mp3", ".m4a", ".mp4", ".aac", ".wav", ".ogg", ".oga", ".opus", ".flac", ".webm", ".3gp"
    };

    private final File dir;
    private final File index;
    private final List<Track> tracks = new ArrayList<>();
    private final Random random = new Random();

    Library(File base) {
        dir = new File(base, "tracks");
        if (!dir.exists() && !dir.mkdirs()) {
            Log.w(TAG, "could not create the library folder at " + dir);
        }
        index = new File(base, "index.json");
        load();
    }

    private synchronized void load() {
        tracks.clear();
        if (!index.exists()) {
            return;
        }
        try (FileInputStream in = new FileInputStream(index)) {
            byte[] buffer = new byte[(int) index.length()];
            int read = in.read(buffer);
            String text = read > 0 ? new String(buffer, 0, read, "UTF-8") : "[]";
            JSONArray array = new JSONArray(text);
            for (int i = 0; i < array.length(); i += 1) {
                Track track = Track.fromJson(array.getJSONObject(i));
                if (track.id != null && !track.id.isEmpty()) {
                    tracks.add(track);
                }
            }
        } catch (Exception error) {
            Log.w(TAG, "library index unreadable, starting empty", error);
        }
    }

    private synchronized void save() {
        JSONArray array = new JSONArray();
        for (Track track : tracks) {
            array.put(track.toJson());
        }
        try (FileOutputStream out = new FileOutputStream(index)) {
            out.write(array.toString().getBytes("UTF-8"));
        } catch (Exception error) {
            Log.w(TAG, "could not write the library index", error);
        }
    }

    synchronized List<Track> all() {
        return new ArrayList<>(tracks);
    }

    synchronized int count() {
        return tracks.size();
    }

    synchronized JSONArray toJson() {
        JSONArray array = new JSONArray();
        for (Track track : tracks) {
            array.put(track.toJson());
        }
        return array;
    }

    synchronized Track find(String id) {
        if (id == null) {
            return null;
        }
        for (Track track : tracks) {
            if (id.equals(track.id)) {
                return track;
            }
        }
        return null;
    }

    synchronized File fileFor(Track track) {
        return new File(dir, track.file);
    }

    /**
     * Writes an uploaded file straight to disk (body can be a whole album, so it
     * is streamed, not buffered) and registers it in the index.
     */
    synchronized Track add(
            InputStream body,
            long length,
            String name,
            String mime,
            String title,
            String artist,
            String album,
            String genre,
            double duration) throws Exception {

        String extension = extensionFor(name, mime);
        String id = "tr_" + Long.toString(System.currentTimeMillis(), 36) + "_"
                + Integer.toString(random.nextInt(0x7fffffff), 36);
        String fileName = id + extension;
        File target = new File(dir, fileName);

        long written = 0;
        try (OutputStream out = new FileOutputStream(target)) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = body.read(buffer)) > 0) {
                out.write(buffer, 0, read);
                written += read;
            }
        }

        if (written == 0) {
            //noinspection ResultOfMethodCallIgnored
            target.delete();
            throw new Exception("empty upload");
        }

        Track track = new Track();
        track.id = id;
        track.file = fileName;
        track.name = name;
        track.mime = mime;
        track.title = title == null || title.isEmpty() ? stripExtension(name) : title;
        track.artist = artist == null ? "" : artist;
        track.album = album == null ? "" : album;
        track.genre = genre == null ? "" : genre;
        track.duration = duration;
        track.size = written;
        track.addedAt = System.currentTimeMillis();
        tracks.add(track);
        save();
        return track;
    }

    synchronized boolean remove(String id) {
        Track track = find(id);
        if (track == null) {
            return false;
        }
        //noinspection ResultOfMethodCallIgnored
        fileFor(track).delete();
        tracks.remove(track);
        save();
        return true;
    }

    private static String stripExtension(String name) {
        if (name == null || name.isEmpty()) {
            return "Untitled";
        }
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(0, dot) : name;
    }

    private static String extensionFor(String name, String mime) {
        String lower = name == null ? "" : name.toLowerCase(Locale.US);
        for (String ext : KNOWN_EXT) {
            if (lower.endsWith(ext)) {
                return ext;
            }
        }
        String type = mime == null ? "" : mime.toLowerCase(Locale.US);
        if (type.contains("wav")) return ".wav";
        if (type.contains("flac")) return ".flac";
        if (type.contains("ogg")) return ".ogg";
        if (type.contains("opus")) return ".opus";
        if (type.contains("webm")) return ".webm";
        if (type.contains("aac")) return ".aac";
        if (type.contains("mp4") || type.contains("m4a")) return ".m4a";
        return ".mp3";
    }

    static String mimeFor(String fileName) {
        String lower = fileName == null ? "" : fileName.toLowerCase(Locale.US);
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".m4a") || lower.endsWith(".mp4")) return "audio/mp4";
        if (lower.endsWith(".aac")) return "audio/aac";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".ogg") || lower.endsWith(".oga")) return "audio/ogg";
        if (lower.endsWith(".opus")) return "audio/opus";
        if (lower.endsWith(".flac")) return "audio/flac";
        if (lower.endsWith(".webm")) return "audio/webm";
        if (lower.endsWith(".3gp")) return "audio/3gpp";
        return "application/octet-stream";
    }

    static String readAll(InputStream in, int limit) throws Exception {
        byte[] buffer = new byte[limit];
        int filled = 0;
        int read;
        while (filled < limit && (read = in.read(buffer, filled, limit - filled)) > 0) {
            filled += read;
        }
        return new String(buffer, 0, filled, "UTF-8");
    }

    static JSONObject json(JSONArray array) {
        JSONObject out = new JSONObject();
        try {
            out.put("tracks", array);
        } catch (Exception ignored) {
            // never fails for a JSONArray value
        }
        return out;
    }
}
