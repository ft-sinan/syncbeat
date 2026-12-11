package app.syncbeat.speaker;

import android.content.Context;
import android.content.res.AssetManager;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * The whole SyncBeat server, on the phone: the bundled web app, the music
 * library, audio streaming with range requests and the room API.
 *
 * The browser client speaks exactly the same HTTP routes as scripts/server.mjs
 * (including its polling fallback), which is why no WebSocket server is needed
 * here — a phone can host the group with nothing but a socket and a folder.
 */
class SyncServer {

    static final int DEFAULT_PORT = 4173;
    private static final String TAG = "SyncBeat";
    /** Marks pages served by this server so the client skips WebSockets. */
    private static final String TRANSPORT_FLAG =
            "<script>window.__SYNCBEAT_TRANSPORT__='http';</script>";

    private final Context context;
    private final AssetManager assets;
    private final File webRoot;
    final Library library;
    final Room room;

    private ServerSocket socket;
    private ExecutorService pool;
    private Thread acceptThread;
    private volatile boolean running;
    private int port = DEFAULT_PORT;
    private int libraryRev = 1;

    SyncServer(Context context) {
        this.context = context.getApplicationContext();
        this.assets = context.getAssets();
        this.webRoot = new File(context.getFilesDir(), "web");
        this.library = new Library(new File(context.getFilesDir(), "library"));
        this.room = new Room(library);
        unpackWeb();
    }

    /**
     * The web player ships as one zip asset (aapt rewrites asset names, which
     * silently drops `_next`), so it is unpacked to app storage on every start
     * and served from there. Cheap: the bundle is well under a megabyte.
     */
    private void unpackWeb() {
        deleteTree(webRoot);
        if (!webRoot.mkdirs() && !webRoot.isDirectory()) {
            Log.w(TAG, "could not create " + webRoot);
            return;
        }
        ZipInputStream zip = null;
        try {
            zip = new ZipInputStream(new BufferedInputStream(assets.open("web.zip"), 16 * 1024));
            ZipEntry entry;
            byte[] buffer = new byte[32 * 1024];
            while ((entry = zip.getNextEntry()) != null) {
                File target = new File(webRoot, entry.getName());
                if (entry.isDirectory()) {
                    //noinspection ResultOfMethodCallIgnored
                    target.mkdirs();
                    continue;
                }
                File parent = target.getParentFile();
                if (parent != null && !parent.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    parent.mkdirs();
                }
                FileOutputStream out = new FileOutputStream(target);
                try {
                    int read;
                    while ((read = zip.read(buffer)) > 0) {
                        out.write(buffer, 0, read);
                    }
                } finally {
                    out.close();
                }
                zip.closeEntry();
            }
            Log.i(TAG, "web player unpacked to " + webRoot);
        } catch (Exception error) {
            Log.w(TAG, "could not unpack the web player", error);
        } finally {
            if (zip != null) {
                try {
                    zip.close();
                } catch (IOException ignored) {
                    // nothing to do
                }
            }
        }
    }

    private static void deleteTree(File file) {
        if (file == null || !file.exists()) {
            return;
        }
        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) {
                deleteTree(child);
            }
        }
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }

    int port() {
        return port;
    }

    boolean isRunning() {
        return running;
    }

    int trackCount() {
        return library.count();
    }

    /* ---------------------------------------------------------------- start */

    int start() throws IOException {
        if (running) {
            return port;
        }

        IOException failure = null;
        for (int candidate = DEFAULT_PORT; candidate < DEFAULT_PORT + 12; candidate += 1) {
            ServerSocket attempt = new ServerSocket();
            try {
                attempt.setReuseAddress(true);
                attempt.bind(new InetSocketAddress("0.0.0.0", candidate), 50);
                socket = attempt;
                port = candidate;
                break;
            } catch (IOException error) {
                failure = error;
                try {
                    attempt.close();
                } catch (IOException ignored) {
                    // nothing to clean up
                }
            }
        }
        if (socket == null) {
            throw failure == null ? new IOException("no free port") : failure;
        }

        running = true;
        pool = Executors.newCachedThreadPool();
        acceptThread = new Thread(new Runnable() {
            @Override
            public void run() {
                while (running) {
                    try {
                        final Socket client = socket.accept();
                        pool.execute(new Runnable() {
                            @Override
                            public void run() {
                                handle(client);
                            }
                        });
                    } catch (IOException error) {
                        if (running) {
                            Log.w(TAG, "accept failed", error);
                        }
                    }
                }
            }
        }, "syncbeat-accept");
        acceptThread.setDaemon(true);
        acceptThread.start();
        Log.i(TAG, "hosting on port " + port + " with " + library.count() + " track(s)");
        return port;
    }

    void stop() {
        running = false;
        try {
            if (socket != null) {
                socket.close();
            }
        } catch (IOException ignored) {
            // already closed
        }
        socket = null;
        if (pool != null) {
            pool.shutdownNow();
            pool = null;
        }
    }

    /* --------------------------------------------------------------- socket */

    private void handle(Socket client) {
        try {
            client.setSoTimeout(120000);
            InputStream in = new BufferedInputStream(client.getInputStream(), 8192);
            OutputStream out = new BufferedOutputStream(client.getOutputStream(), 16384);

            String requestLine = readLine(in);
            if (requestLine == null || requestLine.isEmpty()) {
                return;
            }
            String[] parts = requestLine.split(" ");
            if (parts.length < 2) {
                return;
            }
            String method = parts[0].toUpperCase(Locale.US);
            String target = parts[1];

            Map<String, String> headers = new HashMap<>();
            String line;
            while ((line = readLine(in)) != null && !line.isEmpty()) {
                int colon = line.indexOf(':');
                if (colon > 0) {
                    headers.put(
                            line.substring(0, colon).trim().toLowerCase(Locale.US),
                            line.substring(colon + 1).trim());
                }
            }

            String path = target;
            String query = "";
            int mark = target.indexOf('?');
            if (mark >= 0) {
                path = target.substring(0, mark);
                query = target.substring(mark + 1);
            }
            path = urlDecode(path);

            if (path.startsWith("/api/")) {
                api(method, path, query, headers, in, out);
            } else {
                serveAsset(path, out);
            }
            out.flush();
        } catch (Exception error) {
            Log.w(TAG, "request failed", error);
        } finally {
            try {
                client.close();
            } catch (IOException ignored) {
                // connection already gone
            }
        }
    }

    private static String readLine(InputStream in) throws IOException {
        StringBuilder builder = new StringBuilder();
        int read;
        while ((read = in.read()) != -1) {
            if (read == '\n') {
                break;
            }
            if (read != '\r') {
                builder.append((char) read);
            }
        }
        if (read == -1 && builder.length() == 0) {
            return null;
        }
        return builder.toString();
    }

    /* ----------------------------------------------------------- responses */

    private static String statusText(int status) {
        switch (status) {
            case 200: return "OK";
            case 201: return "Created";
            case 206: return "Partial Content";
            case 400: return "Bad Request";
            case 404: return "Not Found";
            case 416: return "Range Not Satisfiable";
            default: return "Server Error";
        }
    }

    private void send(OutputStream out, int status, String type, byte[] body, String extraHeaders)
            throws IOException {
        StringBuilder head = new StringBuilder();
        head.append("HTTP/1.1 ").append(status).append(' ').append(statusText(status)).append("\r\n");
        head.append("Content-Type: ").append(type).append("\r\n");
        head.append("Content-Length: ").append(body.length).append("\r\n");
        head.append("Cache-Control: no-store\r\n");
        head.append("Connection: close\r\n");
        if (extraHeaders != null) {
            head.append(extraHeaders);
        }
        head.append("\r\n");
        out.write(head.toString().getBytes("UTF-8"));
        out.write(body);
    }

    private void sendJson(OutputStream out, int status, JSONObject body) throws IOException {
        send(out, status, "application/json; charset=utf-8", body.toString().getBytes("UTF-8"), null);
    }

    private void sendError(OutputStream out, int status, String message) throws IOException {
        JSONObject body = new JSONObject();
        try {
            body.put("error", message);
        } catch (Exception ignored) {
            // primitives only
        }
        sendJson(out, status, body);
    }

    /* ----------------------------------------------------------------- api */

    private JSONObject libraryInfo() {
        JSONObject info = new JSONObject();
        try {
            info.put("rev", libraryRev);
            info.put("count", library.count());
        } catch (Exception ignored) {
            // primitives only
        }
        return info;
    }

    private void api(
            String method,
            String path,
            String query,
            Map<String, String> headers,
            InputStream in,
            OutputStream out) throws Exception {

        if (path.equals("/api/health")) {
            JSONObject body = new JSONObject();
            body.put("ok", true);
            body.put("tracks", library.count());
            body.put("devices", room.deviceCount());
            body.put("host", "android");
            sendJson(out, 200, body);
            return;
        }

        if (path.equals("/api/network")) {
            JSONObject body = new JSONObject();
            body.put("port", port);
            body.put("interfaces", interfaces());
            sendJson(out, 200, body);
            return;
        }

        if (path.equals("/api/hello") && "POST".equals(method)) {
            JSONObject body = new JSONObject(Library.readAll(in, 64 * 1024));
            String deviceId = body.optString("deviceId");
            room.note(deviceId, body.optString("name"));
            JSONObject welcome = new JSONObject();
            JSONObject you = new JSONObject();
            you.put("id", deviceId);
            you.put("name", room.nameOf(deviceId));
            welcome.put("you", you);
            welcome.put("devices", room.devicesJson());
            welcome.put("state", room.stateJson(false));
            welcome.put("library", libraryInfo());
            sendJson(out, 200, welcome);
            return;
        }

        if (path.equals("/api/state") && "GET".equals(method)) {
            String deviceId = queryParam(query, "deviceId");
            if (!deviceId.isEmpty()) {
                room.note(deviceId, room.nameOf(deviceId));
            }
            JSONObject body = new JSONObject();
            body.put("state", room.stateJson(false));
            body.put("devices", room.devicesJson());
            body.put("library", libraryInfo());
            sendJson(out, 200, body);
            return;
        }

        if (path.equals("/api/command") && "POST".equals(method)) {
            JSONObject body = new JSONObject(Library.readAll(in, 64 * 1024));
            String speaker = body.optString("speakerId");
            if (speaker.isEmpty()) {
                speaker = body.optString("deviceId");
            }
            room.note(speaker, body.optString("name", room.nameOf(speaker)));
            room.applyCommand(speaker, body);
            JSONObject response = new JSONObject();
            response.put("ok", true);
            response.put("state", room.stateJson(false));
            response.put("devices", room.devicesJson());
            sendJson(out, 200, response);
            return;
        }

        if (path.equals("/api/tracks") && "GET".equals(method)) {
            JSONObject body = new JSONObject();
            body.put("tracks", library.toJson());
            body.put("rev", libraryRev);
            sendJson(out, 200, body);
            return;
        }

        if (path.equals("/api/tracks") && "POST".equals(method)) {
            long length = parseLong(headers.get("content-length"), 0);
            if (length <= 0) {
                sendError(out, 400, "Empty upload");
                return;
            }
            String name = decodeHeader(headers.get("x-file-name"), "track");
            String mime = decodeHeader(headers.get("x-file-type"), "audio/mpeg");
            String title = decodeHeader(headers.get("x-title"), "");
            String artist = decodeHeader(headers.get("x-artist"), "");
            String album = decodeHeader(headers.get("x-album"), "");
            String genre = decodeHeader(headers.get("x-genre"), "");
            double duration = parseDouble(decodeHeader(headers.get("x-duration"), "0"));

            try {
                Track track = library.add(
                        new LimitedStream(in, length), length, name, mime, title, artist, album, genre, duration);
                libraryRev += 1;
                JSONObject body = new JSONObject();
                body.put("track", track.toJson());
                sendJson(out, 201, body);
            } catch (Exception error) {
                sendError(out, 500, error.getMessage() == null ? "Upload failed" : error.getMessage());
            }
            return;
        }

        if (path.startsWith("/api/tracks/") && "DELETE".equals(method)) {
            String id = path.substring("/api/tracks/".length());
            if (library.remove(id)) {
                room.forgetTrack(id);
                libraryRev += 1;
                JSONObject body = new JSONObject();
                body.put("ok", true);
                sendJson(out, 200, body);
            } else {
                sendError(out, 404, "Not found");
            }
            return;
        }

        if (path.startsWith("/api/audio/") && "GET".equals(method)) {
            stream(path.substring("/api/audio/".length()), headers, out);
            return;
        }

        sendError(out, 404, "Unknown endpoint");
    }

    /* --------------------------------------------------------------- audio */

    private void stream(String id, Map<String, String> headers, OutputStream out) throws IOException {
        Track track = library.find(id);
        if (track == null) {
            sendError(out, 404, "Not found");
            return;
        }
        File file = library.fileFor(track);
        if (!file.exists()) {
            sendError(out, 404, "File missing");
            return;
        }

        String type = track.mime == null || track.mime.isEmpty()
                ? Library.mimeFor(track.file)
                : track.mime;
        long total = file.length();
        long start = 0;
        long end = total - 1;
        String range = headers.get("range");

        if (range != null && range.startsWith("bytes=")) {
            String spec = range.substring(6);
            int dash = spec.indexOf('-');
            if (dash >= 0) {
                String first = spec.substring(0, dash).trim();
                String second = spec.substring(dash + 1).trim();
                if (!first.isEmpty()) {
                    start = parseLong(first, 0);
                }
                if (!second.isEmpty()) {
                    end = parseLong(second, total - 1);
                }
            }
            if (start < 0) {
                start = 0;
            }
            if (end >= total) {
                end = total - 1;
            }
            if (start > end || start >= total) {
                String head = "Content-Range: bytes */" + total + "\r\n";
                send(out, 416, type, new byte[0], head);
                return;
            }

            long length = end - start + 1;
            String extra = "Content-Range: bytes " + start + "-" + end + "/" + total + "\r\n"
                    + "Accept-Ranges: bytes\r\n";
            StringBuilder head = new StringBuilder();
            head.append("HTTP/1.1 206 Partial Content\r\n");
            head.append("Content-Type: ").append(type).append("\r\n");
            head.append("Content-Length: ").append(length).append("\r\n");
            head.append(extra);
            head.append("Cache-Control: no-store\r\n");
            head.append("Connection: close\r\n\r\n");
            out.write(head.toString().getBytes("UTF-8"));
            copy(file, start, length, out);
            return;
        }

        String extra = "Accept-Ranges: bytes\r\n";
        StringBuilder head = new StringBuilder();
        head.append("HTTP/1.1 200 OK\r\n");
        head.append("Content-Type: ").append(type).append("\r\n");
        head.append("Content-Length: ").append(total).append("\r\n");
        head.append(extra);
        head.append("Cache-Control: no-store\r\n");
        head.append("Connection: close\r\n\r\n");
        out.write(head.toString().getBytes("UTF-8"));
        copy(file, 0, total, out);
    }

    private static void copy(File file, long start, long length, OutputStream out) throws IOException {
        RandomAccessFile reader = new RandomAccessFile(file, "r");
        try {
            reader.seek(start);
            byte[] buffer = new byte[64 * 1024];
            long remaining = length;
            while (remaining > 0) {
                int want = (int) Math.min(buffer.length, remaining);
                int read = reader.read(buffer, 0, want);
                if (read <= 0) {
                    break;
                }
                out.write(buffer, 0, read);
                remaining -= read;
            }
        } finally {
            reader.close();
        }
    }

    /* --------------------------------------------------------------- files */

    private void serveAsset(String path, OutputStream out) throws IOException {
        String clean = path.startsWith("/") ? path.substring(1) : path;
        if (clean.isEmpty()) {
            clean = "index.html";
        }
        if (clean.contains("..")) {
            send(out, 404, "text/plain; charset=utf-8", "Not found".getBytes("UTF-8"), null);
            return;
        }

        File file = new File(webRoot, clean);
        if (!file.isFile()) {
            File html = new File(webRoot, clean + ".html");
            File index = new File(webRoot, clean + "/index.html");
            if (html.isFile()) {
                file = html;
            } else if (index.isFile()) {
                file = index;
            } else {
                send(out, 404, "text/plain; charset=utf-8", "Not found".getBytes("UTF-8"), null);
                return;
            }
        }

        String root = webRoot.getCanonicalPath();
        if (!file.getCanonicalPath().startsWith(root)) {
            send(out, 404, "text/plain; charset=utf-8", "Not found".getBytes("UTF-8"), null);
            return;
        }

        byte[] data = readFile(file);
        String type = mimeOf(file.getName());
        if (type.startsWith("text/html")) {
            String html = new String(data, "UTF-8");
            int head = html.indexOf("</head>");
            html = head > 0
                    ? html.substring(0, head) + TRANSPORT_FLAG + html.substring(head)
                    : TRANSPORT_FLAG + html;
            data = html.getBytes("UTF-8");
        }
        send(out, 200, type, data, null);
    }

    private static byte[] readFile(File file) throws IOException {
        ByteArrayOutputStream sink = new ByteArrayOutputStream((int) Math.max(1024, file.length()));
        FileInputStream in = new FileInputStream(file);
        try {
            byte[] buffer = new byte[32 * 1024];
            int read;
            while ((read = in.read(buffer)) > 0) {
                sink.write(buffer, 0, read);
            }
        } finally {
            in.close();
        }
        return sink.toByteArray();
    }

    private static String mimeOf(String asset) {
        String lower = asset.toLowerCase(Locale.US);
        if (lower.endsWith(".html")) return "text/html; charset=utf-8";
        if (lower.endsWith(".js")) return "text/javascript; charset=utf-8";
        if (lower.endsWith(".css")) return "text/css; charset=utf-8";
        if (lower.endsWith(".json")) return "application/json; charset=utf-8";
        if (lower.endsWith(".webmanifest")) return "application/manifest+json; charset=utf-8";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".txt")) return "text/plain; charset=utf-8";
        return "application/octet-stream";
    }

    /* -------------------------------------------------------------- helpers */

    private JSONArray interfaces() {
        JSONArray list = new JSONArray();
        try {
            for (NetworkInterface network : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!network.isUp() || network.isLoopback()) {
                    continue;
                }
                for (InetAddress address : Collections.list(network.getInetAddresses())) {
                    if (!(address instanceof Inet4Address)) {
                        continue;
                    }
                    String host = address.getHostAddress();
                    if (host == null || host.startsWith("169.254.")) {
                        continue;
                    }
                    JSONObject entry = new JSONObject();
                    entry.put("name", network.getName());
                    entry.put("address", host);
                    entry.put("url", "http://" + host + ":" + port + "/");
                    entry.put("private", true);
                    entry.put("hotspot", host.startsWith("192.168.43.") || host.startsWith("172.20.10."));
                    list.put(entry);
                }
            }
        } catch (Exception ignored) {
            // no interfaces is a valid answer
        }
        return list;
    }

    private static String queryParam(String query, String key) {
        if (query == null || query.isEmpty()) {
            return "";
        }
        for (String pair : query.split("&")) {
            int equals = pair.indexOf('=');
            if (equals > 0 && pair.substring(0, equals).equals(key)) {
                return urlDecode(pair.substring(equals + 1));
            }
        }
        return "";
    }

    private static String decodeHeader(String value, String fallback) {
        if (value == null || value.isEmpty()) {
            return fallback;
        }
        return urlDecode(value);
    }

    private static String urlDecode(String value) {
        if (value == null) {
            return "";
        }
        try {
            return URLDecoder.decode(value, "UTF-8");
        } catch (Exception error) {
            return value;
        }
    }

    private static long parseLong(String value, long fallback) {
        if (value == null) {
            return fallback;
        }
        try {
            return Long.parseLong(value.trim());
        } catch (Exception error) {
            return fallback;
        }
    }

    private static double parseDouble(String value) {
        if (value == null) {
            return 0;
        }
        try {
            return Double.parseDouble(value.trim());
        } catch (Exception error) {
            return 0;
        }
    }

    /** Hands the library exactly the declared number of bytes of the request body. */
    private static final class LimitedStream extends FilterInputStream {
        private long remaining;

        LimitedStream(InputStream in, long length) {
            super(in);
            this.remaining = length;
        }

        @Override
        public int read() throws IOException {
            if (remaining <= 0) {
                return -1;
            }
            int value = super.read();
            if (value >= 0) {
                remaining -= 1;
            }
            return value;
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            if (remaining <= 0) {
                return -1;
            }
            int want = (int) Math.min(length, remaining);
            int read = super.read(buffer, offset, want);
            if (read > 0) {
                remaining -= read;
            }
            return read;
        }
    }
}
