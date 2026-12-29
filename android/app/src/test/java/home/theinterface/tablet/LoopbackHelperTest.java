package home.theinterface.tablet;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

public class LoopbackHelperTest {
    private static final String WALL = "http://192.168.1.20:7780";
    private final List<String> asked = new ArrayList<>();
    private LoopbackHelper helper;

    @Before
    public void start() throws Exception {
        helper = new LoopbackHelper(0, () -> WALL, new LoopbackHelper.Player() {
            @Override
            public String state() {
                return "{\"open\":false,\"opening\":false,\"shown\":false,\"now\":null}";
            }

            @Override
            public String ask(String what, String body) {
                asked.add(what + " " + body);
                return what.equals("do") ? "YouTube is not \"open\"." : "";
            }
        });
    }

    @After
    public void stop() {
        helper.close();
    }

    private String talk(String request) throws Exception {
        try (Socket socket = new Socket("127.0.0.1", helper.port())) {
            socket.getOutputStream().write(request.getBytes(StandardCharsets.UTF_8));
            InputStream in = socket.getInputStream();
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            byte[] part = new byte[1024];
            for (int n; (n = in.read(part)) != -1; ) all.write(part, 0, n);
            return all.toString("UTF-8");
        }
    }

    private String post(String path, String origin, String type, String body) throws Exception {
        return talk("POST " + path + " HTTP/1.1\r\nOrigin: " + origin + "\r\nContent-Type: " + type
                + "\r\nContent-Length: " + body.length() + "\r\n\r\n" + body);
    }

    private static JSONObject json(String answer) throws Exception {
        return new JSONObject(answer.substring(answer.indexOf("\r\n\r\n") + 4));
    }

    @Test
    public void tellsTheWallWhatIsPlaying() throws Exception {
        assertEquals(0, helper.heardAt());
        String answer = talk("GET /media HTTP/1.1\r\nOrigin: " + WALL + "\r\n\r\n");
        assertTrue(helper.heardAt() > 0);
        assertTrue(answer.startsWith("HTTP/1.1 200"));
        assertTrue(answer.contains("Access-Control-Allow-Origin: " + WALL));
        assertEquals("idle", json(answer).getJSONObject("spotify").getString("status"));
        assertEquals(false, json(answer).getJSONObject("youtube").getBoolean("open"));
    }

    @Test
    public void answersThePreflight() throws Exception {
        String answer = talk("OPTIONS /media/youtube/open HTTP/1.1\r\nOrigin: " + WALL + "\r\nAccess-Control-Request-Private-Network: true\r\n\r\n");
        assertTrue(answer.startsWith("HTTP/1.1 204"));
        assertTrue(answer.contains("Access-Control-Allow-Private-Network: true"));
    }

    @Test
    public void opensYouTubeForTheWallOnly() throws Exception {
        String video = "{\"video\":\"dQw4w9WgXcQ\"}";
        assertTrue(post("/media/youtube/open", "http://evil.example", "application/json", video).startsWith("HTTP/1.1 403"));
        assertTrue(post("/media/youtube/open", WALL, "text/plain", video).startsWith("HTTP/1.1 403"));
        assertTrue(talk("GET /media HTTP/1.1\r\nOrigin: http://evil.example\r\n\r\n").startsWith("HTTP/1.1 403"));
        assertTrue(asked.isEmpty());
        assertTrue(post("/media/youtube/open", WALL, "application/json", video).startsWith("HTTP/1.1 200"));
        assertEquals("open " + video, asked.get(0));
    }

    @Test
    public void saysWhatWentWrong() throws Exception {
        String answer = post("/media/youtube", WALL, "application/json", "{\"do\":\"play\"}");
        assertTrue(answer.startsWith("HTTP/1.1 409"));
        assertEquals("YouTube is not \"open\".", json(answer).getString("message"));
        assertTrue(post("/media/spotify", WALL, "application/json", "{}").startsWith("HTTP/1.1 409"));
    }

    @Test
    public void hasNothingElse() throws Exception {
        assertTrue(talk("GET /status HTTP/1.1\r\nOrigin: " + WALL + "\r\n\r\n").startsWith("HTTP/1.1 404"));
        assertTrue(post("/bluetooth/scan", WALL, "application/json", "{}").startsWith("HTTP/1.1 404"));
    }
}
