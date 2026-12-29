package home.theinterface.tablet;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Supplier;

/**
 * The part of the Pi's helper (examples/pi-helper) that the wall needs for YouTube, on the
 * tablet's own 127.0.0.1:7781, so the web client runs unchanged. Like the Pi's, it answers
 * only the wall's own origin. No Android code here, so it is tested on the computer.
 */
final class LoopbackHelper implements AutoCloseable {
    static final int PORT = 7781;
    private static final int MAX_HEAD = 8192;
    private static final int MAX_BODY = 4096;

    /** Called on the helper's threads. */
    interface Player {
        /** The "youtube" object of GET /media, as JSON. */
        String state();
        /** open, close or do. Returns what went wrong, or "". */
        String ask(String what, String body);
    }

    private static final String SPOTIFY = "{\"ready\":false,\"status\":\"idle\",\"now\":null,\"volume\":null,"
            + "\"shuffle\":false,\"repeat\":\"off\",\"queue\":[],\"again\":[]}";

    private final ServerSocket server;
    private final Supplier<String> origin;
    private final Player player;
    private final ExecutorService workers = Executors.newFixedThreadPool(4);
    private volatile long heardAt;

    LoopbackHelper(int port, Supplier<String> origin, Player player) throws IOException {
        this.origin = origin;
        this.player = player;
        server = new ServerSocket();
        server.setReuseAddress(true);
        server.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), port));
        Thread accept = new Thread(this::accept, "helper");
        accept.setDaemon(true);
        accept.start();
    }

    int port() {
        return server.getLocalPort();
    }

    /** When the wall last read what is playing, in {@link System#nanoTime} milliseconds; 0 for never. */
    long heardAt() {
        return heardAt;
    }

    private void accept() {
        while (!server.isClosed()) {
            try {
                Socket socket = server.accept();
                workers.execute(() -> serve(socket));
            } catch (IOException | RuntimeException e) {
                // Closed, or one connection failed: the loop condition decides.
            }
        }
    }

    private void serve(Socket socket) {
        try (Socket s = socket) {
            s.setSoTimeout(5000);
            InputStream in = s.getInputStream();
            String head = readHead(in);
            if (head == null) return;
            String[] lines = head.split("\r\n");
            String[] first = lines[0].split(" ");
            if (first.length < 2) return;
            Map<String, String> headers = new HashMap<>();
            for (int i = 1; i < lines.length; i++) {
                int colon = lines[i].indexOf(':');
                if (colon > 0) headers.put(lines[i].substring(0, colon).trim().toLowerCase(Locale.ROOT), lines[i].substring(colon + 1).trim());
            }
            answer(s.getOutputStream(), first[0], first[1], headers, in);
        } catch (IOException | RuntimeException e) {
            // The page asks again; nothing to keep.
        }
    }

    private void answer(OutputStream out, String method, String path, Map<String, String> headers, InputStream in) throws IOException {
        String from = headers.get("origin");
        boolean ours = from != null && from.equals(origin.get());
        if (method.equals("OPTIONS")) {
            send(out, 204, ours ? from : null, "");
        } else if (method.equals("GET")) {
            if (from != null && !ours) send(out, 403, null, "{\"error\":\"not this origin\"}");
            else if (path.equals("/ping")) send(out, 200, from, "{\"ok\":true}");
            else if (path.equals("/media")) {
                if (ours) heardAt = System.nanoTime() / 1_000_000;
                send(out, 200, from, media());
            }
            else send(out, 404, from, "{\"error\":\"no such route\"}");
        } else if (method.equals("POST")) {
            if (!ours || !headers.getOrDefault("content-type", "").contains("application/json")) {
                send(out, 403, null, "{\"error\":\"not this origin\"}");
                return;
            }
            String body = readBody(in, headers.get("content-length"));
            if (body == null) {
                send(out, 400, from, "{\"error\":\"send JSON\"}");
                return;
            }
            String problem;
            switch (path) {
                case "/media/youtube/open": problem = player.ask("open", body); break;
                case "/media/youtube/close": problem = player.ask("close", body); break;
                case "/media/youtube": problem = player.ask("do", body); break;
                case "/media/spotify": problem = "Spotify does not play on this tablet."; break;
                default:
                    send(out, 404, from, "{\"error\":\"no such route\"}");
                    return;
            }
            send(out, problem.isEmpty() ? 200 : 409, from,
                    "{\"ok\":" + problem.isEmpty() + ",\"message\":\"" + escape(problem) + "\",\"media\":" + media() + "}");
        } else {
            send(out, 405, null, "");
        }
    }

    private String media() {
        return "{\"spotify\":" + SPOTIFY + ",\"youtube\":" + player.state() + "}";
    }

    private static String escape(String text) {
        return text.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    private static String readHead(InputStream in) throws IOException {
        ByteArrayOutputStream head = new ByteArrayOutputStream();
        int ends = 0;
        int c;
        while ((c = in.read()) != -1 && head.size() < MAX_HEAD) {
            head.write(c);
            ends = c == "\r\n\r\n".charAt(ends) ? ends + 1 : c == '\r' ? 1 : 0;
            if (ends == 4) return head.toString("ISO-8859-1");
        }
        return null;
    }

    private static String readBody(InputStream in, String header) throws IOException {
        int length;
        try {
            length = header == null ? 0 : Integer.parseInt(header);
        } catch (NumberFormatException e) {
            return null;
        }
        if (length < 0 || length > MAX_BODY) return null;
        byte[] body = new byte[length];
        for (int read = 0; read < length; ) {
            int n = in.read(body, read, length - read);
            if (n < 0) return null;
            read += n;
        }
        return new String(body, StandardCharsets.UTF_8);
    }

    private static void send(OutputStream out, int code, String allow, String body) throws IOException {
        byte[] data = body.getBytes(StandardCharsets.UTF_8);
        StringBuilder head = new StringBuilder("HTTP/1.1 " + code + " .\r\n");
        if (allow != null) {
            head.append("Access-Control-Allow-Origin: ").append(allow).append("\r\n")
                    .append("Vary: Origin\r\n")
                    .append("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n")
                    .append("Access-Control-Allow-Headers: content-type\r\n")
                    // The page is on the LAN and this is loopback: Chromium asks first (Private Network Access).
                    .append("Access-Control-Allow-Private-Network: true\r\n");
        }
        head.append("Content-Type: application/json\r\nCache-Control: no-store\r\nConnection: close\r\n")
                .append("Content-Length: ").append(data.length).append("\r\n\r\n");
        out.write(head.toString().getBytes(StandardCharsets.US_ASCII));
        out.write(data);
        out.flush();
    }

    @Override
    public void close() {
        try {
            server.close();
        } catch (IOException e) {
            // Already closed.
        }
        workers.shutdownNow();
    }
}
