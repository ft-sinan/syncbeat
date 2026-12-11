package app.syncbeat.speaker;

import org.json.JSONObject;

/** One song in the phone's own library. */
class Track {

    String id;
    String title = "";
    String artist = "";
    String album = "";
    String genre = "";
    String name = "";
    String mime = "audio/mpeg";
    String file = "";
    long size;
    double duration;
    long addedAt;

    JSONObject toJson() {
        JSONObject out = new JSONObject();
        try {
            out.put("id", id);
            out.put("title", title);
            out.put("artist", artist);
            out.put("album", album);
            out.put("genre", genre);
            out.put("name", name);
            out.put("mime", mime);
            out.put("size", size);
            out.put("duration", duration);
            out.put("durationMs", Math.round(duration * 1000.0));
            out.put("addedAt", addedAt);
            out.put("url", "/api/audio/" + id);
        } catch (Exception ignored) {
            // values are plain primitives, this cannot realistically fail
        }
        return out;
    }

    static Track fromJson(JSONObject in) {
        Track track = new Track();
        track.id = in.optString("id");
        track.title = in.optString("title");
        track.artist = in.optString("artist");
        track.album = in.optString("album");
        track.genre = in.optString("genre");
        track.name = in.optString("name");
        track.mime = in.optString("mime", "audio/mpeg");
        track.file = in.optString("file");
        track.size = in.optLong("size");
        track.duration = in.optDouble("duration", 0);
        track.addedAt = in.optLong("addedAt");
        return track;
    }
}
