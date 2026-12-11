package app.syncbeat.speaker;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The shared room: which track, where in it, the queue, per-speaker volume and
 * the sleep timer. This is a direct port of the room state in
 * scripts/server.mjs, minus the WebSocket transport — the browser client falls
 * back to polling the same HTTP routes, so the phone can host with no extras.
 */
class Room {

    private static final long DEVICE_TIMEOUT_MS = 20000L;

    private final Library library;

    String trackId;
    boolean playing;
    double positionMs;
    long updatedAt = System.currentTimeMillis();
    double durationMs;
    final List<String> queue = new ArrayList<>();
    double volume = 0.8;
    final Map<String, String> names = new LinkedHashMap<>();
    final Map<String, Long> lastSeen = new LinkedHashMap<>();
    final Map<String, Double> volumes = new LinkedHashMap<>();
    Long sleepUntil;
    String host;
    long rev;

    Room(Library library) {
        this.library = library;
    }

    /* ------------------------------------------------------------ listeners */

    synchronized Track currentTrack() {
        return trackId == null ? null : library.find(trackId);
    }

    double positionNow() {
        return playing
                ? Math.max(0, positionMs + (System.currentTimeMillis() - updatedAt))
                : positionMs;
    }

    synchronized void note(String deviceId, String name) {
        if (deviceId == null || deviceId.isEmpty()) {
            return;
        }
        String label = name == null || name.trim().isEmpty() ? "Speaker" : name.trim();
        names.put(deviceId, label.length() > 32 ? label.substring(0, 32) : label);
        lastSeen.put(deviceId, System.currentTimeMillis());
        if (!volumes.containsKey(deviceId)) {
            volumes.put(deviceId, volume);
        }
        if (host == null) {
            host = deviceId;
        }
    }

    synchronized String nameOf(String deviceId) {
        return deviceId == null ? null : names.get(deviceId);
    }

    synchronized int deviceCount() {
        return names.size();
    }

    synchronized void prune() {
        long cutoff = System.currentTimeMillis() - DEVICE_TIMEOUT_MS;
        Iterator<Map.Entry<String, Long>> it = lastSeen.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, Long> entry = it.next();
            if (entry.getValue() < cutoff) {
                String id = entry.getKey();
                it.remove();
                names.remove(id);
                volumes.remove(id);
                if (id.equals(host)) {
                    host = names.isEmpty() ? null : names.keySet().iterator().next();
                }
            }
        }
    }

    private synchronized void expireSleep() {
        if (sleepUntil != null && System.currentTimeMillis() >= sleepUntil) {
            positionMs = positionNow();
            playing = false;
            updatedAt = System.currentTimeMillis();
            sleepUntil = null;
        }
    }

    /* -------------------------------------------------------------- snapshot */

    synchronized JSONObject stateJson(boolean bump) {
        prune();
        expireSleep();
        JSONObject out = new JSONObject();
        try {
            out.put("trackId", trackId == null ? JSONObject.NULL : trackId);
            out.put("playing", playing);
            out.put("positionMs", Math.round(positionNow()));
            out.put("updatedAt", updatedAt);
            out.put("durationMs", Math.round(durationMs));
            JSONArray queueJson = new JSONArray();
            for (String id : queue) {
                queueJson.put(id);
            }
            out.put("queue", queueJson);
            out.put("volume", volume);
            JSONObject volumesJson = new JSONObject();
            for (Map.Entry<String, Double> entry : volumes.entrySet()) {
                volumesJson.put(entry.getKey(), entry.getValue());
            }
            out.put("volumes", volumesJson);
            out.put("sleepUntil", sleepUntil == null ? JSONObject.NULL : sleepUntil.longValue());
            out.put("host", host == null ? JSONObject.NULL : host);
            if (bump) {
                rev += 1;
            }
            out.put("rev", rev);
            out.put("serverTime", System.currentTimeMillis());
        } catch (Exception ignored) {
            // primitives only
        }
        return out;
    }

    synchronized JSONArray devicesJson() {
        JSONArray out = new JSONArray();
        for (Map.Entry<String, String> entry : names.entrySet()) {
            JSONObject device = new JSONObject();
            try {
                device.put("id", entry.getKey());
                device.put("name", entry.getValue());
                device.put("host", entry.getKey().equals(host));
                Double value = volumes.get(entry.getKey());
                device.put("volume", value == null ? volume : value.doubleValue());
            } catch (Exception ignored) {
                // primitives only
            }
            out.put(device);
        }
        return out;
    }

    /* -------------------------------------------------------------- commands */

    synchronized void applyCommand(String deviceId, JSONObject msg) {
        String action = msg.optString("action");
        double value = msg.optDouble("value", Double.NaN);

        if ("play".equals(action)) {
            if (trackId == null && !queue.isEmpty()) {
                advance();
            } else if (trackId != null) {
                playing = true;
                updatedAt = System.currentTimeMillis();
            }
        } else if ("pause".equals(action)) {
            positionMs = positionNow();
            playing = false;
            updatedAt = System.currentTimeMillis();
        } else if ("seek".equals(action)) {
            double target = msg.optDouble("positionMs", 0);
            double max = durationMs > 0 ? durationMs : Double.MAX_VALUE;
            positionMs = Math.min(Math.max(0, target), max);
            updatedAt = System.currentTimeMillis();
        } else if ("next".equals(action)) {
            advance();
        } else if ("prev".equals(action)) {
            positionMs = 0;
            updatedAt = System.currentTimeMillis();
        } else if ("load".equals(action)) {
            Track track = library.find(msg.optString("trackId"));
            if (track != null) {
                load(track);
                playing = true;
                if (host == null) {
                    host = deviceId;
                }
            }
        } else if ("enqueue".equals(action)) {
            Track track = library.find(msg.optString("trackId"));
            if (track != null) {
                queue.add(track.id);
            }
        } else if ("dequeue".equals(action)) {
            int index = msg.optInt("index", -1);
            if (index >= 0 && index < queue.size()) {
                queue.remove(index);
            }
        } else if ("clearQueue".equals(action)) {
            queue.clear();
        } else if ("volume".equals(action)) {
            if (!Double.isNaN(value)) {
                volume = Math.min(1, Math.max(0, value));
            }
        } else if ("deviceVolume".equals(action)) {
            String target = msg.optString("deviceId");
            if (!Double.isNaN(value) && !target.isEmpty()) {
                volumes.put(target, Math.min(1, Math.max(0, value)));
            }
        } else if ("sleep".equals(action)) {
            setSleep(msg.optDouble("minutes", 0));
        } else if ("rename".equals(action)) {
            String name = msg.optString("name").trim();
            if (!name.isEmpty() && deviceId != null) {
                names.put(deviceId, name.length() > 32 ? name.substring(0, 32) : name);
            }
        } else if ("ended".equals(action)) {
            // Only the host reports end-of-track; everyone else follows it.
            if (deviceId != null && deviceId.equals(host)) {
                advance();
            }
        }
    }

    synchronized void load(Track track) {
        trackId = track.id;
        durationMs = Math.round(track.duration * 1000.0);
        positionMs = 0;
        updatedAt = System.currentTimeMillis();
    }

    private synchronized void advance() {
        while (!queue.isEmpty()) {
            String nextId = queue.remove(0);
            Track next = library.find(nextId);
            if (next != null) {
                load(next);
                playing = true;
                return;
            }
        }
        playing = false;
        positionMs = durationMs;
        updatedAt = System.currentTimeMillis();
    }

    synchronized void setSleep(double minutes) {
        if (Double.isNaN(minutes) || minutes <= 0) {
            sleepUntil = null;
            return;
        }
        sleepUntil = System.currentTimeMillis() + (long) (Math.min(minutes, 600) * 60000.0);
    }

    /** A deleted track must not stay on the turntable. */
    synchronized void forgetTrack(String id) {
        queue.remove(id);
        if (id != null && id.equals(trackId)) {
            trackId = null;
            playing = false;
            positionMs = 0;
            durationMs = 0;
            updatedAt = System.currentTimeMillis();
        }
    }
}
